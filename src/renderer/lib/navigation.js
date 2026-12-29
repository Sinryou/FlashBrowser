const { ipcRenderer } = require('electron');
const os = require('os');
const { state, t, getStartPageUrl, isStartPage } = require('./state.js');
const { SEARCH_ENGINE_IDS, resolveAddress: resolveSharedAddress } = require('../../shared/url-utils.js');
const contextMenu = require('./context-menu.js');

// The folder that "~" stands for in an address.
const HOME_DIR = os.homedir();

let addressOverrideResolver = null;

// electron-navigation inserts the address into its own <webview> markup without
// escaping it, so every address is resolved here first: the result is always a
// serialized http(s)/file URL, or null when the address must not be opened.
function resolveAddress(input) {
  const override = addressOverrideResolver ? addressOverrideResolver(input) : null;
  return resolveSharedAddress(override || input, state.searchEngine, HOME_DIR);
}

function setAddressOverrideResolver(resolver) {
  addressOverrideResolver = typeof resolver === 'function' ? resolver : null;
}

let tabView = null;
let addressBar = null;
let addressBarWrapper = null;
// What the rest of the UI does with the events of the tabs; set by init().
let hooks = null;

function getTabView() {
  return tabView;
}

function getAddressBar() {
  return addressBar;
}

function getAddressBarWrapper() {
  return addressBarWrapper;
}

const getActiveWebview = () => document.querySelector('#nav-body-views .nav-views-view.active');

function guardWebviewBeforeReady(webview, initialAddress) {
  let isReady = false;
  webview.addEventListener('dom-ready', () => {
    isReady = true;
  }, { once: true });

  const wrapMethod = (methodName, fallback) => {
    const original = typeof webview[methodName] === 'function' ? webview[methodName] : null;
    if (!original) return;
    webview[methodName] = function (...args) {
      if (!webview.isConnected) {
        return typeof fallback === 'function' ? fallback() : fallback;
      }
      try {
        return original.apply(this, args);
      } catch (error) {
        return typeof fallback === 'function' ? fallback() : fallback;
      }
    };
  };

  wrapMethod('getURL', () => webview.getAttribute('src') || webview.src || initialAddress || '');
  wrapMethod('canGoBack', false);
  wrapMethod('canGoForward', false);
  wrapMethod('isLoading', () => webview.isConnected && !isReady);
  wrapMethod('goBack', undefined);
  wrapMethod('goForward', undefined);
  wrapMethod('reload', undefined);
  wrapMethod('stop', undefined);
}

function attachTabTitleHandlers(webview, initialAddress) {
  const sessionId = webview.dataset ? webview.dataset.session : '';
  const tab = sessionId
    ? document.querySelector('#nav-body-tabs .nav-tabs-tab[data-session="' + sessionId + '"]')
    : null;
  const titleElement = tab ? tab.querySelector('.nav-tabs-title') : null;
  if (!titleElement) return;

  const isLocalNonStartPage = url => /^file:\/\//i.test(url || '') && !isStartPage(url);

  if (isLocalNonStartPage(initialAddress)) {
    const label = t('tabs.localFile');
    titleElement.textContent = label;
    titleElement.title = label;
    titleElement.dataset.localFallback = '1';
  }

  webview.addEventListener('did-navigate', event => {
    const nextUrl = event && typeof event.url === 'string' ? event.url : '';
    if (!nextUrl) return;
    if (isLocalNonStartPage(nextUrl)) {
      const label = t('tabs.localFile');
      titleElement.textContent = label;
      titleElement.title = label;
      titleElement.dataset.localFallback = '1';
    } else {
      delete titleElement.dataset.localFallback;
    }
  });

  webview.addEventListener('page-title-updated', event => {
    let pageTitle = event && typeof event.title === 'string' ? event.title : '';
    if (!pageTitle && typeof webview.getTitle === 'function') {
      try {
        pageTitle = webview.getTitle();
      } catch (error) {
        pageTitle = '';
      }
    }
    if (pageTitle && pageTitle.trim()) {
      delete titleElement.dataset.localFallback;
      return;
    }
    let currentUrl = '';
    try {
      currentUrl = typeof webview.getURL === 'function' ? webview.getURL() : (webview.src || '');
    } catch (error) {
      currentUrl = webview.src || '';
    }
    if (isLocalNonStartPage(currentUrl)) {
      const label = t('tabs.localFile');
      titleElement.textContent = label;
      titleElement.title = label;
      titleElement.dataset.localFallback = '1';
    }
  });
}

