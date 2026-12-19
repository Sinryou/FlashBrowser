const { ipcRenderer } = require('electron');
const { state, t, getStartPageUrl, isStartPage } = require('./state.js');
const { SEARCH_ENGINE_IDS, resolveAddress: resolveSharedAddress } = require('../../shared/url-utils.js');

let addressOverrideResolver = null;

// electron-navigation inserts the address into its own <webview> markup without
// escaping it, so every address is resolved here first: the result is always a
// serialized http(s)/file URL, or null when the address must not be opened.
function resolveAddress(input) {
  const override = addressOverrideResolver ? addressOverrideResolver(input) : null;
  return resolveSharedAddress(override || input, state.searchEngine);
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

// Creates the tab strip and the webviews. electron-navigation's last release
// predates Electron 11, so a few things are patched right after its creation;
// all of that is in this file.
function init(nextHooks) {
  hooks = nextHooks;
  tabView = new (require('electron-navigation'))({
    defaultFavicons: true,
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
      // Use the main-process context menu; the one bundled with
      // electron-navigation is incompatible with Electron 11.
      options.contextMenu = false;
      options.postTabOpenCallback = webview => {
        webview.setAttribute('plugins', '');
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
  // the UI page (through color.js) to pick a tab color. Keep the inline SVG
  // icon and avoid loading arbitrary remote images in the privileged UI.
  tabView._setTabColor = () => { };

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
    if (document.querySelectorAll('.nav-tabs-tab').length === 0) {
      openStartPageInNewTab();
    }
  });
}

function openStartPageInNewTab() {
  tabView.newTab(getStartPageUrl(state.currentLocale), { icon: 'clean' });
}

// A local file gets the "Local file" title until the page reports its own.
function openFileInNewTab(url) {
  tabView.newTab(url, /^file:\/\//i.test(url) ? { title: t('tabs.localFile') } : {});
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
      parsed.searchParams.get('theme') === state.themePreference &&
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
