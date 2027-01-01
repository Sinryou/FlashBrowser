const { app, nativeTheme } = require('electron');
const { EventEmitter } = require('events');
const {
  normalizeLanguagePreference,
  resolveLocale,
  createTranslator
} = require('../shared/locales.js');
const { normalizeAllowedAddress, normalizeSearchEngine } = require('../shared/url-utils.js');
const Store = require('./store.js');

// "system" follows the appearance of the OS. It is what an invalid value
// falls back to, as "auto" does for the language.
const THEME_PREFERENCES = ['system', 'light', 'dark'];

function normalizeThemePreference(value) {
  return THEME_PREFERENCES.includes(value) ? value : 'system';
}

// Everything the user can change and that survives a restart. The main process
// owns the data: the browser UI reads a snapshot at startup and is told about
// changes through the "change" event. The setters normalize their input, so
// nothing invalid is ever stored, and announce only what really changed.
class Preferences extends EventEmitter {
  constructor() {
    super();
    this.store = new Store({
      configName: 'user-preferences',
      defaults: {
        windowBounds: { width: 1280, height: 720, max: false, fullscreen: false },
        adblockEnabled: false,
        webCompatEnabled: true,
        language: 'auto',
        theme: 'system',
        searchEngine: 'google',
        showBookmarksBar: true
      }
    });
  }

  getSnapshot() {
    return {
      homepage: this.getHomepage(),
      favorites: this.getFavorites(),
      favoriteAliases: this.getFavoriteAliases(),
      language: this.getLanguagePreference(),
      locale: this.getLocale(),
      theme: this.getTheme(),
      effectiveTheme: this.getEffectiveTheme(),
      searchEngine: this.getSearchEngine(),
      showBookmarksBar: this.getShowBookmarksBar(),
      webCompatEnabled: this.getWebCompatEnabled()
    };
  }

  emitChange() {
    this.emit('change', this.getSnapshot());
  }

  // ---- Language and theme ----

  getLanguagePreference() {
    return normalizeLanguagePreference(this.store.get('language'));
  }

  // The locale the UI is shown in: the preference, or the system language for "auto".
  getLocale() {
    return resolveLocale(this.getLanguagePreference(), app.getLocale());
  }

  setLanguage(language) {
    const next = normalizeLanguagePreference(language);
    if (next === this.getLanguagePreference() && this.store.get('language') === next) {
      return;
    }
    this.store.set('language', next);
    this.emitChange();
  }

  // The choice of the user: "system", "light" or "dark".
  getTheme() {
    return normalizeThemePreference(this.store.get('theme'));
  }

  // The theme the UI is shown in: the choice of the user, or, for "system",
  // the appearance the OS reports. Where that is not dark, it is light.
  getEffectiveTheme() {
    const theme = this.getTheme();
    if (theme !== 'system') return theme;
    return nativeTheme.shouldUseDarkColors ? 'dark' : 'light';
  }

  getThemeBackgroundColor() {
    return this.getEffectiveTheme() === 'light' ? '#f8f9fa' : '#202124';
  }

  setTheme(theme) {
    const next = normalizeThemePreference(theme);
    if (next === this.getTheme() && this.store.get('theme') === next) {
      return;
    }
    this.store.set('theme', next);
    this.emitChange();
  }

  getSearchEngine() {
    return normalizeSearchEngine(this.store.get('searchEngine'));
  }

  setSearchEngine(engine) {
    const next = normalizeSearchEngine(engine);
    if (next === this.getSearchEngine() && this.store.get('searchEngine') === next) {
      return;
    }
    this.store.set('searchEngine', next);
    this.emitChange();
  }

  getShowBookmarksBar() {
    return this.store.get('showBookmarksBar') !== false;
  }

  setShowBookmarksBar(visible) {
    const next = !!visible;
    if (next === this.getShowBookmarksBar() && this.store.get('showBookmarksBar') === next) {
      return;
    }
    this.store.set('showBookmarksBar', next);
    this.emitChange();
  }

  // ---- Homepage ----

  // An empty homepage restores the default start page.
  setHomepage(homepage) {
    const raw = typeof homepage === 'string' ? homepage.trim() : '';
    const value = raw ? normalizeAllowedAddress(raw) : '';
    // The UI only offers web pages and local files; anything else is ignored here too.
    if (raw && !value) {
      return;
    }
    const previous = this.getHomepage() || '';
    if (value === previous && (!value ? this.store.get('homepage') === undefined : this.store.get('homepage') === value)) {
      return;
    }
    if (value) {
      this.store.set('homepage', value);
    } else {
      this.store.delete('homepage');
    }
    this.emitChange();
  }

  getHomepage() {
    return normalizeAllowedAddress(this.store.get('homepage'));
  }

  // ---- Favorites ----

  getFavorites() {
    const favorites = this.store.get('favorites');
    if (!Array.isArray(favorites)) return [];
    // Validate and normalize stored entries so a hand-edited config cannot put
    // non-http(s)/file addresses into the UI and URL matching remains canonical.
    const seen = new Set();
    const normalized = [];
    for (const item of favorites) {
      const url = normalizeAllowedAddress(item);
      if (url && !seen.has(url)) {
        seen.add(url);
        normalized.push(url);
      }
    }
    return normalized;
  }

  // The aliases of the favorites, without the ones of favorites that are gone.
  getFavoriteAliases() {
    const stored = this.getStoredFavoriteAliases();
    const favorites = this.getFavorites();
    const aliases = {};
    for (const [rawUrl, alias] of Object.entries(stored)) {
      const url = normalizeAllowedAddress(rawUrl);
      const value = this.sanitizeAlias(alias);
      if (url && favorites.includes(url) && value) {
        if (!Object.prototype.hasOwnProperty.call(aliases, url) || rawUrl === url) {
          aliases[url] = value;
        }
      }
    }
    return aliases;
  }

