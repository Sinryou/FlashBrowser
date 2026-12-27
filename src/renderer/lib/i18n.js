// Translations of the page. The static markup carries its texts as data-i18n
// attributes; the parts of the UI that are built in JavaScript register a render
// listener to update themselves.
const { state, t } = require('./state.js');

const renderListeners = [];

function onRender(listener) {
  renderListeners.push(listener);
}

// The stylesheets are dark by default and light behind a class of the page.
function applyTheme() {
  document.documentElement.classList.toggle('theme-light', state.effectiveTheme === 'light');
}

// Applies the texts of the static markup and asks the listeners to re-render,
// after a start or a language change.
function render() {
  document.documentElement.lang = state.currentLocale;
  document.querySelectorAll('[data-i18n]').forEach(element => {
    element.textContent = t(element.dataset.i18n);
  });
  document.querySelectorAll('[data-i18n-title]').forEach(element => {
    element.title = t(element.dataset.i18nTitle);
  });
  document.querySelectorAll('[data-i18n-aria-label]').forEach(element => {
    element.setAttribute('aria-label', t(element.dataset.i18nAriaLabel));
  });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(element => {
    element.setAttribute('placeholder', t(element.dataset.i18nPlaceholder));
  });
  for (const listener of renderListeners) listener();
}

module.exports = { onRender, applyTheme, render };
