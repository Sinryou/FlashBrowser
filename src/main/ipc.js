const { ipcMain, BrowserWindow, dialog } = require('electron');
const { download } = require('electron-dl');
const { preferences, t } = require('./preferences.js');
const {
  getMainWindow,
  toggleFullScreen,
  exitFullScreen
} = require('./browser-window.js');
const adblock = require('./adblock.js');
const { isSwfUrl, getRecordedSwfUrl } = require('./web-request.js');
const { clearCacheAndRestart } = require('./shortcuts.js');
const { applyLocaleChrome } = require('./menu.js');

// Everything the browser UI asks the main process to do. Registered once the
// window exists; see index.js.
function registerIpc() {
  ipcMain.on('get-preferences', (event) => {
    event.returnValue = preferences.getSnapshot();
  });
  ipcMain.on('set-language', (_event, language) => {
    preferences.setLanguage(language);
    applyLocaleChrome();
  });
  ipcMain.on('set-theme', (_event, theme) => {
    preferences.setTheme(theme);
    const window = getMainWindow();
    if (window) {
      window.setBackgroundColor(preferences.getThemeBackgroundColor());
    }
  });
  ipcMain.on('set-show-bookmarks-bar', (_event, visible) => {
    preferences.setShowBookmarksBar(visible);
  });
  ipcMain.on('set-homepage', (_event, homepage) => {
    preferences.setHomepage(homepage);
  });
  ipcMain.on('add-favorite', (_event, url, alias) => {
    preferences.addFavorite(url, alias);
  });
  ipcMain.on('toggle-favorite', (_event, url) => {
    preferences.toggleFavorite(url);
  });
  ipcMain.on('remove-all-favorites', () => {
    preferences.removeAllFavorites();
  });
  ipcMain.on('remove-favorite-url', (_event, url) => {
    preferences.removeFavorite(url);
  });
  ipcMain.on('set-favorite-alias', (_event, url, alias) => {
    preferences.setFavoriteAlias(url, alias);
  });
  ipcMain.on('move-favorite', (_event, url, offset) => {
    const delta = Number(offset);
    if (!Number.isFinite(delta) || delta === 0) {
      return;
    }
    preferences.moveFavorite(url, delta > 0 ? 1 : -1);
  });

  // Downloads the SWF of the active tab: the one the tab recorded, or its own
  // address when that is an SWF.
  ipcMain.on('save-swf', async (_event, info = {}) => {
    const webContentsId = info && typeof info.webContentsId === 'number' ? info.webContentsId : null;
    const activeUrl = info && typeof info.url === 'string' ? info.url : null;
    const url = (webContentsId !== null && getRecordedSwfUrl(webContentsId)) ||
      (activeUrl && isSwfUrl(activeUrl) ? activeUrl : null);
    if (!url || !/^(https?:|file:)/i.test(url)) {
      console.warn('No SWF URL found for the current tab');
      const window = getMainWindow();
      if (window) {
        dialog.showMessageBox(window, {
          type: 'info',
          message: t('dialog.noSwfFound'),
          buttons: [t('dialog.ok')]
        });
      }
      return;
    }
    const targetWindow = BrowserWindow.getFocusedWindow() || getMainWindow();
    if (!targetWindow) return;
    try {
      await download(targetWindow, url);
    } catch (error) {
      console.error('Failed to download SWF:', error);
    }
  });

  ipcMain.on('toggle-fullscreen', toggleFullScreen);
  ipcMain.on('exit-fullscreen', exitFullScreen);
  ipcMain.on('clear-cache', clearCacheAndRestart);

  ipcMain.on('get-adblock-state', (event) => {
    event.sender.send('adblock-state', adblock.getState());
  });
  ipcMain.on('set-adblock', (_event, enabled) => {
    adblock.setEnabled(enabled);
  });
}

module.exports = {
  registerIpc
};
