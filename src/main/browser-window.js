const { BrowserWindow, screen, session } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');
const { preferences } = require('./preferences.js');
const { isAllowedAddress } = require('../shared/url-utils.js');

const UI_PARTITION = 'app-ui';

let mainWindow = null;
let flushWindowBoundsFn = null;
// Files handed over while the UI could not receive them yet: either the window
// did not exist, or its page had not finished loading.
let pendingOpenUrls = [];
let rendererReady = false;
// Whether the next full screen transition was started by the user, who then
// gets a notification for it.
let pendingFullscreenToast = null;

function getMainWindow() {
  return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
}

function getGuestSession() {
  return session.defaultSession || null;
}

// Sends to the browser UI page; dropped while there is none.
function sendToWindow(channel, ...args) {
  const window = getMainWindow();
  if (window) {
    window.webContents.send(channel, ...args);
  }
}

// Opens a file in a new tab of the browser UI, or keeps it until the UI can receive it.
function openUrlInWindow(url) {
  if (!url) return;
  const window = getMainWindow();
  if (!window || !rendererReady) {
    if (!pendingOpenUrls.includes(url)) {
      pendingOpenUrls.push(url);
    }
    return;
  }
  window.webContents.send('open-file', url);
  if (window.isMinimized()) window.restore();
  window.focus();
}

// The files that were kept while the UI was not there yet, if any.
function takePendingOpenUrls() {
  const urls = pendingOpenUrls;
  pendingOpenUrls = [];
  return urls;
}

function getBrowserUiUrl() {
  return pathToFileURL(path.join(__dirname, '..', 'renderer', 'browser.html')).href;
}

// The browser UI runs with Node.js integration. It must never navigate away
// from its own local page, open extra windows, or attach a guest webview with
// Node.js access, or remote content could inherit those privileges.
function hardenMainWindowContents(window) {
  const browserUiUrl = getBrowserUiUrl();
  const isOwnUiUrl = url => typeof url === 'string' && url.split('#')[0] === browserUiUrl;
  window.webContents.on('will-navigate', (event, url) => {
    if (!isOwnUiUrl(url)) {
      event.preventDefault();
    }
  });
  window.webContents.on('will-redirect', (event, url) => {
    if (!isOwnUiUrl(url)) {
      event.preventDefault();
    }
  });
  window.webContents.on('new-window', (event) => {
    event.preventDefault();
  });
  window.webContents.on('will-attach-webview', (event, webPreferences, params) => {
    // Guests run in the default session (separate from the UI partition) and
    // never get Node.js, the remote module, or a custom preload. The
    // compatibility script is injected through the guest session preloads instead.
    delete webPreferences.preload;
    delete webPreferences.preloadURL;
    delete webPreferences.partition;
    webPreferences.nodeIntegration = false;
    webPreferences.nodeIntegrationInSubFrames = false;
    webPreferences.enableRemoteModule = false;
    if (typeof params.src !== 'string' || !isAllowedAddress(params.src)) {
      event.preventDefault();
    }
  });
}

