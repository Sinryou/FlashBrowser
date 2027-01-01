const { ipcRenderer } = require('electron');
const { state, t } = require('./state.js');
const contextMenu = require('./context-menu.js');
const { createFocusTrap } = require('./focus-trap.js');
const find = require('./find.js');
const downloads = require('./downloads.js');
const { ICONS } = require('./icons.js');
const { getTabView } = require('./navigation.js');
const { getFavoriteAlias, getFavoriteUrlLabel, getFavoriteDisplayName } = require('./favorites.js');
const favoriteDialog = require('./favorite-dialog.js');
const bookmarksBar = require('./bookmarks-bar.js');

let settingsOverlay = null;
let settingsFocusTrap = null;
let favoritesList = null;
let languageSelect = null;
let searchEngineSelect = null;
let themeInputs = [];
let bookmarksBarToggle = null;
let webCompatToggle = null;
let adblockToggle = null;
let adblockStatus = null;
let aboutVersion = null;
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
  webCompatToggle = document.getElementById('web-compat-toggle');
  adblockToggle = document.getElementById('adblock-toggle');
  adblockStatus = document.getElementById('adblock-status');
  aboutVersion = document.getElementById('about-version');

  const appInfo = ipcRenderer.sendSync('get-app-info') || {};
  aboutVersion.textContent = typeof appInfo.version === 'string' ? appInfo.version : '';
  for (const link of document.querySelectorAll('.about-link')) {
    link.addEventListener('click', event => {
      event.preventDefault();
      const url = link.href;
      close();
      getTabView().newTab(url);
    });
  }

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
      ipcRenderer.send('set-theme', input.value);
    });
  });
  bookmarksBarToggle.addEventListener('change', event => {
    state.showBookmarksBar = !!event.target.checked;
    bookmarksBar.render();
    ipcRenderer.send('set-show-bookmarks-bar', state.showBookmarksBar);
  });
  webCompatToggle.addEventListener('change', event => {
    ipcRenderer.send('set-web-compat-enabled', !!event.target.checked);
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
  if (favoriteDialog.isOpen()) {
    favoriteDialog.close();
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

function openFavoriteLink(event) {
  event.preventDefault();
  getTabView().newTab(event.currentTarget.dataset.url || event.currentTarget.href);
}

// The favorites list is rebuilt whenever the settings page shows it.
function renderFavoritesList() {
  favoritesList.textContent = '';
  const list = document.createElement('ul');
  list.className = 'favorites-list';
  if (state.favorites.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'favorites-empty';
    empty.textContent = t('overlay.noFavorites');
    list.appendChild(empty);
    favoritesList.appendChild(list);
    return;
  }
  state.favorites.forEach(url => {
    if (typeof url !== 'string') return;
    const item = document.createElement('li');
    item.className = 'favorite-item';

    const icon = document.createElement('span');
    icon.className = 'favorite-icon';
    icon.innerHTML = ICONS.globe;

    const info = document.createElement('div');
    info.className = 'favorite-info';

    const link = document.createElement('a');
    link.className = 'favorite-link';
    link.href = url;
    link.dataset.url = url;
    link.title = url;
    link.textContent = getFavoriteDisplayName(url);
    link.onclick = openFavoriteLink;
    info.appendChild(link);

    if (getFavoriteAlias(url)) {
      const urlLabel = document.createElement('span');
      urlLabel.className = 'favorite-url';
      urlLabel.textContent = getFavoriteUrlLabel(url);
      info.appendChild(urlLabel);
    }

    const edit = document.createElement('button');
    edit.type = 'button';
    edit.className = 'favorite-edit-alias';
    edit.textContent = t('bookmarks.editAlias');
    edit.addEventListener('click', () => favoriteDialog.openEditAlias(url));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'favorite-remove';
    remove.textContent = t('overlay.remove');
    remove.addEventListener('click', () => ipcRenderer.send('remove-favorite-url', url));

    item.appendChild(icon);
    item.appendChild(info);
    item.appendChild(edit);
    item.appendChild(remove);
    list.appendChild(item);
  });
  favoritesList.appendChild(list);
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

function showWebCompatPreference() {
  webCompatToggle.checked = state.webCompatEnabled;
}

function syncControls() {
  showLanguagePreference();
  showSearchEnginePreference();
  showThemePreference();
  showBookmarksBarPreference();
  showWebCompatPreference();
}

function renderAdblockStatus() {
  if (!lastAdblockState) {
    adblockStatus.textContent = adblockToggle.checked ? t('adblock.loading') : '';
    return;
  }
  const reported = lastAdblockState;
  adblockToggle.checked = !!reported.enabled;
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
  showWebCompatPreference,
  refreshFavoritesIfOpen
};