function attachTabFaviconHandlers(webview) {
  const sessionId = webview.dataset ? webview.dataset.session : '';
  const tab = sessionId
    ? document.querySelector('#nav-body-tabs .nav-tabs-tab[data-session="' + sessionId + '"]')
    : null;
  const faviconSlot = tab ? tab.querySelector('.nav-tabs-favicon') : null;
  if (!tab || !faviconSlot) return;

  let requestToken = 0;
  let currentPageUrl = '';
  let lastFaviconKey = '';

  function getWebviewUrl() {
    try {
      return typeof webview.getURL === 'function' ? webview.getURL() : (webview.src || '');
    } catch (error) {
      return webview.src || '';
    }
  }

  function clearFaviconImage() {
    faviconSlot.classList.remove('has-favicon');
    const existing = faviconSlot.querySelector('.nav-tabs-favicon-img');
    if (existing) existing.remove();
  }

  function resetFavicon() {
    requestToken++;
    lastFaviconKey = '';
    clearFaviconImage();
  }

  function showFaviconDataUrl(dataUrl, token) {
    if (token !== requestToken || !webview.isConnected || !tab.isConnected) return;
    if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
      clearFaviconImage();
      return;
    }
    const existing = faviconSlot.querySelector('.nav-tabs-favicon-img');
    if (existing && existing.src === dataUrl) {
      faviconSlot.classList.add('has-favicon');
      return;
    }
    const img = document.createElement('img');
    img.className = 'nav-tabs-favicon-img';
    img.alt = '';
    img.draggable = false;
    img.addEventListener('load', () => {
      if (token !== requestToken || !webview.isConnected || !tab.isConnected) return;
      const previous = faviconSlot.querySelector('.nav-tabs-favicon-img');
      if (previous) previous.remove();
      faviconSlot.appendChild(img);
      faviconSlot.classList.add('has-favicon');
    });
    img.addEventListener('error', () => {
      if (token !== requestToken) return;
      clearFaviconImage();
    });
    img.src = dataUrl;
  }

  webview.addEventListener('did-navigate', event => {
    const nextUrl = event && typeof event.url === 'string' ? event.url : getWebviewUrl();
    if (nextUrl !== currentPageUrl) {
      currentPageUrl = nextUrl;
      resetFavicon();
    } else {
      // Allow reload to refresh or clear the favicon without flashing on unchanged pages.
      lastFaviconKey = '';
    }
  });

  webview.addEventListener('did-fail-load', event => {
    if (!event || event.errorCode === -3 || event.isMainFrame === false) return;
    currentPageUrl = '';
    resetFavicon();
  });

  webview.addEventListener('page-favicon-updated', event => {
    const pageUrl = currentPageUrl || getWebviewUrl();
    if (!pageUrl || isStartPage(pageUrl)) {
      resetFavicon();
      return;
    }
    const favicons = event && Array.isArray(event.favicons)
      ? event.favicons.filter(url => typeof url === 'string' && url.trim() !== '')
      : [];
    if (favicons.length === 0) {
      resetFavicon();
      return;
    }
    const key = pageUrl + '\n' + favicons.join('\n');
    if (key === lastFaviconKey) return;
    lastFaviconKey = key;
    const token = ++requestToken;
    ipcRenderer.invoke('fetch-favicon', { favicons, pageUrl })
      .then(dataUrl => {
        if (token !== requestToken || !webview.isConnected || !tab.isConnected) return;
        if (typeof dataUrl === 'string' && dataUrl.startsWith('data:image/')) {
          showFaviconDataUrl(dataUrl, token);
        } else {
          clearFaviconImage();
        }
      })
      .catch(() => {
        if (token === requestToken) {
          clearFaviconImage();
        }
      });
  });
}

