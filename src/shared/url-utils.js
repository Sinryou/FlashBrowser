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
  // Local paths: a drive ("C:\games\a.swf", "d:/games", "e:") or a network share
  // ("\\nas\share\a.swf") of Windows, and on the other systems a path from the
  // root ("/opt/games/a.swf") or from the home folder ("~/games/a.swf").
  const WINDOWS_DRIVE_PATH = /^[a-z]:(?:[\\/]|$)/i;
  const NETWORK_PATH = /^\\\\[^\\\s]+\\/;
  const HOME_PATH = /^~(?:\/|$)/;
  // Whether this is Windows, where "/" is not the root of the file system. The
  // start page runs without Node.js and only knows the platform of the browser.
  const isWindows = typeof process !== 'undefined' && process.platform
    ? process.platform === 'win32'
    : /^Win/.test(navigator.platform);

  // Whether the value carries the prefix of an http(s) URL. The address itself
  // is not checked here; normalizeAllowedAddress() does that.
  function isHttpUrl(value) {
    return typeof value === 'string' && /^https?:\/\//i.test(value);
  }

  function isFileUrl(value) {
    return typeof value === 'string' && /^file:\/\//i.test(value);
  }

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

  // Whether a navigation from currentUrl to targetUrl goes from a web page
  // into a local file, which guest pages are not allowed to do (see the
  // navigation guards in index.js of the main process).
  function isDisallowedCrossSchemeNavigation(currentUrl, targetUrl) {
    return isHttpUrl(currentUrl) && isFileUrl(targetUrl);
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

  // The path of a file URL, one segment at a time, so that no character of a
  // name (a space, %, #, ?) can change what the URL points to.
  function encodePath(segments) {
    return segments.filter(Boolean).map(encodeURIComponent).join('/');
  }

  // The file URL of a local path (see above), or null for anything else. A
  // path from the home folder needs homeDir, the folder that "~" stands for.
  function toFileUrl(text, homeDir) {
    let origin = 'file:///';
    let segments;
    let isFolder = /[\\/]$/.test(text);
    if (WINDOWS_DRIVE_PATH.test(text)) {
      // The drive letter is in capitals, as Windows writes it, so that the
      // same file always has the same address.
      origin = `file:///${text.slice(0, 2).toUpperCase()}/`;
      segments = text.slice(2).split(/[\\/]+/);
      isFolder = isFolder || text.length === 2;
    } else if (NETWORK_PATH.test(text)) {
      const parts = text.split(/\\+/);
      origin = `file://${parts[1]}/`;
      segments = parts.slice(2);
      // A share on its own is a folder.
      isFolder = isFolder || parts.length < 4;
    } else if (!isWindows && HOME_PATH.test(text)) {
      if (typeof homeDir !== 'string' || homeDir[0] !== '/') return null;
      segments = homeDir.split('/').concat(text.slice(2).split('/'));
      isFolder = isFolder || text === '~';
    } else if (!isWindows && (text === '/' || (text[0] === '/' && text[1] !== '/'))) {
      segments = text.split('/');
    } else {
      return null;
    }
    // The URL of a folder ends with a separator as well: the links of its
    // listing are relative to it.
    const location = encodePath(segments);
    return origin + location + (location && isFolder ? '/' : '');
  }

  // Resolves user input into a safe serialized http(s)/file URL, or null when it
  // must not be opened. Bare host names (including host:port) get http:// because
  // many Flash sites have no https; everything else goes to the search engine.
  // A local path is no search term: it opens the file it names, so that what it
  // says about the user's computer stays there. homeDir is the folder that "~"
  // stands for, where the caller knows it.
  function resolveAddress(input, engineId, homeDir) {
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
      // The file browser of Windows copies a path in quotes.
      const pathText = /^".*"$/.test(text) ? text.slice(1, -1) : text;
      candidate = toFileUrl(pathText, homeDir);
      if (!candidate) {
        // A path from the home folder that cannot be resolved is still no search term.
        if (!isWindows && HOME_PATH.test(pathText)) return null;
        candidate = isLikelyUrl(text) ? `http://${text}` : getSearchUrl(text, engineId);
      }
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
    SEARCH_ENGINE_IDS,
    isHttpUrl,
    isFileUrl,
    normalizeAllowedAddress,
    isAllowedAddress,
    isDisallowedCrossSchemeNavigation,
    normalizeSearchEngine,
    getSearchUrl,
    resolveAddress
  };
});
