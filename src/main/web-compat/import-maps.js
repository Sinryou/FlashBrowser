// Import maps. Chromium 87 does not support them, so the <script
// type="importmap"> of a document is read here and the bare specifiers of the
// module scripts it covers are rewritten to their mapped URLs.

// An import map is a script element in the document. It normally has a
// quoted type attribute, but unquoted values are valid HTML as well.
const IMPORT_MAP_PATTERN = /<script\b[^>]*\btype\s*=\s*(?:"importmap"|'importmap'|importmap(?=[\s/>]))[^>]*>([\s\S]*?)<\/script>/i;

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
  const origins = new Set();
  try {
    origins.add(new URL(documentUrl).origin);
  } catch (error) {
    // The caller only parses maps for HTTP(S) documents; leave origins empty otherwise.
  }
  for (const key of Object.keys(parsed.imports)) {
    const target = parsed.imports[key];
    if (typeof target !== 'string') continue;
    let resolved;
    try {
      resolved = new URL(target, documentUrl).href;
    } catch (error) {
      continue;
    }
    try {
      const targetOrigin = new URL(resolved).origin;
      if (targetOrigin && targetOrigin !== 'null') origins.add(targetOrigin);
    } catch (error) {
      // Keep the mapping even if its origin could not be parsed.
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
  return { exact: exact, prefix: prefix, origins: origins };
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

module.exports = {
  parseImportMap,
  rewriteImportSpecifiers
};