// Creates the tab strip and the webviews. electron-navigation's last release
// predates Electron 11, so a few things are patched right after its creation;
// all of that is in this file.
function init(nextHooks) {
  hooks = nextHooks;
  tabView = new (require('electron-navigation'))({
    defaultFavicons: false,
    // The "+" button opens the start page instead of google.com
    newTabParams: () => [getStartPageUrl(state.currentLocale), { icon: 'clean' }],
    changeTabCallback: () => {
      hooks.tabChanged();
    },
    newTabCallback: (url, options) => {
      // Only an address that resolves safely reaches the <webview> markup
      // that electron-navigation builds from the returned URL.
      const address = resolveAddress(url);
      if (!address) return null;
      hooks.newTabOpened();
      // Keep every tab on the inline SVG container; page favicons are fetched
      // via the main process and swapped in only after loading cleanly.
      options.icon = 'clean';
      // Use the main-process context menu; the one bundled with
      // electron-navigation is incompatible with Electron 11.
      options.contextMenu = false;
      options.postTabOpenCallback = webview => {
        webview.setAttribute('plugins', '');
        guardWebviewBeforeReady(webview, address);
        attachTabTitleHandlers(webview, address);
        attachTabFaviconHandlers(webview);
        // Guest methods only work from dom-ready on, so this is the first
        // moment the mute state of a new tab can be read.
        webview.addEventListener('dom-ready', () => hooks.webviewReady());
        webview.addEventListener('did-navigate', () => hooks.pageNavigated());
        webview.addEventListener('did-navigate-in-page', event => {
          hooks.pageNavigated();
          if (event && isStartPage(event.url)) {
            syncSearchEngineFromStartPage(event.url);
          }
        });
        webview.addEventListener('did-fail-load', event => {
          hooks.pageNavigated();
          // electron-navigation reads res.validatedUrl (wrong case), so keep the
          // failed address visible here when the main frame fails to load.
          if (event && event.isMainFrame !== false && event.validatedURL &&
            webview.classList.contains('active') &&
            document.activeElement !== addressBar &&
            !isStartPage(event.validatedURL)) {
            addressBar.value = event.validatedURL;
          }
        });
        webview.addEventListener('did-finish-load', () => hooks.pageNavigated());
        // Runs after electron-navigation's own handler for this event.
        webview.addEventListener('leave-html-full-screen', () => hooks.leftHtmlFullscreen());
        webview.addEventListener('did-fail-load', event => {
          if (!event || event.errorCode === -3 || event.isMainFrame === false) return;
          hooks.loadFailed(webview, event);
        });
      };
      return { url: address, options };
    }
  });

  // The address bar hands the typed text to changeTab(), so it gets the same
  // address resolution; text that does not resolve leaves the tab untouched.
  const changeTab = tabView.changeTab.bind(tabView);
  tabView.changeTab = (input, id) => {
    const address = resolveAddress(input);
    if (!address) return;
    hooks.addressNavigated();
    changeTab(address, id);
  };
  // electron-navigation's did-fail-load handler calls this method, which
  // does not exist on the Navigation instance. Suppress it and render a
  // safe error page from our own listener in postTabOpenCallback.
  tabView.executeJavaScript = () => { };
  // Every address is already validated and serialized by resolveAddress(), so
  // bypass electron-navigation's ReDoS-prone url-regex check.
  tabView._purifyUrl = url => url;
  // "clean" favicon mode makes electron-navigation load each page's favicon in
  // the UI page (through color.js) to pick a tab color. Disable it so remote
  // URLs are never fetched by the UI; attachTabFaviconHandlers updates icons
  // with validated data: URLs from the main process instead.
  tabView._setTabColor = () => { };

  // Guard electron-navigation's URL and toolbar updates against tabs whose
  // <webview> has not emitted dom-ready yet (for example, rapid tab switches
  // or closing another tab right after opening multiple tabs).
  const originalUpdateUrl = tabView._updateUrl.bind(tabView);
  tabView._updateUrl = url => {
    try {
      originalUpdateUrl(url);
    } catch (error) {
      // Fallback safely when the active webview is not ready yet.
    }
  };
  const originalUpdateCtrls = tabView._updateCtrls.bind(tabView);
  tabView._updateCtrls = () => {
    try {
      originalUpdateCtrls();
    } catch (error) {
      // Ignore transient errors while a webview is still attaching.
    }
  };

  // Failed webview loads also reject Electron's internal guest-view
  // promise. The did-fail-load handler above already shows the error page.
  window.addEventListener('unhandledrejection', event => {
    const reason = event.reason;
    const message = reason && (reason.message || String(reason));
    if (typeof message === 'string' &&
      message.includes('ELECTRON_GUEST_VIEW_MANAGER_CALL') &&
      message.includes('Error invoking remote method')) {
      event.preventDefault();
    }
  });

  // electron-navigation writes the address of the current page into the address bar.
  // The start page is a local file, so show an empty address bar there.
  addressBar = document.getElementById('nav-ctrls-url');
  const addressBarValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(addressBar, 'value', {
    get: addressBarValue.get,
    set: url => {
      addressBarValue.set.call(addressBar, isStartPage(url) ? '' : url);
    }
  });

  // A wrapper around the address bar gives the favorite button a place inside it.
  addressBarWrapper = document.createElement('div');
  addressBarWrapper.className = 'address-bar';
  addressBar.parentNode.insertBefore(addressBarWrapper, addressBar);
  addressBarWrapper.appendChild(addressBar);
  // Prevent IME confirmation Enter from triggering electron-navigation's keyup handler.
  let imeComposing = false;
  addressBar.addEventListener('compositionstart', () => {
    imeComposing = true;
  });
  addressBar.addEventListener('compositionend', () => {
    setTimeout(() => {
      imeComposing = false;
    }, 0);
  });
  addressBarWrapper.addEventListener('keyup', event => {
    if (event.key === 'Enter' && (imeComposing || event.isComposing || event.keyCode === 229)) {
      event.stopImmediatePropagation();
    }
  }, true);

  // Keep at least one tab open when the last tab is closed. This runs after
  // electron-navigation's own click handler has removed the tab, so an empty
  // tab strip means that the last one was just closed.
  document.getElementById('nav-body-tabs').addEventListener('click', event => {
    const closeButton = event.target && event.target.closest ? event.target.closest('.nav-tabs-close') : null;
    if (!closeButton) return;
    hooks.tabClosed();
    if (document.querySelectorAll('.nav-tabs-tab').length === 0) {
      openStartPageInNewTab();
    }
  });

  // The menu of a tab, or of the empty part of the tab row: the strip itself
  // only spans its tabs, the rest of the row is the title bar next to it.
  const showStripMenu = event => {
    event.preventDefault();
    event.stopPropagation();
    const tab = event.target && event.target.closest ? event.target.closest('.nav-tabs-tab') : null;
    showTabContextMenu(event.clientX, event.clientY, tab);
  };
  document.getElementById('nav-body-tabs').addEventListener('contextmenu', showStripMenu);
  document.getElementById('titlebar-spacer').addEventListener('contextmenu', showStripMenu);
}

