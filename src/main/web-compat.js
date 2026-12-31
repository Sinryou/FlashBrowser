// Compatibility handling for modern web pages in Chromium 87.
//
// Electron 11 cannot be upgraded without losing Flash support, so two common
// modern web features are translated for the guest pages:
//
// - CSS cascade layers (`@layer`) are unwrapped, because Chromium 87 drops
//   every rule inside an unknown at-rule, and common modern CSS features
//   (oklch() colors, color-mix() opacity utilities, dark variants, logical
//   viewport units, media-query range syntax, :is()/:where()/:not() selector
//   forms, approximate @container queries and the translate utility property)
//   get old-browser fallbacks.
// - Import maps are read from the document and simple bare specifiers in
//   module scripts are resolved to their mapped URLs (including scripts on
//   cross-origin asset hosts), because Chromium 87 does not support import
//   maps.
// - Class static initialization blocks (`static {}`) are lowered to static
//   field initializers, because Chromium 87 predates static blocks.
//
// The rewriting is done at the network layer through the DevTools protocol,
// on the guest page's own webContents. Documents and stylesheets are always
// checked; scripts are only intercepted for origins whose page declared an
// import map.

const { app } = require('electron');
const { TextDecoder } = require('util');
const acorn = require('acorn');
const fs = require('fs');
const path = require('path');
const { isHttpUrl, isFileUrl } = require('../shared/url-utils.js');

const CDP_PROTOCOL_VERSION = '1.3';
// ignoreBOM keeps a leading byte order mark in the decoded text, matching
// Buffer#toString; fatal rejects malformed UTF-8 instead of replacing it.
const utf8Validator = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
// Increment this when the rewriting changes so that responses cached by an
// older version of the browser are fetched again and rewritten.
const CACHE_VERSION = '5';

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
    const skipped = skipCssToken(css, index);
    if (skipped !== index) {
      output += css.slice(index, skipped);
      index = skipped;
      continue;
    }
    const character = css[index];
    if (character === '@' &&
      css.slice(index, index + 6).toLowerCase() === '@layer' &&
      !/[a-z0-9_-]/i.test(css[index + 6] || '')) {
      let next = index + 6;
      let parentheses = 0;
      while (next < length) {
        const skippedHeader = skipCssToken(css, next);
        if (skippedHeader !== next) {
          next = skippedHeader;
          continue;
        }
        const current = css[next];
        if (current === '(') {
          parentheses++;
        } else if (current === ')') {
          if (parentheses > 0) parentheses--;
        } else if (parentheses === 0 && (current === '{' || current === ';')) {
          break;
        }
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
      const close = findMatchingBrace(css, next);
      const inner = css.slice(next + 1, close);
      output += unwrapCssLayers(inner);
      index = close < length ? close + 1 : close;
      continue;
    }
    if (character === '{') {
      const close = findMatchingBrace(css, index);
      const inner = css.slice(index + 1, close);
      output += '{' + unwrapCssLayers(inner) + (close < length ? '}' : '');
      index = close < length ? close + 1 : close;
      continue;
    }
    output += character;
    index++;
  }
  return output;
}

function skipCssComment(css, index) {
  const end = css.indexOf('*/', index + 2);
  return end === -1 ? css.length : end + 2;
}

function skipCssString(css, index) {
  const quote = css[index];
  let cursor = index + 1;
  while (cursor < css.length) {
    if (css[cursor] === '\\') {
      cursor += 2;
      continue;
    }
    if (css[cursor] === quote) return cursor + 1;
    cursor++;
  }
  return cursor;
}

// Advances past an escape, a comment, or a string. Returns index unchanged for
// every other character so callers keep handling the surrounding CSS syntax.
function skipCssToken(css, index) {
  const character = css[index];
  if (character === '\\') return Math.min(index + 2, css.length);
  if (character === '/' && css[index + 1] === '*') return skipCssComment(css, index);
  if (character === '"' || character === "'") return skipCssString(css, index);
  return index;
}

function findMatchingBrace(css, openIndex) {
  let depth = 1;
  let cursor = openIndex + 1;
  while (cursor < css.length) {
    const skipped = skipCssToken(css, cursor);
    if (skipped !== cursor) {
      cursor = skipped;
      continue;
    }
    const current = css[cursor];
    if (current === '{') {
      depth++;
    } else if (current === '}') {
      depth--;
      if (depth === 0) return cursor;
    }
    cursor++;
  }
  return css.length;
}

