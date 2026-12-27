const { ipcRenderer } = require('electron');
const { state, t } = require('./state.js');
const contextMenu = require('./context-menu.js');
const { createFocusTrap } = require('./focus-trap.js');
const find = require('./find.js');
const downloads = require('./downloads.js');
const {
  renderBookmarksBar,
  createFavoritesList,
  isFavoriteDialogOpen,
  closeFavoriteDialog
} = require('./bookmarks.js');

let settingsOverlay = null;
let settingsFocusTrap = null;
let favoritesList = null;
let languageSelect = null;
let searchEngineSelect = null;
let themeInputs = [];
let bookmarksBarToggle = null;
let adblockToggle = null;
let adblockStatus = null;
// The last state the main process reported; null until the first report.
let lastAdblockState = null;

function init() {
  settingsOverlay = document.getElementById('overlay');
  settingsFocusTrap = createFocusTrap(settingsOverlay);
  favoritesList = document.getElementById('favorites-list');
  languageSelect = document.getElementById('language-select');
  searchEngineSelect = document.getElementById('search-engine-select');
  themeInputs = Array.from(document.querySelectorAll('input[name="theme"]'));
  bookmarksBarToggle = document.getElementById('bookmarks-bar-toggle');
  adblockToggle = document.getElementById('adblock-toggle');
  adblockStatus = document.getElementById('adblock-status');

  // ---- Showing and hiding the page ----

  document.getElementById('overlay-close').addEventListener('click', toggle);
  // The settings page gets out of the way when a page is opened from it, or from
  // the bookmarks bar above it.
  for (const id of ['favorites-list', 'bookmarks-bar']) {
    document.getElementById(id).addEventListener('click', event => {
      if (event.target.closest('.favorite-link, .bookmark-item')) close();
    });
  }
  // Escape closes whatever is on top: the dialog, the menu of a bookmark or a tab, the
  // downloads panel, the settings page.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    closeTopmost();
  });

  const settingsNavItems = Array.from(document.querySelectorAll('.settings-nav-item'));
  settingsNavItems.forEach(item => {
    item.addEventListener('click', event => {
      event.preventDefault();
      const target = document.querySelector(item.getAttribute('href'));
      if (!target) return;
      settingsNavItems.forEach(other => other.classList.toggle('active', other === item));
      target.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  });

  document.getElementById('clear-cache-button').addEventListener('click', () => ipcRenderer.send('clear-cache'));
  document.getElementById('clear-favorites-button').addEventListener('click', () => ipcRenderer.send('remove-all-favorites'));

  // ---- The switches ----

  languageSelect.addEventListener('change', () => {
    ipcRenderer.send('set-language', languageSelect.value);
  });
  searchEngineSelect.addEventListener('change', () => {
    ipcRenderer.send('set-search-engine', searchEngineSelect.value);
  });
  themeInputs.forEach(input => {
    input.addEventListener('change', () => {
      if (!input.checked) return;
      ipcRenderer.send('set-theme', input.value === 'light' ? 'light' : 'dark');
    });
  });
  bookmarksBarToggle.addEventListener('change', event => {
    state.showBookmarksBar = !!event.target.checked;
    renderBookmarksBar();
    ipcRenderer.send('set-show-bookmarks-bar', state.showBookmarksBar);
  });

  // ---- The ad blocker switch ----

  adblockToggle.addEventListener('change', () => {
    ipcRenderer.send('set-adblock', adblockToggle.checked);
    adblockStatus.textContent = adblockToggle.checked ? t('adblock.loading') : '';
  });
  ipcRenderer.on('adblock-state', (event, reported) => {
    if (!reported) return;
    lastAdblockState = reported;
    renderAdblockStatus();
  });
  ipcRenderer.send('get-adblock-state');

  syncControls();
}

// ---- Showing and hiding ----

function isOpen() {
  return getComputedStyle(settingsOverlay).display !== 'none';
}

// Shows the settings page, or hides it when it is open.
function toggle() {
  if (isOpen()) {
    close();
    return;
  }
  find.close();
  renderFavoritesList();
  settingsOverlay.style.display = 'block';
  settingsOverlay.setAttribute('aria-hidden', 'false');
  settingsFocusTrap.activate();
}

function close() {
  if (!isOpen()) return;
  settingsOverlay.style.display = 'none';
  settingsOverlay.setAttribute('aria-hidden', 'true');
  settingsFocusTrap.deactivate();
}

function closeTopmost() {
  if (isFavoriteDialogOpen()) {
    closeFavoriteDialog();
    return true;
  }
  if (contextMenu.isOpen()) {
    contextMenu.hide();
    return true;
  }
  if (downloads.isOpen()) {
    downloads.hide(true);
    return true;
  }
  if (isOpen()) {
    close();
    return true;
  }
  if (find.isOpen()) {
    find.close();
    return true;
  }
  return false;
}

// ---- Content ----

// The favorites list is rebuilt whenever the settings page shows it.
function renderFavoritesList() {
  favoritesList.textContent = '';
  favoritesList.appendChild(createFavoritesList());
}

function refreshFavoritesIfOpen() {
  if (isOpen()) renderFavoritesList();
}

// ---- The switches, as the preferences are ----

function showLanguagePreference() {
  languageSelect.value = state.languagePreference;
}

function showSearchEnginePreference() {
  searchEngineSelect.value = state.searchEngine;
}

function showThemePreference() {
  themeInputs.forEach(input => {
    input.checked = input.value === state.themePreference;
  });
}

function showBookmarksBarPreference() {
  bookmarksBarToggle.checked = state.showBookmarksBar;
}

function syncControls() {
  showLanguagePreference();
  showSearchEnginePreference();
  showThemePreference();
  showBookmarksBarPreference();
}

function renderAdblockStatus() {
  if (!lastAdblockState) {
    adblockStatus.textContent = adblockToggle.checked ? t('adblock.loading') : '';
    return;
  }
  const reported = lastAdblockState;
  adblockToggle.checked = !!reported.enabled;
  adblockToggle.disabled = reported.status === 'loading';
  if (reported.status === 'loading') {
    adblockStatus.textContent = t('adblock.loading');
  } else if (reported.status === 'error') {
    adblockStatus.textContent = t('adblock.failed', {
      message: reported.message || t('adblock.unknownError')
    });
  } else if (reported.status === 'enabled') {
    adblockStatus.textContent = t('adblock.enabled');
  } else {
    adblockStatus.textContent = '';
  }
}

// ---- After a start or a language change ----

function render() {
  syncControls();
  renderAdblockStatus();
  refreshFavoritesIfOpen();
}

module.exports = {
  init,
  render,
  isOpen,
  toggle,
  close,
  closeTopmost,
  showLanguagePreference,
  showSearchEnginePreference,
  showThemePreference,
  showBookmarksBarPreference,
  refreshFavoritesIfOpen
};
