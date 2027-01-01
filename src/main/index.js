const { app, nativeTheme } = require('electron');
const { pathToFileURL } = require('url');
const path = require('path');
// The application menu comes from menu.js; the context menus of the browser UI
// and of the pages are custom menus from context-menu.js.
const { applyLocaleChrome } = require('./menu.js');
const { attachUiContextMenu, attachPageContextMenu } = require('./context-menu.js');
const { preferences } = require('./preferences.js');
const { configureFlashPlugin } = require('./flash-plugin.js');
const {
  createMainWindow,
  loadBrowserUi,
  applyThemeBackgroundColor,
  getMainWindow,
  getGuestSession,
  sendToWindow,
  openUrlInWindow,
  takePendingOpenUrls
} = require('./browser-window.js');
const { isAllowedAddress, normalizeAllowedAddress, isDisallowedCrossSchemeNavigation } = require('../shared/url-utils.js');
const {
  installResponseHeadersHandler,
  trackSwfRequests,
  forgetTab
} = require('./web-request.js');
const {
  attachWebCompat,
  prepareWebCompatCache,
  setSessionEnabled
} = require('./web-compat/index.js');
const adblock = require('./adblock.js');
const { handleBeforeInput } = require('./shortcuts.js');
const { registerIpc } = require('./ipc.js');
const { setupLinuxAppImageDesktopIntegration } = require('./desktop-integration.js');
const { buildUserAgent } = require('./user-agent.js');
const {
  registerDownloads,
  hasUnfinishedDownloads,
  cancelAllDownloadsForExit
} = require('./downloads.js');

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
// the system, as a normalized URL; null for anything else. Accepts an optional
// "FlashBrowser:" prefix and a query or fragment after the file name.
function toSwfUrl(input, cwd) {
  if (typeof input !== 'string') return null;
  let value = input.trim();
  if (!value) return null;
  value = value.replace(/^FlashBrowser:/i, '');
  if (/^(?:https?|file):\/\//i.test(value)) {
    const normalized = normalizeAllowedAddress(value);
    return normalized && /\.swf(?:[?#].*)?$/i.test(normalized) ? normalized : null;
  }
  const match = /^([^?#]+\.swf)([?#].*)?$/i.exec(value);
  if (!match) return null;
  const fileUrl = pathToFileURL(path.resolve(cwd || process.cwd(), match[1])).href + (match[2] || '');
  return normalizeAllowedAddress(fileUrl);
}

function findSwfArguments(argv, cwd) {
  const urls = [];
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    // Options are skipped; whatever is not an SWF path or URL is rejected by toSwfUrl().
    if (!arg || arg.startsWith('-')) continue;
    const swfUrl = toSwfUrl(arg, cwd);
    if (swfUrl && !urls.includes(swfUrl)) {
      urls.push(swfUrl);
    }
  }
  return urls;
}

// ---- Start ----

// Chromium switches that are not about Flash.
app.commandLine.appendSwitch('disable-renderer-backgrounding');
// Has to happen before the app is ready: every session takes its default
// User-Agent from this value when it is created.
app.userAgentFallback = buildUserAgent();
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
  // Another launch hands its files to this instance instead.
  app.on('second-instance', (event, commandLine, workingDirectory) => {
    const window = getMainWindow();
    if (window) {
      if (window.isMinimized()) window.restore();
      window.focus();
    }
    for (const swfUrl of findSwfArguments(commandLine, workingDirectory)) {
      openUrlInWindow(swfUrl);
    }
  });
  app.on('ready', onReady);
  // Downloads that run while the app closes are cancelled first, so that their
  // partial files are gone before the process ends. The quit then goes on.
  let downloadsCancelledForQuit = false;
  app.on('before-quit', (event) => {
    if (downloadsCancelledForQuit) return;
    downloadsCancelledForQuit = true;
    if (!hasUnfinishedDownloads()) return;
    event.preventDefault();
    cancelAllDownloadsForExit().then(() => app.quit());
  });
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

function configureUiSessionPermissions(uiSession) {
  uiSession.setPermissionRequestHandler((_webContents, _permission, callback) => {
    callback(false);
  });
  uiSession.setPermissionCheckHandler(() => false);
}

// Web pages may request privileged permissions. Deny them by default: full
// screen is the only one Flash games and HTML5 media need, and legacy Flash
// sites should not get cameras, microphones, location, or notifications.
function configureGuestSessionPermissions(guestSession) {
  const isAllowedPermission = permission => permission === 'fullscreen';
  guestSession.setPermissionRequestHandler((_webContents, permission, callback) => {
    callback(isAllowedPermission(permission));
  });
  guestSession.setPermissionCheckHandler((_webContents, permission) => isAllowedPermission(permission));
}

function onReady() {
  applyLocaleChrome();
  setupLinuxAppImageDesktopIntegration();
  // The compatibility switch is read once: a change takes effect after a restart.
  const webCompatEnabled = preferences.getWebCompatEnabled();
  setSessionEnabled(webCompatEnabled);

  // Files from the command line, or handed over before the window was ready,
  // are opened by the UI in its initial tabs.
  const initialOpenUrls = takePendingOpenUrls();
  for (const swfUrl of findSwfArguments(process.argv, process.cwd())) {
    if (!initialOpenUrls.includes(swfUrl)) {
      initialOpenUrls.push(swfUrl);
    }
  }
  const window = createMainWindow(initialOpenUrls);
  attachUiContextMenu(window);

  // The shortcuts of the browser window itself; every page in it gets the same handler.
  window.webContents.on('before-input-event', handleBeforeInput);
  window.webContents.on('did-attach-webview', (_event, contents) => {
    // Register the shortcut handler before the context menu's own key handler,
    // so Escape closes an open menu before it can toggle full screen.
    contents.on('before-input-event', handleBeforeInput);
    const disposeContextMenu = attachPageContextMenu(contents);
    if (webCompatEnabled) {
      attachWebCompat(contents);
    }
    // Keep popup window creation blocked in the main process while still
    // letting the embedder <webview> receive "new-window" to open a tab.
    contents.on('new-window', (event) => {
      event.preventDefault();
    });
    contents.on('will-navigate', (event, url) => {
      if (!isAllowedAddress(url) || isDisallowedCrossSchemeNavigation(contents.getURL(), url)) {
        event.preventDefault();
      }
    });
    contents.on('will-redirect', (event, url, _isInPlace, isMainFrame) => {
      if (isDisallowedCrossSchemeNavigation(contents.getURL(), url)) {
        event.preventDefault();
        return;
      }
      if (isMainFrame && !isAllowedAddress(url)) {
        event.preventDefault();
      } else if (!isMainFrame && !isAllowedAddress(url) && url !== 'about:blank') {
        event.preventDefault();
      }
    });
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

  configureUiSessionPermissions(window.webContents.session);
  const guestSession = getGuestSession();
  configureGuestSessionPermissions(guestSession);

  // Inject the compatibility preloads into guest pages (without touching the UI
  // session) before the page's own scripts run.
  guestSession.setPreloads([
    path.join(__dirname, '..', 'preload', 'flash-compat.js'),
    ...(webCompatEnabled ? [path.join(__dirname, '..', 'preload', 'web-compat.js')] : [])
  ]);

  // The UI reads the preferences once at startup and receives every change.
  // The color of the window follows the effective theme, which changes with
  // the choice of the user and, while that is "system", with the OS.
  let effectiveTheme = preferences.getEffectiveTheme();
  preferences.on('change', (snapshot) => {
    sendToWindow('preferences-changed', snapshot);
    if (snapshot.effectiveTheme !== effectiveTheme) {
      effectiveTheme = snapshot.effectiveTheme;
      applyThemeBackgroundColor();
    }
  });
  // The OS changed the appearance it reports. That event also comes for high
  // contrast and inverted colors, so only a change of the effective theme is
  // announced, like one made in the settings.
  nativeTheme.on('updated', () => {
    if (preferences.getEffectiveTheme() !== effectiveTheme) {
      preferences.emitChange();
    }
  });
  registerIpc();
  registerDownloads();

  // Response headers: the fallback Content Security Policy and the SWF sizes.
  trackSwfRequests(guestSession);
  installResponseHeadersHandler(guestSession, adblock.getBlocker);
  adblock.applyPreference();

  // Stylesheets and scripts cached by an older version or under the other
  // compatibility mode may not match the current layer, so wait for the
  // one-time cache refresh before the UI starts loading pages.
  prepareWebCompatCache(guestSession, webCompatEnabled).then(() => loadBrowserUi());
}
