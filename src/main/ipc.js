const path = require('path');
const { app, ipcMain, dialog } = require('electron');
const { isHttpUrl, isFileUrl } = require('../shared/url-utils.js');
const { preferences, t } = require('./preferences.js');
const {
  getMainWindow,
  getGuestSession,
  toggleFullScreen,
  exitFullScreen
} = require('./browser-window.js');
const adblock = require('./adblock.js');
const { isSwfUrl, getRecordedSwfUrl } = require('./web-request.js');
const { fetchFaviconDataUrl } = require('./favicon.js');
const { clearCacheAndRestart, restartForWebCompatChange } = require('./shortcuts.js');
const { getSessionEnabled } = require('./web-compat/index.js');
const { applyLocaleChrome } = require('./menu.js');
const customContextMenu = require('./context-menu.js');
const { downloadUrl, cancelDownload, cancelAllDownloads } = require('./downloads.js');
const { confirmDialog } = require('./confirm-dialog.js');

const DYNAMIC_SCRIPT_EXTENSION = /^\.(?:php\d*|asp|aspx|jsp|jspx|cgi|pl|py|rb|do|action|ashx|asmx|cfm|fcgi)$/i;

// Downloads an SWF into the downloads directory. A file whose URL or server
// suggested name lacks a .swf extension (for example, dynamic endpoints such as
// play.php?id=123 returning application/x-shockwave-flash) gets .swf so it
// opens with Flash Player.
function normalizeSwfFilename(suggested, url, mimeType) {
  const filename = suggested || 'download.swf';
  const isSwfResource = isSwfUrl(url) || /shockwave-flash|futuresplash/i.test(mimeType || '');
  if (!isSwfResource) {
    return filename;
  }
  const ext = path.extname(filename);
  if (ext.toLowerCase() === '.swf') {
    return filename;
  }
  if (DYNAMIC_SCRIPT_EXTENSION.test(ext)) {
    const stem = filename.slice(0, -ext.length);
    return (stem || 'download') + '.swf';
  }
  return filename + '.swf';
}

function downloadSwf(targetWindow, url) {
  downloadUrl(targetWindow, url, {
    name: (suggested, item) => normalizeSwfFilename(suggested, url, item.getMimeType())
  });
}

function isTrustedSender(event) {
  const window = getMainWindow();
  return !!(window && event && event.sender === window.webContents);
}

let isClearingFavorites = false;

// Removes every favorite and alias, which cannot be undone, so the user is
// asked first. Unlike clearing the cache, the confirming button is not the one
// that Enter picks.
async function clearFavorites() {
  if (isClearingFavorites) {
    return;
  }
  const favorites = preferences.getFavorites();
  const window = getMainWindow();
  if (!window || favorites.length === 0) {
    return;
  }
  isClearingFavorites = true;
  try {
    const confirmed = await confirmDialog(window, {
      type: 'warning',
      buttons: [t('dialog.cancel'), t('overlay.clearFavoritesAction')],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
      message: t('dialog.clearFavoritesTitle'),
      detail: t('dialog.clearFavoritesDetail', { count: favorites.length })
    });
    if (confirmed) {
      preferences.removeAllFavorites();
    }
  } finally {
    isClearingFavorites = false;
  }
}

