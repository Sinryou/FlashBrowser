// The DevTools protocol plumbing. The responses of a guest page are paused
// through the Fetch domain of its own webContents, rewritten, and let through;
// documents and stylesheets are always intercepted, scripts only for origins
// whose page declared an import map.

const { TextDecoder } = require('util');
const { isHttpUrl, isFileUrl } = require('../../shared/url-utils.js');
const { transformStylesheet, transformHtmlInlineStyles } = require('./stylesheet.js');
const { parseImportMap, rewriteImportSpecifiers } = require('./import-maps.js');
const { transformStaticBlocks } = require('./static-blocks.js');

const CDP_PROTOCOL_VERSION = '1.3';
// ignoreBOM keeps a leading byte order mark in the decoded text, matching
// Buffer#toString; fatal rejects malformed UTF-8 instead of replacing it.
const utf8Validator = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

const DOCUMENT_PATTERN = { urlPattern: '*', resourceType: 'Document', requestStage: 'Response' };
const STYLESHEET_PATTERN = { urlPattern: '*', resourceType: 'Stylesheet', requestStage: 'Response' };

const compatByWebContents = new WeakMap();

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

function getResponseCharset(headers) {
  const contentType = getResponseHeader(headers, 'content-type');
  const match = /;\s*charset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^;\s]*))/i.exec(contentType);
  if (!match) return '';
  return (match[1] || match[2] || match[3] || '').trim().toLowerCase();
}

function isUtf8Charset(charset) {
  return !charset || /^(?:utf-?8|us-ascii|ascii)$/i.test(charset);
}

function htmlDeclaresNonUtf8Charset(html) {
  const head = html.slice(0, 4096);
  const metaTags = head.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of metaTags) {
    const direct = /\bcharset\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'/>]+))/i.exec(tag);
    if (direct) {
      const charset = (direct[1] || direct[2] || direct[3] || '').trim();
      if (charset) return !isUtf8Charset(charset);
    }
    if (/http-equiv\s*=\s*(?:"content-type"|'content-type'|content-type(?=[\s/>]))/i.test(tag)) {
      const content = /\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'/>]+))/i.exec(tag);
      if (content) {
        const value = content[1] || content[2] || content[3] || '';
        const charset = /charset\s*=\s*([^;\s"']+)/i.exec(value);
        if (charset) return !isUtf8Charset(charset[1]);
      }
    }
  }
  return false;
}

function cssDeclaresNonUtf8Charset(css) {
  const start = css.slice(0, 256).replace(/^\uFEFF/, '');
  const match = /^\s*@charset\s+(?:"([^"]*)"|'([^']*)')\s*;/i.exec(start);
  if (!match) return false;
  return !isUtf8Charset((match[1] || match[2] || '').trim());
}

function decodeResponseBody(result) {
  const body = result && result.body ? result.body : '';
  if (!result || !result.base64Encoded) return body;
  const buffer = Buffer.from(body, 'base64');
  try {
    return utf8Validator.decode(buffer);
  } catch (error) {
    return null;
  }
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
      (!isHttpUrl(url) && !isFileUrl(url)) ||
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
      const headerCharset = getResponseCharset(params.responseHeaders);
      if (!isUtf8Charset(headerCharset)) {
        await continueRequest(state, params.requestId);
        return;
      }
      const result = await contents.debugger.sendCommand('Fetch.getResponseBody', { requestId: params.requestId });
      const html = decodeResponseBody(result);
      if (html === null || (!headerCharset && htmlDeclaresNonUtf8Charset(html))) {
        await continueRequest(state, params.requestId);
        return;
      }
      if (isHttpUrl(url)) {
        let origin = '';
        try {
          origin = new URL(url).origin;
        } catch (error) {
          origin = '';
        }
        const frameId = typeof params.frameId === 'string' ? params.frameId : '';
        if (origin) {
          const mapping = parseImportMap(html, url);
          if (mapping) {
            const scriptOrigins = new Set(mapping.origins);
            scriptOrigins.add(origin);
            state.importMaps.set(frameId, {
              mapping: mapping,
              scriptOrigins: scriptOrigins
            });
            let changed = false;
            for (const scriptOrigin of scriptOrigins) {
              if (!scriptOrigin || scriptOrigin === 'null' ||
                state.scriptOrigins.has(scriptOrigin)) {
                continue;
              }
              state.scriptOrigins.add(scriptOrigin);
              changed = true;
            }
            if (changed) await updateFetchPatterns(state);
          } else {
            state.importMaps.delete(frameId);
          }
        }
      }
      const nextHtml = transformHtmlInlineStyles(html);
      if (nextHtml === html) {
        await continueRequest(state, params.requestId);
      } else {
        await fulfillRequest(state, params, encodeBody(nextHtml));
      }
      return;
    }

    if (resourceType === 'Stylesheet') {
      const headerCharset = getResponseCharset(params.responseHeaders);
      if (!isUtf8Charset(headerCharset)) {
        await continueRequest(state, params.requestId);
        return;
      }
      const result = await contents.debugger.sendCommand('Fetch.getResponseBody', { requestId: params.requestId });
      const css = decodeResponseBody(result);
      if (css === null || (!headerCharset && cssDeclaresNonUtf8Charset(css))) {
        await continueRequest(state, params.requestId);
        return;
      }
      const next = transformStylesheet(css);
      if (next === css) {
        await continueRequest(state, params.requestId);
      } else {
        await fulfillRequest(state, params, encodeBody(next));
      }
      return;
    }

    if (resourceType === 'Script') {
      let origin = '';
      try {
        origin = new URL(url).origin;
      } catch (error) {
        origin = '';
      }
      const frameId = typeof params.frameId === 'string' ? params.frameId : '';
      const frameMap = origin ? state.importMaps.get(frameId) : null;
      if (!frameMap || !frameMap.scriptOrigins.has(origin)) {
        await continueRequest(state, params.requestId);
        return;
      }
      if (!isUtf8Charset(getResponseCharset(params.responseHeaders))) {
        await continueRequest(state, params.requestId);
        return;
      }
      const result = await contents.debugger.sendCommand('Fetch.getResponseBody', { requestId: params.requestId });
      const source = decodeResponseBody(result);
      if (source === null) {
        await continueRequest(state, params.requestId);
        return;
      }
      const rewritten = rewriteImportSpecifiers(source, frameMap.mapping);
      const next = transformStaticBlocks(rewritten);
      if (next === source) {
        await continueRequest(state, params.requestId);
      } else {
        await fulfillRequest(state, params, encodeBody(next));
      }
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
  attachWebCompat
};