function findMatchingParen(text, openIndex) {
  let depth = 1;
  let cursor = openIndex + 1;
  while (cursor < text.length) {
    const skipped = skipCssToken(text, cursor);
    if (skipped !== cursor) {
      cursor = skipped;
      continue;
    }
    const current = text[cursor];
    if (current === '(') {
      depth++;
    } else if (current === ')') {
      depth--;
      if (depth === 0) return cursor;
    }
    cursor++;
  }
  return -1;
}

const DECLARATION_AT_RULES = new Set([
  'font-face', 'page', 'counter-style', 'property', 'viewport', 'font-palette-values'
]);

// Scans CSS blocks while keeping preludes (selectors and at-rule headers) apart
// from declarations inside blocks. This keeps selector rewrites from changing
// class names and value rewrites from changing selectors.
function transformCssContent(css, inDeclarationBlock, handlers) {
  let output = '';
  let segmentStart = 0;
  let index = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  while (index < css.length) {
    const skipped = skipCssToken(css, index);
    if (skipped !== index) {
      index = skipped;
      continue;
    }
    const current = css[index];
    if (current === '(') {
      parenDepth++;
      index++;
      continue;
    }
    if (current === ')') {
      if (parenDepth > 0) parenDepth--;
      index++;
      continue;
    }
    if (current === '[') {
      bracketDepth++;
      index++;
      continue;
    }
    if (current === ']') {
      if (bracketDepth > 0) bracketDepth--;
      index++;
      continue;
    }
    if (current === '{' && parenDepth === 0 && bracketDepth === 0) {
      const prelude = css.slice(segmentStart, index);
      const close = findMatchingBrace(css, index);
      const inner = css.slice(index + 1, close);
      const trimmed = prelude.trimStart();
      if (trimmed.startsWith('@')) {
        const atRule = /^@([A-Za-z-]+)/.exec(trimmed);
        const declarationBlock = !!(atRule && DECLARATION_AT_RULES.has(atRule[1].toLowerCase()));
        const transformed = handlers.atRule ? handlers.atRule(prelude) : prelude;
        output += transformed + '{' + transformCssContent(inner, declarationBlock, handlers);
      } else {
        const transformed = handlers.selector ? handlers.selector(prelude) : prelude;
        output += transformed + '{' + transformCssContent(inner, true, handlers);
      }
      if (close < css.length) output += '}';
      index = close + 1;
      segmentStart = Math.min(index, css.length);
      continue;
    }
    if (current === ';' && parenDepth === 0 && bracketDepth === 0) {
      const segment = css.slice(segmentStart, index);
      let transformed = segment;
      if (inDeclarationBlock && handlers.declaration && !/^\s*@/.test(segment)) {
        transformed = handlers.declaration(segment);
      }
      output += transformed + ';';
      segmentStart = index + 1;
      index++;
      continue;
    }
    index++;
  }
  const tail = css.slice(segmentStart);
  if (tail && inDeclarationBlock && handlers.declaration && !/^\s*@/.test(tail)) {
    output += handlers.declaration(tail);
  } else {
    output += tail;
  }
  return output;
}

function transformDeclarationSegment(segment, transformValue) {
  let parenDepth = 0;
  let bracketDepth = 0;
  let index = 0;
  while (index < segment.length) {
    const skipped = skipCssToken(segment, index);
    if (skipped !== index) {
      index = skipped;
      continue;
    }
    const current = segment[index];
    if (current === '(') {
      parenDepth++;
    } else if (current === ')') {
      if (parenDepth > 0) parenDepth--;
    } else if (current === '[') {
      bracketDepth++;
    } else if (current === ']') {
      if (bracketDepth > 0) bracketDepth--;
    } else if (current === ':' && parenDepth === 0 && bracketDepth === 0) {
      return segment.slice(0, index + 1) + transformValue(segment.slice(index + 1));
    }
    index++;
  }
  return segment;
}

const UTILITY_IN_SELECTOR_PATTERN = /\.(?:(?:[A-Za-z0-9_-]+)\\:)*-?(?:space-[xy]|divide)(?:-|\\)/;
const UTILITY_AT_SELECTOR_START_PATTERN = /^\.(?:(?:[A-Za-z0-9_-]+)\\:)*-?(?:space-[xy]|divide)(?:-|\\)/;

