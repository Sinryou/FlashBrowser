const {
  app,
  BrowserWindow,
  Menu,
  dialog,
  ipcMain,
  screen
} = require('electron');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const Store = require('./store.js');
const getFlashVersion = require('./flashversion.js');
const contextMenu = require('electron-context-menu');
const {
  normalizeLanguagePreference,
  resolveLocale,
  createTranslator
} = require('./locales.js');
const swfByWebContents = new Map();
function isSwfUrl(url) {
  return typeof url === 'string' && /\.swf(?:[?#]|$)/i.test(url);
}

function getContentLength(details) {
  const headers = details.responseHeaders || {};
  const name = Object.keys(headers).find(key => key.toLowerCase() === 'content-length');
  if (!name) return -1;
  const value = Array.isArray(headers[name]) ? headers[name][0] : headers[name];
  const length = parseInt(value, 10);
  return Number.isFinite(length) ? length : -1;
}

function outranksSwf(candidate, current) {
  if (candidate.isMainFrame !== current.isMainFrame) {
    return candidate.isMainFrame;
  }
  if (candidate.isMainFrame) {
    // A redirect chain: the last request is the document that gets shown.
    return true;
  }
  // The size is only known once the response headers have arrived.
  if (candidate.size < 0) return current.size < 0;
  if (current.size < 0) return true;
  return candidate.size > current.size;
}

// Remembers the SWF that "Save SWF" downloads for a tab. When the tab shows an SWF
// directly, that document wins; otherwise the largest SWF the page loaded is kept,
// so that preloaders and ad banners do not replace the game. The request made by
// the download itself carries the same URL, so it only refreshes the size.
function recordSwf(details) {
  if (!details || typeof details.webContentsId !== 'number') return;
  if (!/^(https?:|file:)/i.test(details.url || '')) return;
  const id = details.webContentsId;
  const isMainFrame = details.resourceType === 'mainFrame';
  const size = getContentLength(details);
  const current = swfByWebContents.get(id);
  if (current && current.url === details.url) {
    if (size >= 0) {
      current.size = size;
    }
    return;
  }
  if (!current || outranksSwf({ url: details.url, isMainFrame, size }, current)) {
    swfByWebContents.set(id, { url: details.url, isMainFrame, size });
  }
}
const { download } = require('electron-dl');
const contextMenuOptions = {
  showSaveImageAs: true,
  labels: {}
};
contextMenu(contextMenuOptions);

let mainWindow;
let pendingOpenUrl = null;
let rendererReady = false;
let pendingFullscreenToast = null;

function toSwfUrl(input, cwd) {
  if (typeof input !== 'string') return null;
  let value = input.trim();
  if (!value) return null;
  value = value.replace(/^FlashBrowser:/i, '');
  if (/^https?:\/\//i.test(value)) {
    return /\.swf(?:[?#].*)?$/i.test(value) ? value : null;
  }
  if (/^file:\/\//i.test(value)) {
    return /\.swf(?:[?#].*)?$/i.test(value) ? value : null;
  }
  const pathOnly = value.split(/[?#]/)[0];
  if (!/\.swf$/i.test(pathOnly)) return null;
  return pathToFileURL(path.resolve(cwd || process.cwd(), pathOnly)).href;
}

function findSwfArgument(argv, cwd) {
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg || arg.startsWith('-') || arg === '.' || arg === __dirname) continue;
    const swfUrl = toSwfUrl(arg, cwd);
    if (swfUrl) return swfUrl;
  }
  return null;
}

function openUrlInWindow(url) {
  if (!url) return;
  if (!mainWindow || mainWindow.isDestroyed() || !rendererReady) {
    pendingOpenUrl = url;
    return;
  }
  mainWindow.webContents.send('open-file', url);
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.focus();
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
    const swfUrl = findSwfArgument(commandLine, workingDirectory);
    if (swfUrl) openUrlInWindow(swfUrl);
  });
}

let pluginName = null; // put the right flash plugin in depending on the operating system.
switch (process.platform) {
  case 'win32':
    if (process.arch === 'ia32' || process.arch === 'x64') {
      pluginName = 'flashver/pepflashplayer.dll';
    }
    break;
  case 'linux':
    if (process.arch === 'ia32' || process.arch === 'x64') {
      pluginName = 'flashver/libpepflashplayer.so';
    }

    // SECURITY NOTE: no-sandbox is required for PPAPI Flash plugin support on Linux
    // This reduces security isolation. Only run in isolated/VM environment.
    app.commandLine.appendSwitch('no-sandbox');
    break;
  case 'darwin':
    pluginName = 'flashver/PepperFlashPlayer.plugin';
    break;
}
app.commandLine.appendSwitch("disable-renderer-backgrounding");
if (process.platform !== "darwin") {
  app.commandLine.appendSwitch('high-dpi-support', "1");
}
if (!app.isPackaged) {
  app.commandLine.appendSwitch('enable-logging');
  app.commandLine.appendSwitch('log-level', '4');
}

// SECURITY NOTE: Load PPAPI Flash plugin with error handling
try {
  // 基础资源路径：开发环境用 __dirname，打包后用 process.resourcesPath
  const baseResourcesPath = app.isPackaged ? process.resourcesPath : __dirname;
  const pluginPath = path.join(baseResourcesPath, pluginName);
  // 版本号只决定浏览器向网页报告的 Flash 版本（Electron 11 不会自己读插件文件，不传则报告 11.2.999.999）。
  // 各平台插件版本并不相同，所以从实际文件读取
  const flashVersion = getFlashVersion(pluginPath);
  if (flashVersion) {
    app.commandLine.appendSwitch('ppapi-flash-path', pluginPath);
    app.commandLine.appendSwitch('ppapi-flash-version', flashVersion);
    console.log(`Flash plugin loaded from: ${pluginPath} (version ${flashVersion})`);
  } else {
    console.warn(`Flash plugin not found: ${pluginPath}`);
  }
} catch (error) {
  console.error('Failed to load Flash plugin:', error);
}
// SECURITY WARNING: The following flags reduce security isolation and are required for Flash
// - disable-site-isolation-trials: Required for PPAPI plugin content access
// - no-sandbox: Required for PPAPI plugin loading (reduces process isolation)
// - ignore-certificate-errors: Allows Flash content on sites with invalid certificates
// - allow-insecure-localhost: Allows local Flash development
// RECOMMENDATION: Only use this application in an isolated VM or sandbox environment
app.commandLine.appendSwitch('disable-site-isolation-trials');
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('ignore-certificate-errors', 'true');
app.commandLine.appendSwitch('allow-insecure-localhost', 'true');

let sendWindow = (identifier, ...args) => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(identifier, ...args);
  }
};

const store = new Store({
  configName: 'user-preferences',
  defaults: {
    windowBounds: { width: 1280, height: 720, max: false, fullscreen: false },
    adblockEnabled: false,
    language: 'auto',
    theme: 'dark',
    showBookmarksBar: true
  }
});

function normalizeThemePreference(value) {
  return value === 'light' ? 'light' : 'dark';
}

function getThemePreference() {
  return normalizeThemePreference(store.get('theme'));
}

function getThemeBackgroundColor() {
  return getThemePreference() === 'light' ? '#f8f9fa' : '#202124';
}

function getShowBookmarksBar() {
  return store.get('showBookmarksBar') !== false;
}

function getLanguagePreference() {
  return normalizeLanguagePreference(store.get('language'));
}

function getEffectiveLocale(preference) {
  const value = preference === undefined ? getLanguagePreference() : normalizeLanguagePreference(preference);
  return resolveLocale(value, app.getLocale());
}

function t(key, vars) {
  return createTranslator(getEffectiveLocale())(key, vars);
}

const CONTEXT_MENU_LABEL_KEYS = {
  learnSpelling: 'contextMenu.learnSpelling',
  lookUpSelection: 'contextMenu.lookUpSelection',
  searchWithGoogle: 'contextMenu.searchWithGoogle',
  cut: 'contextMenu.cut',
  copy: 'contextMenu.copy',
  paste: 'contextMenu.paste',
  selectAll: 'contextMenu.selectAll',
  saveImage: 'contextMenu.saveImage',
  saveImageAs: 'contextMenu.saveImageAs',
  saveVideo: 'contextMenu.saveVideo',
  saveVideoAs: 'contextMenu.saveVideoAs',
  copyImage: 'contextMenu.copyImage',
  copyImageAddress: 'contextMenu.copyImageAddress',
  copyVideoAddress: 'contextMenu.copyVideoAddress',
  copyLink: 'contextMenu.copyLink',
  saveLinkAs: 'contextMenu.saveLinkAs',
  inspect: 'contextMenu.inspect',
  services: 'contextMenu.services'
};

function updateContextMenuLabels() {
  for (const [id, key] of Object.entries(CONTEXT_MENU_LABEL_KEYS)) {
    contextMenuOptions.labels[id] = t(key);
  }
}

const ADBLOCK_CACHE_FILE = 'adblock-engine.bin';
const ADBLOCK_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

let adblocker = null;
let adblockLoadPromise = null;
let adblockRefreshPromise = null;
// The engine that is filtering the requests of the session, null while blocking is off.
let sessionBlocker = null;
let adblockState = { enabled: false, status: 'disabled', message: '' };

function updateAdblockState(patch) {
  adblockState = { ...adblockState, ...patch };
  sendWindow('adblock-state', { ...adblockState });
}

function getAdblockCachePath() {
  return path.join(app.getPath('userData'), ADBLOCK_CACHE_FILE);
}

async function fetchAdblockerFromNetwork() {
  const { ElectronBlocker } = require('@cliqz/adblocker-electron');
  const { fetch } = require('cross-fetch');
  return ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
}

async function saveAdblockCache(blocker) {
  const cachePath = getAdblockCachePath();
  const tmpPath = `${cachePath}.${process.pid}.tmp`;
  try {
    const serialized = Buffer.from(blocker.serialize());
    await fs.promises.mkdir(path.dirname(cachePath), { recursive: true });
    await fs.promises.writeFile(tmpPath, serialized);
    await fs.promises.rename(tmpPath, cachePath);
  } catch (error) {
    console.error('Failed to save ad blocker cache:', error);
    try {
      await fs.promises.unlink(tmpPath);
    } catch (cleanupError) {
      // Nothing to clean up.
    }
  }
}

async function readAdblockCache() {
  const cachePath = getAdblockCachePath();
  let data;
  let stat;
  try {
    [data, stat] = await Promise.all([
      fs.promises.readFile(cachePath),
      fs.promises.stat(cachePath)
    ]);
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      console.warn('Failed to read ad blocker cache:', error);
    }
    return null;
  }
  if (!stat.isFile() || data.length === 0) return null;
  try {
    const { ElectronBlocker } = require('@cliqz/adblocker-electron');
    const blocker = ElectronBlocker.deserialize(new Uint8Array(data));
    return {
      blocker,
      stale: Date.now() - stat.mtimeMs > ADBLOCK_CACHE_TTL_MS
    };
  } catch (error) {
    console.warn('Failed to deserialize ad blocker cache:', error);
    try {
      await fs.promises.unlink(cachePath);
    } catch (cleanupError) {
      // Ignore cleanup errors.
    }
    return null;
  }
}

function refreshAdblockCacheInBackground() {
  if (adblockRefreshPromise) return adblockRefreshPromise;
  adblockRefreshPromise = (async () => {
    try {
      const blocker = await fetchAdblockerFromNetwork();
      await saveAdblockCache(blocker);
      // The new lists also replace the engine in use, so that they take effect
      // now rather than at the next start.
      adblocker = blocker;
      if (sessionBlocker && mainWindow && !mainWindow.isDestroyed()) {
        setSessionBlocker(blocker);
      }
    } catch (error) {
      console.warn('Failed to refresh ad blocker cache:', error);
    } finally {
      adblockRefreshPromise = null;
    }
  })();
  return adblockRefreshPromise;
}

async function loadAdblocker() {
  if (adblocker) return adblocker;
  if (!adblockLoadPromise) {
    adblockLoadPromise = (async () => {
      const cached = await readAdblockCache();
      if (cached) {
        if (cached.stale) {
          refreshAdblockCacheInBackground();
        }
        return cached.blocker;
      }
      const blocker = await fetchAdblockerFromNetwork();
      await saveAdblockCache(blocker);
      return blocker;
    })();
  }
  try {
    const blocker = await adblockLoadPromise;
    // A refresh that finished in the meantime already provided newer lists.
    if (!adblocker) {
      adblocker = blocker;
    }
    adblockLoadPromise = null;
    return adblocker;
  } catch (error) {
    adblockLoadPromise = null;
    throw error;
  }
}

async function applyAdblockPreference() {
  if (!store.get('adblockEnabled')) {
    if (sessionBlocker && mainWindow && !mainWindow.isDestroyed()) {
      try {
        setSessionBlocker(null);
      } catch (error) {
        console.error('Failed to disable ad blocker:', error);
      }
    }
    updateAdblockState({ enabled: false, status: 'disabled', message: '' });
    return;
  }
  updateAdblockState({ enabled: true, status: 'loading', message: '' });
  try {
    await loadAdblocker();
    if (!store.get('adblockEnabled')) {
      updateAdblockState({ enabled: false, status: 'disabled', message: '' });
      return;
    }
    if (!mainWindow || mainWindow.isDestroyed()) return;
    setSessionBlocker(adblocker);
    updateAdblockState({ enabled: true, status: 'enabled', message: '' });
  } catch (error) {
    console.error('Failed to initialize ad blocker:', error);
    updateAdblockState({
      enabled: true,
      status: 'error',
      message: error && error.message ? error.message : String(error)
    });
  }
}

function setAdblockEnabled(enabled) {
  store.set('adblockEnabled', !!enabled);
  applyAdblockPreference();
}

// Starts blocking the requests of the session (blocker), stops it (null), or switches
// the engine doing it. The caller makes sure the window still exists.
function setSessionBlocker(blocker) {
  const session = mainWindow.webContents.session;
  if (sessionBlocker && sessionBlocker.isBlockingEnabled(session)) {
    sessionBlocker.disableBlockingInSession(session);
  }
  sessionBlocker = blocker;
  if (blocker && !blocker.isBlockingEnabled(session)) {
    blocker.enableBlockingInSession(session);
  }
  // Enabling the blocker puts its own onHeadersReceived listener in the place of
  // the app's, and disabling it clears the listener altogether.
  registerHeadersReceivedHandler();
}

// Electron keeps a single onHeadersReceived listener per session, and the ad blocker
// needs the event as well. The app's listener is always the registered one: the
// blocker handles the response headers first, then the app does.
function registerHeadersReceivedHandler() {
  mainWindow.webContents.session.webRequest.onHeadersReceived((details, callback) => {
    if (!sessionBlocker) {
      handleResponseHeaders(details, callback);
      return;
    }
    // The blocker returns the headers with its own policy directives added, or
    // nothing at all when it leaves them alone.
    sessionBlocker.onHeadersReceived(details, (result) => {
      handleResponseHeaders(result.responseHeaders ? { ...details, responseHeaders: result.responseHeaders } : details, callback);
    });
  });
}

// Pages that send no Content Security Policy of their own get a fallback one. It
// keeps them to web sources (http, https, data, blob) but does not restrict
// scripts: legacy Flash portals need inline scripts and eval. Treat it as defense
// in depth only; Chromium itself already refuses, for example, local file loads
// from web pages, so in practice this policy blocks nothing on its own.
function handleResponseHeaders(details, callback) {
  const responseHeaders = details.responseHeaders || {};
  const headerNames = Object.keys(responseHeaders);
  let contentType = '';
  for (const name of headerNames) {
    if (name.toLowerCase() === 'content-type') {
      contentType = (responseHeaders[name] || []).join(';').toLowerCase();
      break;
    }
  }
  if (isSwfUrl(details.url) || contentType.includes('application/x-shockwave-flash') || contentType.includes('application/futuresplash')) {
    recordSwf(details);
  }
  const isDocument = details.resourceType === 'mainFrame' || details.resourceType === 'subFrame';
  const hasCsp = headerNames.some(name => name.toLowerCase() === 'content-security-policy');
  if (isDocument && !hasCsp && !isSwfUrl(details.url) && /^https?:\/\//i.test(details.url || '')) {
    const csp = [
      "default-src 'self' data: blob: http: https:;",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: http: https:;",
      "style-src 'self' 'unsafe-inline' data: blob: http: https:;",
      "img-src 'self' data: blob: http: https:;",
      "media-src 'self' data: blob: http: https:;",
      "object-src 'self' data: blob: http: https:;",
      "connect-src 'self' data: blob: http: https: ws: wss:;",
      "frame-src 'self' data: blob: http: https:;"
    ].join(' ');
    const nextHeaders = { ...responseHeaders };
    nextHeaders['Content-Security-Policy'] = [csp];
    callback({ responseHeaders: nextHeaders });
  } else {
    callback({ responseHeaders });
  }
}

// Log unhandled errors instead of terminating the app immediately, so a
// recoverable main-process error does not discard the current session.
process.on('uncaughtException', (error) => {
  console.error('UNCAUGHT EXCEPTION:', error);
});

process.on('unhandledRejection', (reason) => {
  console.error('UNHANDLED REJECTION:', reason);
});

app.on('ready', () => {
  if (!gotSingleInstanceLock) return;

  // Build and set menu inside ready event (required on macOS). Keep standard
  // Edit roles so copy/paste/undo work on macOS, and hide the menu bar on
  // platforms that use the custom title bar.
  const isMac = process.platform === 'darwin';
  const isWin = process.platform === 'win32';

  function buildApplicationMenu() {
    const template = [
      ...(isMac ? [{
        label: app.name,
        submenu: [
          { role: 'about', label: t('menu.about') },
          { type: 'separator' },
          { role: 'services', label: t('menu.services') },
          { type: 'separator' },
          { role: 'hide', label: t('menu.hide') },
          { role: 'hideOthers', label: t('menu.hideOthers') },
          { role: 'unhide', label: t('menu.unhide') },
          { type: 'separator' },
          { role: 'quit', label: t('menu.quit') }
        ]
      }] : [{
        label: t('menu.file'),
        submenu: [{ role: 'quit', label: t('menu.quit') }]
      }]),
      {
        label: t('menu.edit'),
        submenu: [
          { role: 'undo', label: t('menu.undo') },
          { role: 'redo', label: t('menu.redo') },
          { type: 'separator' },
          { role: 'cut', label: t('menu.cut') },
          { role: 'copy', label: t('menu.copy') },
          { role: 'paste', label: t('menu.paste') },
          { role: 'delete', label: t('menu.delete') },
          { type: 'separator' },
          { role: 'selectAll', label: t('menu.selectAll') }
        ]
      },
      {
        label: t('menu.view'),
        submenu: [
          {
            label: t('menu.toggleFullScreen'),
            click() {
              toggleWindowFullScreen();
            }
          }
        ]
      },
      {
        label: t('menu.window'),
        submenu: isMac ? [
          { role: 'minimize', label: t('menu.minimize') },
          { role: 'zoom', label: t('menu.zoom') },
          { type: 'separator' },
          { role: 'front', label: t('menu.front') }
        ] : [
          { role: 'minimize', label: t('menu.minimize') },
          { role: 'close', label: t('menu.close') }
        ]
      }
    ];

    try {
      const menu = Menu.buildFromTemplate(template);
      Menu.setApplicationMenu(menu);
    } catch (error) {
      console.error('ERROR building/setting menu:', error);
    }
  }

  function applyLocaleChrome() {
    buildApplicationMenu();
    updateContextMenuLabels();
    if (!isMac && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setMenuBarVisibility(false);
    }
  }

  applyLocaleChrome();

  const windowBounds = store.get('windowBounds') || {};
  let { width, height } = windowBounds;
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
    show: true,
    autoHideMenuBar: true,
    backgroundColor: getThemeBackgroundColor(),
    webPreferences: {
      nodeIntegration: true,
      webviewTag: true,
      plugins: true,
      contextIsolation: false,
      enableRemoteModule: true,
      additionalArguments: [pendingOpenUrl || findSwfArgument(process.argv, process.cwd()) || 'filePath']
    }
  };
  if (Number.isFinite(savedX) && Number.isFinite(savedY)) {
    const restoreBounds = { x: savedX, y: savedY, width, height };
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
  pendingOpenUrl = null;
  mainWindow = new BrowserWindow(windowOptions);
  if (!isMac) {
    mainWindow.setMenuBarVisibility(false);
  }

  // electron-navigation's bundled electron-context-menu@0.9.1 calls the removed
  // webview.getWebContents(). Its menu is disabled in the renderer; attach the
  // main-process context menu to each guest webContents instead.
  mainWindow.webContents.on('before-input-event', handleBeforeInput);
  mainWindow.webContents.on('did-attach-webview', (_event, contents) => {
    const disposeContextMenu = contextMenu({
      ...contextMenuOptions,
      window: contents
    });
    contents.on('before-input-event', handleBeforeInput);
    // A new document in the tab means the SWFs of the previous page are gone.
    contents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) {
        swfByWebContents.delete(contents.id);
      }
    });
    contents.once('destroyed', () => {
      disposeContextMenu();
      swfByWebContents.delete(contents.id);
    });
  });

  // Inject the compatibility preload into every page loaded in this session
  // (including <webview> guests) before the page's own scripts run.
  mainWindow.webContents.session.setPreloads([path.join(__dirname, 'preload.js')]);

  // Preferences are owned by the main process; the renderer reads them once at
  // startup and receives updates through the preferences-changed event.
  ipcMain.on('get-preferences', (event) => {
    event.returnValue = getPreferencesSnapshot();
  });
  ipcMain.on('set-language', (_event, language) => {
    store.set('language', normalizeLanguagePreference(language));
    applyLocaleChrome();
    broadcastPreferences();
  });
  ipcMain.on('set-theme', (_event, theme) => {
    store.set('theme', normalizeThemePreference(theme));
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(getThemeBackgroundColor());
    }
    broadcastPreferences();
  });
  ipcMain.on('set-show-bookmarks-bar', (_event, visible) => {
    store.set('showBookmarksBar', !!visible);
    broadcastPreferences();
  });
  ipcMain.on('set-homepage', (_event, homepage) => {
    homeSetter(homepage);
  });
  ipcMain.on('add-favorite', (_event, url, alias) => {
    favoriteSetter(url, alias);
  });
  ipcMain.on('toggle-favorite', (_event, url) => {
    if (!isAllowedAddress(url)) {
      return;
    }
    const favorites = getFavorites();
    const index = favorites.indexOf(url);
    if (index === -1) {
      favorites.push(url);
    } else {
      favorites.splice(index, 1);
      deleteStoredFavoriteAlias(url);
    }
    store.set('favorites', favorites);
    broadcastPreferences();
  });
  ipcMain.on('remove-all-favorites', () => {
    removeAllFav();
  });
  ipcMain.on('remove-favorite', (_event, index) => {
    removeFav(index);
  });
  ipcMain.on('remove-favorite-url', (_event, url) => {
    removeFavoriteByUrl(url);
  });
  ipcMain.on('set-favorite-alias', (_event, url, alias) => {
    if (typeof url !== 'string' || !getFavorites().includes(url)) {
      return;
    }
    setFavoriteAlias(url, alias);
    broadcastPreferences();
  });
  ipcMain.on('move-favorite', (_event, url, offset) => {
    const delta = Number(offset);
    if (!Number.isFinite(delta) || delta === 0) {
      return;
    }
    moveFavoriteByUrl(url, delta > 0 ? 1 : -1);
  });

  mainWindow.loadURL(pathToFileURL(path.join(__dirname, 'browser.html')).href);

  // Modify the user agent for DarkOrbit/WhatsApp requests and record SWF URLs.
  const filter = { urls: ['*://*/*'] };

  mainWindow.webContents.session.webRequest.onBeforeSendHeaders(filter, (details, callback) => {
    const url = details.url || '';
    if (isSwfUrl(url)) {
      recordSwf(details);
    } else {
      let hostname = '';
      try {
        hostname = new URL(url).hostname.toLowerCase();
      } catch (error) {
        hostname = '';
      }
      const isDarkOrbit = hostname === 'darkorbit.com' || hostname.endsWith('.darkorbit.com');
      const isWhatsApp = hostname === 'whatsapp.com' || hostname.endsWith('.whatsapp.com');
      if (isDarkOrbit || isWhatsApp) {
        details.requestHeaders['X-APP'] = app.getVersion();
        details.requestHeaders['User-Agent'] = isWhatsApp
          ? "Mozilla/5.0 (Macintosh; Intel Mac OS X 11_2_1) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/14.0.3 Safari/605.1.15"
          : 'BigpointClient/1.4.6';
      }
    }
    callback({ requestHeaders: details.requestHeaders });
  });

  // Response headers: the fallback Content Security Policy and the SWF sizes.
  registerHeadersReceivedHandler();


  mainWindow.on('closed', () => {
    rendererReady = false;
    mainWindow = null;
  });






  mainWindow.once('ready-to-show', () => {
    if (isMax) {
      mainWindow.maximize();
    }
    if (isFullscreen) {
      mainWindow.setFullScreen(true);
    }
    mainWindow.show();
  });
  // Electron 11 on Windows still reports the previous fullscreen value from
  // isFullScreen() inside these events, so send the target state explicitly.
  // Only user-initiated transitions get a toast notification.
  mainWindow.on('enter-full-screen', () => {
    const notify = pendingFullscreenToast === true;
    pendingFullscreenToast = null;
    sendFullscreenState(true, notify);
  });
  mainWindow.on('leave-full-screen', () => {
    const notify = pendingFullscreenToast === false;
    pendingFullscreenToast = null;
    sendFullscreenState(false, notify);
  });
  mainWindow.webContents.on('did-finish-load', () => {
    rendererReady = true;
    sendFullscreenState();
    if (pendingOpenUrl) {
      const url = pendingOpenUrl;
      pendingOpenUrl = null;
      mainWindow.webContents.send('open-file', url);
    }
  });


  // Keep the browser UI zoom within the same range as web page zoom.
  mainWindow.webContents.setVisualZoomLevelLimits(1, 5).catch((err) => console.error('Failed to set zoom limits:', err));


  let boundsSaveTimer = null;
  function saveWindowBounds() {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    const maximized = mainWindow.isMaximized();
    const fullscreen = mainWindow.isFullScreen();
    const stored = store.get('windowBounds') || {};
    let width = Number.isFinite(stored.width) ? stored.width : 1280;
    let height = Number.isFinite(stored.height) ? stored.height : 720;
    let x = Number.isFinite(stored.x) ? stored.x : null;
    let y = Number.isFinite(stored.y) ? stored.y : null;
    if (!maximized && !fullscreen) {
      const bounds = mainWindow.getBounds();
      width = bounds.width;
      height = bounds.height;
      x = bounds.x;
      y = bounds.y;
    }
    const nextBounds = { width, height, max: maximized, fullscreen };
    if (Number.isFinite(x) && Number.isFinite(y)) {
      nextBounds.x = x;
      nextBounds.y = y;
    }
    store.set('windowBounds', nextBounds);
  }
  function scheduleSaveWindowBounds() {
    if (boundsSaveTimer) clearTimeout(boundsSaveTimer);
    boundsSaveTimer = setTimeout(() => {
      boundsSaveTimer = null;
      saveWindowBounds();
    }, 250);
  }
  mainWindow.on('resize', scheduleSaveWindowBounds);
  mainWindow.on('maximize', scheduleSaveWindowBounds);
  mainWindow.on('unmaximize', scheduleSaveWindowBounds);
  mainWindow.on('enter-full-screen', scheduleSaveWindowBounds);
  mainWindow.on('leave-full-screen', scheduleSaveWindowBounds);
  mainWindow.on('close', () => {
    if (boundsSaveTimer) {
      clearTimeout(boundsSaveTimer);
      boundsSaveTimer = null;
    }
    saveWindowBounds();
  });



  ipcMain.on('download-button', async (event, info = {}) => {
    const webContentsId = info && typeof info.webContentsId === 'number' ? info.webContentsId : null;
    const activeUrl = info && typeof info.url === 'string' ? info.url : null;
    const recorded = webContentsId !== null ? swfByWebContents.get(webContentsId) : null;
    const url = (recorded && recorded.url) || (activeUrl && isSwfUrl(activeUrl) ? activeUrl : null);
    if (!url || !/^(https?:|file:)/i.test(url)) {
      console.warn('No SWF URL found for the current tab');
      if (mainWindow && !mainWindow.isDestroyed()) {
        dialog.showMessageBox(mainWindow, {
          type: 'info',
          message: t('dialog.noSwfFound'),
          buttons: [t('dialog.ok')]
        });
      }
      return;
    }
    const winX = BrowserWindow.getFocusedWindow() || mainWindow;
    if (!winX) return;
    try {
      await download(winX, url);
    } catch (error) {
      console.error('Failed to download SWF:', error);
    }
  });


  ipcMain.on('fullScreen-click', toggleWindowFullScreen);
  ipcMain.on('exit-fullscreen', exitFullScreen);
  ipcMain.on('clearChache-click', clearCacheFunction);

  function sendFullscreenState(fullScreen, notify) {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const isFullScreen = typeof fullScreen === 'boolean' ? fullScreen : mainWindow.isFullScreen();
      mainWindow.webContents.send('fullscreen-state', isFullScreen, !!notify);
    }
  }

  function toggleWindowFullScreen() {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const nextFullScreen = !mainWindow.isFullScreen();
      pendingFullscreenToast = nextFullScreen;
      mainWindow.setFullScreen(nextFullScreen);
    }
  }

  function exitFullScreen() {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()) {
      pendingFullscreenToast = false;
      mainWindow.setFullScreen(false);
    }
  }

  async function clearCacheFunction() {
    if (!mainWindow || mainWindow.isDestroyed()) {
      return;
    }
    // Restarting closes every tab, so the action is confirmed first. Both the
    // settings button and the Ctrl+Shift+F10 shortcut end up here.
    let confirmed = false;
    try {
      const { response } = await dialog.showMessageBox(mainWindow, {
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
      await mainWindow.webContents.session.clearCache();
    } catch (error) {
      console.error('Failed to clear cache:', error);
      return;
    }
    app.relaunch();
    app.exit();
  }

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
      toggleWindowFullScreen();
      return;
    }
    if (key === 'Escape' && !mod && !alt && !shift) {
      if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen()) {
        event.preventDefault();
        exitFullScreen();
      }
      return;
    }
    if (key === 'F5' && !mod && !alt && !shift) {
      event.preventDefault();
      sendWindow('app-command', 'reload');
      return;
    }
    if (key === 'F12' && !mod && !alt && !shift) {
      event.preventDefault();
      sendWindow('app-command', 'toggle-devtools');
      return;
    }
    if (alt && !mod && !shift) {
      if (key === 'ArrowLeft') {
        event.preventDefault();
        sendWindow('app-command', 'back');
      } else if (key === 'ArrowRight') {
        event.preventDefault();
        sendWindow('app-command', 'forward');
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
      clearCacheFunction();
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
    sendWindow('app-command', command);
  }


  mainWindow.webContents.zoomFactor = 1;

  ipcMain.on('get-adblock-state', (event) => {
    event.sender.send('adblock-state', { ...adblockState });
  });
  ipcMain.on('set-adblock', (_event, enabled) => {
    setAdblockEnabled(!!enabled);
  });
  applyAdblockPreference();
});

