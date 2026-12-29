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
const DESKTOP_MANAGED_MARKER = 'X-FlashBrowser-Managed=true';
const DESKTOP_APP_ID_MARKER = 'X-FlashBrowser-AppId=pm.flash.browser';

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
    `StartupWMClass=${appName}`,
    DESKTOP_MANAGED_MARKER,
    DESKTOP_APP_ID_MARKER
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

function isManagedDesktopEntry(content) {
  const lines = new Set(content.split(/\r?\n/).map(line => line.trim()));
  return lines.has(DESKTOP_MANAGED_MARKER) && lines.has(DESKTOP_APP_ID_MARKER);
}

function readDesktopEntryState(desktopPath) {
  try {
    const stat = fs.lstatSync(desktopPath);
    if (!stat.isFile()) {
      return { exists: true, managed: false, content: null };
    }
    const content = fs.readFileSync(desktopPath, 'utf8');
    return { exists: true, managed: isManagedDesktopEntry(content), content };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
      return { exists: false, managed: false, content: null };
    }
    return { exists: true, managed: false, content: null };
  }
}

let temporaryFileCounter = 0;

function temporarySiblingPath(filePath) {
  temporaryFileCounter++;
  return `${filePath}.${process.pid}.${Date.now()}.${temporaryFileCounter}.tmp`;
}

function writeFileAtomically(filePath, content) {
  const tempPath = temporarySiblingPath(filePath);
  try {
    fs.writeFileSync(tempPath, content, {
      encoding: 'utf8',
      mode: 0o644,
      flag: 'wx'
    });
    fs.renameSync(tempPath, filePath);
  } catch (error) {
    try {
      fs.unlinkSync(tempPath);
    } catch (cleanupError) {
      // Nothing left to clean up.
    }
    throw error;
  }
}

function copyFileAtomically(sourcePath, targetPath) {
  const tempPath = temporarySiblingPath(targetPath);
  try {
    fs.copyFileSync(sourcePath, tempPath, fs.constants.COPYFILE_EXCL);
    fs.renameSync(tempPath, targetPath);
  } catch (error) {
    try {
      fs.unlinkSync(tempPath);
    } catch (cleanupError) {
      // Nothing left to clean up.
    }
    throw error;
  }
}

// Creates the desktop entry and icon when missing. An existing desktop entry is
// only updated when it carries both ownership markers written by this app; any
// other file at the same path is left completely untouched. Updating a managed
// entry also refreshes the icon file in place under the same icon name.
function installLinuxDesktopIntegration({ homeDir, appImagePath, iconSourcePath, appName, version }) {
  const result = {
    desktopCreated: false,
    desktopUpdated: false,
    iconCreated: false,
    iconUpdated: false
  };
  if (!homeDir || !appImagePath || !appName) {
    return result;
  }

  const dataDir = path.join(homeDir, '.local', 'share');
  const applicationsDir = path.join(dataDir, 'applications');
  const iconsDir = path.join(dataDir, 'icons', 'hicolor', '512x512', 'apps');
  const desktopPath = path.join(applicationsDir, DESKTOP_FILE_NAME);
  const iconPath = path.join(iconsDir, ICON_FILE_NAME);
  const iconThemeDir = path.join(dataDir, 'icons', 'hicolor');
  const desktopState = readDesktopEntryState(desktopPath);

  if (!desktopState.exists) {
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
  } else if (desktopState.managed) {
    const content = buildDesktopEntry({ appName, appImagePath, version });
    if (content !== desktopState.content) {
      try {
        writeFileAtomically(desktopPath, content);
        result.desktopUpdated = true;
      } catch (error) {
        console.warn(`Failed to update desktop entry (${desktopPath}):`, error);
      }
    }

    if (result.desktopUpdated) {
      if (iconSourcePath) {
        try {
          fs.mkdirSync(iconsDir, { recursive: true });
          copyFileAtomically(iconSourcePath, iconPath);
          result.iconUpdated = true;
        } catch (error) {
          console.warn(`Failed to update desktop icon (${iconPath}):`, error);
        }
      } else {
        console.warn('Desktop icon source not found; skipping icon update.');
      }
    }
  }

  if (result.desktopCreated || result.desktopUpdated || result.iconCreated || result.iconUpdated) {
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
  setupLinuxAppImageDesktopIntegration
};
