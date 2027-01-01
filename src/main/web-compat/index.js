// Compatibility handling for modern web pages in Chromium 87.
//
// Electron 11 cannot be upgraded without losing Flash support, so three
// kinds of modern web features are translated for the guest pages, at the
// network layer:
//
// - CSS cascade layers (`@layer`) are unwrapped, because Chromium 87 drops
//   every rule inside an unknown at-rule, and common modern CSS features
//   (oklch() colors, color-mix() opacity utilities, dark variants, logical
//   viewport units, media-query range syntax, :is()/:where()/:not() selector
//   forms, approximate @container queries and the translate utility property)
//   get old-browser fallbacks (css-*.js, in the order of stylesheet.js).
// - Import maps are read from the document and simple bare specifiers in
//   module scripts are resolved to their mapped URLs (including scripts on
//   cross-origin asset hosts), because Chromium 87 does not support import
//   maps (import-maps.js).
// - Class static initialization blocks (`static {}`) are lowered to static
//   field initializers, because Chromium 87 predates static blocks
//   (static-blocks.js).
//
// The rewriting happens in interceptor.js on the guest page's own webContents.
// Documents and stylesheets are always checked; scripts are only intercepted
// for origins whose page declared an import map.

const { app } = require('electron');
const fs = require('fs');
const path = require('path');
const { attachWebCompat } = require('./interceptor.js');

// Increment this when the rewriting changes so that responses cached by an
// older version of the browser are fetched again and rewritten.
const CACHE_VERSION = '5';

// Whether the compatibility layer was started in the current session. Changing
// the setting only takes effect after a restart, so this stays fixed until then.
let sessionEnabled = false;

function setSessionEnabled(enabled) {
  sessionEnabled = !!enabled;
}

function getSessionEnabled() {
  return sessionEnabled;
}

// ---- Cache invalidation ----

// Older versions of the browser stored the original, untransformed responses
// in the HTTP cache under URLs with long cache lifetimes (hashed Next.js
// chunks, for example), and the compatibility switch changes whether responses
// are rewritten at all. A one-time cache clear after an update or a mode change
// makes sure responses are fetched through the layer in its current mode.
async function prepareWebCompatCache(guestSession, enabled = false) {
  if (!guestSession) return;
  const markerPath = path.join(app.getPath('userData'), 'web-compat-cache-version');
  const expected = `${CACHE_VERSION}:${enabled ? 'enabled' : 'disabled'}`;
  try {
    const current = (await fs.promises.readFile(markerPath, 'utf8')).trim();
    if (current === expected) return;
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      console.warn('Failed to read web compatibility cache marker:', error);
    }
  }
  try {
    await guestSession.clearCache();
    await fs.promises.mkdir(path.dirname(markerPath), { recursive: true });
    await fs.promises.writeFile(markerPath, expected);
  } catch (error) {
    console.warn('Failed to reset cache for the web compatibility layer:', error);
  }
}

module.exports = {
  attachWebCompat,
  prepareWebCompatCache,
  setSessionEnabled,
  getSessionEnabled
};
