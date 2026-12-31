// Media and container queries in forms Chromium 87 does not parse. The range
// syntax ((width>=768px)) becomes min-/max- prefixes, with rem and calc()
// evaluated to px where its media query parser would reject them, and common
// @container rules are approximated with viewport media queries.

const {
  skipCssToken,
  findMatchingParen,
  transformCssContent,
  transformDeclarationSegment
} = require('./css-tokens.js');
const { normalizeViewportUnitsValue } = require('./css-values.js');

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

module.exports = {
  normalizeModernQueries
};
