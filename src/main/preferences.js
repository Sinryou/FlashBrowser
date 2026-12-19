const { app } = require('electron');
const { EventEmitter } = require('events');
const {
  normalizeLanguagePreference,
  resolveLocale,
  createTranslator
} = require('../shared/locales.js');
const { isAllowedAddress, normalizeSearchEngine } = require('../shared/url-utils.js');
const Store = require('./store.js');

function normalizeThemePreference(value) {
  return value === 'light' ? 'light' : 'dark';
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
        language: 'auto',
        theme: 'dark',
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
      searchEngine: this.getSearchEngine(),
      showBookmarksBar: this.getShowBookmarksBar()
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

  getTheme() {
    return normalizeThemePreference(this.store.get('theme'));
  }

  getThemeBackgroundColor() {
    return this.getTheme() === 'light' ? '#f8f9fa' : '#202124';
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
    const value = typeof homepage === 'string' ? homepage.trim() : '';
    // The UI only offers web pages and local files; anything else is ignored here too.
    if (value && !isAllowedAddress(value)) {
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
    const homepage = this.store.get('homepage');
    return isAllowedAddress(homepage) ? homepage : null;
  }

  // ---- Favorites ----

  getFavorites() {
    const favorites = this.store.get('favorites');
    // Validate stored entries again so a hand-edited config cannot put
    // non-http(s)/file addresses into the UI.
    return Array.isArray(favorites) ? favorites.filter(isAllowedAddress) : [];
  }

  // The aliases of the favorites, without the ones of favorites that are gone.
  getFavoriteAliases() {
    const stored = this.getStoredFavoriteAliases();
    const favorites = this.getFavorites();
    const aliases = {};
    for (const [url, alias] of Object.entries(stored)) {
      const value = this.sanitizeAlias(alias);
      if (favorites.includes(url) && value) {
        aliases[url] = value;
      }
    }
    return aliases;
  }

  // Adds the page to the favorites and optionally names it.
  addFavorite(url, alias) {
    if (!isAllowedAddress(url)) {
      return;
    }
    const favorites = this.getFavorites();
    let changed = false;
    if (favorites.indexOf(url) === -1) {
      favorites.push(url);
      this.store.set('favorites', favorites);
      changed = true;
    }
    if (alias !== undefined) {
      const aliases = this.getStoredFavoriteAliases();
      const value = this.sanitizeAlias(alias);
      const previous = typeof aliases[url] === 'string' ? aliases[url] : '';
      if (value && value !== previous) {
        aliases[url] = value;
        this.store.set('favoriteAliases', aliases);
        changed = true;
      } else if (!value && Object.prototype.hasOwnProperty.call(aliases, url)) {
        delete aliases[url];
        this.store.set('favoriteAliases', aliases);
        changed = true;
      }
    }
    if (changed) {
      this.emitChange();
    }
  }

  toggleFavorite(url) {
    if (!isAllowedAddress(url)) {
      return;
    }
    const favorites = this.getFavorites();
    const index = favorites.indexOf(url);
    if (index === -1) {
      favorites.push(url);
    } else {
      favorites.splice(index, 1);
      this.deleteStoredAlias(url);
    }
    this.store.set('favorites', favorites);
    this.emitChange();
  }

  removeFavorite(url) {
    if (typeof url !== 'string') return;
    const favorites = this.getFavorites();
    const nextFavorites = favorites.filter(item => item !== url);
    if (nextFavorites.length === favorites.length) return;
    this.store.set('favorites', nextFavorites);
    this.deleteStoredAlias(url);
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
    if (typeof url !== 'string' || !this.getFavorites().includes(url)) {
      return;
    }
    const aliases = this.getStoredFavoriteAliases();
    const value = this.sanitizeAlias(alias);
    const hadKey = Object.prototype.hasOwnProperty.call(aliases, url);
    if (value) {
      if (hadKey && aliases[url] === value) {
        return;
      }
      aliases[url] = value;
    } else {
      if (!hadKey) {
        return;
      }
      delete aliases[url];
    }
    this.store.set('favoriteAliases', aliases);
    this.emitChange();
  }

  // Moves a favorite one place: -1 towards the start, 1 towards the end.
  moveFavorite(url, direction) {
    if (typeof url !== 'string') return;
    const favorites = this.getFavorites();
    const index = favorites.indexOf(url);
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

  deleteStoredAlias(url) {
    const aliases = this.getStoredFavoriteAliases();
    if (Object.prototype.hasOwnProperty.call(aliases, url)) {
      delete aliases[url];
      this.store.set('favoriteAliases', aliases);
    }
  }

  // ---- Ad blocker ----

  // Not part of the snapshot: the ad blocker reports its own state (see adblock.js).
  getAdblockEnabled() {
    return !!this.store.get('adblockEnabled');
  }

  setAdblockEnabled(enabled) {
    this.store.set('adblockEnabled', !!enabled);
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
  isAllowedAddress,
  t: (key, vars) => preferences.t(key, vars)
};
