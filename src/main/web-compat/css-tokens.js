// Primitives for scanning CSS text: a comment, a string, or an escape is
// skipped as one token, matching braces and parentheses are found, and
// transformCssContent walks a stylesheet block by block, keeping preludes
// (selectors, at-rule headers) apart from the declarations inside blocks.
// The CSS rewrites of the other modules are built on these, so none of them
// has to know about strings and comments.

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

module.exports = {
  skipCssToken,
  findMatchingBrace,
  findMatchingParen,
  transformCssContent,
  transformDeclarationSegment
};