app.on('open-file', (event, filePath) => {
  event.preventDefault();
  const swfUrl = toSwfUrl(filePath);
  if (swfUrl) openUrlInWindow(swfUrl);
});


// A homepage or favorite may only point at a web page or a local file.
const ADDRESS_PROTOCOL = /^(?:https?:\/\/|file:\/\/\/)/i;

function isAllowedAddress(value) {
  return typeof value === 'string' && ADDRESS_PROTOCOL.test(value);
}

function getFavorites() {
  const favorites = store.get('favorites');
  return Array.isArray(favorites) ? favorites.filter(item => typeof item === 'string') : [];
}

function getHomepage() {
  const homepage = store.get('homepage');
  return isAllowedAddress(homepage) ? homepage : null;
}

function sanitizeFavoriteAlias(alias) {
  return typeof alias === 'string' ? alias.trim() : '';
}

function getStoredFavoriteAliases() {
  const stored = store.get('favoriteAliases');
  return stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...stored } : {};
}

function getFavoriteAliases() {
  const stored = getStoredFavoriteAliases();
  const favorites = getFavorites();
  const aliases = {};
  for (const [url, alias] of Object.entries(stored)) {
    const value = sanitizeFavoriteAlias(alias);
    if (favorites.includes(url) && value) {
      aliases[url] = value;
    }
  }
  return aliases;
}

