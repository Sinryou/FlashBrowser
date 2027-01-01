const path = require('path');
const os = require('os');
const { ipcRenderer } = require('electron');
const { pathToFileURL } = require('url');
const { LANGUAGE_PREFERENCES, resolveLocale, createTranslator } = require('../../shared/locales.js');
const { normalizeAllowedAddress, normalizeSearchEngine } = require('../../shared/url-utils.js');

// Local start page with a search box. It replaces https://search.flash.pm/, which no longer exists.
const START_PAGE_BASE = pathToFileURL(path.join(__dirname, '..', 'startpage.html')).href;

function isStartPage(url) {
  return typeof url === 'string' && (url === START_PAGE_BASE || url.startsWith(START_PAGE_BASE + '?') || url.startsWith(START_PAGE_BASE + '#'));
}

// The preferences as the browser UI keeps them. The main process is the single
// source of truth: it sends a snapshot at startup (see init) and a new one after
// every change (see index.js).
const state = {
  favorites: [],
  favoriteAliases: {},
  showBookmarksBar: true,
  webCompatEnabled: true,
  languagePreference: 'auto',
  currentLocale: 'en',
  // The theme the user chose, and the one the UI is shown in: for "system"
  // that is what the main process resolved from the appearance of the OS.
  themePreference: 'system',
  effectiveTheme: 'light',
  searchEngine: 'google',
  // Read once: the homepage only decides which page the first tab opens.
  homepage: null
};

let translator = createTranslator(state.currentLocale);

function t(key, vars) {
  return translator(key, vars);
}

function normalizePreferences(preferences) {
  const language = LANGUAGE_PREFERENCES.includes(preferences.language) ? preferences.language : 'auto';
  const rawFavorites = Array.isArray(preferences.favorites) ? preferences.favorites : [];
  const favorites = [];
  const seen = new Set();
  for (const item of rawFavorites) {
    const normalized = normalizeAllowedAddress(item);
    if (normalized && !seen.has(normalized)) {
      seen.add(normalized);
      favorites.push(normalized);
    }
  }
  const aliases = preferences.favoriteAliases;
  const theme = ['system', 'light', 'dark'].includes(preferences.theme) ? preferences.theme : 'system';
  return {
    favorites,
    favoriteAliases: aliases && typeof aliases === 'object' && !Array.isArray(aliases) ? aliases : {},
    showBookmarksBar: preferences.showBookmarksBar !== false,
    webCompatEnabled: preferences.webCompatEnabled !== false,
    language,
    locale: typeof preferences.locale === 'string' ? preferences.locale : resolveLocale(language, navigator.language || ''),
    theme,
    // For "system" the theme is the one the main process read from the OS,
    // which is light unless it was reported as dark.
    effectiveTheme: theme === 'system' ? (preferences.effectiveTheme === 'dark' ? 'dark' : 'light') : theme,
    searchEngine: normalizeSearchEngine(preferences.searchEngine)
  };
}

// Stores the favorites and the bookmarks bar setting of a snapshot. Language and
// theme are only returned: the caller decides what a change means.
function applyPreferences(preferences) {
  const normalized = normalizePreferences(preferences);
  state.favorites = normalized.favorites;
  state.favoriteAliases = normalized.favoriteAliases;
  state.showBookmarksBar = normalized.showBookmarksBar;
  state.webCompatEnabled = normalized.webCompatEnabled;
  return normalized;
}

function setLocale(locale) {
  state.currentLocale = locale;
  translator = createTranslator(locale);
}

// Reads the snapshot from the main process. Has to run before anything renders text.
function init() {
  const snapshot = ipcRenderer.sendSync('get-preferences') || {};
  const normalized = applyPreferences(snapshot);
  state.homepage = typeof snapshot.homepage === 'string' ? snapshot.homepage : null;
  state.languagePreference = normalized.language;
  state.themePreference = normalized.theme;
  state.effectiveTheme = normalized.effectiveTheme;
  state.searchEngine = normalized.searchEngine;
  setLocale(normalized.locale);
}

// The start page is a guest page without Node.js integration, so what it has to
// know comes through the URL: beside its language, the theme it is shown in,
// and search engine the home folder, for the addresses that start with "~".
// Windows has no such paths, so its home folder is not passed on.
function getStartPageUrl(locale) {
  const home = process.platform === 'win32' ? '' : `&home=${encodeURIComponent(os.homedir())}`;
  return `${START_PAGE_BASE}?lang=${encodeURIComponent(locale || state.currentLocale)}&theme=${encodeURIComponent(state.effectiveTheme)}&engine=${encodeURIComponent(state.searchEngine)}${home}`;
}

module.exports = {
  state,
  t,
  init,
  applyPreferences,
  setLocale,
  getStartPageUrl,
  isStartPage,
  normalizeAllowedAddress
};
