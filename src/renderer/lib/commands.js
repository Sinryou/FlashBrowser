const { ipcRenderer } = require('electron');
const { getAddressBar, getTabView, getActiveWebview, openStartPageInNewTab } = require('./navigation.js');
const find = require('./find.js');
const settings = require('./settings.js');
const { isFavoriteDialogOpen } = require('./bookmarks.js');
const { setZoom, ZOOM_STEP } = require('./toolbar.js');

function withActiveWebview(callback) {
  const webview = getActiveWebview();
  if (!webview) return;
  try {
    callback(webview);
  } catch (error) {
    console.error('Error running webview command:', error);
  }
}

// Carries out a command. The main process sends them for the keyboard shortcuts
// that act on the page (see its handleBeforeInput).
function run(command) {
  switch (command) {
    case 'new-tab':
      openStartPageInNewTab();
      break;
    case 'close-tab': {
      const closeButton = document.querySelector('.nav-tabs-tab.active .nav-tabs-close');
      if (closeButton) closeButton.click();
      break;
    }
    case 'reload':
      withActiveWebview(webview => webview.reload());
      break;
    case 'focus-address':
      getAddressBar().focus();
      getAddressBar().select();
      break;
    case 'next-tab':
      getTabView().nextTab();
      break;
    case 'prev-tab':
      getTabView().prevTab();
      break;
    case 'back':
      withActiveWebview(webview => webview.goBack());
      break;
    case 'forward':
      withActiveWebview(webview => webview.goForward());
      break;
    case 'find':
      if (!settings.isOpen() && !isFavoriteDialogOpen()) {
        find.open();
      }
      break;
    case 'zoom-in':
      setZoom(ZOOM_STEP);
      break;
    case 'zoom-out':
      setZoom(-ZOOM_STEP);
      break;
    case 'zoom-reset':
      setZoom(0);
      break;
    case 'toggle-devtools':
      withActiveWebview(webview => {
        if (typeof webview.isDevToolsOpened === 'function' && webview.isDevToolsOpened()) {
          webview.closeDevTools();
        } else {
          webview.openDevTools();
        }
      });
      break;
    case 'escape':
      if (!settings.closeTopmost()) {
        ipcRenderer.send('exit-fullscreen');
      }
      break;
    default:
      break;
  }
}

module.exports = { run };
