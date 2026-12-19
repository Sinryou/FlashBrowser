const { remote } = require('electron');

// The window controls that are part of the page only exist on Windows, where
// the main process removes the native frame. Every platform that keeps its
// native title bar gets the same inset on the left of the tab strip.
function init() {
  const dragSpacer = document.getElementById('titlebar-spacer');

  if (process.platform === 'win32') {
    document.body.classList.add('win-platform');
    const win = remote.getCurrentWindow();
    document.getElementById('min-button').addEventListener('click', () => win.minimize());
    document.getElementById('max-button').addEventListener('click', () => win.maximize());
    document.getElementById('restore-button').addEventListener('click', () => win.unmaximize());
    document.getElementById('close-button').addEventListener('click', () => win.close());
    // The maximize button turns into a restore button while the window is maximized.
    const syncMaximized = () => {
      document.body.classList.toggle('maximized', win.isMaximized());
    };
    win.on('maximize', syncMaximized);
    win.on('unmaximize', syncMaximized);
    syncMaximized();
  } else if (process.platform === 'darwin') {
    // Only macOS renders traffic-light window controls inside the tab strip area.
    document.body.classList.add('mac-platform');
  }
  dragSpacer.addEventListener('dblclick', handleDoubleClick);
}

// A double click on the drag region follows the system preference on macOS and
// toggles maximization everywhere else.
function handleDoubleClick() {
  try {
    const win = remote.getCurrentWindow();
    if (process.platform === 'darwin') {
      const doubleClickAction = remote.systemPreferences.getUserDefault('AppleActionOnDoubleClick', 'string');
      if (doubleClickAction === 'Minimize') {
        win.minimize();
        return;
      }
    }
    if (win.isMaximized()) {
      win.unmaximize();
    } else {
      win.maximize();
    }
  } catch (error) {
    console.error('Error handling double click:', error);
  }
}

module.exports = { init };
