const { app } = require('electron');
const { pathToFileURL } = require('url');
const path = require('path');
// The first require attaches the context menu to every window that is created later.
const { attachContextMenu, applyLocaleChrome } = require('./menu.js');
const { preferences } = require('./preferences.js');
const { configureFlashPlugin } = require('./flash-plugin.js');
const {
  createMainWindow,
  loadBrowserUi,
  getMainWindow,
  sendToWindow,
  openUrlInWindow,
  takePendingOpenUrl
} = require('./browser-window.js');
const {
  installResponseHeadersHandler,
  trackSwfRequests,
  forgetTab
} = require('./web-request.js');
const adblock = require('./adblock.js');
const { handleBeforeInput } = require('./shortcuts.js');
const { registerIpc } = require('./ipc.js');
const { setupLinuxAppImageDesktopIntegration } = require('./desktop-integration.js');

// Log unhandled errors instead of terminating the app immediately, so a
// recoverable main-process error does not discard the current session.
process.on('uncaughtException', (error) => {
  console.error('UNCAUGHT EXCEPTION:', error);
});

process.on('unhandledRejection', (reason) => {
  console.error('UNHANDLED REJECTION:', reason);
});

// ---- Files handed to the app from outside ----

// The path or URL of a Flash file, as it can be passed on the command line or by
// the system, as a URL; null for anything else. Accepts an optional
// "FlashBrowser:" prefix and a query or fragment after the file name.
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
    // Options are skipped; whatever is not an SWF path or URL is rejected by toSwfUrl().
    if (!arg || arg.startsWith('-')) continue;
    const swfUrl = toSwfUrl(arg, cwd);
    if (swfUrl) return swfUrl;
  }
  return null;
}

// ---- Start ----

// Chromium switches that are not about Flash.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
if (process.platform !== 'darwin') {
  app.commandLine.appendSwitch('high-dpi-support', '1');
}
if (!app.isPackaged) {
  app.commandLine.appendSwitch('enable-logging');
  app.commandLine.appendSwitch('log-level', '4');
}

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  // Only the primary instance needs to inspect and configure the Flash plugin.
  configureFlashPlugin();
  // Another launch hands its file to this instance instead.
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    const window = getMainWindow();
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
    const swfUrl = findSwfArgument(commandLine, workingDirectory);
    if (swfUrl) openUrlInWindow(swfUrl);
  });
  app.on('ready', onReady);
}

// macOS reports files opened through the system this way.
app.on('open-file', (event, filePath) => {
  event.preventDefault();
  const swfUrl = toSwfUrl(filePath);
  if (swfUrl) openUrlInWindow(swfUrl);
});

app.on('window-all-closed', () => {
  app.quit();
});

// Web pages may request privileged permissions. Deny them by default: full
// screen is the only one Flash games and HTML5 media need, and legacy Flash
// sites should not get cameras, microphones, location, or notifications.
function configureSessionPermissions(session) {
  const isAllowedPermission = permission => permission === 'fullscreen';
  session.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(isAllowedPermission(permission));
  });
  session.setPermissionCheckHandler((_webContents, permission) => isAllowedPermission(permission));
}

function onReady() {
  applyLocaleChrome();
  setupLinuxAppImageDesktopIntegration();

  // A file from the command line, or one handed over before the window was
  // ready, is opened by the UI in its first tab.
  const initialOpenUrl = takePendingOpenUrl() || findSwfArgument(process.argv, process.cwd());
  const window = createMainWindow(initialOpenUrl);

  // The shortcuts of the browser window itself; every page in it gets the same handler.
  window.webContents.on('before-input-event', handleBeforeInput);
  window.webContents.on('did-attach-webview', (_event, contents) => {
    const disposeContextMenu = attachContextMenu(contents);
    contents.on('before-input-event', handleBeforeInput);
    contents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) {
        forgetTab(contents.id);
      }
    });
    contents.once('destroyed', () => {
      disposeContextMenu();
      forgetTab(contents.id);
    });
  });

  const session = window.webContents.session;
  configureSessionPermissions(session);

  // Inject the compatibility preload into every page loaded in this session
  // (including <webview> guests) before the page's own scripts run.
  session.setPreloads([path.join(__dirname, '..', 'preload', 'flash-compat.js')]);

  // The UI reads the preferences once at startup and receives every change.
  preferences.on('change', (snapshot) => {
    sendToWindow('preferences-changed', snapshot);
  });
  registerIpc();

  loadBrowserUi();

  // Response headers: the fallback Content Security Policy and the SWF sizes.
  trackSwfRequests(session);
  installResponseHeadersHandler(session, adblock.getBlocker);
  adblock.applyPreference();
}
