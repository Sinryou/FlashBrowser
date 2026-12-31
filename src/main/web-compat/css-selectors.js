// Selector lists Chromium 87 cannot parse. It drops a whole rule when one
// selector of a list fails to parse, so :is() and :where() are expanded into
// the selectors they stand for, :not() is split until every one of them holds
// a single simple selector, and the Tailwind CSS 4 utilities that depend on
// these forms (dark variants, space-x/space-y/divide) get their fallbacks.

const { skipCssToken, findMatchingParen, transformCssContent } = require('./css-tokens.js');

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

module.exports = {
  transformModernSelectors
};
