const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { t } = require('./preferences.js');
const { getMainWindow, getGuestSession, sendToWindow } = require('./browser-window.js');

const DOWNLOAD_START_TIMEOUT_MS = 15000;
// Chromium resumes many an interrupted download by itself, which shows as the
// update right after the interruption. Only one that stays is a failure.
const INTERRUPT_GRACE_MS = 2000;
// How long a finished download stays in the list for its outcome to be seen.
const FINISHED_LINGER_MS = 3000;
// Cancelling is normally done at once; this is only so that quitting never
// waits forever on a download that does not report back.
const CANCEL_TIMEOUT_MS = 3000;
// Chromium removes the file of a cancelled download on one of its own
// threads, and not necessarily before it reports the cancellation. This is
// how long that is given before what is still there is removed here.
const PARTIAL_REMOVAL_DELAY_MS = 500;
// A file carries this extension while it is being downloaded, so that an
// unfinished file is never taken for a finished one.
const PARTIAL_EXTENSION = '.part';

// The downloads of the pages' session, by their DownloadItem: the ones that
// run, and the finished ones that are shown a moment longer. Nothing of them
// is stored: when the app is gone, so is the list.
const entries = new Map();
// The downloads the app asked for (save SWF, save image as) until Chromium
// reports them, in the order they were asked for. Chromium tells the same URL
// for all of them, so they can only be matched in that order.
const pendingRequests = [];
// Partial files of downloads that were cancelled; Chromium removes them on
// its own, and what is still there a moment later is removed here.
const pendingRemovals = new Set();
let nextId = 1;
// Set when the app is about to exit or restart: from then on a download that
// turns up is cancelled at once instead of being started.
let isExiting = false;
let cancelAllPromise = null;

function notifySaveFailed() {
  sendToWindow('toast', t('toast.saveFailed'));
}

// The final paths that running downloads already have. Chromium creates the
// file a moment after the download starts, so for downloads that start
// together the file system alone would give them all the same name; Chromium
// would then move all but the first to a name of its own that nothing here
// gets to see.
function isReserved(filePath) {
  for (const entry of entries.values()) {
    if (entry.finalPath === filePath) return true;
  }
  return false;
}