function openStartPageInNewTab() {
  tabView.newTab(getStartPageUrl(state.currentLocale), { icon: 'clean' });
}

// A local file gets the "Local file" title until the page reports its own;
// options.title must stay "default" so electron-navigation keeps updating it.
function openFileInNewTab(url) {
  tabView.newTab(url);
}

// ---- Menu of the tabs ----

function getTabElements() {
  return Array.from(document.querySelectorAll('#nav-body-tabs .nav-tabs-tab'));
}

// The webview that shows the page of a tab.
function getTabWebview(tab) {
  return document.querySelector('#nav-body-views .nav-views-view[data-session="' + tab.dataset.session + '"]');
}

// Closes a tab through its own close button, so that electron-navigation picks
// the tab that becomes active next, and the last tab is replaced.
function closeTab(tab) {
  const closeButton = tab.querySelector('.nav-tabs-close');
  if (closeButton) closeButton.click();
}

// Closes the given tabs and shows the tab the menu belonged to.
function closeTabs(tab, closing) {
  for (const other of closing) closeTab(other);
  if (!tab.classList.contains('active')) tab.click();
}

function reloadTab(tab) {
  const webview = getTabWebview(tab);
  if (!webview) return;
  try {
    webview.reload();
  } catch (error) {
    // The methods of a webview only work from its dom-ready event on.
    console.error('Failed to reload tab:', error);
  }
}

