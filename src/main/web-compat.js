// Compatibility handling for modern web pages in Chromium 87.
//
// Electron 11 cannot be upgraded without losing Flash support, so two common
// modern web features are translated for the guest pages:
//
// - CSS cascade layers (`@layer`) are unwrapped, because Chromium 87 drops
//   every rule inside an unknown at-rule, and common modern CSS features
//   (oklch() colors, color-mix() opacity utilities, dark variants, logical
//   viewport units and the translate utility property) get old-browser
//   fallbacks.
// - Import maps are read from the document and simple bare specifiers in
//   module scripts are resolved to their mapped URLs, because Chromium 87
//   does not support import maps.
//
// The rewriting is done at the network layer through the DevTools protocol,
// on the guest page's own webContents. Documents and stylesheets are always
// checked; scripts are only intercepted for origins whose page declared an
// import map.

const { app } = require('electron');
const fs = require('fs');
const path = require('path');

const CDP_PROTOCOL_VERSION = '1.3';
// Increment this when the rewriting changes so that responses cached by an
// older version of the browser are fetched again and rewritten.
const CACHE_VERSION = '2';

const DOCUMENT_PATTERN = { urlPattern: '*', resourceType: 'Document', requestStage: 'Response' };
const STYLESHEET_PATTERN = { urlPattern: '*', resourceType: 'Stylesheet', requestStage: 'Response' };
// An import map is a script element in the document. It normally has a
// quoted type attribute, but unquoted values are valid HTML as well.
const IMPORT_MAP_PATTERN = /<script\b[^>]*\btype\s*=\s*(?:"importmap"|'importmap'|importmap(?=[\s/>]))[^>]*>([\s\S]*?)<\/script>/i;

const compatByWebContents = new WeakMap();

// ---- Cache invalidation ----

// Older versions of the browser stored the original, untransformed responses
// in the HTTP cache under URLs with long cache lifetimes (hashed Next.js
// chunks, for example). A one-time cache clear after an update makes sure
// those responses are fetched through the compatibility layer again.
async function prepareWebCompatCache(guestSession) {
  if (!guestSession) return;
  const markerPath = path.join(app.getPath('userData'), 'web-compat-cache-version');
  try {
    const current = (await fs.promises.readFile(markerPath, 'utf8')).trim();
    if (current === CACHE_VERSION) return;
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      console.warn('Failed to read web compatibility cache marker:', error);
    }
  }
  try {
    await guestSession.clearCache();
    await fs.promises.mkdir(path.dirname(markerPath), { recursive: true });
    await fs.promises.writeFile(markerPath, CACHE_VERSION);
  } catch (error) {
    console.warn('Failed to reset cache for the web compatibility layer:', error);
  }
}

// ---- CSS cascade layers ----