// A path in the directory that is free, named after the given file. Chromium
// overwrites a file that is already there, so this has to be checked here.
// What is left of an earlier download under the partial extension counts as
// taken as well.
function getUniqueFilePath(directory, name) {
  const sanitized = path.basename(name || 'download').replace(/[<>:"/\\|?*]/g, '_') || 'download';
  const ext = path.extname(sanitized);
  const stem = ext ? sanitized.slice(0, -ext.length) : sanitized;
  const isTaken = candidate => fs.existsSync(candidate) || fs.existsSync(candidate + PARTIAL_EXTENSION) || isReserved(candidate);
  let candidate = path.join(directory, sanitized);
  let counter = 1;
  while (isTaken(candidate)) {
    candidate = path.join(directory, `${stem} (${counter})${ext}`);
    counter++;
  }
  return candidate;
}

// ---- The list the UI shows ----

function getSnapshot() {
  const list = [];
  for (const entry of entries.values()) {
    list.push({
      id: entry.id,
      filename: entry.filename,
      url: entry.url,
      state: entry.state,
      received: entry.received,
      total: entry.total
    });
  }
  return list;
}

function isRunning(entry) {
  return !entry.finished;
}

// The window shows how far the downloads of the list are, all together. A
// download whose size is not known makes the total unknown.
function updateTaskbarProgress() {
  const window = getMainWindow();
  if (!window || window.isDestroyed()) return;
  const downloading = [...entries.values()].filter(entry => isRunning(entry) && entry.state === 'progressing');
  if (downloading.length === 0) {
    window.setProgressBar(-1);
    return;
  }
  let received = 0;
  let total = 0;
  let hasUnknownTotal = false;
  for (const entry of downloading) {
    if (entry.total > 0) {
      received += entry.received;
      total += entry.total;
    } else {
      hasUnknownTotal = true;
    }
  }
  window.setProgressBar(hasUnknownTotal || total <= 0 ? 2 : Math.min(1, received / total));
}

function emitChange() {
  sendToWindow('downloads-changed', getSnapshot());
  updateTaskbarProgress();
}

function clearTimer(entry, key) {
  if (entry[key]) {
    clearTimeout(entry[key]);
    entry[key] = null;
  }
}

// Tells cancelAllDownloads() that this download is over. Each entry reports
// once, whichever way it ends.
function reportGone(entry) {
  const onGone = entry.onGone;
  entry.onGone = null;
  if (onGone) onGone();
}

function removeEntry(entry) {
  clearTimer(entry, 'interruptTimer');
  clearTimer(entry, 'lingerTimer');
  clearTimer(entry, 'failureTimer');
  entries.delete(entry.item);
  reportGone(entry);
  emitChange();
}

// A download that ended shows its outcome for a moment, then leaves the list.
function finishEntry(entry, state) {
  clearTimer(entry, 'interruptTimer');
  clearTimer(entry, 'failureTimer');
  entry.finished = true;
  entry.state = state;
  if (state === 'completed' && entry.total > 0) {
    entry.received = entry.total;
  }
  reportGone(entry);
  entry.lingerTimer = setTimeout(() => removeEntry(entry), FINISHED_LINGER_MS);
  emitChange();
}

// ---- What the downloads report ----

// An interruption that stays is a failure. What Chromium kept of the file is
// removed by cancelling the download, which reports a cancellation that
// onDone() tells apart by this flag.
function failEntry(entry) {
  if (entry.finished) return;
  clearTimer(entry, 'interruptTimer');
  entry.failed = true;
  console.error('Download interrupted:', entry.url);
  notifySaveFailed();
  try {
    entry.item.cancel();
  } catch (error) {
    console.error('Failed to cancel the interrupted download:', error);
  }
  // The cancellation normally reports itself and ends the entry; this makes
  // sure the entry goes even if it does not.
  entry.failureTimer = setTimeout(() => {
    if (!entry.finished) finishEntry(entry, 'interrupted');
  }, 100);
}

function onUpdated(entry, state) {
  if (entry.finished) return;
  entry.received = entry.item.getReceivedBytes();
  entry.total = entry.item.getTotalBytes();
  if (state === 'interrupted') {
    if (!entry.interruptTimer) {
      entry.interruptTimer = setTimeout(() => failEntry(entry), INTERRUPT_GRACE_MS);
    }
  } else {
    clearTimer(entry, 'interruptTimer');
    if (entry.state === 'choosing') {
      // Chromium passes on the path of the save dialog through the save path,
      // so until the user chose one there is nothing here yet.
      const savePath = entry.item.getSavePath();
      if (!savePath) {
        emitChange();
        return;
      }
      entry.savePath = savePath;
      entry.filename = path.basename(savePath);
    }
    entry.state = 'progressing';
  }
  emitChange();
}

function completeEntry(entry) {
  if (entry.finalPath) {
    // The name was free when the download started; if it got taken since, the
    // file gets the next free one rather than overwriting anything. Renaming
    // over a file that is there replaces it on every platform, without any
    // error, so the name has to be checked before the file is renamed.
    let target = entry.finalPath;
    try {
      if (fs.existsSync(target)) {
        target = getUniqueFilePath(path.dirname(target), path.basename(target));
      }
      fs.renameSync(entry.savePath, target);
    } catch (error) {
      try {
        target = getUniqueFilePath(path.dirname(target), path.basename(target));
        fs.renameSync(entry.savePath, target);
      } catch (retryError) {
        console.error('Failed to rename the downloaded file:', retryError);
        notifySaveFailed();
        finishEntry(entry, 'interrupted');
        return;
      }
    }
    entry.finalPath = target;
    entry.savePath = target;
    entry.filename = path.basename(target);
  }
  if (process.platform === 'darwin' && app.dock) {
    app.dock.downloadFinished(entry.savePath);
  }
  sendToWindow('toast', t('toast.saved', { filename: entry.filename }));
  finishEntry(entry, 'completed');
}

// What a cancelled download left of its file. Only downloads without a save
// dialog have a file of their own here (see PARTIAL_EXTENSION); where a save
// dialog put a file is up to Chromium to remove, and it does. The paths stay
// in pendingRemovals until they are gone, so that they are also removed when
// the app exits in the meantime.
function unlinkIfExists(filePath) {
  try {
    fs.unlinkSync(filePath);
  } catch (error) {
    // Nothing is there any more, or the file is still being closed: Chromium
    // has removed it, or removes it in a moment.
  }
}

function removePartialFileLater(entry) {
  if (!entry.finalPath || !entry.savePath) return;
  const filePath = entry.savePath;
  pendingRemovals.add(filePath);
  setTimeout(() => {
    pendingRemovals.delete(filePath);
    unlinkIfExists(filePath);
  }, PARTIAL_REMOVAL_DELAY_MS);
}

// "done" is the end of a download: Chromium reports it when a download is
// complete or cancelled, also when the app is exiting. An interruption is not
// an end (the download could be resumed), so that comes through onUpdated().
function onDone(entry, state) {
  if (entry.finished) return;
  clearTimer(entry, 'interruptTimer');
  if (state === 'completed' && !entry.failed) {
    completeEntry(entry);
    return;
  }
  // Cancelled: by the user, by a dismissed save dialog, or because the app is
  // exiting. Nothing of the download is to stay, so the entry goes at once and
  // what is left of the file follows.
  removePartialFileLater(entry);
  if (entry.failed) {
    finishEntry(entry, 'interrupted');
  } else {
    removeEntry(entry);
  }
}

function cancelEntry(entry) {
  clearTimer(entry, 'interruptTimer');
  try {
    // Removes what there is of the file, and reports the cancellation.
    entry.item.cancel();
  } catch (error) {
    console.error('Failed to cancel the download:', error);
    removeEntry(entry);
  }
}

function takePendingRequest(item) {
  const url = item.getURL();
  const chain = typeof item.getURLChain === 'function' ? item.getURLChain() : [];
  const index = pendingRequests.findIndex(request => request.url === url || chain.includes(request.url));
  return index === -1 ? null : pendingRequests.splice(index, 1)[0];
}

// Every download of the pages' session comes through here, whether the app or
// a page started it. One listener for all of them: Electron calls every
// listener there is for each download, so listeners that come and go with
// single downloads would also catch the downloads of each other.
function onWillDownload(_event, item) {
  if (isExiting) {
    // Without a save path Electron would still ask where to put the file.
    item.setSavePath(path.join(app.getPath('temp'), `flashbrowser-download-${Date.now()}.part`));
    item.cancel();
    return;
  }
  const request = takePendingRequest(item);
  const entry = {
    id: nextId++,
    item,
    url: item.getURL(),
    filename: item.getFilename(),
    state: 'progressing',
    received: 0,
    total: 0,
    savePath: '',
    finalPath: '',
    finished: false,
    failed: false,
    interruptTimer: null,
    lingerTimer: null,
    failureTimer: null,
    onGone: null
  };
  entries.set(item, entry);

  if (request && !request.options.saveAs) {
    clearTimeout(request.timer);
    // Without a dialog the file goes into the downloads directory. It is
    // written under its name and the partial extension, and only gets its
    // final name once it is complete.
    const name = request.options.name ? request.options.name(entry.filename, item) : entry.filename;
    entry.finalPath = getUniqueFilePath(app.getPath('downloads'), name);
    entry.savePath = entry.finalPath + PARTIAL_EXTENSION;
    entry.filename = path.basename(entry.finalPath);
    item.setSavePath(entry.savePath);
  } else {
    // A download the user has to give a place: "Save Image As…", or one that
    // a page started, which the user gets to see before anything is written.
    entry.state = 'choosing';
    const dialogOptions = { window: getMainWindow() };
    if (request) {
      clearTimeout(request.timer);
      if (request.options.window) dialogOptions.window = request.options.window;
      if (request.options.title) dialogOptions.title = request.options.title;
    }
    item.setSaveDialogOptions(dialogOptions);
  }

  item.on('updated', (_event, state) => onUpdated(entry, state));
  item.once('done', (_event, state) => onDone(entry, state));
  emitChange();
}

// Has to run once the session exists and before the UI can ask for anything.
function registerDownloads() {
  const session = getGuestSession();
  if (!session) return;
  session.on('will-download', onWillDownload);
}

// ---- What the app and the UI ask for ----

// Downloads an address from the session of the pages.
//   name     turns the name the server suggests into the one to save under
//   saveAs   the file goes where the user chooses in the save dialog that the
//            download shows by itself; without it, the file is written into
//            the downloads directory without asking
//   title    the title of the save dialog
// The outcome is reported by a notification, and the download shows in the
// list of the UI either way.
function downloadUrl(targetWindow, url, options = {}) {
  const session = getGuestSession();
  if (!session) {
    notifySaveFailed();
    return;
  }
  const request = {
    url,
    options: { ...options, window: targetWindow },
    timer: null
  };
  request.timer = setTimeout(() => {
    const index = pendingRequests.indexOf(request);
    if (index !== -1) pendingRequests.splice(index, 1);
    console.warn('Timed out waiting for the download to start:', url);
    notifySaveFailed();
  }, DOWNLOAD_START_TIMEOUT_MS);
  pendingRequests.push(request);
  try {
    session.downloadURL(url);
  } catch (error) {
    clearTimeout(request.timer);
    pendingRequests.splice(pendingRequests.indexOf(request), 1);
    console.error('Failed to start the download:', error);
    notifySaveFailed();
  }
}

// "Save Image As…" of the menu of a page: the image goes where the user
// chooses in the save dialog.
function saveImageAs(url) {
  const window = getMainWindow();
  if (!window || typeof url !== 'string' || !url) return;
  downloadUrl(window, url, { saveAs: true, title: t('dialog.saveImageAs') });
}

// Whether anything of the downloads is still outstanding: one that runs, one
// that was asked for and has not started yet, or the file of one that was
// cancelled a moment ago.
function hasUnfinishedDownloads() {
  return pendingRequests.length > 0 || pendingRemovals.size > 0 || [...entries.values()].some(isRunning);
}

function cancelDownload(id) {
  for (const entry of entries.values()) {
    if (entry.id === id && isRunning(entry)) {
      cancelEntry(entry);
      return;
    }
  }
}

// Cancels every download that runs, and resolves once they are all gone.
function cancelAllDownloads() {
  if (cancelAllPromise) return cancelAllPromise;
  for (const request of pendingRequests.splice(0)) {
    clearTimeout(request.timer);
  }
  const running = [...entries.values()].filter(isRunning);
  if (running.length === 0) return Promise.resolve();
  let settle;
  cancelAllPromise = new Promise(resolve => {
    settle = resolve;
  }).finally(() => {
    cancelAllPromise = null;
  });
  let remaining = running.length;
  const timer = setTimeout(settle, CANCEL_TIMEOUT_MS);
  const gone = () => {
    remaining--;
    if (remaining === 0) {
      clearTimeout(timer);
      settle();
    }
  };
  for (const entry of running) {
    entry.onGone = gone;
    cancelEntry(entry);
  }
  return cancelAllPromise;
}

// Before the app exits or restarts. From now on nothing new starts, and what
// is running is cancelled, which removes the partial files: a download never
// outlives the browser, and leaves nothing behind. Resolves once the files are
// gone, so that the process cannot end before that.
async function cancelAllDownloadsForExit() {
  isExiting = true;
  await cancelAllDownloads();
  await new Promise(resolve => setTimeout(resolve, PARTIAL_REMOVAL_DELAY_MS));
  for (const filePath of pendingRemovals) {
    unlinkIfExists(filePath);
  }
  pendingRemovals.clear();
}

module.exports = {
  registerDownloads,
  downloadUrl,
  saveImageAs,
  hasUnfinishedDownloads,
  cancelDownload,
  cancelAllDownloads,
  cancelAllDownloadsForExit
};
