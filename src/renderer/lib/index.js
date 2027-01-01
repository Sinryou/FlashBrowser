// Start-up of the browser UI. The page has Node.js integration, so the UI is a
// set of CommonJS modules that do nothing when they are merely loaded. This is
// the only place that sets them up, in an order that matters:
//
//   1. the preferences, because everything renders its texts in the current language;
//   2. the pop-up menus, which the tab strip opens on a right-click;
//   3. the tab strip that electron-navigation creates, and the patches for it;
//   4. the window controls, which change how the chrome is laid out;
//   5. the full screen bookkeeping, which reads the layout after 3 and 4;
//   6. the rest of the UI, the texts, and the first tab last.
const { ipcRenderer } = require('electron');
const { state, init: initState, applyPreferences, setLocale } = require('./state.js');
const i18n = require('./i18n.js');
const contextMenu = require('./context-menu.js');
const navigation = require('./navigation.js');
const windowControls = require('./window-controls.js');
const fullscreen = require('./fullscreen.js');
const favorites = require('./favorites.js');
const favoriteDialog = require('./favorite-dialog.js');
const bookmarksBar = require('./bookmarks-bar.js');
const settings = require('./settings.js');
const toolbar = require('./toolbar.js');
const downloads = require('./downloads.js');
const find = require('./find.js');
const commands = require('./commands.js');
const errorPage = require('./error-page.js');
const { showToast } = require('./toast.js');

initState();
i18n.applyTheme();
contextMenu.init();
navigation.init({
  // Runs before electron-navigation has removed a closed tab.
  tabChanged: () => {
    favorites.syncFavoriteButton();
    find.close();
  },
  // A new tab, an address-bar navigation, or closing a tab dismisses the settings page.
  newTabOpened: () => settings.close(),
  tabClosed: () => settings.close(),
  addressNavigated: () => settings.close(),
  // Guest methods only work from dom-ready on.
  webviewReady: () => toolbar.syncMuteButton(),
  pageNavigated: () => favorites.syncFavoriteButton(),
  leftHtmlFullscreen: () => fullscreen.restoreChromeAfterHtmlFullscreen(),
  loadFailed: (webview, event) => errorPage.showLoadError(webview, event)
});
windowControls.init();
fullscreen.init();
favorites.init({ onChange: bookmarksBar.render });
favoriteDialog.init();
bookmarksBar.init();
navigation.setAddressOverrideResolver(favorites.consumeCompletedFavorite);
settings.init();
toolbar.init();
downloads.init();

// What has to be re-rendered after a start and after a language change.
i18n.onRender(() => {
  bookmarksBar.render();
  settings.render();
  navigation.refreshTooltips();
});

ipcRenderer.on('preferences-changed', (event, preferences) => {
  if (!preferences) return;
  const next = applyPreferences(preferences);
  bookmarksBar.render();
  settings.showBookmarksBarPreference();
  settings.showWebCompatPreference();
  const localeChanged = next.locale !== state.currentLocale;
  // The choice of the user and the theme it results in change apart: a change
  // of the OS appearance changes the latter while the preference follows it.
  const themePreferenceChanged = next.theme !== state.themePreference;
  const themeChanged = next.effectiveTheme !== state.effectiveTheme;
  const searchEngineChanged = next.searchEngine !== state.searchEngine;
  state.languagePreference = next.language;
  state.themePreference = next.theme;
  state.effectiveTheme = next.effectiveTheme;
  state.searchEngine = next.searchEngine;
  if (localeChanged) {
    // Renders everything, the favorites list of the settings page included.
    setLocale(next.locale);
    i18n.render();
  } else {
    settings.showLanguagePreference();
    settings.refreshFavoritesIfOpen();
  }
  if (themePreferenceChanged) {
    settings.showThemePreference();
  }
  if (themeChanged) {
    i18n.applyTheme();
    find.destroy();
  }
  if (searchEngineChanged) {
    settings.showSearchEnginePreference();
  }
  if (localeChanged || themeChanged || searchEngineChanged) {
    navigation.reloadStartPages();
  }
});

ipcRenderer.on('app-command', (event, command) => commands.run(command));
ipcRenderer.on('toast', (_event, message) => {
  if (typeof message === 'string') showToast(message);
});
ipcRenderer.on('open-file', (event, url) => {
  if (typeof url !== 'string') return;
  navigation.openFileInNewTab(url);
});

// Runs after the tabs have actually changed: the callbacks of electron-navigation
// run before a closed tab is removed, so they cannot be used to read the active tab.
// A tab switch mutates several elements in one frame, so coalesce the updates.
let tabUiFrame = null;
function syncTabUi() {
  tabUiFrame = null;
  favorites.syncFavoriteButton();
  toolbar.syncMuteButton();
  find.destroyIfDetached();
}
new MutationObserver(() => {
  if (tabUiFrame !== null) return;
  tabUiFrame = requestAnimationFrame(syncTabUi);
}).observe(document.getElementById('nav-body-views'), {
  subtree: true,
  childList: true,
  attributes: true,
  attributeFilter: ['class']
});

i18n.render();
openInitialTab();

// The opening tabs show any files from the command line, else the homepage, else the start page.
function openInitialTab() {
  // Files from the command line reach the UI as "--open=<url>" in its
  // process.argv (see the main process).
  const OPEN_ARGUMENT = '--open=';
  const openUrls = process.argv
    .filter(argument => typeof argument === 'string' && argument.startsWith(OPEN_ARGUMENT))
    .map(argument => argument.slice(OPEN_ARGUMENT.length))
    .filter(url => /^(?:https?|file):\/\//i.test(url));
  if (openUrls.length > 0) {
    for (const openUrl of openUrls) {
      navigation.openFileInNewTab(openUrl);
    }
  } else if (state.homepage) {
    navigation.getTabView().newTab(state.homepage, { icon: 'clean' });
  } else {
    navigation.openStartPageInNewTab();
  }
}
