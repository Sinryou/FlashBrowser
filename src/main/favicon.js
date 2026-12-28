// Fetches and validates tab favicons on behalf of the browser UI using the
// guest session, returning safe data: URLs so the privileged UI page never
// opens direct network connections to third-party sites.

const fs = require('fs');
const { fileURLToPath } = require('url');
const { net, nativeImage } = require('electron');

const MAX_CANDIDATES = 8;
const MAX_FAVICON_BYTES = 512 * 1024;
const MAX_DATA_URI_LENGTH = MAX_FAVICON_BYTES * 2;
const MAX_RASTER_DIMENSION = 64;
const FETCH_TIMEOUT_MS = 8000;
const MAX_REDIRECTS = 5;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX_ENTRIES = 200;

const BLOCKED_CONTENT_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'application/json',
  'text/javascript',
  'application/javascript',
  'application/ecmascript',
  'text/css'
]);

const SVG_FALLBACK_TYPES = new Set([
  '',
  'image/svg+xml',
  'text/xml',
  'application/xml',
  'text/plain',
  'application/octet-stream',
  'binary/octet-stream'
]);

const faviconCache = new Map();
const inflightFetches = new Map();

function normalizeContentType(value) {
  if (typeof value !== 'string') return '';
  return value.split(';')[0].trim().toLowerCase();
}

function getHeaderValue(headers, name) {
  if (!headers || typeof headers !== 'object') return '';
  const lower = name.toLowerCase();
  const key = Object.keys(headers).find(entry => entry.toLowerCase() === lower);
  if (!key) return '';
  const raw = headers[key];
  return Array.isArray(raw) ? String(raw[0] || '') : String(raw || '');
}

function getCachedFavicon(key) {
  const entry = faviconCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    faviconCache.delete(key);
    return null;
  }
  // Refresh LRU order on hit.
  faviconCache.delete(key);
  faviconCache.set(key, entry);
  return entry.dataUrl;
}

function setCachedFavicon(key, dataUrl) {
  if (faviconCache.has(key)) {
    faviconCache.delete(key);
  }
  while (faviconCache.size >= CACHE_MAX_ENTRIES) {
    const oldestKey = faviconCache.keys().next().value;
    faviconCache.delete(oldestKey);
  }
  faviconCache.set(key, {
    dataUrl,
    expiresAt: Date.now() + CACHE_TTL_MS
  });
}

function clearFaviconCache() {
  faviconCache.clear();
}

function isPng(buffer) {
  return buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a;
}

function isJpeg(buffer) {
  return buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff;
}

function isGif(buffer) {
  if (buffer.length < 6) return false;
  const header = buffer.toString('ascii', 0, 6);
  return header === 'GIF87a' || header === 'GIF89a';
}

function isWebp(buffer) {
  return buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP';
}

function isIco(buffer) {
  if (buffer.length < 22) return false;
  const reserved = buffer.readUInt16LE(0);
  const type = buffer.readUInt16LE(2);
  const count = buffer.readUInt16LE(4);
  if (reserved !== 0 || (type !== 1 && type !== 2) || count < 1) return false;
  return 6 + count * 16 <= buffer.length;
}

function isBmp(buffer) {
  return buffer.length >= 14 && buffer[0] === 0x42 && buffer[1] === 0x4d;
}