// Removes @layer wrappers while keeping everything inside them. The scan
// respects comments and strings and keeps the relative order of the rules,
// which preserves the intended cascade for the stylesheets used in practice.
function unwrapCssLayers(css) {
  let output = '';
  let index = 0;
  const length = css.length;
  while (index < length) {
    const character = css[index];
    if (character === '\\') {
      output += css.slice(index, Math.min(index + 2, length));
      index += 2;
      continue;
    }
    if (character === '/' && css[index + 1] === '*') {
      const end = css.indexOf('*/', index + 2);
      const next = end === -1 ? length : end + 2;
      output += css.slice(index, next);
      index = next;
      continue;
    }
    if (character === '"' || character === "'") {
      let next = index + 1;
      while (next < length) {
        if (css[next] === '\\') {
          next += 2;
          continue;
        }
        if (css[next] === character) {
          next++;
          break;
        }
        next++;
      }
      output += css.slice(index, next);
      index = next;
      continue;
    }
    if (character === '@' &&
      css.slice(index, index + 6).toLowerCase() === '@layer' &&
      !/[a-z0-9_-]/i.test(css[index + 6] || '')) {
      let next = index + 6;
      let parentheses = 0;
      let quote = null;
      while (next < length) {
        const current = css[next];
        if (quote) {
          if (current === '\\') {
            next += 2;
            continue;
          }
          if (current === quote) quote = null;
          next++;
          continue;
        }
        if (current === '"' || current === "'") {
          quote = current;
          next++;
          continue;
        }
        if (current === '(') parentheses++;
        else if (current === ')') parentheses--;
        else if (parentheses === 0 && (current === '{' || current === ';')) break;
        next++;
      }
      if (next >= length) {
        index = length;
        break;
      }
      if (css[next] === ';') {
        index = next + 1;
        continue;
      }
      // Copy the contents of the block without its @layer wrapper.
      let depth = 1;
      let cursor = next + 1;
      let blockQuote = null;
      while (cursor < length && depth > 0) {
        const current = css[cursor];
        if (blockQuote) {
          if (current === '\\') {
            cursor += 2;
            continue;
          }
          if (current === blockQuote) blockQuote = null;
          cursor++;
          continue;
        }
        if (current === '/' && css[cursor + 1] === '*') {
          const end = css.indexOf('*/', cursor + 2);
          cursor = end === -1 ? length : end + 2;
          continue;
        }
        if (current === '"' || current === "'") {
          blockQuote = current;
          cursor++;
          continue;
        }
        if (current === '\\') {
          cursor += 2;
          continue;
        }
        if (current === '{') depth++;
        else if (current === '}') depth--;
        cursor++;
      }
      const inner = css.slice(next + 1, depth === 0 ? cursor - 1 : cursor);
      output += unwrapCssLayers(inner);
      index = cursor;
      continue;
    }
    if (character === '{') {
      let depth = 1;
      let cursor = index + 1;
      let blockQuote = null;
      while (cursor < length && depth > 0) {
        const current = css[cursor];
        if (blockQuote) {
          if (current === '\\') {
            cursor += 2;
            continue;
          }
          if (current === blockQuote) blockQuote = null;
          cursor++;
          continue;
        }
        if (current === '/' && css[cursor + 1] === '*') {
          const end = css.indexOf('*/', cursor + 2);
          cursor = end === -1 ? length : end + 2;
          continue;
        }
        if (current === '"' || current === "'") {
          blockQuote = current;
          cursor++;
          continue;
        }
        if (current === '\\') {
          cursor += 2;
          continue;
        }
        if (current === '{') depth++;
        else if (current === '}') depth--;
        cursor++;
      }
      const inner = css.slice(index + 1, depth === 0 ? cursor - 1 : cursor);
      output += '{' + unwrapCssLayers(inner) + (depth === 0 ? '}' : '');
      index = cursor;
      continue;
    }
    output += character;
    index++;
  }
  return output;
}

