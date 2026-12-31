// The stylesheet pipeline: the rewrites of the CSS modules in the order they
// depend on each other, applied to every stylesheet and to the inline <style>
// elements of a document.

const { unwrapCssLayers } = require('./css-layers.js');
const { transformModernSelectors } = require('./css-selectors.js');
const {
  convertOklchColors,
  addColorVariableRgbValues,
  addColorMixFallbacks,
  addTransformFallbacks
} = require('./css-values.js');
const { normalizeModernQueries } = require('./css-queries.js');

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

function transformHtmlInlineStyles(html) {
  if (html.indexOf('<style') === -1) return html;
  return html.replace(/(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi, (match, open, css, close) => {
    const next = transformStylesheet(css);
    return next === css ? match : open + next + close;
  });
}

module.exports = {
  transformStylesheet,
  transformHtmlInlineStyles
};
