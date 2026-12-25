const fs = require('fs');
const path = require('path');
const { app, ipcMain } = require('electron');
const { preferences } = require('./preferences.js');
const { getMainWindow, getGuestSession, sendToWindow } = require('./browser-window.js');
const { installResponseHeadersHandler } = require('./web-request.js');

const CACHE_FILE = 'adblock-engine.bin';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

// The engine with the filter lists. It is loaded the first time blocking is
// turned on, never at startup.
let adblocker = null;
let loadPromise = null;
let refreshPromise = null;
// The engine that is filtering the requests of the session, null while blocking is off.
let sessionBlocker = null;
let state = { enabled: false, status: 'disabled', message: '' };

function getState() {
  return { ...state };
}

function getBlocker() {
  return sessionBlocker;
}

function updateState(patch) {
  state = { ...state, ...patch };
  sendToWindow('adblock-state', { ...state });
}

function getCachePath() {
  return path.join(app.getPath('userData'), CACHE_FILE);
}

async function fetchAdblockerFromNetwork() {
  const { ElectronBlocker } = require('@cliqz/adblocker-electron');
  const { fetch } = require('cross-fetch');
  return ElectronBlocker.fromPrebuiltAdsAndTracking(fetch);
}

// The serialized engine, written through a temporary file so that an interrupted
// write cannot leave a corrupt cache behind.
async function saveCache(blocker) {
  const cachePath = getCachePath();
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

// The cached engine and whether its lists are older than CACHE_TTL_MS; null when
// there is no usable cache.
async function readCache() {
  const cachePath = getCachePath();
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
      stale: Date.now() - stat.mtimeMs > CACHE_TTL_MS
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

function refreshCacheInBackground() {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const blocker = await fetchAdblockerFromNetwork();
      await saveCache(blocker);
      // The new lists also replace the engine in use, so that they take effect
      // now rather than at the next start.
      adblocker = blocker;
      if (sessionBlocker) {
        setSessionBlocker(blocker);
      }
    } catch (error) {
      console.warn('Failed to refresh ad blocker cache:', error);
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

async function loadAdblocker() {
  if (adblocker) return adblocker;
  if (!loadPromise) {
    loadPromise = (async () => {
      const cached = await readCache();
      if (cached) {
        if (cached.stale) {
          refreshCacheInBackground();
        }
        return cached.blocker;
      }
      const blocker = await fetchAdblockerFromNetwork();
      await saveCache(blocker);
      return blocker;
    })();
  }
  try {
    const blocker = await loadPromise;
    // A refresh that finished in the meantime already provided newer lists.
    if (!adblocker) {
      adblocker = blocker;
    }
    loadPromise = null;
    return adblocker;
  } catch (error) {
    loadPromise = null;
    throw error;
  }
}

// Starts blocking the requests of the session (blocker), stops it (null), or switches
// the engine doing it.
function setSessionBlocker(blocker) {
  const session = getGuestSession();
  if (!session) return;
  if (sessionBlocker && sessionBlocker.isBlockingEnabled(session)) {
    const context = sessionBlocker.contexts && typeof sessionBlocker.contexts.get === 'function'
      ? sessionBlocker.contexts.get(session)
      : null;
    sessionBlocker.disableBlockingInSession(session);
    // @cliqz/adblocker-electron@1.27.3 leaves these two ipcMain listeners behind in disable().
    if (context) {
      if (context.onGetCosmeticFiltersFirst) {
        ipcMain.removeListener('get-cosmetic-filters-first', context.onGetCosmeticFiltersFirst);
      }
      if (context.onIsMutationObserverEnabled) {
        ipcMain.removeListener('is-mutation-observer-enabled', context.onIsMutationObserverEnabled);
      }
    }
  }
  sessionBlocker = blocker;
  if (blocker && !blocker.isBlockingEnabled(session)) {
    blocker.enableBlockingInSession(session);
  }
  // Enabling the blocker puts its own onHeadersReceived listener in the place of
  // the app's, and disabling it clears the listener altogether.
  installResponseHeadersHandler(session, getBlocker);
}

// Brings the session in line with the stored preference and reports the outcome
// to the UI. Safe to call again while an earlier call is still loading.
async function applyPreference() {
  if (!preferences.getAdblockEnabled()) {
    if (sessionBlocker) {
      try {
        setSessionBlocker(null);
      } catch (error) {
        console.error('Failed to disable ad blocker:', error);
      }
    }
    updateState({ enabled: false, status: 'disabled', message: '' });
    return;
  }
  updateState({ enabled: true, status: 'loading', message: '' });
  try {
    await loadAdblocker();
    if (!preferences.getAdblockEnabled()) {
      updateState({ enabled: false, status: 'disabled', message: '' });
      return;
    }
    if (!getMainWindow()) return;
    setSessionBlocker(adblocker);
    updateState({ enabled: true, status: 'enabled', message: '' });
  } catch (error) {
    console.error('Failed to initialize ad blocker:', error);
    updateState({
      enabled: true,
      status: 'error',
      message: error && error.message ? error.message : String(error)
    });
  }
}

function setEnabled(enabled) {
  preferences.setAdblockEnabled(!!enabled);
  applyPreference();
}

module.exports = {
  applyPreference,
  setEnabled,
  getState,
  getBlocker
};