// Tailwind CSS 4 wraps space-x/space-y/divide selectors in :where(). Chromium
// 87 has no :where(), so the wrapper has to be removed or the whole rule drops.
function unwrapUtilityWhereSelector(selector) {
  const hasUtility = UTILITY_IN_SELECTOR_PATTERN.test(selector);
  if (!hasUtility && selector.indexOf(':where(') === -1) return selector;
  let result = selector;
  for (let pass = 0; pass < 16; pass++) {
    let output = '';
    let changed = false;
    let index = 0;
    while (index < result.length) {
      const skipped = skipCssToken(result, index);
      if (skipped !== index) {
        output += result.slice(index, skipped);
        index = skipped;
        continue;
      }
      if (result.startsWith(':where(', index)) {
        const open = index + ':where'.length;
        const close = findMatchingParen(result, open);
        if (close !== -1) {
          const inner = result.slice(open + 1, close);
          const innerIsUtility = UTILITY_AT_SELECTOR_START_PATTERN.test(inner);
          const isDarkMarker = /^\s*\.dark\s*,\s*\.dark\s*\*\s*$/.test(inner);
          const inUtilitySelector = hasUtility && !inner.trimStart().startsWith('.');
          if (!isDarkMarker && (innerIsUtility || inUtilitySelector)) {
            output += inner;
            index = close + 1;
            changed = true;
            continue;
          }
        }
      }
      output += result[index];
      index++;
    }
    result = output;
    if (!changed) break;
  }
  return result;
}

function findDarkWhereMarker(selector) {
  const pattern = /:where\(\s*\.dark\s*,\s*\.dark\s*\*\s*\)/g;
  let match;
  while ((match = pattern.exec(selector))) {
    let backslashes = 0;
    for (let index = match.index - 1; index >= 0 && selector[index] === '\\'; index--) {
      backslashes++;
    }
    if (backslashes % 2 === 0) return match;
  }
  return null;
}

// Chromium 87 has no :where() or :is() either. Tailwind CSS 4 writes its dark
// variant as S:where(.dark, .dark *) or S:is(.dark *), which drops every dark
// utility. Expanding the simple class-selector forms restores them without
// changing their specificity.
function expandDarkVariantSelector(selector) {
  if (/:is\(\s*\.dark\s+\*\s*\)/.test(selector)) {
    const cleaned = selector.replace(/:is\(\s*\.dark\s+\*\s*\)/g, '');
    if (cleaned.trim()) return '.dark ' + cleaned;
    return selector;
  }
  const marker = findDarkWhereMarker(selector);
  if (marker) {
    const before = selector.slice(0, marker.index);
    const after = selector.slice(marker.index + marker[0].length);
    if (before.trim()) {
      return '.dark ' + before + after + ',' + before + '.dark' + after;
    }
  }
  return selector;
}

// Splits a selector list on top-level commas, keeping each item as written.
function splitSelectorList(text) {
  const items = [];
  let start = 0;
  let index = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  while (index < text.length) {
    const skipped = skipCssToken(text, index);
    if (skipped !== index) {
      index = skipped;
      continue;
    }
    const current = text[index];
    if (current === '(') {
      parenDepth++;
    } else if (current === ')') {
      if (parenDepth > 0) parenDepth--;
    } else if (current === '[') {
      bracketDepth++;
    } else if (current === ']') {
      if (bracketDepth > 0) bracketDepth--;
    } else if (current === ',' && parenDepth === 0 && bracketDepth === 0) {
      items.push(text.slice(start, index));
      start = index + 1;
    }
    index++;
  }
  items.push(text.slice(start));
  return items;
}

function skipCssAttribute(selector, index) {
  let cursor = index + 1;
  while (cursor < selector.length) {
    const skipped = skipCssToken(selector, cursor);
    if (skipped !== cursor) {
      cursor = skipped;
      continue;
    }
    if (selector[cursor] === ']') return cursor + 1;
    cursor++;
  }
  return selector.length;
}

function skipCssIdentifier(text, index) {
  while (index < text.length) {
    const character = text[index];
    if (character === '\\') {
      index = Math.min(index + 2, text.length);
      continue;
    }
    if (character === '.' || character === '#' || character === '[' ||
      character === ':' || character === '*' || character === '>' ||
      character === '+' || character === '~' || character === ',' ||
      /\s/.test(character)) {
      break;
    }
    index++;
  }
  return index;
}