// Chromium 87 has no :where() or :is() either. Tailwind CSS 4 writes its dark
// variant as S:where(.dark, .dark *) or S:is(.dark *), which drops every dark
// utility. Expanding the simple class-selector forms restores them without
// changing their specificity.
function expandDarkVariantSelectors(css) {
  let next = css.replace(
    /(^|[},;{])(\s*)(\.dark\\:[^\s,{}]+?):where\(\.dark,\s*\.dark \*\)(?=\s*[,{])/g,
    (match, boundary, space, selector) => boundary + space + '.dark ' + selector + ',' + selector + '.dark'
  );
  // The part after :is() stays on the selector:
  // .dark\:hover\:border:is(.dark *):hover becomes .dark .dark\:hover\:border:hover.
  next = next.replace(
    /(^|[},;{])(\s*)([^{},]*?):is\(\s*\.dark\s+\*\s*\)/g,
    (match, boundary, space, selector) => boundary + space + '.dark ' + selector
  );
  return next;
}

// Unwrap the simple :where() wrapper Tailwind CSS 4 puts around space-y and
// divide utilities. Other :where() selectors keep their zero-specificity
// behavior because they are not supported by Chromium 87 at all.
function unwrapUtilityWhereSelectors(css) {
  return css.replace(/:where\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (match, inner) => {
    if (/^\.(?:dark\\:)?(?:space-y|divide)-/.test(inner)) {
      return inner;
    }
    return match;
  });
}

// Tailwind CSS 4 uses the individual translate property (Chromium 104+).
// Map its utility form to the older transform property. Scale and rotate are
// left alone because a separate transform fallback would override another
// utility's transform when both are applied to the same element.
function addTransformFallbacks(css) {
  return css.replace(
    /translate\s*:\s*var\(--tw-translate-x\)\s*var\(--tw-translate-y\)/g,
    'transform:translate(var(--tw-translate-x,0),var(--tw-translate-y,0))'
  );
}

// ---- Modern color functions ----

function clampUnit(value) {
  return value < 0 ? 0 : value > 1 ? 1 : value;
}

function linearToSrgb(value) {
  const clamped = clampUnit(value);
  return clamped <= 0.0031308
    ? 12.92 * clamped
    : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
}

function parseAlphaComponent(text) {
  const trimmed = String(text).trim();
  if (!trimmed) return NaN;
  if (trimmed.endsWith('%')) return clampUnit(parseFloat(trimmed) / 100);
  return clampUnit(parseFloat(trimmed));
}

function parseOklchLightness(text) {
  const trimmed = String(text).trim();
  if (trimmed === 'none') return 0;
  if (trimmed.endsWith('%')) return parseFloat(trimmed) / 100;
  return parseFloat(trimmed);
}

function parseOklchChroma(text) {
  const trimmed = String(text).trim();
  if (trimmed === 'none') return 0;
  if (trimmed.endsWith('%')) return parseFloat(trimmed) / 100 * 0.4;
  return parseFloat(trimmed);
}

function parseOklchHue(text) {
  const trimmed = String(text).trim();
  if (trimmed === 'none') return 0;
  const match = /^(-?[\d.]+(?:e[-+]?\d+)?)(deg|rad|grad|turn)?$/i.exec(trimmed);
  if (!match) return NaN;
  const value = parseFloat(match[1]);
  switch ((match[2] || 'deg').toLowerCase()) {
    case 'rad': return value * 180 / Math.PI;
    case 'grad': return value * 0.9;
    case 'turn': return value * 360;
    default: return value;
  }
}

function formatRgbColor(red, green, blue, alpha) {
  const channels = [red, green, blue].map(value => Math.round(clampUnit(value) * 255));
  if (alpha < 1) {
    return 'rgba(' + channels[0] + ', ' + channels[1] + ', ' + channels[2] + ', ' +
      (Math.round(alpha * 1000) / 1000) + ')';
  }
  return '#' + channels.map(value => (value + 0x100).toString(16).slice(1)).join('');
}

function convertOklchColors(css) {
  return css.replace(/oklch\(\s*([^)]*)\)/gi, (match, inner) => {
    const slash = inner.split('/');
    const parts = slash[0].trim().split(/\s+/);
    if (parts.length < 3) return match;
    const lightness = parseOklchLightness(parts[0]);
    const chroma = parseOklchChroma(parts[1]);
    const hue = parseOklchHue(parts[2]);
    const alpha = slash.length > 1 ? parseAlphaComponent(slash[1]) : 1;
    if (!Number.isFinite(lightness) || !Number.isFinite(chroma) ||
      !Number.isFinite(hue) || !Number.isFinite(alpha)) {
      return match;
    }
    const lchL = clampUnit(lightness);
    const radians = hue * Math.PI / 180;
    const a = chroma * Math.cos(radians);
    const b = chroma * Math.sin(radians);
    const l_ = lchL + 0.3963377774 * a + 0.2158037573 * b;
    const m_ = lchL - 0.1055613458 * a - 0.0638541728 * b;
    const s_ = lchL - 0.0894841775 * a - 1.2914855480 * b;
    const l = l_ * l_ * l_;
    const m = m_ * m_ * m_;
    const s = s_ * s_ * s_;
    const red = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
    const green = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
    const blue = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
    return formatRgbColor(linearToSrgb(red), linearToSrgb(green), linearToSrgb(blue), alpha);
  });
}

function parseHexColor(hex) {
  let value = hex.slice(1);
  if (value.length === 3) {
    value = value.split('').map(character => character + character).join('');
  }
  if (value.length !== 6) return null;
  return [
    parseInt(value.slice(0, 2), 16),
    parseInt(value.slice(2, 4), 16),
    parseInt(value.slice(4, 6), 16)
  ];
}