// Everything the browser UI asks the main process to do. Registered once the
// window exists; see index.js.
function registerIpc() {
  // Only the browser UI may call these handlers. Guest pages do not get
  // Node.js integration, but checking the sender keeps the boundary explicit.
  const onIpc = (channel, listener) => {
    ipcMain.on(channel, (event, ...args) => {
      if (!isTrustedSender(event)) {
        console.warn('Ignoring IPC from untrusted sender:', channel);
        return;
      }
      listener(event, ...args);
    });
  };
  const handleIpc = (channel, listener) => {
    ipcMain.handle(channel, (event, ...args) => {
      if (!isTrustedSender(event)) {
        console.warn('Ignoring IPC from untrusted sender:', channel);
        return null;
      }
      return listener(event, ...args);
    });
  };

  onIpc('get-preferences', (event) => {
    event.returnValue = preferences.getSnapshot();
  });
  onIpc('get-app-info', (event) => {
    event.returnValue = { version: app.getVersion() };
  });
  onIpc('set-language', (_event, language) => {
    preferences.setLanguage(language);
    applyLocaleChrome();
  });
  // The color of the window follows the change event, see index.js.
  onIpc('set-theme', (_event, theme) => {
    preferences.setTheme(theme);
  });
  onIpc('set-search-engine', (_event, engine) => {
    preferences.setSearchEngine(engine);
  });
  onIpc('set-show-bookmarks-bar', (_event, visible) => {
    preferences.setShowBookmarksBar(visible);
  });
  onIpc('set-homepage', (_event, homepage) => {
    preferences.setHomepage(homepage);
  });
  onIpc('add-favorite', (_event, url, alias) => {
    preferences.addFavorite(url, alias);
  });
  onIpc('toggle-favorite', (_event, url) => {
    preferences.toggleFavorite(url);
  });
  onIpc('remove-all-favorites', clearFavorites);
  onIpc('remove-favorite-url', (_event, url) => {
    preferences.removeFavorite(url);
  });
  onIpc('set-favorite-alias', (_event, url, alias) => {
    preferences.setFavoriteAlias(url, alias);
  });
  onIpc('move-favorite', (_event, url, offset) => {
    const delta = Number(offset);
    if (!Number.isFinite(delta) || delta === 0) {
      return;
    }
    preferences.moveFavorite(url, delta > 0 ? 1 : -1);
  });

  // Downloads the SWF of the active tab: the one the tab recorded, or its own
  // address when that is an SWF.
  onIpc('save-swf', (_event, info = {}) => {
    const webContentsId = info && typeof info.webContentsId === 'number' ? info.webContentsId : null;
    const activeUrl = info && typeof info.url === 'string' ? info.url : null;
    const url = (webContentsId !== null && getRecordedSwfUrl(webContentsId)) ||
      (activeUrl && isSwfUrl(activeUrl) ? activeUrl : null);
    if (!url || (!isHttpUrl(url) && !isFileUrl(url))) {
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
    const targetWindow = getMainWindow();
    if (!targetWindow) return;
    downloadSwf(targetWindow, url);
  });

  onIpc('toggle-fullscreen', toggleFullScreen);
  onIpc('exit-fullscreen', exitFullScreen);
  onIpc('clear-cache', clearCacheAndRestart);

  onIpc('context-menu-action', (_event, token, actionId) => {
    customContextMenu.handleAction(token, actionId);
  });
  onIpc('context-menu-dismiss', (_event, token) => {
    customContextMenu.handleDismiss(token);
  });

  onIpc('get-adblock-state', (event) => {
    event.sender.send('adblock-state', adblock.getState());
  });
  onIpc('set-adblock', (_event, enabled) => {
    adblock.setEnabled(enabled);
  });

  // The switch is stored at once, but the session keeps the mode it started
  // with until the browser restarts. Going back to that mode needs no restart.
  onIpc('set-web-compat-enabled', (_event, enabled) => {
    const next = !!enabled;
    if (next === preferences.getWebCompatEnabled()) {
      return;
    }
    preferences.setWebCompatEnabled(next);
    if (next !== getSessionEnabled()) {
      restartForWebCompatChange();
    }
  });

  // The downloads are cancelled by the list of the UI; the list hears about
  // it through the "downloads-changed" message like about everything else.
  onIpc('cancel-download', (_event, id) => {
    cancelDownload(Number(id));
  });
  onIpc('cancel-all-downloads', () => {
    cancelAllDownloads();
  });

  handleIpc('fetch-favicon', (_event, info = {}) => {
    const favicons = info && Array.isArray(info.favicons) ? info.favicons : [];
    const pageUrl = info && typeof info.pageUrl === 'string' ? info.pageUrl : '';
    return fetchFaviconDataUrl(favicons, pageUrl, getGuestSession());
  });
}

module.exports = {
  registerIpc
};