function urlEndsWithSvg(url) {
  if (typeof url !== 'string' || !url) return false;
  try {
    return new URL(url).pathname.toLowerCase().endsWith('.svg');
  } catch (error) {
    return /\.svg(?:[?#]|$)/i.test(url);
  }
}

// Re-encode PNG/JPEG through nativeImage to strip extraneous chunks and shrink
// oversized icons (such as 512px apple-touch-icon assets) before sending over IPC.
function normalizeWithNativeImage(buffer) {
  try {
    let image = nativeImage.createFromBuffer(buffer);
    if (!image || image.isEmpty()) return null;
    const size = image.getSize();
    if (!size || size.width <= 0 || size.height <= 0) return null;
    if (size.width > MAX_RASTER_DIMENSION || size.height > MAX_RASTER_DIMENSION) {
      const scale = MAX_RASTER_DIMENSION / Math.max(size.width, size.height);
      image = image.resize({
        width: Math.max(1, Math.round(size.width * scale)),
        height: Math.max(1, Math.round(size.height * scale))
      });
    }
    const dataUrl = image.toDataURL();
    return dataUrl && dataUrl.startsWith('data:image/png;base64,') ? dataUrl : null;
  } catch (error) {
    return null;
  }
}

function isSafeSvgBuffer(buffer, mimeType, url) {
  if (!SVG_FALLBACK_TYPES.has(mimeType)) return false;
  if (mimeType !== 'image/svg+xml' && !urlEndsWithSvg(url)) return false;
  // Reject binary control bytes early (allow tab, LF, CR).
  for (let i = 0; i < Math.min(buffer.length, 256); i++) {
    const byte = buffer[i];
    if (byte === 0 || (byte < 0x20 && byte !== 0x09 && byte !== 0x0a && byte !== 0x0d)) {
      return false;
    }
  }
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (!text) return false;
  const withoutProlog = text
    .replace(/^(?:<\?xml\b[^?]*\?>\s*|<!--[\s\S]*?-->\s*|<!DOCTYPE\s+svg\b[^>]*>\s*)+/i, '')
    .trim();
  if (!/^<svg(?=[\s>/])/i.test(withoutProlog)) return false;
  if (!/(?:<\/svg\s*>|\/>)/i.test(withoutProlog)) return false;
  if (/<!ENTITY\b|<script\b|<html\b|<!DOCTYPE\s+html\b/i.test(text)) return false;
  return true;
}

// Validates image bytes by magic header (or strict SVG root check) and returns
// a safe data: URL, or null when the payload is not a supported image.
function bufferToSafeDataUrl(buffer, contentType = '', url = '') {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0 || buffer.length > MAX_FAVICON_BYTES) {
    return null;
  }
  const mimeType = normalizeContentType(contentType);
  if (BLOCKED_CONTENT_TYPES.has(mimeType)) {
    return null;
  }

  if (isPng(buffer) || isJpeg(buffer)) {
    return normalizeWithNativeImage(buffer);
  }
  if (isGif(buffer)) {
    return 'data:image/gif;base64,' + buffer.toString('base64');
  }
  if (isWebp(buffer)) {
    return 'data:image/webp;base64,' + buffer.toString('base64');
  }
  if (isIco(buffer)) {
    return 'data:image/x-icon;base64,' + buffer.toString('base64');
  }
  if (isBmp(buffer)) {
    return 'data:image/bmp;base64,' + buffer.toString('base64');
  }
  if (isSafeSvgBuffer(buffer, mimeType, url)) {
    return 'data:image/svg+xml;base64,' + buffer.toString('base64');
  }
  return null;
}

function normalizeDataImageUrl(candidate) {
  if (typeof candidate !== 'string' || candidate.length > MAX_DATA_URI_LENGTH) {
    return null;
  }
  const match = /^data:(image\/[a-z0-9.+-]+)((?:;[^;,]*)*?)(;base64)?,([\s\S]*)$/i.exec(candidate.trim());
  if (!match) return null;
  const declaredMime = match[1].toLowerCase();
  const isBase64 = !!match[3];
  const payload = match[4];
  let buffer;
  try {
    if (isBase64) {
      const cleaned = payload.replace(/\s+/g, '');
      if (!cleaned || Buffer.byteLength(cleaned, 'base64') > MAX_FAVICON_BYTES) {
        return null;
      }
      buffer = Buffer.from(cleaned, 'base64');
    } else {
      let decoded;
      try {
        decoded = decodeURIComponent(payload);
      } catch (error) {
        decoded = payload;
      }
      if (Buffer.byteLength(decoded, 'utf8') > MAX_FAVICON_BYTES) {
        return null;
      }
      buffer = Buffer.from(decoded, 'utf8');
    }
  } catch (error) {
    return null;
  }
  return bufferToSafeDataUrl(buffer, declaredMime, '');
}

function getRefererOrigin(pageUrl) {
  if (typeof pageUrl !== 'string' || !/^https?:\/\//i.test(pageUrl)) return '';
  try {
    const parsed = new URL(pageUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.origin + '/';
    }
  } catch (error) {
    // Ignore malformed page URLs.
  }
  return '';
}

function fetchHttpFavicon(targetUrl, refererOrigin, guestSession) {
  if (!guestSession) return Promise.resolve(null);
  return new Promise((resolve) => {
    let settled = false;
    let currentUrl = targetUrl;
    let redirectCount = 0;
    let request = null;
    let timeoutId = null;

    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      resolve(value);
    };

    try {
      request = net.request({
        method: 'GET',
        url: targetUrl,
        session: guestSession,
        useSessionCookies: true,
        redirect: 'manual'
      });
    } catch (error) {
      finish(null);
      return;
    }

    timeoutId = setTimeout(() => {
      try {
        request.abort();
      } catch (error) {
        // Ignore abort errors on closed requests.
      }
      finish(null);
    }, FETCH_TIMEOUT_MS);

    request.setHeader('Accept', 'image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8');
    if (refererOrigin) {
      request.setHeader('Referer', refererOrigin);
    }

    request.on('login', (_authInfo, callback) => {
      callback();
    });

    request.on('redirect', (_statusCode, _method, redirectUrl) => {
      redirectCount++;
      if (redirectCount > MAX_REDIRECTS) {
        request.abort();
        finish(null);
        return;
      }
      let nextParsed;
      try {
        nextParsed = new URL(redirectUrl, currentUrl);
      } catch (error) {
        request.abort();
        finish(null);
        return;
      }
      if (nextParsed.protocol !== 'http:' && nextParsed.protocol !== 'https:') {
        request.abort();
        finish(null);
        return;
      }
      currentUrl = nextParsed.href;
      request.followRedirect();
    });

    request.on('response', (response) => {
      if (!response || response.statusCode < 200 || response.statusCode >= 300) {
        try {
          request.abort();
        } catch (error) {
          // Ignore abort errors.
        }
        finish(null);
        return;
      }

      const contentLength = parseInt(getHeaderValue(response.headers, 'content-length'), 10);
      if (Number.isFinite(contentLength) && contentLength > MAX_FAVICON_BYTES) {
        try {
          request.abort();
        } catch (error) {
          // Ignore abort errors.
        }
        finish(null);
        return;
      }

      const contentType = normalizeContentType(getHeaderValue(response.headers, 'content-type'));
      if (BLOCKED_CONTENT_TYPES.has(contentType)) {
        try {
          request.abort();
        } catch (error) {
          // Ignore abort errors.
        }
        finish(null);
        return;
      }

      const chunks = [];
      let totalBytes = 0;

      response.on('data', (chunk) => {
        if (settled) return;
        totalBytes += chunk.length;
        if (totalBytes > MAX_FAVICON_BYTES) {
          try {
            request.abort();
          } catch (error) {
            // Ignore abort errors.
          }
          finish(null);
          return;
        }
        chunks.push(chunk);
      });

      response.on('end', () => {
        if (settled) return;
        const buffer = Buffer.concat(chunks, totalBytes);
        finish(bufferToSafeDataUrl(buffer, contentType, currentUrl));
      });

      response.on('error', () => finish(null));
      response.on('aborted', () => finish(null));
    });

    request.on('error', () => finish(null));
    request.on('abort', () => finish(null));

    try {
      request.end();
    } catch (error) {
      finish(null);
    }
  });
}

async function fetchLocalFileFavicon(fileUrl) {
  let filePath;
  try {
    filePath = fileURLToPath(fileUrl);
  } catch (error) {
    return null;
  }
  try {
    const stat = await fs.promises.stat(filePath);
    if (!stat.isFile() || stat.size <= 0 || stat.size > MAX_FAVICON_BYTES) {
      return null;
    }
    const buffer = await fs.promises.readFile(filePath);
    return bufferToSafeDataUrl(buffer, '', fileUrl);
  } catch (error) {
    return null;
  }
}

function fetchSingleCandidate(candidate, pageUrl, refererOrigin, guestSession) {
  if (typeof candidate !== 'string' || !candidate) {
    return Promise.resolve(null);
  }
  if (/^data:/i.test(candidate)) {
    return Promise.resolve(normalizeDataImageUrl(candidate));
  }

  let parsed;
  try {
    parsed = new URL(candidate);
  } catch (error) {
    return Promise.resolve(null);
  }

  if (parsed.protocol === 'file:') {
    if (typeof pageUrl !== 'string' || !/^file:\/\//i.test(pageUrl)) {
      return Promise.resolve(null);
    }
    return fetchLocalFileFavicon(parsed.href);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return Promise.resolve(null);
  }

  const cacheKey = parsed.href;
  const cached = getCachedFavicon(cacheKey);
  if (cached) {
    return Promise.resolve(cached);
  }

  const inflightKey = cacheKey + '\n' + refererOrigin;
  const existing = inflightFetches.get(inflightKey);
  if (existing) {
    return existing;
  }

  const pending = fetchHttpFavicon(parsed.href, refererOrigin, guestSession).then((dataUrl) => {
    inflightFetches.delete(inflightKey);
    if (dataUrl) {
      setCachedFavicon(cacheKey, dataUrl);
    }
    return dataUrl;
  }, () => {
    inflightFetches.delete(inflightKey);
    return null;
  });

  inflightFetches.set(inflightKey, pending);
  return pending;
}

// Tries candidate favicon URLs in order and resolves to the first safe data:
// image URL, or null when none can be loaded or validated.
async function fetchFaviconDataUrl(candidates, pageUrl, guestSession) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return null;
  }
  const seen = new Set();
  const unique = [];
  for (const raw of candidates) {
    if (typeof raw !== 'string') continue;
    const trimmed = raw.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    unique.push(trimmed);
    if (unique.length >= MAX_CANDIDATES) break;
  }
  const refererOrigin = getRefererOrigin(pageUrl);
  for (const candidate of unique) {
    const dataUrl = await fetchSingleCandidate(candidate, pageUrl, refererOrigin, guestSession);
    if (dataUrl) {
      return dataUrl;
    }
  }
  return null;
}

module.exports = {
  fetchFaviconDataUrl,
  bufferToSafeDataUrl,
  normalizeDataImageUrl,
  clearFaviconCache,
  MAX_FAVICON_BYTES
};