  // Adds the page to the favorites and optionally names it.
  addFavorite(url, alias) {
    const normalizedUrl = normalizeAllowedAddress(url);
    if (!normalizedUrl) {
      return;
    }
    const favorites = this.getFavorites();
    const aliases = this.getFavoriteAliases();
    const alreadyFavorite = favorites.includes(normalizedUrl);
    let changed = false;
    if (!alreadyFavorite) {
      favorites.push(normalizedUrl);
      changed = true;
    }
    if (alias !== undefined) {
      const value = this.sanitizeAlias(alias);
      const previous = typeof aliases[normalizedUrl] === 'string' ? aliases[normalizedUrl] : '';
      if (value && value !== previous) {
        aliases[normalizedUrl] = value;
        changed = true;
      }
    }
    if (changed) {
      this.store.set('favorites', favorites);
      this.store.set('favoriteAliases', aliases);
      this.emitChange();
    }
  }

  toggleFavorite(url) {
    const normalizedUrl = normalizeAllowedAddress(url);
    if (!normalizedUrl) {
      return;
    }
    const favorites = this.getFavorites();
    const aliases = this.getFavoriteAliases();
    const index = favorites.indexOf(normalizedUrl);
    if (index === -1) {
      favorites.push(normalizedUrl);
    } else {
      favorites.splice(index, 1);
      delete aliases[normalizedUrl];
    }
    this.store.set('favorites', favorites);
    this.store.set('favoriteAliases', aliases);
    this.emitChange();
  }

  removeFavorite(url) {
    const normalizedUrl = normalizeAllowedAddress(url);
    if (!normalizedUrl) return;
    const favorites = this.getFavorites();
    const nextFavorites = favorites.filter(item => item !== normalizedUrl);
    if (nextFavorites.length === favorites.length) return;
    const aliases = this.getFavoriteAliases();
    delete aliases[normalizedUrl];
    this.store.set('favorites', nextFavorites);
    this.store.set('favoriteAliases', aliases);
    this.emitChange();
  }

  removeAllFavorites() {
    const favorites = this.getFavorites();
    const aliases = this.getStoredFavoriteAliases();
    if (favorites.length === 0 && Object.keys(aliases).length === 0) {
      return;
    }
    this.store.set('favorites', []);
    this.store.set('favoriteAliases', {});
    this.emitChange();
  }

  // An empty alias removes it.
  setFavoriteAlias(url, alias) {
    const normalizedUrl = normalizeAllowedAddress(url);
    if (!normalizedUrl || !this.getFavorites().includes(normalizedUrl)) {
      return;
    }
    const aliases = this.getFavoriteAliases();
    const value = this.sanitizeAlias(alias);
    const hadKey = Object.prototype.hasOwnProperty.call(aliases, normalizedUrl);
    if (value) {
      if (hadKey && aliases[normalizedUrl] === value) {
        return;
      }
      aliases[normalizedUrl] = value;
    } else {
      if (!hadKey) {
        return;
      }
      delete aliases[normalizedUrl];
    }
    this.store.set('favoriteAliases', aliases);
    this.emitChange();
  }

  // Moves a favorite one place: -1 towards the start, 1 towards the end.
  moveFavorite(url, direction) {
    const normalizedUrl = normalizeAllowedAddress(url);
    if (!normalizedUrl) return;
    const favorites = this.getFavorites();
    const index = favorites.indexOf(normalizedUrl);
    const target = index + direction;
    if (index === -1 || target < 0 || target >= favorites.length || target === index) {
      return;
    }
    const [item] = favorites.splice(index, 1);
    favorites.splice(target, 0, item);
    this.store.set('favorites', favorites);
    this.emitChange();
  }

  getStoredFavoriteAliases() {
    const stored = this.store.get('favoriteAliases');
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? { ...stored } : {};
  }

  sanitizeAlias(alias) {
    return typeof alias === 'string' ? alias.trim() : '';
  }

  // ---- Ad blocker ----

  // Not part of the snapshot: the ad blocker reports its own state (see adblock.js).
  getAdblockEnabled() {
    return !!this.store.get('adblockEnabled');
  }

  setAdblockEnabled(enabled) {
    this.store.set('adblockEnabled', !!enabled);
  }

  // ---- Modern web compatibility ----

  // The setting is read once at startup: changing it only takes effect after
  // the browser restarts, and the cache refresh follows the same switch.
  getWebCompatEnabled() {
    return this.store.get('webCompatEnabled') !== false;
  }

  setWebCompatEnabled(enabled) {
    const next = !!enabled;
    if (next === this.getWebCompatEnabled() && this.store.get('webCompatEnabled') === next) {
      return;
    }
    this.store.set('webCompatEnabled', next);
    this.emitChange();
  }

  // ---- Window ----

  getWindowBounds() {
    return this.store.get('windowBounds') || {};
  }

  // Window bounds change continuously while the window is moved or resized, so
  // those updates are deferred unless this is the final flush on close.
  saveWindowBounds(bounds, immediate = false) {
    if (immediate) {
      this.store.set('windowBounds', bounds);
    } else {
      this.store.setDeferred('windowBounds', bounds);
    }
  }

  // ---- Texts ----

  t(key, vars) {
    return createTranslator(this.getLocale())(key, vars);
  }
}

const preferences = new Preferences();

module.exports = {
  preferences,
  t: (key, vars) => preferences.t(key, vars)
};