// Splits one compound selector into its simple selectors. Returns null for
// selectors that contain combinators or that cannot be parsed safely.
function splitCompoundSelector(selector) {
  const input = selector.trim();
  if (!input) return null;
  const parts = [];
  let index = 0;
  while (index < input.length) {
    const start = index;
    const character = input[index];
    if (/\s/.test(character) || character === '>' || character === '+' ||
      character === '~' || character === ',') {
      return null;
    }
    if (character === '.') {
      index = skipCssIdentifier(input, index + 1);
      if (index === start + 1) return null;
    } else if (character === '#') {
      index = skipCssIdentifier(input, index + 1);
      if (index === start + 1) return null;
    } else if (character === '[') {
      index = skipCssAttribute(input, index);
      if (index === start + 1) return null;
    } else if (character === ':') {
      index++;
      if (input[index] === ':') index++;
      index = skipCssIdentifier(input, index);
      if (input[index] === '(') {
        const close = findMatchingParen(input, index);
        if (close === -1) return null;
        index = close + 1;
      }
      if (index <= start + 1) return null;
    } else if (character === '*') {
      index++;
    } else {
      const typeStart = index;
      while (index < input.length) {
        const current = input[index];
        if (current === '\\') {
          index = Math.min(index + 2, input.length);
          continue;
        }
        if (current === '.' || current === '#' || current === '[' ||
          current === ':' || current === '*' || current === '>' ||
          current === '+' || current === '~' || current === ',' ||
          /\s/.test(current)) {
          break;
        }
        index++;
      }
      if (index === typeStart) return null;
    }
    parts.push(input.slice(start, index));
  }
  return parts.length > 0 ? parts : null;
}

// Returns the position just after the last top-level combinator or whitespace.
function findSelectorBoundary(selector) {
  let boundary = 0;
  let index = 0;
  while (index < selector.length) {
    const skipped = skipCssToken(selector, index);
    if (skipped !== index) {
      index = skipped;
      continue;
    }
    const character = selector[index];
    if (character === '[') {
      index = skipCssAttribute(selector, index);
      continue;
    }
    if (character === '(') {
      const close = findMatchingParen(selector, index);
      index = close === -1 ? selector.length : close + 1;
      continue;
    }
    if (/\s/.test(character) || character === '>' || character === '+' ||
      character === '~' || character === ',') {
      boundary = index + 1;
    }
    index++;
  }
  return boundary;
}

function splitSelectorHeadAndSubject(selector) {
  const trimmed = selector.trim();
  const boundary = findSelectorBoundary(trimmed);
  if (boundary === 0) return { head: '', subject: trimmed };
  if (boundary >= trimmed.length) return { head: trimmed, subject: '' };
  return { head: trimmed.slice(0, boundary), subject: trimmed.slice(boundary) };
}

function splitSelectorBeforePseudo(before) {
  if (!before) return { head: '', attached: '' };
  const boundary = findSelectorBoundary(before);
  return { head: before.slice(0, boundary), attached: before.slice(boundary) };
}

function splitSelectorAfterPseudo(after) {
  if (!after || /^[\s>+~,]/.test(after)) {
    return { attached: '', rest: after || '' };
  }
  let index = 0;
  while (index < after.length) {
    const skipped = skipCssToken(after, index);
    if (skipped !== index) {
      index = skipped;
      continue;
    }
    const character = after[index];
    if (character === '[') {
      index = skipCssAttribute(after, index);
      continue;
    }
    if (character === '(') {
      const close = findMatchingParen(after, index);
      index = close === -1 ? after.length : close + 1;
      continue;
    }
    if (/\s/.test(character) || character === '>' || character === '+' ||
      character === '~' || character === ',') {
      break;
    }
    index++;
  }
  return { attached: after.slice(0, index), rest: after.slice(index) };
}

function mergeCompoundSelectors(...compounds) {
  const parts = [];
  for (const compound of compounds) {
    if (!compound) continue;
    const parsed = splitCompoundSelector(compound);
    if (!parsed) return compounds.filter(Boolean).join('');
    parts.push(...parsed);
  }
  const typeParts = [];
  const otherParts = [];
  const pseudoElements = [];
  for (const part of parts) {
    if (part.startsWith('::')) {
      pseudoElements.push(part);
    } else if (part[0] !== '.' && part[0] !== '#' && part[0] !== '[' && part[0] !== ':') {
      typeParts.push(part);
    } else {
      otherParts.push(part);
    }
  }
  const namedTypes = typeParts.filter(part => part !== '*');
  const mergedTypes = namedTypes.length > 0 ? namedTypes : (typeParts.length > 0 ? ['*'] : []);
  return mergedTypes.join('') + otherParts.join('') + pseudoElements.join('');
}

function replaceIsWhereOccurrence(before, alternative, after) {
  const alt = alternative.trim();
  const altSplit = splitSelectorHeadAndSubject(alt);
  const beforeSplit = splitSelectorBeforePseudo(before);
  if (altSplit.head && altSplit.subject && beforeSplit.attached) {
    const afterSplit = splitSelectorAfterPseudo(after);
    const merged = mergeCompoundSelectors(
      beforeSplit.attached,
      altSplit.subject,
      afterSplit.attached
    );
    return beforeSplit.head + altSplit.head + merged + afterSplit.rest;
  }
  return before + alt + after;
}

