const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const getFlashVersion = require('./flashversion.js');
const Store = require('./store.js');

// Only 64-bit plugins are shipped for Windows and Linux.
function getPluginName() {
  switch (process.platform) {
    case 'win32':
      return process.arch === 'x64' ? 'flashver/pepflashplayer.dll' : null;
    case 'linux':
      return process.arch === 'x64' ? 'flashver/libpepflashplayer.so' : null;
    case 'darwin':
      return 'flashver/PepperFlashPlayer.plugin';
    default:
      return null;
  }
}

function getCachedOrReadFlashVersion(pluginPath) {
  let stat;
  try {
    stat = fs.statSync(pluginPath);
  } catch (error) {
    return null;
  }
  let fingerprintStat = stat;
  if (stat.isDirectory()) {
    try {
      fingerprintStat = fs.statSync(path.join(pluginPath, 'Contents', 'Info.plist'));
    } catch (error) {
      return getFlashVersion(pluginPath);
    }
  }
  const cache = new Store({ configName: 'flash-version-cache' });
  const cacheKey = `${process.platform}-${process.arch}`;
  const entry = cache.get(cacheKey);
  if (entry &&
    entry.size === fingerprintStat.size &&
    entry.mtimeMs === fingerprintStat.mtimeMs &&
    typeof entry.version === 'string' &&
    entry.version) {
    return entry.version;
  }
  const version = getFlashVersion(pluginPath);
  if (version) {
    // Drop legacy path-based keys (e.g. changing AppImage mount paths) before saving.
    for (const key of Object.keys(cache.data)) {
      if (key !== cacheKey && (key.includes('/') || key.includes('\\'))) {
        delete cache.data[key];
      }
    }
    cache.set(cacheKey, {
      size: fingerprintStat.size,
      mtimeMs: fingerprintStat.mtimeMs,
      version
    });
  }
  return version;
}

// Flash Player's unsandboxed PPAPI module starts by running
// `%COMSPEC% /c echo NOT SANDBOXED`. When the app is started from Explorer,
// the plugin process has no console, so Windows opens a visible console window
// for that short-lived cmd.exe and it flashes on screen. Pointing COMSPEC at a
// file that exists but is not a runnable program makes that spawn fail before
// any process is created. The CRT retries with cmd.exe only when COMSPEC is
// missing or cannot be found (ENOENT/EACCES), not when it exists but cannot be
// executed (ENOEXEC), so a DLL in System32 is used here.
function suppressFlashConsoleEcho() {
  if (process.platform !== 'win32') return;
  const systemRoot = process.env.SystemRoot || process.env.windir || 'C:\\Windows';
  process.env.COMSPEC = path.join(systemRoot, 'System32', 'kernel32.dll');
}

// Registers the Flash plugin with Chromium. Has to run before the app is ready.
function configureFlashPlugin() {
  // The plugin process inherits this environment when it is started.
  suppressFlashConsoleEcho();
  const pluginName = getPluginName();
  // SECURITY NOTE: Load PPAPI Flash plugin with error handling
  if (pluginName) {
    try {
      // 基础资源路径：开发环境用项目根目录，打包后用 process.resourcesPath
      const baseResourcesPath = app.isPackaged ? process.resourcesPath : path.join(__dirname, '..', '..');
      const pluginPath = path.join(baseResourcesPath, pluginName);
      // 版本号只决定浏览器向网页报告的 Flash 版本（Electron 11 不会自己读插件文件，不传则报告 11.2.999.999）。
      // 各平台插件版本并不相同，所以从实际文件读取
      const flashVersion = getCachedOrReadFlashVersion(pluginPath);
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
  } else {
    console.warn(`No Flash plugin is available for ${process.platform} ${process.arch}`);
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
}

module.exports = {
  configureFlashPlugin
};
