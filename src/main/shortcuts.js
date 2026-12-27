const { app, dialog } = require('electron');
const { t } = require('./preferences.js');
const {
  getMainWindow,
  getGuestSession,
  toggleFullScreen,
  flushWindowBounds,
  sendToWindow
} = require('./browser-window.js');
const { cancelAllDownloadsForExit } = require('./downloads.js');

// Keyboard shortcuts of the browser window and of every page in it (the same
// function is attached to each webContents). Shortcuts that act on the page are
// passed on to the UI as an "app-command"; the ones the UI cannot do itself are
// handled here.
function handleBeforeInput(event, input) {
  if (!input || input.type !== 'keyDown') return;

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

let isClearingCache = false;

// The one shortcut the UI cannot carry out: clearing the cache ends the session,
// so the browser restarts. Both the settings button and Ctrl+Shift+F10 end up here.
async function clearCacheAndRestart() {
  if (isClearingCache) {
    return;
  }
  const window = getMainWindow();
  if (!window) {
    return;
  }
  isClearingCache = true;
  try {
    // Restarting closes every tab, so the action is confirmed first.
    let confirmed = false;
    try {
      const { response } = await dialog.showMessageBox(window, {
        type: 'question',
        buttons: [t('dialog.cancel'), t('dialog.clearCacheConfirm')],
        defaultId: 1,
        cancelId: 0,
        noLink: true,
        message: t('dialog.clearCacheTitle'),
        detail: t('dialog.clearCacheDetail')
      });
      confirmed = response === 1;
    } catch (error) {
      console.error('Failed to ask for confirmation:', error);
      return;
    }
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
    isClearingCache = false;
  }
}

// Starts the app again, for this instance to exit right after. The lock of the
// single instance is released first: the new instance would otherwise find
// this one while it is still there, hand it its arguments, and quit. What runs
// from an AppImage is the program inside its mount, which goes away once the
// AppImage exits, so there the AppImage itself is started.
function relaunch() {
  app.releaseSingleInstanceLock();
  app.relaunch(process.env.APPIMAGE ? { execPath: process.env.APPIMAGE } : {});
}

module.exports = {
  handleBeforeInput,
  clearCacheAndRestart
};