// Adds a comma-separated RGB companion for every opaque hex color custom
// property, so color-mix() opacity utilities can keep their alpha channel in
// older engines with rgba(var(--name-rgb), alpha).
function addColorVariableRgbValues(css) {
  return css.replace(
    /(^|[;{])(\s*)(--[A-Za-z0-9_-]+)(\s*:\s*)(#[0-9a-fA-F]{3}|#[0-9a-fA-F]{6})(?=\s*[;}])/g,
    (match, boundary, space, name, colon, hex) => {
      if (/-rgb$/i.test(name)) return match;
      const rgb = parseHexColor(hex);
      if (!rgb) return match;
      return boundary + space + name + colon + hex + ';' + name + '-rgb:' +
        rgb[0] + ', ' + rgb[1] + ', ' + rgb[2];
    }
  );
}

function addColorMixFallbacks(css) {
  let next = css.replace(
    /color-mix\(\s*in\s+(?:oklab|lab|srgb)\s*,\s*var\(\s*(--[A-Za-z0-9_-]+)\s*\)\s*([\d.]+)\s*%\s*,\s*transparent\s*\)/gi,
    (match, name, percent) => {
      const alpha = parseFloat(percent) / 100;
      if (!Number.isFinite(alpha)) return match;
      return 'rgba(var(' + name + '-rgb), ' + (Math.round(clampUnit(alpha) * 1000) / 1000) + ')';
    }
  );
  // Tailwind guards color-mix() declarations behind this @supports condition.
  // Let the rewritten declarations apply in Chromium 87; declarations that
  // could not be converted simply drop and leave the earlier fallback in place.
  next = next.replace(
    /@supports\s*\(\s*color\s*:\s*color-mix\(\s*in\s+(?:lab|oklab|srgb)[^)]*\)\s*\)/gi,
    '@supports (color: red)'
  );
  return next;
}

// New viewport units fall back to their static equivalents.
function normalizeViewportUnits(css) {
  return css
    .replace(/(\d*\.?\d+)(?:d|s|l)vh\b/gi, '$1vh')
    .replace(/(\d*\.?\d+)(?:d|s|l)vw\b/gi, '$1vw');
}

function transformStylesheet(css) {
  let next = css;
  if (/@layer/i.test(next)) {
    next = unwrapCssLayers(next);
  }
  if (next.indexOf(':where(.dark') !== -1 || next.indexOf(':is(.dark') !== -1) {
    next = expandDarkVariantSelectors(next);
  }
  if (next.indexOf(':where(.space-y-') !== -1 || next.indexOf(':where(.dark\\:divide-') !== -1 ||
    next.indexOf(':where(.divide-') !== -1) {
    next = unwrapUtilityWhereSelectors(next);
  }
  if (/oklch\(/i.test(next)) {
    next = convertOklchColors(next);
  }
  if (next.indexOf('--') !== -1) {
    next = addColorVariableRgbValues(next);
  }
  if (next.indexOf('color-mix(') !== -1) {
    next = addColorMixFallbacks(next);
  }
  if (/[dsl]vh|[dsl]vw/i.test(next)) {
    next = normalizeViewportUnits(next);
  }
  next = addTransformFallbacks(next);
  return next;
}

// ---- Import maps ----

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseImportMap(html, documentUrl) {
  const match = IMPORT_MAP_PATTERN.exec(html);
  if (!match) return null;
  let parsed;
  try {
    parsed = JSON.parse(match[1]);
  } catch (error) {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' ||
    !parsed.imports || typeof parsed.imports !== 'object') {
    return null;
  }
  const exact = [];
  const prefix = [];
  for (const key of Object.keys(parsed.imports)) {
    const target = parsed.imports[key];
    if (typeof target !== 'string') continue;
    let resolved;
    try {
      resolved = new URL(target, documentUrl).href;
    } catch (error) {
      continue;
    }
    if (key.endsWith('/')) {
      if (!resolved.endsWith('/')) resolved += '/';
      prefix.push({ key: key, target: resolved });
    } else {
      exact.push({ key: key, target: resolved });
    }
  }
  exact.sort((a, b) => b.key.length - a.key.length);
  prefix.sort((a, b) => b.key.length - a.key.length);
  if (exact.length === 0 && prefix.length === 0) return null;
  return { exact: exact, prefix: prefix };
}

function rewriteImportSpecifiers(source, mapping) {
  let result = source;
  const importPrefix = "((?:\\bfrom|\\bimport)\\s*\\(?\\s*)([\"'])";
  for (const entry of mapping.exact) {
    const pattern = new RegExp(importPrefix + escapeRegExp(entry.key) + '\\2', 'g');
    result = result.replace(pattern, (match, before, quote) => before + quote + entry.target + quote);
  }
  for (const entry of mapping.prefix) {
    const pattern = new RegExp(importPrefix + escapeRegExp(entry.key) + "([^\"']*)\\2", 'g');
    result = result.replace(pattern, (match, before, quote, rest) => {
      try {
        return before + quote + new URL(rest, entry.target).href + quote;
      } catch (error) {
        return match;
      }
    });
  }
  return result;
}

// ---- DevTools protocol plumbing ----

function getResponseHeader(headers, name) {
  if (!Array.isArray(headers)) return '';
  const lowerName = name.toLowerCase();
  for (const header of headers) {
    if (header && typeof header.name === 'string' && header.name.toLowerCase() === lowerName) {
      return String(header.value || '');
    }
  }
  return '';
}

function stripBodyHeaders(headers) {
  if (!Array.isArray(headers)) return [];
  return headers.filter(header => header && !/^(content-encoding|content-length|transfer-encoding)$/i.test(header.name || ''));
}

function decodeResponseBody(result) {
  const body = result && result.body ? result.body : '';
  return Buffer.from(body, result && result.base64Encoded ? 'base64' : 'utf8').toString('utf8');
}

function originalBody(result) {
  if (result && result.base64Encoded) return result.body || '';
  const body = result && result.body ? result.body : '';
  return Buffer.from(body, 'utf8').toString('base64');
}

function encodeBody(text) {
  return Buffer.from(text, 'utf8').toString('base64');
}

function isBenignDebuggerError(error) {
  const message = error && error.message ? error.message : String(error);
  return /detached|target closed|Session closed|No resource with given identifier|Invalid InterceptionId/i.test(message);
}

async function continueRequest(state, requestId) {
  try {
    await state.webContents.debugger.sendCommand('Fetch.continueRequest', { requestId: requestId });
  } catch (error) {
    if (state.attached && !state.webContents.isDestroyed() && !isBenignDebuggerError(error)) {
      console.warn('Failed to continue a request in the web compatibility layer:',
        error && error.message ? error.message : error);
    }
  }
}

async function fulfillRequest(state, params, bodyBase64) {
  await state.webContents.debugger.sendCommand('Fetch.fulfillRequest', {
    requestId: params.requestId,
    responseCode: params.responseStatusCode,
    responseHeaders: stripBodyHeaders(params.responseHeaders),
    body: bodyBase64
  });
}

function buildFetchPatterns(state) {
  const patterns = [DOCUMENT_PATTERN, STYLESHEET_PATTERN];
  for (const origin of state.scriptOrigins) {
    patterns.push({
      urlPattern: origin + '/*',
      resourceType: 'Script',
      requestStage: 'Response'
    });
  }
  return patterns;
}

function updateFetchPatterns(state) {
  const operation = state.patternQueue.then(() => {
    if (!state.attached || state.webContents.isDestroyed()) return undefined;
    return state.webContents.debugger.sendCommand('Fetch.enable', {
      patterns: buildFetchPatterns(state)
    });
  }).catch(error => {
    if (state.attached && !state.webContents.isDestroyed() && !isBenignDebuggerError(error)) {
      console.warn('Failed to update web compatibility interception:',
        error && error.message ? error.message : error);
    }
  });
  state.patternQueue = operation;
  return operation;
}

function ensureAttached(state) {
  const contents = state.webContents;
  if (contents.isDestroyed() || state.attached) return Promise.resolve();
  if (contents.debugger.isAttached()) return Promise.resolve();
  if (typeof contents.isDevToolsOpened === 'function' && contents.isDevToolsOpened()) {
    return Promise.resolve();
  }
  try {
    contents.debugger.attach(CDP_PROTOCOL_VERSION);
  } catch (error) {
    return Promise.resolve();
  }
  state.attached = true;
  return updateFetchPatterns(state);
}

function transformHtmlInlineStyles(html) {
  if (html.indexOf('<style') === -1) return html;
  return html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (match, open, css, close) => {
    const next = transformStylesheet(css);
    return next === css ? match : open + next + close;
  });
}

async function handleFetchRequest(state, params) {
  const contents = state.webContents;
  const resourceType = params.resourceType;
  const status = params.responseStatusCode;
  const url = params.request && params.request.url ? params.request.url : '';
  try {
    // Redirects, empty responses, partial content and cached responses keep
    // their original handling. The browser serves cached transformed bodies
    // from its cache without pausing here again.
    if (!state.attached || contents.isDestroyed() ||
      !/^(?:https?|file):/i.test(url) ||
      (status !== 200 && status !== 203)) {
      await continueRequest(state, params.requestId);
      return;
    }

    if (resourceType === 'Document') {
      const contentType = getResponseHeader(params.responseHeaders, 'content-type').toLowerCase();
      if (contentType &&
        contentType.indexOf('text/html') === -1 &&
        contentType.indexOf('application/xhtml+xml') === -1) {
        await continueRequest(state, params.requestId);
        return;
      }
      const result = await contents.debugger.sendCommand('Fetch.getResponseBody', { requestId: params.requestId });
      const html = decodeResponseBody(result);
      if (/^https?:/i.test(url)) {
        let origin = '';
        try {
          origin = new URL(url).origin;
        } catch (error) {
          origin = '';
        }
        if (origin) {
          const mapping = parseImportMap(html, url);
          if (mapping) {
            state.importMaps.set(origin, mapping);
            if (!state.scriptOrigins.has(origin)) {
              state.scriptOrigins.add(origin);
              await updateFetchPatterns(state);
            }
          } else {
            state.importMaps.delete(origin);
          }
        }
      }
      const nextHtml = transformHtmlInlineStyles(html);
      await fulfillRequest(state, params, nextHtml === html ? originalBody(result) : encodeBody(nextHtml));
      return;
    }

    if (resourceType === 'Stylesheet') {
      const result = await contents.debugger.sendCommand('Fetch.getResponseBody', { requestId: params.requestId });
      const css = decodeResponseBody(result);
      const next = transformStylesheet(css);
      await fulfillRequest(state, params, next === css ? originalBody(result) : encodeBody(next));
      return;
    }

    if (resourceType === 'Script') {
      let origin = '';
      try {
        origin = new URL(url).origin;
      } catch (error) {
        origin = '';
      }
      const mapping = origin ? state.importMaps.get(origin) : null;
      if (!mapping) {
        await continueRequest(state, params.requestId);
        return;
      }
      const result = await contents.debugger.sendCommand('Fetch.getResponseBody', { requestId: params.requestId });
      const source = decodeResponseBody(result);
      const next = rewriteImportSpecifiers(source, mapping);
      await fulfillRequest(state, params, next === source ? originalBody(result) : encodeBody(next));
      return;
    }

    await continueRequest(state, params.requestId);
  } catch (error) {
    if (!isBenignDebuggerError(error)) {
      console.warn('Failed to handle a request in the web compatibility layer:',
        error && error.message ? error.message : error);
    }
    await continueRequest(state, params.requestId);
  }
}

// Attaches the compatibility layer to one guest page's webContents.
function attachWebCompat(contents) {
  if (!contents || !contents.debugger || contents.isDestroyed()) return;
  if (compatByWebContents.has(contents)) return;
  const state = {
    webContents: contents,
    attached: false,
    importMaps: new Map(),
    scriptOrigins: new Set(),
    patternQueue: Promise.resolve()
  };
  compatByWebContents.set(contents, state);

  contents.debugger.on('message', (event, method, params) => {
    if (method !== 'Fetch.requestPaused') return;
    handleFetchRequest(state, params).catch(error => {
      if (!isBenignDebuggerError(error)) {
        console.warn('Failed to handle a paused request in the web compatibility layer:',
          error && error.message ? error.message : error);
      }
    });
  });
  contents.debugger.on('detach', () => {
    state.attached = false;
  });
  // DevTools detaches the debugger while it is open; attach again afterwards.
  contents.on('devtools-closed', () => {
    ensureAttached(state);
  });
  contents.once('destroyed', () => {
    state.attached = false;
    state.importMaps.clear();
    state.scriptOrigins.clear();
    compatByWebContents.delete(contents);
  });

  ensureAttached(state);
}

module.exports = {
  attachWebCompat,
  prepareWebCompatCache
};
