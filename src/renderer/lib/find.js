// Find in page (Ctrl+F). The find bar of electron-find is attached to the
// webview of the active tab and follows tab switches, theme, and chrome height.
const { state } = require('./state.js');
const { getActiveWebview } = require('./navigation.js');

const FIND_THEMES = {
  dark: {
    boxBgColor: '#292a2d',
    boxShadowColor: 'rgba(0, 0, 0, 0.45)',
    inputColor: '#e8eaed',
    inputBgColor: '#202124',
    inputFocusColor: '#8ab4f8',
    textColor: '#e8eaed',
    textHoverBgColor: '#3c4043',
    caseSelectedColor: '#8ab4f8'
  },
  light: {
    boxBgColor: '#ffffff',
    boxShadowColor: 'rgba(0, 0, 0, 0.2)',
    inputColor: '#202124',
    inputBgColor: '#f1f3f4',
    inputFocusColor: '#1a73e8',
    textColor: '#202124',
    textHoverBgColor: '#e8eaed',
    caseSelectedColor: '#1a73e8'
  }
};

let findInPage = null;
let findInPageTarget = null;
let findInPageWebview = null;
let findInPageWebContentsId = null;
let findInPageTheme = null;
let findInPageOffsetTop = null;
let findOpen = false;
let currentFindBox = null;
let closeButtonElement = null;
let closeButtonListener = null;

// Adapts a <webview> element to the WebContents interface expected by
// electron-find without holding remote proxies or leaking found-in-page
// listeners across destroy() cycles.
function createWebviewFindTarget(webview) {
  const listeners = new Set();
  const handleFoundInPage = event => {
    if (!event || !event.result) return;
    for (const listener of Array.from(listeners)) {
      listener(event, event.result);
    }
  };
  webview.addEventListener('found-in-page', handleFoundInPage);
  return {
    on(eventName, listener) {
      if (eventName === 'found-in-page' && typeof listener === 'function') {
        listeners.add(listener);
      }
    },
    findInPage(text, options) {
      if (!webview.isConnected) return 0;
      return webview.findInPage(text, options);
    },
    stopFindInPage(action) {
      if (!webview.isConnected) return;
      webview.stopFindInPage(action);
    },
    dispose() {
      listeners.clear();
      webview.removeEventListener('found-in-page', handleFoundInPage);
    }
  };
}

function getOffsetTop() {
  const views = document.getElementById('nav-body-views');
  if (!views) return 8;
  return Math.max(0, Math.round(views.getBoundingClientRect().top)) + 8;
}

function stopFindSafely() {
  if (!findInPage || !findInPageWebview || !findInPageWebview.isConnected) return;
  try {
    if (typeof findInPage.isFinding === 'function' && findInPage.isFinding()) {
      findInPage.stopFind('clearSelection');
    }
  } catch (error) {
    // The guest webContents may already be destroyed.
  }
}

function detachCloseListener() {
  if (closeButtonElement && closeButtonListener) {
    closeButtonElement.removeEventListener('click', closeButtonListener);
  }
  closeButtonElement = null;
  closeButtonListener = null;
}

function attachCloseListener(box) {
  const closeButton = box ? box.querySelector('.find-close') : null;
  if (!closeButton || closeButton === closeButtonElement) return;
  detachCloseListener();
  closeButtonElement = closeButton;
  closeButtonListener = () => {
    findOpen = false;
  };
  closeButton.addEventListener('click', closeButtonListener);
}

function destroy() {
  detachCloseListener();
  findOpen = false;
  if (!findInPage) {
    if (findInPageTarget) {
      findInPageTarget.dispose();
      findInPageTarget = null;
    }
    currentFindBox = null;
    return;
  }
  stopFindSafely();
  try {
    findInPage.destroy();
  } catch (error) {
    console.error('Error destroying FindInPage:', error);
    const box = document.querySelector('#nav-body-views > .find-box');
    if (box && box.parentNode) {
      box.parentNode.removeChild(box);
    }
  } finally {
    if (findInPageTarget) {
      findInPageTarget.dispose();
      findInPageTarget = null;
    }
    findInPage = null;
    findInPageWebview = null;
    findInPageWebContentsId = null;
    findInPageTheme = null;
    findInPageOffsetTop = null;
    currentFindBox = null;
  }
}

function destroyIfDetached() {
  if (findInPage && (!findInPageWebview || !findInPageWebview.isConnected)) {
    destroy();
  }
}

function close() {
  if (!findInPage) {
    findOpen = false;
    return;
  }
  stopFindSafely();
  findOpen = false;
  try {
    findInPage.closeFindWindow();
  } catch (error) {
    console.error('Error closing FindInPage:', error);
  }
}

function isOpen() {
  return !!(findOpen && findInPage && currentFindBox && currentFindBox.isConnected);
}

function updatePosition() {
  if (!isOpen()) return;
  currentFindBox.style.top = `${getOffsetTop()}px`;
}

// The find bar for the webview of the active tab, created for that webview if
// there is none yet or recreated when the theme or chrome offset changes.
function createFindInPageForActiveWebview() {
  const webview = getActiveWebview();
  if (!webview) return null;
  try {
    const webContentsId = webview.getWebContentsId();
    if (!webContentsId) return null;
    const theme = state.effectiveTheme === 'light' ? 'light' : 'dark';
    const offsetTop = getOffsetTop();
    if (findInPage &&
      findInPageWebContentsId === webContentsId &&
      findInPageTheme === theme &&
      findInPageOffsetTop === offsetTop) {
      return findInPage;
    }
    destroy();
    if (typeof webview.findInPage !== 'function' || typeof webview.stopFindInPage !== 'function') {
      return null;
    }
    const target = createWebviewFindTarget(webview);
    const FindInPage = require('electron-find').FindInPage;
    findInPage = new FindInPage(target, {
      parentElement: document.getElementById('nav-body-views'),
      offsetTop,
      ...FIND_THEMES[theme]
    });
    findInPageTarget = target;
    findInPageWebview = webview;
    findInPageWebContentsId = webContentsId;
    findInPageTheme = theme;
    findInPageOffsetTop = offsetTop;
    return findInPage;
  } catch (error) {
    console.error('Error initializing FindInPage:', error);
    return null;
  }
}

function open() {
  try {
    const find = createFindInPageForActiveWebview();
    if (find) {
      find.openFindWindow();
      currentFindBox = document.querySelector('#nav-body-views > .find-box');
      attachCloseListener(currentFindBox);
      findOpen = !!(currentFindBox && currentFindBox.isConnected);
    }
  } catch (error) {
    console.error('Error opening find window:', error);
  }
}

module.exports = { open, close, destroy, destroyIfDetached, isOpen, updatePosition };
