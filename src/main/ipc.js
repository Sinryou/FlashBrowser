const fs = require('fs');
const path = require('path');
const { app, ipcMain, dialog } = require('electron');
const { preferences, t } = require('./preferences.js');
const {
  getMainWindow,
  getGuestSession,
  sendToWindow,
  toggleFullScreen,
  exitFullScreen
} = require('./browser-window.js');
const adblock = require('./adblock.js');
const { isSwfUrl, getRecordedSwfUrl } = require('./web-request.js');
const { clearCacheAndRestart } = require('./shortcuts.js');
const { applyLocaleChrome } = require('./menu.js');

const DOWNLOAD_START_TIMEOUT_MS = 15000;
const activeSwfDownloads = new Set();

function getUniqueFilePath(directory, rawName) {
  const sanitized = path.basename(rawName || 'download.swf').replace(/[<>:"/\\|?*]/g, '_') || 'download.swf';
  const ext = path.extname(sanitized);
  const stem = ext ? sanitized.slice(0, -ext.length) : sanitized;
  let candidate = path.join(directory, sanitized);
  let counter = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(directory, `${stem} (${counter})${ext}`);
    counter++;
  }
  return candidate;
}

function updateDownloadProgress(targetWindow) {
  if (!targetWindow || targetWindow.isDestroyed()) return;
  if (activeSwfDownloads.size === 0) {
    targetWindow.setProgressBar(-1);
    return;
  }
  let received = 0;
  let total = 0;
  let hasUnknownTotal = false;
  for (const item of activeSwfDownloads) {
    const itemTotal = item.getTotalBytes();
    if (itemTotal <= 0) {
      hasUnknownTotal = true;
      break;
    }
    received += item.getReceivedBytes();
    total += itemTotal;
  }
  targetWindow.setProgressBar(hasUnknownTotal || total <= 0 ? 2 : Math.min(1, received / total));
}

// Scoped SWF download on the guest session using a self-cleaning will-download
// listener with a start timeout, so failed requests or concurrent downloads
// cannot leak listeners.
function downloadSwf(targetWindow, url) {
  const session = getGuestSession();
  if (!session) {
    sendToWindow('toast', t('toast.swfSaveFailed'));
    return;
  }
  let settled = false;
  let timer = null;

  const cleanup = () => {
    if (settled) return;
    settled = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    session.removeListener('will-download', onWillDownload);
  };

  const onWillDownload = (_event, item) => {
    const chain = typeof item.getURLChain === 'function' ? item.getURLChain() : [];
    if (item.getURL() !== url && !chain.includes(url)) {
      return;
    }
    cleanup();

    const downloadsDir = app.getPath('downloads');
    let filename = item.getFilename() || 'download.swf';
    if (!path.extname(filename) && (isSwfUrl(url) || /shockwave-flash|futuresplash/i.test(item.getMimeType()))) {
      filename += '.swf';
    }
    const savePath = getUniqueFilePath(downloadsDir, filename);
    const savedName = path.basename(savePath);
    item.setSavePath(savePath);
    activeSwfDownloads.add(item);
    sendToWindow('toast', t('toast.swfSaving', { filename: savedName }));

    item.on('updated', () => {
      updateDownloadProgress(targetWindow);
    });
    item.once('done', (_doneEvent, state) => {
      activeSwfDownloads.delete(item);
      updateDownloadProgress(targetWindow);
      if (state === 'completed') {
        if (process.platform === 'darwin' && app.dock) {
          app.dock.downloadFinished(savePath);
        }
        sendToWindow('toast', t('toast.swfSaved', { filename: savedName }));
      } else if (state === 'interrupted') {
        console.error('SWF download interrupted:', url);
        sendToWindow('toast', t('toast.swfSaveFailed'));
      }
    });
  };

  session.on('will-download', onWillDownload);
  timer = setTimeout(() => {
    if (settled) return;
    cleanup();
    console.warn('Timed out waiting for SWF download to start:', url);
    sendToWindow('toast', t('toast.swfSaveFailed'));
  }, DOWNLOAD_START_TIMEOUT_MS);

  try {
    session.downloadURL(url);
  } catch (error) {
    cleanup();
    console.error('Failed to start SWF download:', error);
    sendToWindow('toast', t('toast.swfSaveFailed'));
  }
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
    let confirmed = false;
    try {
      const { response } = await dialog.showMessageBox(window, {
        type: 'warning',
        buttons: [t('dialog.cancel'), t('overlay.clearFavoritesAction')],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
        message: t('dialog.clearFavoritesTitle'),
        detail: t('dialog.clearFavoritesDetail', { count: favorites.length })
      });
      confirmed = response === 1;
    } catch (error) {
      console.error('Failed to ask for confirmation:', error);
      return;
    }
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

  onIpc('get-preferences', (event) => {
    event.returnValue = preferences.getSnapshot();
  });
  onIpc('set-language', (_event, language) => {
    preferences.setLanguage(language);
    applyLocaleChrome();
  });
  onIpc('set-theme', (_event, theme) => {
    preferences.setTheme(theme);
    const window = getMainWindow();
    if (window) {
      window.setBackgroundColor(preferences.getThemeBackgroundColor());
    }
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
    const targetWindow = getMainWindow();
    if (!targetWindow) return;
    downloadSwf(targetWindow, url);
  });

  onIpc('toggle-fullscreen', toggleFullScreen);
  onIpc('exit-fullscreen', exitFullScreen);
  onIpc('clear-cache', clearCacheAndRestart);

  onIpc('get-adblock-state', (event) => {
    event.sender.send('adblock-state', adblock.getState());
  });
  onIpc('set-adblock', (_event, enabled) => {
    adblock.setEnabled(enabled);
  });
}

module.exports = {
  registerIpc
};