function setFavoriteAlias(url, alias) {
  if (typeof url !== 'string') return;
  const aliases = getStoredFavoriteAliases();
  const value = sanitizeFavoriteAlias(alias);
  if (value) {
    aliases[url] = value;
  } else {
    delete aliases[url];
  }
  store.set('favoriteAliases', aliases);
}

function deleteStoredFavoriteAlias(url) {
  const aliases = getStoredFavoriteAliases();
  if (Object.prototype.hasOwnProperty.call(aliases, url)) {
    delete aliases[url];
    store.set('favoriteAliases', aliases);
  }
}

function getPreferencesSnapshot() {
  return {
    homepage: getHomepage(),
    favorites: getFavorites(),
    favoriteAliases: getFavoriteAliases(),
    language: getLanguagePreference(),
    locale: getEffectiveLocale(),
    theme: getThemePreference(),
    showBookmarksBar: getShowBookmarksBar()
  };
}

function broadcastPreferences() {
  sendWindow('preferences-changed', getPreferencesSnapshot());
}

function homeSetter(homepage) {
  const value = typeof homepage === 'string' ? homepage.trim() : '';
  // The UI only offers web pages and local files; anything else is ignored here too.
  if (value && !isAllowedAddress(value)) {
    return;
  }
  if (value) {
    store.set('homepage', value);
  } else {
    store.delete('homepage');
  }
  broadcastPreferences();
}

