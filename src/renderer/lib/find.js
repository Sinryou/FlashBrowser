// Find in page (Ctrl+F). The find bar of electron-find is attached to the
// webview of the active tab and follows tab switches.
const { remote } = require('electron');
const { getActiveWebview } = require('./navigation.js');

let findInPage = null;
let findInPageWebContentsId = null;

function close() {
  if (!findInPage) return;
  try {
    findInPage.closeFindWindow();
  } catch (error) {
    console.error('Error closing FindInPage:', error);
  }
}

// The find bar for the webview of the active tab, created for that webview if
// there is none yet; null when there is no page to search.
function createFindInPageForActiveWebview() {
  const webview = getActiveWebview();
  if (!webview) return null;
  try {
    const webContentsId = webview.getWebContentsId();
    if (!webContentsId) return null;
    if (findInPage && findInPageWebContentsId === webContentsId) {
      return findInPage;
    }
    if (findInPage) {
      try {
        findInPage.destroy();
      } catch (error) {
        console.error('Error destroying FindInPage:', error);
      }
      findInPage = null;
      findInPageWebContentsId = null;
    }
    const guestContents = remote.webContents.fromId(webContentsId);
    if (!guestContents) return null;
    const FindInPage = require('electron-find').FindInPage;
    findInPage = new FindInPage(guestContents, {
      parentElement: document.getElementById('nav-body-views'), offsetTop: 70, boxBgColor: '#000000', boxShadowColor: '#111111'
    });
    findInPageWebContentsId = webContentsId;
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

module.exports = { open, close };
