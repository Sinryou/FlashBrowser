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

// Registers the Flash plugin with Chromium. Has to run before the app is ready.
function configureFlashPlugin() {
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
