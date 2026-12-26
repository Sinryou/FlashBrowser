const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { t } = require('./preferences.js');
const { getMainWindow, getGuestSession, sendToWindow } = require('./browser-window.js');

const DOWNLOAD_START_TIMEOUT_MS = 15000;
// The downloads that are running, for the progress of the window.
const activeDownloads = new Set();

// A path in the directory that is free, named after the given file.
function getUniqueFilePath(directory, name) {
  const sanitized = path.basename(name || 'download').replace(/[<>:"/\\|?*]/g, '_') || 'download';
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
  if (activeDownloads.size === 0) {
    targetWindow.setProgressBar(-1);
    return;
  }
  let received = 0;
  let total = 0;
  let hasUnknownTotal = false;
  for (const item of activeDownloads) {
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

// Downloads an address of a page from the session of the pages, on a
// self-cleaning will-download listener with a start timeout, so failed requests
// or concurrent downloads cannot leak listeners.
//   name     turns the name the server suggests into the one to save under
//   saveAs   the file goes where the user chooses in the save dialog, which
//            the download shows by itself; without it, the file is written
//            into the downloads directory without asking
//   title    the title of the save dialog
// The user is told about the outcome by a notification.
function downloadUrl(targetWindow, url, options = {}) {
  const session = getGuestSession();
  if (!session) {
    sendToWindow('toast', t('toast.saveFailed'));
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

    if (options.saveAs) {
      // A download without a save path asks for one. Electron proposes the
      // directory that was last saved to, or the downloads directory, so only
      // the dialog itself is set up here: the window it belongs to, and a
      // title, because without one the dialog shows the address of the file.
      item.setSaveDialogOptions({ window: targetWindow, title: options.title });
    } else {
      const suggested = item.getFilename();
      const savePath = getUniqueFilePath(app.getPath('downloads'),
        options.name ? options.name(suggested, item) : suggested);
      item.setSavePath(savePath);
      sendToWindow('toast', t('toast.saving', { filename: path.basename(savePath) }));
    }

    item.on('updated', () => {
      // A download is running from its first update on. One that still waits
      // for its save dialog is not part of the progress.
      activeDownloads.add(item);
      updateDownloadProgress(targetWindow);
    });
    item.once('done', (_doneEvent, state) => {
      activeDownloads.delete(item);
      updateDownloadProgress(targetWindow);
      if (state === 'completed') {
        const savePath = item.getSavePath();
        if (process.platform === 'darwin' && app.dock) {
          app.dock.downloadFinished(savePath);
        }
        sendToWindow('toast', t('toast.saved', { filename: path.basename(savePath) || item.getFilename() }));
      } else if (state === 'interrupted') {
        console.error('Download interrupted:', url);
        sendToWindow('toast', t('toast.saveFailed'));
      }
    });
  };

  session.on('will-download', onWillDownload);
  timer = setTimeout(() => {
    if (settled) return;
    cleanup();
    console.warn('Timed out waiting for the download to start:', url);
    sendToWindow('toast', t('toast.saveFailed'));
  }, DOWNLOAD_START_TIMEOUT_MS);

  try {
    session.downloadURL(url);
  } catch (error) {
    cleanup();
    console.error('Failed to start the download:', error);
    sendToWindow('toast', t('toast.saveFailed'));
  }
}

// "Save Image As…" of the menu of a page: the image goes where the user
// chooses in the save dialog.
function saveImageAs(url) {
  const window = getMainWindow();
  if (!window || typeof url !== 'string' || !url) return;
  downloadUrl(window, url, { saveAs: true, title: t('dialog.saveImageAs') });
}

module.exports = {
  downloadUrl,
  saveImageAs
};
