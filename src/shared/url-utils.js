// Shared URL validation, hostname detection, and search engine helpers used by
// the main process, the browser UI, and the start page. startpage.html runs in
// a <webview> guest without Node.js integration, so this file also works as a
// plain script and exposes its API as a global in that case.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.FlashBrowserUrlUtils = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const ADDRESS_PROTOCOL = /^(?:https?:\/\/|file:\/\/\/)/i;

  const SEARCH_ENGINES = {
    google: q => `https://www.google.com/search?q=${encodeURIComponent(q)}`,
    baidu: q => `https://www.baidu.com/s?wd=${encodeURIComponent(q)}`,
    bing: q => `https://www.bing.com/search?q=${encodeURIComponent(q)}`
  };
  const SEARCH_ENGINE_IDS = Object.keys(SEARCH_ENGINES);

  const COMMON_TLDS = new Set((
    'com net org edu gov mil int info biz name pro aero coop museum travel jobs mobi cat tel asia post xxx ' +
    'io ai co app dev tech online site xyz top club shop store games game cloud run life world space website live link fun icu vip work today news blog ' +
    'cn uk us ca au de fr jp kr ru in br it es nl se no fi dk ch at be cz pl pt gr tr ua by kz ir mx ar cl za sg hk tw mo id th vn ph my nz ie il sa ae eg ng ke pk bd lk np ' +
    'tv me cc ws su gg ly to im fm am'
  ).split(/\s+/));

  const FILE_EXTENSIONS = new Set((
    'js mjs cjs json html htm css txt md py ts tsx jsx java c cpp h sh swf php xml csv yml yaml toml log sql zip rar 7z png jpg jpeg gif svg pdf doc docx xls xlsx mp3 mp4 exe dmg iso apk'
  ).split(/\s+/));

  const EXPLICIT_SCHEME_WITH_SLASHES = /^[a-z][a-z0-9+.-]*:\/\//i;
  const ALLOWED_SCHEME_WITH_SLASHES = /^(?:https?|file):\/\//i;
  const DISALLOWED_INLINE_SCHEMES = /^(?:javascript|data|vbscript|about|blob|filesystem|chrome|devtools|mailto|tel):/i;

  // Validates and serializes a well-formed http(s) or file URL that can actually
  // be opened; a matching protocol prefix alone is not enough ("http://" or
  // "https://exa mple.com" must be rejected just like resolveAddress does).
  function normalizeAllowedAddress(value) {
    if (typeof value !== 'string') return null;
    const text = value.trim();
    if (!ADDRESS_PROTOCOL.test(text)) return null;
    try {
      const url = new URL(text);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        if (!url.hostname) return null;
      } else if (url.protocol !== 'file:') {
        return null;
      }
      return /["\s<>]/.test(url.href) ? null : url.href;
    } catch (error) {
      return null;
    }
  }

  function isAllowedAddress(value) {
    return normalizeAllowedAddress(value) !== null;
  }

  function normalizeSearchEngine(value) {
    return Object.prototype.hasOwnProperty.call(SEARCH_ENGINES, value) ? value : 'google';
  }

  function getSearchUrl(query, engineId) {
    const engine = normalizeSearchEngine(engineId);
    return SEARCH_ENGINES[engine](String(query));
  }

  function isLikelyUrl(text) {
    if (/\s/.test(text)) return false;
    const authority = text.split(/[/?#]/)[0];
    if (authority.includes('@')) return false;
    if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?(\/\S*)?$/i.test(text)) return true;
    if (/^\[[0-9a-f:.]+\](:\d+)?(\/\S*)?$/i.test(text)) return true;
    if (!text.includes('.')) return false;
    let url;
    try {
      url = new URL('http://' + text);
    } catch (error) {
      return false;
    }
    if (!url.hostname || !url.hostname.includes('.')) return false;
    const rawHost = authority.replace(/:\d+$/, '');
    if (/[^\u0020-\u007E]/.test(rawHost)) return true;
    const labels = url.hostname.toLowerCase().split('.');
    const tld = labels[labels.length - 1];
    if (!/^[a-z]{2,63}$/.test(tld) && !/^xn--[a-z0-9-]+$/i.test(tld)) return false;
    if (FILE_EXTENSIONS.has(tld)) return false;
    if (COMMON_TLDS.has(tld) || tld.startsWith('xn--')) return true;
    // Treat unknown 3+ letter suffixes as domains, while ambiguous two-letter
    // suffix pairs such as "node.js" should remain search terms.
    return tld.length >= 3;
  }

  // Resolves user input into a safe serialized http(s)/file URL, or null when it
  // must not be opened. Bare host names (including host:port) get http:// because
  // many Flash sites have no https; everything else goes to the search engine.
  function resolveAddress(input, engineId) {
    const text = typeof input === 'string' ? input.trim() : '';
    if (!text) return null;
    let candidate;
    if (EXPLICIT_SCHEME_WITH_SLASHES.test(text)) {
      if (!ALLOWED_SCHEME_WITH_SLASHES.test(text)) return null;
      candidate = text;
    } else if (/^file:/i.test(text)) {
      candidate = text;
    } else if (DISALLOWED_INLINE_SCHEMES.test(text)) {
      return null;
    } else {
      candidate = isLikelyUrl(text) ? `http://${text}` : getSearchUrl(text, engineId);
    }
    if (!/^(?:https?|file):/i.test(candidate)) return null;
    try {
      const url = new URL(candidate).href;
      // A double quote, whitespace, or angle bracket would break <webview src="...">.
      return /["\s<>]/.test(url) ? null : url;
    } catch (error) {
      return null;
    }
  }

  return {
    ADDRESS_PROTOCOL,
    SEARCH_ENGINE_IDS,
    normalizeAllowedAddress,
    isAllowedAddress,
    normalizeSearchEngine,
    getSearchUrl,
    isLikelyUrl,
    resolveAddress
  };
});