// initialOpenUrls, if any, are shown by the UI in its opening tabs.
function createMainWindow(initialOpenUrls = []) {
  const openUrls = Array.isArray(initialOpenUrls)
    ? initialOpenUrls.filter(url => typeof url === 'string' && url)
    : (initialOpenUrls ? [initialOpenUrls] : []);
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';
  const windowBounds = preferences.getWindowBounds();
  let { width, height } = windowBounds;
  // "isMax" is the field name of versions before 1.0.
  const isMax = !!(windowBounds.max || windowBounds.isMax);
  const isFullscreen = !!windowBounds.fullscreen;
  const savedX = windowBounds.x;
  const savedY = windowBounds.y;
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 100 || height < 100) {
    width = 1280;
    height = 720;
  }
  const windowOptions = {
    width: width,
    height: height,
    // Windows uses the in-page custom title bar, so the native frame must be
    // removed. macOS keeps its traffic lights via titleBarStyle; Linux keeps
    // the system title bar.
    frame: !isWin,
    ...(isMac ? { titleBarStyle: 'hidden' } : {}),
    show: false,
    autoHideMenuBar: true,
    backgroundColor: preferences.getThemeBackgroundColor(),
    webPreferences: {
      // electron-navigation and the window controls (window-controls.js) need
      // Node.js and the remote module in the page.
      // Run the UI in a dedicated partition so guest preloads, adblockers,
      // and webRequest hooks stay scoped to the guest session.
      partition: UI_PARTITION,
      nodeIntegration: true,
      webviewTag: true,
      plugins: true,
      contextIsolation: false,
      enableRemoteModule: true,
      // Files from the command line, or handed over before the window was
      // ready, reach the UI as "--open=<url>" at the end of its process.argv.
      additionalArguments: openUrls.map(url => `--open=${url}`)
    }
  };
  if (Number.isFinite(savedX) && Number.isFinite(savedY)) {
    const restoreBounds = { x: savedX, y: savedY, width, height };
    // A position on a display that is no longer attached would make the window unreachable.
    const isOnScreen = screen.getAllDisplays().some(display => {
      const area = display.workArea;
      return restoreBounds.x < area.x + area.width &&
        restoreBounds.x + restoreBounds.width > area.x &&
        restoreBounds.y < area.y + area.height &&
        restoreBounds.y + restoreBounds.height > area.y;
    });
    if (isOnScreen) {
      windowOptions.x = savedX;
      windowOptions.y = savedY;
    }
  }
  const window = new BrowserWindow(windowOptions);
  mainWindow = window;
  hardenMainWindowContents(window);
  if (!isMac) {
    window.setMenuBarVisibility(false);
  }

  let windowShown = false;
  let showFallbackTimer = null;
  const showWindow = () => {
    if (showFallbackTimer) {
      clearTimeout(showFallbackTimer);
      showFallbackTimer = null;
    }
    if (windowShown || window.isDestroyed()) return;
    windowShown = true;
    if (isMax) {
      window.maximize();
    }
    if (isFullscreen) {
      window.setFullScreen(true);
    }
    window.show();
  };

  window.on('closed', () => {
    if (showFallbackTimer) {
      clearTimeout(showFallbackTimer);
      showFallbackTimer = null;
    }
    flushWindowBoundsFn = null;
    rendererReady = false;
    mainWindow = null;
  });

  window.once('ready-to-show', showWindow);
  // Guard against compositors that never emit ready-to-show for hidden windows.
  showFallbackTimer = setTimeout(showWindow, 3000);

  // Electron 11 on Windows still reports the previous fullscreen value from
  // isFullScreen() inside these events, so send the target state explicitly.
  // Only user-initiated transitions get a toast notification.
  window.on('enter-full-screen', () => {
    const notify = pendingFullscreenToast === true;
    pendingFullscreenToast = null;
    sendFullscreenState(true, notify);
  });
  window.on('leave-full-screen', () => {
    const notify = pendingFullscreenToast === false;
    pendingFullscreenToast = null;
    sendFullscreenState(false, notify);
  });

  window.webContents.on('did-finish-load', () => {
    rendererReady = true;
    sendFullscreenState();
    if (pendingOpenUrls.length > 0) {
      const urls = pendingOpenUrls;
      pendingOpenUrls = [];
      for (const url of urls) {
        window.webContents.send('open-file', url);
      }
    }
  });

  // Keep the browser UI zoom within the same range as web page zoom.
  window.webContents.setVisualZoomLevelLimits(1, 5).catch((error) => console.error('Failed to set zoom limits:', error));
  // The zoom shortcuts only act on pages, so the browser UI itself always starts at 100%.
  window.webContents.zoomFactor = 1;

  trackWindowBounds(window);
  return window;
}

// Loads the browser UI page into the window. Separate from createMainWindow so
// that everything the page talks to at startup can be set up first.
function loadBrowserUi() {
  const window = getMainWindow();
  if (window) {
    window.loadURL(getBrowserUiUrl());
  }
}

