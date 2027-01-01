const { app } = require('electron');
const { spawn } = require('child_process');
const { t } = require('./preferences.js');
const {
  getMainWindow,
  getGuestSession,
  toggleFullScreen,
  flushWindowBounds,
  sendToWindow
} = require('./browser-window.js');
const { cancelAllDownloadsForExit } = require('./downloads.js');
const { confirmDialog } = require('./confirm-dialog.js');
const customContextMenu = require('./context-menu.js');

// Keyboard shortcuts of the browser window and of every page in it (the same
// function is attached to each webContents). Shortcuts that act on the page are
// passed on to the UI as an "app-command"; the ones the UI cannot do itself are
// handled here.
function handleBeforeInput(event, input) {
  if (!input || input.type !== 'keyDown') return;
  if (event && event.defaultPrevented) return;

  const key = input.key || '';
  // Compared in lower case: single characters, but also key names such as "F10".
  const lowerKey = key.toLowerCase();
  const mod = input.control || input.meta;
  const shift = input.shift;
  const alt = input.alt;

  if (key === 'F11' && !mod && !alt && !shift) {
    event.preventDefault();
    toggleFullScreen();
    return;
  }
  if (key === 'Escape' && !mod && !alt && !shift) {
    if (customContextMenu.hasPendingMenu()) {
      event.preventDefault();
      customContextMenu.hidePendingMenu();
      return;
    }
    const window = getMainWindow();
    if (window && window.isFullScreen()) {
      event.preventDefault();
      // Let the UI close any open dialog, menu, or settings overlay before exiting full screen.
      sendToWindow('app-command', 'escape');
    }
    return;
  }
  if (key === 'F5' && !mod && !alt && !shift) {
    event.preventDefault();
    sendToWindow('app-command', 'reload');
    return;
  }
  if (key === 'F12' && !mod && !alt && !shift) {
    event.preventDefault();
    sendToWindow('app-command', 'toggle-devtools');
    return;
  }
  if (alt && !mod && !shift) {
    if (key === 'ArrowLeft') {
      event.preventDefault();
      sendToWindow('app-command', 'back');
    } else if (key === 'ArrowRight') {
      event.preventDefault();
      sendToWindow('app-command', 'forward');
    }
    return;
  }
  if (alt || !mod) return;

  let command = null;
  if (key === 'Tab') {
    command = shift ? 'prev-tab' : 'next-tab';
  } else if (shift && lowerKey === 'i') {
    command = 'toggle-devtools';
  } else if (shift && lowerKey === 'q') {
    // Preserve the previous shortcut for opening a new tab.
    command = 'new-tab';
  } else if (shift && lowerKey === 'f10') {
    event.preventDefault();
    clearCacheAndRestart();
    return;
  } else if (!shift && lowerKey === 't') {
    command = 'new-tab';
  } else if (!shift && lowerKey === 'w') {
    command = 'close-tab';
  } else if (!shift && lowerKey === 'l') {
    command = 'focus-address';
  } else if (!shift && lowerKey === 'r') {
    command = 'reload';
  } else if (!shift && lowerKey === 'f') {
    command = 'find';
  } else if (key === '=' || key === '+' || key === 'Add') {
    command = 'zoom-in';
  } else if (key === '-' || key === '_' || key === 'Subtract') {
    command = 'zoom-out';
  } else if (!shift && key === '0') {
    command = 'zoom-reset';
  }
  if (!command) return;
  event.preventDefault();
  sendToWindow('app-command', command);
}

let isRestarting = false;

// Actions that end the session share the same confirmed restart: the cache is
// cleared, downloads are cancelled, the window bounds are saved, and the app is
// started again as a whole.
async function confirmAndRestart(titleKey, detailKey, confirmKey) {
  if (isRestarting) {
    return;
  }
  const window = getMainWindow();
  if (!window) {
    return;
  }
  isRestarting = true;
  try {
    // Restarting closes every tab, so the action is confirmed first.
    const confirmed = await confirmDialog(window, {
      type: 'question',
      buttons: [t('dialog.cancel'), t(confirmKey)],
      defaultId: 1,
      cancelId: 0,
      noLink: true,
      message: t(titleKey),
      detail: t(detailKey)
    });
    if (!confirmed) {
      return;
    }
    try {
      const guestSession = getGuestSession();
      await Promise.all([
        guestSession ? guestSession.clearCache() : Promise.resolve(),
        window.webContents.session.clearCache()
      ]);
    } catch (error) {
      console.error('Failed to clear cache:', error);
      return;
    }
    // app.exit() ends the app at once, so the downloads have to be cancelled
    // here: nothing of them may stay behind for the next start.
    await cancelAllDownloadsForExit();
    flushWindowBounds();
    relaunch();
    app.exit();
  } finally {
    isRestarting = false;
  }
}

// The one shortcut the UI cannot carry out: clearing the cache ends the session,
// so the browser restarts. Both the settings button and Ctrl+Shift+F10 end up here.
function clearCacheAndRestart() {
  return confirmAndRestart('dialog.clearCacheTitle', 'dialog.clearCacheDetail', 'dialog.clearCacheConfirm');
}

// The modern web compatibility switch is read at startup: changing it restarts
// the browser and refreshes the cache so responses are fetched for the new mode.
function restartForWebCompatChange() {
  return confirmAndRestart('dialog.webCompatRestartTitle', 'dialog.webCompatRestartDetail', 'dialog.webCompatRestartConfirm');
}

// What /bin/sh runs to start the AppImage again; the AppImage and the arguments
// follow as the parameters. The standard input is a pipe whose other end this
// instance holds, so the read returns only once this instance is gone: the two
// never run at once. What else the shell inherited is closed before that, for
// the descriptors of this instance would be handed on otherwise, among them the
// ones that keep its mount alive, and the mount has to be able to go away.
const APPIMAGE_RELAUNCH_SCRIPT = [
  'read starter',
  'exec 0</dev/null',
  'for entry in /proc/self/fd/*; do',
  '  fd=${entry##*/}',
  '  if [ "$fd" -gt 2 ] && [ -L "/proc/self/fd/$fd" ]; then eval "exec $fd>&-"; fi',
  'done',
  'exec "$@"'
].join('\n');

// Starts the app again, for this instance to exit right after. The lock of the
// single instance is released first: the new instance would otherwise find
// this one while it is still there, hand it its arguments, and quit. What runs
// from an AppImage is the program inside its mount, which goes away once the
// AppImage exits, so there the AppImage itself is started, with the arguments
// of this instance. app.relaunch() cannot do that: on Linux it starts the new
// program through a helper that carries "no new privileges", the AppImage
// inherits it, and its setuid fusermount can then not mount it ("Cannot mount
// AppImage, please check your FUSE setup").
function relaunch() {
  app.releaseSingleInstanceLock();
  if (process.platform === 'linux' && process.env.APPIMAGE) {
    const child = spawn(
      '/bin/sh',
      ['-c', APPIMAGE_RELAUNCH_SCRIPT, 'sh', process.env.APPIMAGE, ...process.argv.slice(1)],
      { detached: true, stdio: ['pipe', 'ignore', 'ignore'] }
    );
    child.unref();
    return;
  }
  app.relaunch();
}

module.exports = {
  handleBeforeInput,
  clearCacheAndRestart,
  restartForWebCompatChange
};
