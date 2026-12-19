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
  const payload = JSON.stringify({
    lang: state.currentLocale,
    searchHref: getSearchUrl(url, state.searchEngine),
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
    document.documentElement.lang = info.lang;
    const root = document.body || document.documentElement;
    if (!root) return;
    root.textContent = '';
    const box = document.createElement('div');
    box.style.cssText = 'box-sizing:border-box;min-height:100vh;padding:40px;background:#f5f5f5;color:#202124;font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;';
    const title = document.createElement('h2');
    title.textContent = info.labels.title;
    title.style.cssText = 'margin:0 0 16px;text-align:center;';
    const detail = document.createElement('p');
    detail.textContent = info.labels.detail;
    detail.style.cssText = 'margin:0 0 24px;text-align:center;color:#5f6368;';
    const list = document.createElement('ul');
    list.style.cssText = 'max-width:720px;margin:0 auto 24px;line-height:1.8;';
    const urlItem = document.createElement('li');
    urlItem.textContent = info.labels.checkAddress;
    const retryItem = document.createElement('li');
    const retry = document.createElement('a');
    retry.href = '#';
    retry.textContent = info.labels.reloadLink;
    retry.addEventListener('click', event => {
      event.preventDefault();
      location.reload();
    });
    retryItem.appendChild(retry);
    const searchItem = document.createElement('li');
    const search = document.createElement('a');
    search.href = info.searchHref;
    search.textContent = info.labels.search;
    searchItem.appendChild(search);
    list.appendChild(urlItem);
    list.appendChild(retryItem);
    list.appendChild(searchItem);
    const actions = document.createElement('p');
    actions.style.cssText = 'text-align:center;';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = info.labels.reloadButton;
    button.style.cssText = 'padding:8px 20px;cursor:pointer;';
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
