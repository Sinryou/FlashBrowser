const { app } = require('electron');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// These match the desktop entry and icon names electron-builder puts inside
// the AppImage, so desktop environments associate the shortcut with the app.
const DESKTOP_FILE_NAME = 'FlashBrowser.desktop';
const ICON_FILE_NAME = 'FlashBrowser.png';
const ICON_NAME = 'FlashBrowser';

// Returns true for anything already present at the path, including a directory
// or a dangling symlink. Unknown errors also count as present so an existing
// file is never overwritten.
function pathExists(filePath) {
  try {
    fs.lstatSync(filePath);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return false;
    }
    return true;
  }
}

// Desktop Entry arguments are quoted with double quotes; inside the quotes a
// literal percent sign must be doubled so it is not treated as a field code.
function quoteDesktopExecArgument(value) {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/`/g, '\\`')
    .replace(/\$/g, '\\$')
    .replace(/%/g, '%%');
  return `"${escaped}"`;
}

function buildDesktopEntry({ appName, appImagePath, version }) {
  const lines = [
    '[Desktop Entry]',
    'Type=Application',
    `Name=${appName}`,
    'Comment=Browser For Flash Player Games',
    `Exec=${quoteDesktopExecArgument(appImagePath)} --no-sandbox %U`,
    `Icon=${ICON_NAME}`,
    'Terminal=false',
    'Categories=Network;',
    `StartupWMClass=${appName}`
  ];
  if (version) {
    lines.push(`X-AppImage-Version=${version}`);
  }
  return lines.join('\n') + '\n';
}

// The icon is either in the mounted AppImage (which also remains available
// through resources/icon.png in the build) or, as a fallback, next to the app.
function findIconSourcePath() {
  const appDir = process.env.APPDIR || path.dirname(process.execPath);
  const candidates = [
    appDir && path.join(appDir, 'usr', 'share', 'icons', 'hicolor', '512x512', 'apps', ICON_FILE_NAME),
    appDir && path.join(appDir, ICON_FILE_NAME),
    process.resourcesPath && path.join(process.resourcesPath, 'icon.png')
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      if (fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch (error) {
      // Try the next possible icon location.
    }
  }
  return null;
}

function isDirectory(dirPath) {
  try {
    return fs.statSync(dirPath).isDirectory();
  } catch (error) {
    return false;
  }
}

// Runs a cache-refresh helper if it is installed. These tools are optional
// (different desktop environments ship different ones), so missing or failing
// commands must never break the app.
function runCacheCommand(command, args) {
  try {
    const result = spawnSync(command, args, {
      stdio: 'ignore',
      timeout: 15000
    });
    return !result.error && result.status === 0;
  } catch (error) {
    return false;
  }
}

// Some desktops keep using an existing icon-theme.cache or desktop database
// until it is rebuilt; a running shell may also only notice changes when the
// theme directory itself is modified.
function refreshDesktopCaches(applicationsDir, iconThemeDir) {
  if (isDirectory(iconThemeDir)) {
    const refreshed = runCacheCommand('gtk-update-icon-cache', [
      '-f',
      '-t',
      '-q',
      iconThemeDir
    ]);
    if (!refreshed) {
      try {
        const now = new Date();
        fs.utimesSync(iconThemeDir, now, now);
      } catch (error) {
        // The directory disappeared or is not writable; nothing more to do.
      }
    }
  }

  if (isDirectory(applicationsDir)) {
    const refreshed = runCacheCommand('update-desktop-database', [
      '-q',
      applicationsDir
    ]);
    if (!refreshed) {
      try {
        const now = new Date();
        fs.utimesSync(applicationsDir, now, now);
      } catch (error) {
        // The directory disappeared or is not writable; nothing more to do.
      }
    }
  }

  const desktop = process.env.XDG_CURRENT_DESKTOP || '';
  const isKde = /(^|:)KDE($|:)/i.test(desktop) || process.env.KDE_FULL_SESSION === 'true';
  if (isKde) {
    for (const command of ['kbuildsycoca6', 'kbuildsycoca5']) {
      if (runCacheCommand(command, ['--noincremental'])) {
        break;
      }
    }
  }
}

// Creates the missing desktop entry and icon in ~/.local/share. Existing files
// are left completely untouched, even if their contents do not match what
// would be written now. The exclusive flags make the check race-safe as well.
function installLinuxDesktopIntegration({ homeDir, appImagePath, iconSourcePath, appName, version }) {
  const result = { desktopCreated: false, iconCreated: false };
  if (!homeDir || !appImagePath || !appName) {
    return result;
  }

  const dataDir = path.join(homeDir, '.local', 'share');
  const applicationsDir = path.join(dataDir, 'applications');
  const iconsDir = path.join(dataDir, 'icons', 'hicolor', '512x512', 'apps');
  const desktopPath = path.join(applicationsDir, DESKTOP_FILE_NAME);
  const iconPath = path.join(iconsDir, ICON_FILE_NAME);
  const iconThemeDir = path.join(dataDir, 'icons', 'hicolor');

  if (!pathExists(iconPath)) {
    if (iconSourcePath) {
      try {
        fs.mkdirSync(iconsDir, { recursive: true });
        fs.copyFileSync(iconSourcePath, iconPath, fs.constants.COPYFILE_EXCL);
        result.iconCreated = true;
      } catch (error) {
        if (error.code !== 'EEXIST') {
          console.warn(`Failed to install desktop icon (${iconPath}):`, error);
        }
      }
    } else {
      console.warn('Desktop icon source not found; skipping icon installation.');
    }
  }

  if (!pathExists(desktopPath)) {
    try {
      fs.mkdirSync(applicationsDir, { recursive: true });
      const content = buildDesktopEntry({ appName, appImagePath, version });
      fs.writeFileSync(desktopPath, content, {
        encoding: 'utf8',
        mode: 0o644,
        flag: 'wx'
      });
      result.desktopCreated = true;
    } catch (error) {
      if (error.code !== 'EEXIST') {
        console.warn(`Failed to install desktop entry (${desktopPath}):`, error);
      }
    }
  }

  if (result.desktopCreated || result.iconCreated) {
    refreshDesktopCaches(applicationsDir, iconThemeDir);
  }

  return result;
}

// AppImage only: installed packages use the system package manager, and a
// development run has no AppImage to point the shortcut at.
function setupLinuxAppImageDesktopIntegration() {
  if (process.platform !== 'linux' || !app.isPackaged || !process.env.APPIMAGE) {
    return null;
  }
  return installLinuxDesktopIntegration({
    homeDir: os.homedir(),
    appImagePath: process.env.APPIMAGE,
    iconSourcePath: findIconSourcePath(),
    appName: app.getName(),
    version: app.getVersion()
  });
}

module.exports = {
  buildDesktopEntry,
  installLinuxDesktopIntegration,
  refreshDesktopCaches,
  setupLinuxAppImageDesktopIntegration
};