// Opens the page of a tab once more, in a new tab.
function duplicateTab(tab) {
  const webview = getTabWebview(tab);
  let url = '';
  try {
    url = webview && typeof webview.getURL === 'function' ? webview.getURL() : '';
  } catch (error) {
    // The webview of a tab that was just created is not attached yet.
  }
  if (!url) return;
  if (isStartPage(url)) {
    tabView.newTab(url, { icon: 'clean' });
  } else {
    openFileInNewTab(url);
  }
}

// Without a tab the menu belongs to the empty part of the tab row, with one to that tab.
function showTabContextMenu(x, y, tab) {
  if (!tab) {
    contextMenu.show(x, y, [{ label: t('tabMenu.newTab'), action: openStartPageInNewTab }]);
    return;
  }
  const tabs = getTabElements();
  const others = tabs.filter(other => other !== tab);
  const tabsAfter = tabs.slice(tabs.indexOf(tab) + 1);
  contextMenu.show(x, y, [
    { label: t('tabMenu.newTab'), action: openStartPageInNewTab },
    { label: t('tabMenu.reload'), action: () => reloadTab(tab) },
    { label: t('tabMenu.duplicate'), action: () => duplicateTab(tab) },
    { separator: true },
    { label: t('tabMenu.close'), action: () => closeTab(tab) },
    { label: t('tabMenu.closeOthers'), action: () => closeTabs(tab, others), disabled: others.length < 1 },
    { label: t('tabMenu.closeTabsToTheRight'), action: () => closeTabs(tab, tabsAfter), disabled: tabsAfter.length < 1 }
  ]);
}

function syncSearchEngineFromStartPage(url) {
  try {
    const parsed = new URL(url);
    const engine = new URLSearchParams(parsed.hash.slice(1)).get('engine');
    if (engine && SEARCH_ENGINE_IDS.includes(engine) && engine !== state.searchEngine) {
      ipcRenderer.send('set-search-engine', engine);
    }
  } catch (error) {
    // Ignore malformed start page URLs.
  }
}

function startPageMatchesPreferences(url) {
  try {
    const parsed = new URL(url);
    const effectiveEngine = new URLSearchParams(parsed.hash.slice(1)).get('engine') ||
      parsed.searchParams.get('engine') ||
      'google';
    return parsed.searchParams.get('lang') === state.currentLocale &&
      parsed.searchParams.get('theme') === state.effectiveTheme &&
      effectiveEngine === state.searchEngine;
  } catch (error) {
    return false;
  }
}

// The start page gets its language, theme, and search engine through the URL.
function reloadStartPages() {
  document.querySelectorAll('#nav-body-views .nav-views-view').forEach(webview => {
    try {
      const url = webview.getURL ? webview.getURL() : webview.src;
      if (!isStartPage(url) || startPageMatchesPreferences(url)) return;
      const nextUrl = getStartPageUrl(state.currentLocale);
      if (webview.loadURL) {
        const result = webview.loadURL(nextUrl);
        if (result && typeof result.catch === 'function') {
          result.catch(error => console.error('Failed to reload start page:', error));
        }
      } else {
        webview.src = nextUrl;
      }
    } catch (error) {
      console.error('Failed to reload start page:', error);
    }
  });
}

// Tooltips of the controls that electron-navigation creates itself.
function refreshTooltips() {
  const labels = {
    '#nav-ctrls-back': 'nav.back',
    '#nav-ctrls-forward': 'nav.forward',
    '#nav-ctrls-reload': 'nav.reload',
    '#nav-ctrls-url': 'nav.address',
    '#nav-tabs-add': 'nav.newTab'
  };
  for (const [selector, key] of Object.entries(labels)) {
    const element = document.querySelector(selector);
    if (element) element.title = t(key);
  }
  const localLabel = t('tabs.localFile');
  document.querySelectorAll('#nav-body-tabs .nav-tabs-title[data-local-fallback="1"]').forEach(element => {
    element.textContent = localLabel;
    element.title = localLabel;
  });
}

module.exports = {
  init,
  getTabView,
  getAddressBar,
  getAddressBarWrapper,
  getActiveWebview,
  openStartPageInNewTab,
  openFileInNewTab,
  reloadStartPages,
  refreshTooltips,
  setAddressOverrideResolver
};
