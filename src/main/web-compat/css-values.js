// Old-browser fallbacks for declaration values: oklch() colors are converted
// to sRGB, color-mix() opacity utilities keep their alpha channel, logical
// viewport units become the static ones, and the individual translate property
// becomes a transform.

const { skipCssToken } = require('./css-tokens.js');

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

module.exports = {
  addTransformFallbacks,
  convertOklchColors,
  addColorVariableRgbValues,
  addColorMixFallbacks,
  normalizeViewportUnitsValue
};
