const { ipcRenderer } = require('electron');
const { t } = require('./state.js');
const { showToast } = require('./toast.js');
const find = require('./find.js');

let isWindowFullScreen = false;
// Hidden while the window is in full screen, with the display value each one
// has when it is shown.
let hiddenElements = [];

// Has to run after the tab strip (navigation.js) and the window controls
// (window-controls.js) are set up: both change the display values that are read here.
function init() {
  hiddenElements = [
    document.getElementById('window-controls'),
    document.getElementById('nav-body-tabs'),
    document.getElementById('nav-body-ctrls'),
    document.getElementById('titlebar-spacer')
  ].map(element => ({ element, display: getComputedStyle(element).display }));

  ipcRenderer.on('fullscreen-state', (event, fullScreen, notify) => {
    applyFullscreenUI(fullScreen);
    if (notify) {
      showToast(t(fullScreen ? 'toast.fullscreenEntered' : 'toast.fullscreenExited'));
    }
  });
}

function applyFullscreenUI(fullScreen) {
  isWindowFullScreen = !!fullScreen;
  for (const { element, display } of hiddenElements) {
    element.style.display = isWindowFullScreen ? 'none' : display;
  }
  const settingsOverlay = document.getElementById('overlay');
  settingsOverlay.style.top = isWindowFullScreen ? '0' : '';
  settingsOverlay.style.height = isWindowFullScreen ? '100%' : '';
  document.getElementById('bookmarks-bar').style.display = isWindowFullScreen ? 'none' : '';
  document.getElementById('downloads-panel').style.display = isWindowFullScreen ? 'none' : '';
  find.updatePosition();
}

// electron-navigation hides the rest of the UI with jQuery while a page is in HTML
// fullscreen and shows every sibling again afterwards. That drops the inline hiding
// used by the window fullscreen state and forces stylesheet-hidden elements visible,
// so the chrome is restored from the application state instead.
function restoreChromeAfterHtmlFullscreen() {
  const settingsOverlay = document.getElementById('overlay');
  settingsOverlay.style.display = settingsOverlay.getAttribute('aria-hidden') === 'false' ? 'block' : 'none';
  // These are shown through their hidden attribute and must keep their stylesheet layout.
  for (const id of ['context-menu-backdrop', 'context-menu', 'favorite-dialog', 'downloads-panel']) {
    document.getElementById(id).style.display = '';
  }
  document.head.style.display = '';
  applyFullscreenUI(isWindowFullScreen);
}

// The main process decides about full screen (it also handles F11 and the menu).
function toggleFullscreen() {
  ipcRenderer.send('toggle-fullscreen');
}

module.exports = {
  init,
  toggleFullscreen,
  restoreChromeAfterHtmlFullscreen
};
