// Request handling of the browser session: the records that "Save SWF" is based
// on, and the fallback Content Security Policy.

const swfByWebContents = new Map();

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

function outranksSwf(candidate, current) {
  if (candidate.isMainFrame !== current.isMainFrame) {
    return candidate.isMainFrame;
  }
  if (candidate.isMainFrame) {
    // A redirect chain: the last request is the document that gets shown.
    return true;
  }
  // The size is only known once the response headers have arrived.
  if (candidate.size < 0) return current.size < 0;
  if (current.size < 0) return true;
  return candidate.size > current.size;
}

// Remembers the SWF that "Save SWF" downloads for a tab. When the tab shows an SWF
// directly, that document wins; otherwise the largest SWF the page loaded is kept,
// so that preloaders and ad banners do not replace the game. The request made by
// the download itself carries the same URL, so it only refreshes the size.
function recordSwf(details) {
  if (!details || typeof details.webContentsId !== 'number') return;
  if (!/^(https?:|file:)/i.test(details.url || '')) return;
  const id = details.webContentsId;
  const isMainFrame = details.resourceType === 'mainFrame';
  const size = getContentLength(details);
  const current = swfByWebContents.get(id);
  if (current && current.url === details.url) {
    if (size >= 0) {
      current.size = size;
    }
    return;
  }
  if (!current || outranksSwf({ url: details.url, isMainFrame, size }, current)) {
    swfByWebContents.set(id, { url: details.url, isMainFrame, size });
  }
}

// The SWF recorded for a tab, or null when it did not load any.
function getRecordedSwfUrl(webContentsId) {
  const recorded = swfByWebContents.get(webContentsId);
  return recorded ? recorded.url : null;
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
    recordSwf(details);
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
  session.webRequest.onHeadersReceived((details, callback) => {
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
function trackSwfRequests(session) {
  session.webRequest.onBeforeSendHeaders({ urls: ['*://*/*'] }, (details, callback) => {
    if (isSwfUrl(details.url || '')) {
      recordSwf(details);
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
