const { app } = require('electron');
const path = require('path');
const getFlashVersion = require('./flashversion.js');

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
