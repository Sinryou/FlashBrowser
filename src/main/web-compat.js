// Compatibility handling for modern web pages in Chromium 87.
//
// Electron 11 cannot be upgraded without losing Flash support, so two common
// modern web features are translated for the guest pages:
//
// - CSS cascade layers (`@layer`) are unwrapped, because Chromium 87 drops
//   every rule inside an unknown at-rule.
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
const CACHE_VERSION = '1';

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

// Chromium 87 has no :where() either. Tailwind CSS 4 writes its dark variant
// as S:where(.dark, .dark *), which drops every dark utility. Expanding the
// simple class-selector form into two equivalent selectors restores them.
function expandDarkVariantSelectors(css) {
  return css.replace(
    /(^|[},;{])(\s*)(\.dark\\:[^\s,{}]+?):where\(\.dark,\s*\.dark \*\)(?=\s*[,{])/g,
    (match, boundary, space, selector) => boundary + space + '.dark ' + selector + ',' + selector + '.dark'
  );
}

// Tailwind CSS 4 uses the individual translate property (Chromium 104+).
// Map its utility form to the older transform property.
function addTranslateFallback(css) {
  return css.replace(
    /translate\s*:\s*var\(--tw-translate-x\)\s*var\(--tw-translate-y\)/g,
    'transform:translate(var(--tw-translate-x,0),var(--tw-translate-y,0))'
  );
}

function transformStylesheet(css) {
  let next = css;
  if (/@layer/i.test(next)) {
    next = unwrapCssLayers(next);
  }
  if (next.indexOf(':where(.dark') !== -1) {
    next = expandDarkVariantSelectors(next);
  }
  if (next.indexOf('--tw-translate-x') !== -1) {
    next = addTranslateFallback(next);
  }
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
      await fulfillRequest(state, params, originalBody(result));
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
