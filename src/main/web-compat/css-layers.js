// CSS cascade layers. Chromium 87 does not know @layer and drops every rule
// inside an unknown at-rule, so the wrappers are removed and only their
// contents remain.

const { skipCssToken, findMatchingBrace } = require('./css-tokens.js');

// The scan respects comments and strings and keeps the relative order of the
// rules, which preserves the intended cascade for the stylesheets used in
// practice.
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

module.exports = {
  unwrapCssLayers
};
