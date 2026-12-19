// Request handling of the browser session: the records that "Save SWF" is based
// on, and the fallback Content Security Policy.

const MAX_SWFS_PER_TAB = 50;
// Below this threshold a known-size SWF is likely a tiny tracker or shim rather
// than the main game when another SWF on the page arrived without content-length.
const MIN_LIKELY_MAIN_SWF_BYTES = 1024;
// The request hooks only need web and local file URLs. Other schemes (devtools,
// chrome-extension, blob, data) have no headers the app cares about.
const REQUEST_URL_FILTERS = ['*://*/*', 'file:///*'];
const swfByWebContents = new Map();
let swfOrderCounter = 0;

function isSwfUrl(url) {
  return typeof url === 'string' && /\.swf(?:[?#]|$)/i.test(url);
}

function getContentLength(details) {
  const headers = details.responseHeaders || {};
  const name = Object.keys(headers).find(key => key.toLowerCase() === 'content-length');
  if (!name) return -1;
  const value = Array.isArray(headers[name]) ? headers[name][0] : headers[name];
  const length = parseInt(value, 10);
  return Number.isFinite(length) ? length : -1;
}

// Remembers the SWFs loaded by a tab so "Save SWF" can pick the best one:
// direct main-frame SWFs win (latest redirect first); otherwise the largest
// known-size SWF wins, while protecting chunked/gzip SWFs without content-length
// from being replaced by tiny tracker/shim SWFs.
function recordSwf(details, headersReceived) {
  if (!details || typeof details.webContentsId !== 'number') return;
  if (!/^(https?:|file:)/i.test(details.url || '')) return;
  const id = details.webContentsId;
  const url = details.url;
  const isMainFrame = details.resourceType === 'mainFrame';
  const size = headersReceived ? getContentLength(details) : -1;
  let tabMap = swfByWebContents.get(id);
  if (!tabMap) {
    tabMap = new Map();
    swfByWebContents.set(id, tabMap);
  }
  const existing = tabMap.get(url);
  if (existing) {
    if (isMainFrame) {
      existing.isMainFrame = true;
      existing.order = ++swfOrderCounter;
    }
    if (headersReceived) {
      existing.headersReceived = true;
      if (size >= 0) {
        existing.size = size;
      }
    }
    return;
  }
  if (tabMap.size >= MAX_SWFS_PER_TAB) {
    // Evict the oldest non-main-frame entry with the smallest known size.
    let evictKey = null;
    let evictEntry = null;
    for (const [key, entry] of tabMap.entries()) {
      if (entry.isMainFrame) continue;
      if (!evictEntry ||
        (entry.size >= 0 && (evictEntry.size < 0 || entry.size < evictEntry.size)) ||
        (entry.size < 0 && evictEntry.size < 0 && entry.order < evictEntry.order)) {
        evictKey = key;
        evictEntry = entry;
      }
    }
    if (evictKey !== null) {
      tabMap.delete(evictKey);
    } else {
      return;
    }
  }
  tabMap.set(url, {
    url,
    isMainFrame,
    size,
    headersReceived: !!headersReceived,
    order: ++swfOrderCounter
  });
}

// The best SWF recorded for a tab, or null when it did not load any.
function getRecordedSwfUrl(webContentsId) {
  const tabMap = swfByWebContents.get(webContentsId);
  if (!tabMap || tabMap.size === 0) return null;
  let mainFrameWinner = null;
  let largestKnown = null;
  let chunkedCandidate = null;
  let firstEntry = null;
  for (const entry of tabMap.values()) {
    if (!firstEntry) firstEntry = entry;
    if (entry.isMainFrame && (!mainFrameWinner || entry.order > mainFrameWinner.order)) {
      mainFrameWinner = entry;
    }
    if (entry.size >= 0) {
      if (!largestKnown || entry.size > largestKnown.size) {
        largestKnown = entry;
      }
    } else if (entry.headersReceived) {
      if (!chunkedCandidate || entry.order > chunkedCandidate.order) {
        chunkedCandidate = entry;
      }
    }
  }
  if (mainFrameWinner) return mainFrameWinner.url;
  if (largestKnown && (largestKnown.size >= MIN_LIKELY_MAIN_SWF_BYTES || !chunkedCandidate)) {
    return largestKnown.url;
  }
  if (chunkedCandidate) return chunkedCandidate.url;
  return firstEntry ? firstEntry.url : null;
}

// A new document in the tab means the SWFs of the previous page are gone.
function forgetTab(webContentsId) {
  swfByWebContents.delete(webContentsId);
}

// Pages that send no Content Security Policy of their own get a fallback one. It
// keeps them to web sources (http, https, data, blob) but does not restrict
// scripts: legacy Flash portals need inline scripts and eval. Treat it as defense
// in depth only; Chromium itself already refuses, for example, local file loads
// from web pages, so in practice this policy blocks nothing on its own.
const FALLBACK_CSP = [
  "default-src 'self' data: blob: http: https:;",
  "script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: http: https:;",
  "style-src 'self' 'unsafe-inline' data: blob: http: https:;",
  "img-src 'self' data: blob: http: https:;",
  "media-src 'self' data: blob: http: https:;",
  "object-src 'self' data: blob: http: https:;",
  "connect-src 'self' data: blob: http: https: ws: wss:;",
  "frame-src 'self' data: blob: http: https:;"
].join(' ');

function handleResponseHeaders(details, callback) {
  const responseHeaders = details.responseHeaders || {};
  const headerNames = Object.keys(responseHeaders);
  let contentType = '';
  for (const name of headerNames) {
    if (name.toLowerCase() === 'content-type') {
      contentType = (responseHeaders[name] || []).join(';').toLowerCase();
      break;
    }
  }
  if (isSwfUrl(details.url) || contentType.includes('application/x-shockwave-flash') || contentType.includes('application/futuresplash')) {
    recordSwf(details, true);
  }
  const isDocument = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame';
  const hasCsp = headerNames.some(name => name.toLowerCase() === 'content-security-policy');
  if (isDocument && !hasCsp && !isSwfUrl(details.url) && /^https?:\/\//i.test(details.url || '')) {
    const nextHeaders = { ...responseHeaders };
    nextHeaders['Content-Security-Policy'] = [FALLBACK_CSP];
    callback({ responseHeaders: nextHeaders });
  } else {
    callback({ responseHeaders });
  }
}

// Electron keeps a single onHeadersReceived listener per session, and the ad blocker
// needs the event as well. The app's listener is always the registered one: the
// blocker handles the response headers first, then the app does. Enabling or
// disabling the blocker replaces that listener, so the ad blocker calls this again
// whenever it changes what filters the session. getBlocker returns the blocker that
// is currently filtering, or null.
function installResponseHeadersHandler(session, getBlocker) {
  session.webRequest.onHeadersReceived({ urls: REQUEST_URL_FILTERS }, (details, callback) => {
    const blocker = getBlocker();
    if (!blocker) {
      handleResponseHeaders(details, callback);
      return;
    }
    // The blocker returns the headers with its own policy directives added, or
    // nothing at all when it leaves them alone.
    blocker.onHeadersReceived(details, (result) => {
      handleResponseHeaders(result.responseHeaders ? { ...details, responseHeaders: result.responseHeaders } : details, callback);
    });
  });
}

// Request records for "Save SWF"; the sizes follow with the response headers.
// Local file requests are included so a local HTML page embedding local SWFs
// can still be saved.
function trackSwfRequests(session) {
  session.webRequest.onBeforeSendHeaders({ urls: REQUEST_URL_FILTERS }, (details, callback) => {
    if (isSwfUrl(details.url || '')) {
      recordSwf(details, false);
    }
    callback({ requestHeaders: details.requestHeaders });
  });
}

module.exports = {
  isSwfUrl,
  getRecordedSwfUrl,
  forgetTab,
  installResponseHeadersHandler,
  trackSwfRequests
};