// The color of the window behind its page, which the window gets when it is
// created and which follows the effective theme from then on.
function applyThemeBackgroundColor() {
  const window = getMainWindow();
  if (window) {
    window.setBackgroundColor(preferences.getThemeBackgroundColor());
  }
}

// The size, position and state of the window are stored for the next start. The
// size and position are only taken while the window is normal: a maximized or
// full screen window still remembers the bounds it had before.
function sameBounds(a, b) {
  return a.width === b.width &&
    a.height === b.height &&
    !!a.max === !!b.max &&
    !!a.fullscreen === !!b.fullscreen &&
    a.x === b.x &&
    a.y === b.y;
}

function trackWindowBounds(window) {
  let saveTimer = null;
  function saveWindowBounds(immediate) {
    if (window.isDestroyed()) return;
    const maximized = window.isMaximized();
    const fullscreen = window.isFullScreen();
    const minimized = window.isMinimized();
    const stored = preferences.getWindowBounds();
    let width = Number.isFinite(stored.width) ? stored.width : 1280;
    let height = Number.isFinite(stored.height) ? stored.height : 720;
    let x = Number.isFinite(stored.x) ? stored.x : null;
    let y = Number.isFinite(stored.y) ? stored.y : null;
    if (!maximized && !fullscreen && !minimized) {
      const bounds = window.getBounds();
      if (Number.isFinite(bounds.width) && Number.isFinite(bounds.height) && bounds.width >= 100 && bounds.height >= 100) {
        width = bounds.width;
        height = bounds.height;
        x = bounds.x;
        y = bounds.y;
      }
    }
    const nextBounds = { width, height, max: maximized, fullscreen };
    if (Number.isFinite(x) && Number.isFinite(y)) {
      nextBounds.x = x;
      nextBounds.y = y;
    }
    // Skip no-op events; on close always write synchronously so a pending
    // deferred save can never be lost when the app exits.
    if (!immediate && sameBounds(stored, nextBounds)) {
      return;
    }
    preferences.saveWindowBounds(nextBounds, immediate);
  }
  function scheduleSaveWindowBounds() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveWindowBounds(false);
    }, 250);
  }
  function flushSave() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    saveWindowBounds(true);
  }
  flushWindowBoundsFn = flushSave;
  window.on('resize', scheduleSaveWindowBounds);
  window.on('move', scheduleSaveWindowBounds);
  window.on('maximize', scheduleSaveWindowBounds);
  window.on('unmaximize', scheduleSaveWindowBounds);
  window.on('enter-full-screen', scheduleSaveWindowBounds);
  window.on('leave-full-screen', scheduleSaveWindowBounds);
  window.on('close', flushSave);
}

function flushWindowBounds() {
  if (flushWindowBoundsFn) {
    flushWindowBoundsFn();
  }
}

// ---- Full screen ----

// Tells the UI whether the window is in full screen, which then hides or shows the
// browser chrome. notify is only set for transitions the user started.
function sendFullscreenState(fullScreen, notify) {
  const window = getMainWindow();
  if (window) {
    const isFullScreen = typeof fullScreen === 'boolean' ? fullScreen : window.isFullScreen();
    window.webContents.send('fullscreen-state', isFullScreen, !!notify);
  }
}

function toggleFullScreen() {
  const window = getMainWindow();
  if (window) {
    const nextFullScreen = !window.isFullScreen();
    pendingFullscreenToast = nextFullScreen;
    window.setFullScreen(nextFullScreen);
  }
}

function exitFullScreen() {
  const window = getMainWindow();
  if (window && window.isFullScreen()) {
    pendingFullscreenToast = false;
    window.setFullScreen(false);
  }
}

module.exports = {
  createMainWindow,
  loadBrowserUi,
  applyThemeBackgroundColor,
  getMainWindow,
  getGuestSession,
  sendToWindow,
  openUrlInWindow,
  takePendingOpenUrls,
  toggleFullScreen,
  exitFullScreen,
  flushWindowBounds
};
