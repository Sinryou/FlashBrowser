const { t, state } = require('./state.js');
const { getSearchUrl } = require('../../shared/url-utils.js');

// Shows the built-in error page in a webview whose main frame failed to load.
function showLoadError(webview, event) {
  const script = buildLoadErrorScript(event.errorCode, event.errorDescription, event.validatedURL);
  webview.executeJavaScript(script).catch(error => {
    console.error('Failed to render load error page:', error);
  });
}

// The script replaces the body of the page that failed to load. Everything
// textual goes in as JSON, so nothing from the failed address can be executed.
function buildLoadErrorScript(errorCode, errorDescription, validatedURL) {
  const code = Number.isFinite(errorCode) ? errorCode : 0;
  const description = String(errorDescription || '');
  const url = String(validatedURL || '');
  const isLight = state.themePreference === 'light';
  const palette = isLight
    ? {
      scheme: 'light',
      bg: '#f8f9fa',
      text: '#202124',
      muted: '#5f6368',
      link: '#1a73e8',
      buttonBg: '#ffffff',
      buttonBorder: '#dadce0'
    }
    : {
      scheme: 'dark',
      bg: '#202124',
      text: '#e8eaed',
      muted: '#9aa0a6',
      link: '#8ab4f8',
      buttonBg: '#303134',
      buttonBorder: '#5f6368'
    };
  const payload = JSON.stringify({
    lang: state.currentLocale,
    searchHref: getSearchUrl(url, state.searchEngine),
    palette,
    labels: {
      title: t('errorPage.title'),
      detail: t('errorPage.detail', { code, description }),
      checkAddress: t('errorPage.checkAddress', { url }),
      reloadLink: t('errorPage.reloadLink'),
      search: t('errorPage.search'),
      reloadButton: t('errorPage.reloadButton')
    }
  });
  return `(() => {
    const info = ${payload};
    const colors = info.palette;
    document.documentElement.lang = info.lang;
    document.documentElement.style.colorScheme = colors.scheme;
    const root = document.body || document.documentElement;
    if (!root) return;
    root.style.margin = '0';
    root.style.background = colors.bg;
    root.textContent = '';
    const box = document.createElement('div');
    box.style.cssText = 'box-sizing:border-box;min-height:100vh;padding:40px;font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;';
    box.style.background = colors.bg;
    box.style.color = colors.text;
    const title = document.createElement('h2');
    title.textContent = info.labels.title;
    title.style.cssText = 'margin:0 0 16px;text-align:center;';
    const detail = document.createElement('p');
    detail.textContent = info.labels.detail;
    detail.style.cssText = 'margin:0 0 24px;text-align:center;';
    detail.style.color = colors.muted;
    const list = document.createElement('ul');
    list.style.cssText = 'max-width:720px;margin:0 auto 24px;line-height:1.8;';
    const urlItem = document.createElement('li');
    urlItem.textContent = info.labels.checkAddress;
    const retryItem = document.createElement('li');
    const retry = document.createElement('a');
    retry.href = '#';
    retry.textContent = info.labels.reloadLink;
    retry.style.color = colors.link;
    retry.addEventListener('click', event => {
      event.preventDefault();
      location.reload();
    });
    retryItem.appendChild(retry);
    const searchItem = document.createElement('li');
    const search = document.createElement('a');
    search.href = info.searchHref;
    search.textContent = info.labels.search;
    search.style.color = colors.link;
    searchItem.appendChild(search);
    list.appendChild(urlItem);
    list.appendChild(retryItem);
    list.appendChild(searchItem);
    const actions = document.createElement('p');
    actions.style.cssText = 'text-align:center;';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = info.labels.reloadButton;
    button.style.cssText = 'padding:8px 20px;border-radius:6px;cursor:pointer;font:inherit;';
    button.style.background = colors.buttonBg;
    button.style.color = colors.text;
    button.style.border = '1px solid ' + colors.buttonBorder;
    button.addEventListener('click', () => location.reload());
    actions.appendChild(button);
    box.appendChild(title);
    box.appendChild(detail);
    box.appendChild(list);
    box.appendChild(actions);
    root.appendChild(box);
  })()`;
}

module.exports = { showLoadError };
