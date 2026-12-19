const { remote } = require('electron');

const WINDOW_ICON_SIZES = [
  [10, '1x'],
  [12, '1.25x'],
  [15, '1.5x'],
  [15, '1.75x'],
  [20, '2x'],
  [20, '2.25x'],
  [24, '2.5x'],
  [30, '3x'],
  [30, '3.5x']
];

function appendWindowIcon(buttonId, iconPrefix) {
  const button = document.getElementById(buttonId);
  if (!button) return;
  const img = document.createElement('img');
  img.className = 'icon';
  img.alt = '';
  img.draggable = false;
  img.srcset = WINDOW_ICON_SIZES.map(([size, scale]) => `assets/icons/${iconPrefix}-w-${size}.png ${scale}`).join(', ');
  button.appendChild(img);
}

// The window controls that are part of the page only exist on Windows, where
// the main process removes the native frame. Only macOS keeps a left inset in
// the tab strip for its native traffic lights.
function init() {
  const dragSpacer = document.getElementById('titlebar-spacer');

  if (process.platform === 'win32') {
    document.body.classList.add('win-platform');
    // Inject the Windows title-bar icons only on Windows so Linux/macOS builds
    // can omit assets/icons without triggering missing-resource requests.
    appendWindowIcon('min-button', 'min');
    appendWindowIcon('max-button', 'max');
    appendWindowIcon('restore-button', 'restore');
    appendWindowIcon('close-button', 'close');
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