function notSelectorNeedsLowering(inner) {
  if (/:(?:is|where)\(/i.test(inner)) return true;
  const conditions = splitSelectorList(inner);
  if (conditions.length > 1) return true;
  const parts = splitCompoundSelector(inner.trim());
  return !!(parts && parts.length > 1);
}

function findModernSelectorPseudo(selector, fromIndex) {
  let index = fromIndex;
  while (index < selector.length) {
    const skipped = skipCssToken(selector, index);
    if (skipped !== index) {
      index = skipped;
      continue;
    }
    const character = selector[index];
    if (character === '[') {
      index = skipCssAttribute(selector, index);
      continue;
    }
    if (character === ':') {
      let nameStart = index + 1;
      if (selector[nameStart] === ':') nameStart++;
      const match = /^[A-Za-z-]+/.exec(selector.slice(nameStart));
      if (match) {
        const name = match[0].toLowerCase();
        const open = nameStart + match[0].length;
        if ((name === 'is' || name === 'where' || name === 'not') &&
          selector[open] === '(') {
          const close = findMatchingParen(selector, open);
          if (close !== -1) {
            if (name === 'not' &&
              !notSelectorNeedsLowering(selector.slice(open + 1, close))) {
              index = close + 1;
              continue;
            }
            return { type: name, start: index, open: open, close: close };
          }
        }
      }
    }
    index++;
  }
  return null;
}

const MAX_SELECTOR_EXPANSION = 256;

function notConditionOptions(condition) {
  const trimmed = condition.trim();
  const split = splitSelectorHeadAndSubject(trimmed);
  if (!trimmed || (split.head && split.subject)) {
    return [':not(' + trimmed + ')'];
  }
  const parts = splitCompoundSelector(trimmed);
  if (!parts || parts.length === 0) return [':not(' + trimmed + ')'];
  if (parts.length === 1) return [':not(' + parts[0] + ')'];
  return parts.map(part => ':not(' + part + ')');
}

function expandNotSelector(selector, pseudo, depth) {
  const inner = selector.slice(pseudo.open + 1, pseudo.close);
  const conditions = splitSelectorList(inner).map(item => item.trim()).filter(Boolean);
  if (conditions.length === 0) return [selector];
  const expandedConditions = [];
  for (const condition of conditions) {
    const expanded = expandSelectorInternal(condition, depth + 1);
    if (!expanded) return null;
    for (const item of expanded) {
      expandedConditions.push(item.trim());
    }
  }
  let combos = [''];
  for (const condition of expandedConditions) {
    const options = notConditionOptions(condition);
    const next = [];
    for (const base of combos) {
      for (const option of options) {
        if (next.length >= MAX_SELECTOR_EXPANSION) return null;
        next.push(base + option);
      }
    }
    combos = next;
  }
  const before = selector.slice(0, pseudo.start);
  const after = selector.slice(pseudo.close + 1);
  const results = [];
  for (const suffix of combos) {
    const expanded = expandSelectorInternal(before + suffix + after, depth + 1);
    if (!expanded) return null;
    for (const item of expanded) {
      if (results.length >= MAX_SELECTOR_EXPANSION) return null;
      results.push(item);
    }
  }
  return results;
}

function expandIsWhereSelector(selector, pseudo, depth) {
  const inner = selector.slice(pseudo.open + 1, pseudo.close);
  const alternatives = splitSelectorList(inner).map(item => item.trim()).filter(Boolean);
  if (alternatives.length === 0) return [selector];
  const before = selector.slice(0, pseudo.start);
  const after = selector.slice(pseudo.close + 1);
  const results = [];
  for (const alternative of alternatives) {
    const replaced = replaceIsWhereOccurrence(before, alternative, after);
    const expanded = expandSelectorInternal(replaced, depth + 1);
    if (!expanded) return null;
    for (const item of expanded) {
      if (results.length >= MAX_SELECTOR_EXPANSION) return null;
      results.push(item);
    }
  }
  return results;
}

function expandSelectorInternal(selector, depth) {
  if (depth > 24) return null;
  const pseudo = findModernSelectorPseudo(selector, 0);
  if (!pseudo) return [selector];
  if (pseudo.type === 'not') {
    return expandNotSelector(selector, pseudo, depth);
  }
  return expandIsWhereSelector(selector, pseudo, depth);
}

function expandSelectorForLegacy(selector) {
  return expandSelectorInternal(selector, 0);
}

function transformModernSelectors(css) {
  return transformCssContent(css, false, {
    selector: prelude => {
      if (!/:(?:is|where|not)\(/i.test(prelude)) return prelude;
      const output = [];
      for (const item of splitSelectorList(prelude)) {
        const leading = /^\s*/.exec(item)[0];
        const trailing = /\s*$/.exec(item)[0];
        const core = item.slice(leading.length, item.length - trailing.length);
        if (!core) {
          output.push(item);
          continue;
        }
        const unwrapped = unwrapUtilityWhereSelector(core);
        const specialized = expandDarkVariantSelector(unwrapped);
        for (const pieceItem of splitSelectorList(specialized)) {
          const piece = pieceItem.trim();
          if (!piece) continue;
          const expanded = expandSelectorForLegacy(piece);
          if (expanded === null) {
            output.push(leading + piece + trailing);
          } else {
            for (const selector of expanded) {
              output.push(leading + selector + trailing);
            }
          }
        }
      }
      return output.join(',');
    }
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

// New viewport units fall back to their static equivalents. Only declaration
// values are rewritten so arbitrary-value class selectors such as
// .h-\[100dvh\] keep matching the DOM.
function replaceViewportUnitsInChunk(chunk) {
  return chunk.replace(/(\d*\.?\d+)(?:d|s|l)(vh|vw)\b/gi, (match, number, unit, offset, whole) => {
    const previous = offset > 0 ? whole[offset - 1] : '';
    if (/[A-Za-z0-9_]/.test(previous)) return match;
    return number + unit.toLowerCase();
  });
}

function normalizeViewportUnitsValue(value) {
  let output = '';
  let chunkStart = 0;
  let index = 0;
  while (index < value.length) {
    const skipped = skipCssToken(value, index);
    if (skipped !== index) {
      output += replaceViewportUnitsInChunk(value.slice(chunkStart, index)) +
        value.slice(index, skipped);
      index = skipped;
      chunkStart = index;
      continue;
    }
    index++;
  }
  output += replaceViewportUnitsInChunk(value.slice(chunkStart));
  return output;
}

// ---- Modern media and container queries ----

const CSS_LENGTH_TO_PX = {
  px: 1,
  rem: 16,
  em: 16,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6
};

const MEDIA_RANGE_FEATURES = {
  width: { property: 'width', kind: 'length' },
  height: { property: 'height', kind: 'length' },
  'inline-size': { property: 'width', kind: 'length' },
  'block-size': { property: 'height', kind: 'length' },
  'device-width': { property: 'device-width', kind: 'length' },
  'device-height': { property: 'device-height', kind: 'length' },
  'aspect-ratio': { property: 'aspect-ratio', kind: 'ratio' },
  'device-aspect-ratio': { property: 'device-aspect-ratio', kind: 'ratio' },
  resolution: { property: 'resolution', kind: 'resolution' },
  color: { property: 'color', kind: 'number' },
  'color-index': { property: 'color-index', kind: 'number' },
  monochrome: { property: 'monochrome', kind: 'number' }
};

function formatCssNumber(value) {
  const rounded = Math.round(value * 10000) / 10000;
  return String(rounded === 0 ? 0 : rounded);
}

function formatPx(value) {
  return formatCssNumber(value) + 'px';
}

// Evaluates simple calc()/length values so media queries do not keep rem
// inside calc(), which Chromium 87's media query parser rejects.
function evaluateMediaLength(value) {
  const input = String(value).trim();
  if (!input) return null;
  let index = 0;

  function skipWhitespace() {
    while (index < input.length && /\s/.test(input[index])) index++;
  }

  function parseFactor() {
    skipWhitespace();
    let sign = 1;
    if (input[index] === '+') {
      index++;
    } else if (input[index] === '-') {
      sign = -1;
      index++;
    }
    skipWhitespace();
    let result;
    if (input.slice(index, index + 4).toLowerCase() === 'calc' && input[index + 4] === '(') {
      index += 5;
      result = parseSum();
      skipWhitespace();
      if (result === null || input[index] !== ')') return null;
      index++;
    } else if (input[index] === '(') {
      index++;
      result = parseSum();
      skipWhitespace();
      if (result === null || input[index] !== ')') return null;
      index++;
    } else {
      const match = /^(\d+\.?\d*|\.\d+)([a-z%]*)/i.exec(input.slice(index));
      if (!match) return null;
      index += match[0].length;
      const number = parseFloat(match[1]);
      const unit = (match[2] || '').toLowerCase();
      if (!unit) {
        if (number !== 0) return null;
        result = 0;
      } else if (Object.prototype.hasOwnProperty.call(CSS_LENGTH_TO_PX, unit)) {
        result = number * CSS_LENGTH_TO_PX[unit];
      } else {
        return null;
      }
    }
    return sign * result;
  }

  function parseSum() {
    let value = parseFactor();
    if (value === null) return null;
    while (true) {
      skipWhitespace();
      const operator = input[index];
      if (operator !== '+' && operator !== '-') break;
      index++;
      const right = parseFactor();
      if (right === null) return null;
      value = operator === '+' ? value + right : value - right;
    }
    return value;
  }

  const result = parseSum();
  skipWhitespace();
  if (result === null || index !== input.length) return null;
  return result;
}

function normalizeResolutionValue(value, delta) {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))([a-z]*)$/i.exec(value.trim());
  if (!match) return null;
  const number = parseFloat(match[1]);
  const unit = (match[2] || '').toLowerCase();
  let dpi;
  if (unit === 'dpi') {
    dpi = number;
  } else if (unit === 'dpcm') {
    dpi = number * 2.54;
  } else if (unit === 'dppx' || unit === 'x') {
    dpi = number * 96;
  } else {
    return null;
  }
  return formatCssNumber(dpi + delta) + 'dpi';
}

function convertRangeFeature(inner) {
  let index = 0;
  let parenDepth = 0;
  let bracketDepth = 0;
  let opIndex = -1;
  let operator = '';
  while (index < inner.length) {
    const skipped = skipCssToken(inner, index);
    if (skipped !== index) {
      index = skipped;
      continue;
    }
    const current = inner[index];
    if (current === '(') {
      parenDepth++;
    } else if (current === ')') {
      if (parenDepth > 0) parenDepth--;
    } else if (current === '[') {
      bracketDepth++;
    } else if (current === ']') {
      if (bracketDepth > 0) bracketDepth--;
    } else if (parenDepth === 0 && bracketDepth === 0) {
      const pair = inner.slice(index, index + 2);
      if (pair === '<=' || pair === '>=') {
        if (opIndex !== -1) return null;
        opIndex = index;
        operator = pair;
        index += 2;
        continue;
      }
      if (current === '<' || current === '>') {
        if (opIndex !== -1) return null;
        opIndex = index;
        operator = current;
        index++;
        continue;
      }
    }
    index++;
  }
  if (opIndex === -1) return null;
  const left = inner.slice(0, opIndex).trim();
  const right = inner.slice(opIndex + operator.length).trim();
  if (!left || !right) return null;
  const leftKey = left.toLowerCase();
  const rightKey = right.toLowerCase();
  let feature;
  let value;
  if (MEDIA_RANGE_FEATURES[leftKey] && !MEDIA_RANGE_FEATURES[rightKey]) {
    feature = leftKey;
    value = right;
  } else if (MEDIA_RANGE_FEATURES[rightKey] && !MEDIA_RANGE_FEATURES[leftKey]) {
    feature = rightKey;
    value = left;
    if (operator === '<') operator = '>';
    else if (operator === '>') operator = '<';
    else if (operator === '<=') operator = '>=';
    else if (operator === '>=') operator = '<=';
  } else {
    return null;
  }
  const definition = MEDIA_RANGE_FEATURES[feature];
  let minMax;
  let delta = 0;
  if (operator === '>=') {
    minMax = 'min';
  } else if (operator === '<=') {
    minMax = 'max';
  } else if (operator === '>') {
    minMax = 'min';
    delta = definition.kind === 'length' ? 0.02 : 0.01;
  } else if (operator === '<') {
    minMax = 'max';
    delta = definition.kind === 'length' ? -0.02 : -0.01;
  } else {
    return null;
  }
  let normalizedValue;
  if (definition.kind === 'length') {
    const px = evaluateMediaLength(value);
    normalizedValue = px !== null ? formatPx(px + delta) : value;
  } else if (definition.kind === 'resolution') {
    const resolution = normalizeResolutionValue(value, delta);
    normalizedValue = resolution !== null ? resolution : value;
  } else if (definition.kind === 'number') {
    const number = parseFloat(value);
    normalizedValue = Number.isFinite(number) ? formatCssNumber(number + delta) : value;
  } else {
    normalizedValue = value;
  }
  return '(' + minMax + '-' + definition.property + ': ' + normalizedValue + ')';
}

function convertRangeQueriesInText(text) {
  let output = '';
  let index = 0;
  while (index < text.length) {
    const skipped = skipCssToken(text, index);
    if (skipped !== index) {
      output += text.slice(index, skipped);
      index = skipped;
      continue;
    }
    if (text[index] === '(') {
      const close = findMatchingParen(text, index);
      if (close === -1) {
        output += text.slice(index);
        break;
      }
      const inner = text.slice(index + 1, close);
      const converted = convertRangeFeature(inner);
      output += converted !== null
        ? converted
        : '(' + convertRangeQueriesInText(inner) + ')';
      index = close + 1;
      continue;
    }
    output += text[index];
    index++;
  }
  return output;
}

function convertContainerQueryPrelude(prelude) {
  const match = /^(\s*)@container\b\s*/i.exec(prelude);
  if (!match) return prelude;
  let query = prelude.slice(match[0].length).trim();
  if (!query) return prelude;
  if (/^style\b/i.test(query)) return prelude;
  if (query[0] !== '(') {
    const openIndex = query.indexOf('(');
    if (openIndex === -1) return prelude;
    const name = query.slice(0, openIndex);
    if (!/^[A-Za-z_-][A-Za-z0-9_-]*\s*$/.test(name)) return prelude;
    query = query.slice(openIndex);
  }
  if (!/\b(?:width|height|inline-size|block-size|aspect-ratio)\b/i.test(query)) {
    return prelude;
  }
  return match[1] + '@media ' + convertRangeQueriesInText(query);
}

function normalizeAtRulePrelude(prelude) {
  const trimmed = prelude.trimStart();
  if (/^@media\b/i.test(trimmed)) {
    return normalizeViewportUnitsValue(convertRangeQueriesInText(prelude));
  }
  if (/^@container\b/i.test(trimmed)) {
    return normalizeViewportUnitsValue(convertContainerQueryPrelude(prelude));
  }
  if (/^@supports\b/i.test(trimmed)) {
    return normalizeViewportUnitsValue(prelude);
  }
  return prelude;
}

function normalizeModernQueries(css) {
  return transformCssContent(css, false, {
    atRule: normalizeAtRulePrelude,
    declaration: segment => transformDeclarationSegment(segment, normalizeViewportUnitsValue)
  });
}

function transformStylesheet(css) {
  let next = css;
  if (/@layer/i.test(next)) {
    next = unwrapCssLayers(next);
  }
  if (/:(?:is|where|not)\(/i.test(next)) {
    next = transformModernSelectors(next);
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
  const needsQueryRewrite = /@container\b/i.test(next) || /@media\b[^{]*[<>]/.test(next);
  if (needsQueryRewrite || /[dsl]v[hw]/i.test(next)) {
    next = normalizeModernQueries(next);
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

// ---- Class static blocks ----

// Chromium 87 predates class static initialization blocks. A static field
// initializer runs at the same point in class definition order and already
// binds `this` to the class and permits `super` and private names, so the
// block body can run in an arrow IIFE assigned to a uniquely named field.
function transformStaticBlocks(source) {
  if (!/\bstatic\s*\{/.test(source)) return source;
  let ast;
  try {
    ast = acorn.parse(source, {
      ecmaVersion: 2022,
      sourceType: 'module',
      allowHashBang: true
    });
  } catch (moduleError) {
    try {
      ast = acorn.parse(source, {
        ecmaVersion: 2022,
        sourceType: 'script',
        allowHashBang: true,
        allowReturnOutsideFunction: true
      });
    } catch (scriptError) {
      return source;
    }
  }
  const blocks = [];
  const stack = [ast];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'StaticBlock') {
      blocks.push(node);
      continue;
    }
    for (const key of Object.keys(node)) {
      if (key === 'type' || key === 'start' || key === 'end') continue;
      const value = node[key];
      if (Array.isArray(value)) {
        for (const child of value) {
          if (child && typeof child.type === 'string') stack.push(child);
        }
      } else if (value && typeof value.type === 'string') {
        stack.push(value);
      }
    }
  }
  if (blocks.length === 0) return source;
  blocks.sort((a, b) => b.start - a.start);
  let baseName = '__fbStaticBlock';
  while (source.indexOf(baseName) !== -1) baseName += '_';
  let result = source;
  let counter = 0;
  for (const block of blocks) {
    const open = source.indexOf('{', block.start);
    if (open === -1 || open >= block.end) continue;
    const body = source.slice(open + 1, block.end - 1);
    const replacement = 'static ' + baseName + counter + ' = (() => {' + body + '})();';
    result = result.slice(0, block.start) + replacement + result.slice(block.end);
    counter++;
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
  attachWebCompat,
  prepareWebCompatCache
};
