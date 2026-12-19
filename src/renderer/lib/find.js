// Find in page (Ctrl+F). The find bar of electron-find is attached to the
// webview of the active tab and follows tab switches, theme, and chrome height.
const { remote } = require('electron');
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
let findInPageWebview = null;
let findInPageWebContentsId = null;
let findInPageTheme = null;
let findInPageOffsetTop = null;

function getOffsetTop() {
  const views = document.getElementById('nav-body-views');
  if (!views) return 8;
  return Math.max(0, Math.round(views.getBoundingClientRect().top)) + 8;
}

function destroy() {
  if (!findInPage) return;
  try {
    findInPage.destroy();
  } catch (error) {
    console.error('Error destroying FindInPage:', error);
    const box = document.querySelector('#nav-body-views > .find-box');
    if (box && box.parentNode) {
      box.parentNode.removeChild(box);
    }
  } finally {
    findInPage = null;
    findInPageWebview = null;
    findInPageWebContentsId = null;
    findInPageTheme = null;
    findInPageOffsetTop = null;
  }
}

function destroyIfDetached() {
  if (findInPage && (!findInPageWebview || !findInPageWebview.isConnected)) {
    destroy();
  }
}

function close() {
  if (!findInPage) return;
  try {
    findInPage.closeFindWindow();
  } catch (error) {
    console.error('Error closing FindInPage:', error);
  }
}

// The find bar for the webview of the active tab, created for that webview if
// there is none yet or recreated when the theme or chrome offset changes.
function createFindInPageForActiveWebview() {
  const webview = getActiveWebview();
  if (!webview) return null;
  try {
    const webContentsId = webview.getWebContentsId();
    if (!webContentsId) return null;
    const theme = state.themePreference === 'light' ? 'light' : 'dark';
    const offsetTop = getOffsetTop();
    if (findInPage &&
      findInPageWebContentsId === webContentsId &&
      findInPageTheme === theme &&
      findInPageOffsetTop === offsetTop) {
      return findInPage;
    }
    destroy();
    const guestContents = remote.webContents.fromId(webContentsId);
    if (!guestContents) return null;
    const FindInPage = require('electron-find').FindInPage;
    findInPage = new FindInPage(guestContents, {
      parentElement: document.getElementById('nav-body-views'),
      offsetTop,
      ...FIND_THEMES[theme]
    });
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
    }
  } catch (error) {
    console.error('Error opening find window:', error);
  }
}

module.exports = { open, close, destroy, destroyIfDetached };