function favoriteSetter(url, alias) {
  if (!isAllowedAddress(url)) {
    return false;
  }
  const favorites = getFavorites();
  let changed = false;
  if (favorites.indexOf(url) === -1) {
    favorites.push(url);
    store.set('favorites', favorites);
    changed = true;
  }
  if (alias !== undefined) {
    const aliases = getStoredFavoriteAliases();
    const value = sanitizeFavoriteAlias(alias);
    const previous = typeof aliases[url] === 'string' ? aliases[url] : '';
    if (value && value !== previous) {
      aliases[url] = value;
      store.set('favoriteAliases', aliases);
      changed = true;
    } else if (!value && Object.prototype.hasOwnProperty.call(aliases, url)) {
      delete aliases[url];
      store.set('favoriteAliases', aliases);
      changed = true;
    }
  }
  if (changed) {
    broadcastPreferences();
  }
  return true;
}

function removeAllFav() {
  store.set('favorites', []);
  store.set('favoriteAliases', {});
  broadcastPreferences();
}

function removeFavoriteByUrl(url) {
  if (typeof url !== 'string') return;
  const favorites = getFavorites();
  const nextFavorites = favorites.filter(item => item !== url);
  if (nextFavorites.length === favorites.length) return;
  store.set('favorites', nextFavorites);
  deleteStoredFavoriteAlias(url);
  broadcastPreferences();
}

function removeFav(index) {
  const favorites = getFavorites();
  const url = favorites[Number(index)];
  if (url !== undefined) {
    removeFavoriteByUrl(url);
  }
}

function moveFavoriteByUrl(url, offset) {
  if (typeof url !== 'string') return;
  const favorites = getFavorites();
  const index = favorites.indexOf(url);
  const target = index + offset;
  if (index === -1 || target < 0 || target >= favorites.length || target === index) {
    return;
  }
  const [item] = favorites.splice(index, 1);
  favorites.splice(target, 0, item);
  store.set('favorites', favorites);
  broadcastPreferences();
}

app.on('window-all-closed', () => {
  app.quit();
});




