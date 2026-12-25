const { ipcRenderer } = require('electron');
const { state, t, isStartPage, normalizeAllowedAddress } = require('./state.js');
const { createFocusTrap } = require('./focus-trap.js');
const { getTabView, getActiveWebview, getAddressBar, getAddressBarWrapper } = require('./navigation.js');
const { createIcon, ICONS } = require('./icons.js');
const { showToast } = require('./toast.js');
const find = require('./find.js');

let favoriteButton = null;
let bookmarksBar = null;
let bookmarkContextMenu = null;
let favoriteDialog = null;
let favoriteDialogFocusTrap = null;
let favoriteDialogTitle = null;
let favoriteDialogForm = null;
let favoriteDialogUrl = null;
let favoriteDialogAlias = null;
let favoriteDialogError = null;
let favoriteDialogCancel = null;
let favoriteDialogMode = 'add';
// Tracks the full URL behind an inline autocomplete suggestion so pressing
// Enter preserves https:// or file:/// instead of falling back to http://.
let activeCompletion = null;
let lastFavoriteButtonState = null;

function init() {
  bookmarksBar = document.getElementById('bookmarks-bar');
  bookmarkContextMenu = document.getElementById('bookmark-context-menu');
  favoriteDialog = document.getElementById('favorite-dialog');
  favoriteDialogFocusTrap = createFocusTrap(favoriteDialog);
  favoriteDialogTitle = document.getElementById('favorite-dialog-title');
  favoriteDialogForm = document.getElementById('favorite-dialog-form');
  favoriteDialogUrl = document.getElementById('favorite-dialog-url');
  favoriteDialogAlias = document.getElementById('favorite-dialog-alias');
  favoriteDialogError = document.getElementById('favorite-dialog-error');
  favoriteDialogCancel = document.getElementById('favorite-dialog-cancel');

  // ---- The favorite button inside the address bar ----

  favoriteButton = document.createElement('button');
  favoriteButton.type = 'button';
  favoriteButton.id = 'favorite-button';
  favoriteButton.className = 'address-favorite';
  favoriteButton.disabled = true;
  favoriteButton.innerHTML = ICONS.favoriteOutline;
  getAddressBarWrapper().appendChild(favoriteButton);
  favoriteButton.addEventListener('click', toggleFavorite);

  // ---- The bookmarks bar and its menu ----

  bookmarksBar.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.target && event.target.closest ? event.target.closest('.bookmark-item') : null;
    const url = target && target.dataset ? target.dataset.url : '';
    showBookmarkContextMenu(event.clientX, event.clientY, url);
  });
  // The menu closes on anything that happens outside of it.
  const hideBookmarkContextMenuIfOutside = event => {
    if (bookmarkContextMenu.hidden || bookmarkContextMenu.contains(event.target)) return;
    hideBookmarkContextMenu();
  };
  document.addEventListener('click', hideBookmarkContextMenuIfOutside);
  document.addEventListener('contextmenu', hideBookmarkContextMenuIfOutside);
  document.addEventListener('scroll', hideBookmarkContextMenu, true);
  window.addEventListener('blur', hideBookmarkContextMenu);
  window.addEventListener('resize', hideBookmarkContextMenu);

  // ---- The dialog that adds a favorite or changes the alias of one ----

  favoriteDialogForm.addEventListener('submit', event => {
    event.preventDefault();
    if (favoriteDialogMode === 'add') {
      const url = normalizeAllowedAddress(favoriteDialogUrl.value);
      if (!url) {
        setFavoriteDialogError(t('bookmarks.invalidUrl'));
        favoriteDialogUrl.focus();
        return;
      }
      const alreadyFavorite = state.favorites.includes(url);
      ipcRenderer.send('add-favorite', url, favoriteDialogAlias.value.trim());
      if (!alreadyFavorite) {
        showToast(t('toast.favoriteAdded'));
      }
    } else {
      ipcRenderer.send('set-favorite-alias', favoriteDialogUrl.value, favoriteDialogAlias.value.trim());
    }
    closeFavoriteDialog();
  });
  favoriteDialogCancel.addEventListener('click', closeFavoriteDialog);
  favoriteDialog.addEventListener('click', event => {
    if (event.target === favoriteDialog) closeFavoriteDialog();
  });

  // ---- Completion of favorites in the address bar ----

  getAddressBar().addEventListener('input', completeFavorite);
  getAddressBar().addEventListener('blur', () => {
    activeCompletion = null;
  });

  syncFavoriteButton();
}

// Brings the favorite button and the bookmarks bar in line with the current
// favorites, page and language.
function render() {
  syncFavoriteButton();
  renderBookmarksBar();
}

// ---- Favorite button ----

// The address that is favorited: the one shown in the tab, or, while the tab
// cannot be asked (it shows a plugin document, for example), the one in the
// address bar.
function getCurrentFavoriteUrl() {
  const getNormalizedFavoriteAddress = value => {
    const normalized = normalizeAllowedAddress(value);
    return normalized && !isStartPage(normalized) ? normalized : null;
  };
  const webview = getActiveWebview();
  let url = '';
  if (webview) {
    try {
      url = typeof webview.getURL === 'function' ? webview.getURL() : '';
    } catch (error) {
      url = '';
    }
  }
  return getNormalizedFavoriteAddress(url) || getNormalizedFavoriteAddress(getAddressBar().value || '');
}

function syncFavoriteButton() {
  const url = getCurrentFavoriteUrl();
  const isFavorite = !!url && state.favorites.includes(url);
  const title = url
    ? t(isFavorite ? 'toolbar.unfavorite' : 'toolbar.favorite')
    : t('toolbar.favorite');
  const stateKey = `${url || ''}\n${isFavorite ? '1' : '0'}\n${title}`;
  if (lastFavoriteButtonState === stateKey) return;
  lastFavoriteButtonState = stateKey;
  favoriteButton.disabled = !url;
  favoriteButton.classList.toggle('active', isFavorite);
  favoriteButton.setAttribute('aria-pressed', String(isFavorite));
  favoriteButton.innerHTML = isFavorite ? ICONS.favorite : ICONS.favoriteOutline;
  favoriteButton.title = title;
  favoriteButton.setAttribute('aria-label', title);
}

// Shows the change at once; the main process then confirms it with a new
// preference snapshot.
function toggleFavorite() {
  const url = getCurrentFavoriteUrl();
  if (!url) return;
  if (state.favorites.includes(url)) {
    state.favorites = state.favorites.filter(item => item !== url);
    showToast(t('toast.favoriteRemoved'));
  } else {
    state.favorites = state.favorites.concat(url);
    showToast(t('toast.favoriteAdded'));
  }
  render();
  ipcRenderer.send('toggle-favorite', url);
}

// ---- Names of favorites ----

function getFavoriteAlias(url) {
  return state.favoriteAliases && typeof state.favoriteAliases[url] === 'string' ? state.favoriteAliases[url].trim() : '';
}

// The scheme and a leading "www." are left out of what is typed and shown for a
// web favorite; Windows file:/// drive paths keep the drive letter without the
// extra leading slash.
function stripScheme(url) {
  if (/^file:\/\/\/[a-z]:\//i.test(url)) {
    return url.slice('file:///'.length);
  }
  return url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./i, '');
}

function getFavoriteUrlLabel(url) {
  return stripScheme(url).replace(/\/$/, '');
}

function getFavoriteDisplayName(url) {
  return getFavoriteAlias(url) || getFavoriteUrlLabel(url);
}

// ---- Bookmarks bar ----

function renderBookmarksBar() {
  const items = Array.isArray(state.favorites) ? state.favorites.filter(item => typeof item === 'string') : [];
  const visible = state.showBookmarksBar && items.length > 0;
  bookmarksBar.hidden = !visible;
  document.body.classList.toggle('bookmarks-bar-visible', visible);
  bookmarksBar.textContent = '';
  if (!visible) {
    find.updatePosition();
    return;
  }
  items.forEach(url => {
    const item = document.createElement('button');
    item.type = 'button';
    item.className = 'bookmark-item';
    item.dataset.url = url;
    item.title = url;
    item.setAttribute('aria-label', url);
    item.appendChild(createIcon('globe', 'bookmark-icon'));
    const label = document.createElement('span');
    label.className = 'bookmark-title';
    label.textContent = getFavoriteDisplayName(url);
    item.appendChild(label);
    item.addEventListener('click', event => {
      event.preventDefault();
      // Ctrl (Cmd on macOS) opens the page in a new tab.
      if (event.ctrlKey || event.metaKey) {
        getTabView().newTab(url);
      } else {
        getTabView().changeTab(url);
      }
    });
    bookmarksBar.appendChild(item);
  });
  find.updatePosition();
}

// ---- Menu of the bookmarks bar ----

function hideBookmarkContextMenu() {
  bookmarkContextMenu.hidden = true;
}

function isBookmarkMenuOpen() {
  return !bookmarkContextMenu.hidden;
}

function appendContextMenuItem(menu, label, action, options = {}) {
  const item = document.createElement('button');
  item.type = 'button';
  item.className = 'context-menu-item' + (options.danger ? ' context-menu-item--danger' : '');
  item.textContent = label;
  item.setAttribute('role', 'menuitem');
  item.disabled = !!options.disabled;
  item.addEventListener('click', event => {
    event.preventDefault();
    event.stopPropagation();
    hideBookmarkContextMenu();
    if (!item.disabled) action();
  });
  menu.appendChild(item);
  return item;
}

function appendContextMenuSeparator(menu) {
  const separator = document.createElement('div');
  separator.className = 'context-menu-separator';
  separator.setAttribute('role', 'separator');
  menu.appendChild(separator);
}

// Without a url the menu belongs to the bar itself, with one it belongs to that bookmark.
function showBookmarkContextMenu(x, y, url) {
  bookmarkContextMenu.textContent = '';
  if (url) {
    const index = state.favorites.indexOf(url);
    appendContextMenuItem(bookmarkContextMenu, t('bookmarks.editAlias'), () => openFavoriteAliasDialog(url));
    appendContextMenuItem(bookmarkContextMenu, t('bookmarks.moveEarlier'), () => ipcRenderer.send('move-favorite', url, -1), { disabled: index <= 0 });
    appendContextMenuItem(bookmarkContextMenu, t('bookmarks.moveLater'), () => ipcRenderer.send('move-favorite', url, 1), { disabled: index < 0 || index >= state.favorites.length - 1 });
    appendContextMenuSeparator(bookmarkContextMenu);
    appendContextMenuItem(bookmarkContextMenu, t('bookmarks.delete'), () => ipcRenderer.send('remove-favorite-url', url), { danger: true });
  } else {
    appendContextMenuItem(bookmarkContextMenu, t('bookmarks.hideBar'), () => {
      state.showBookmarksBar = false;
      render();
      ipcRenderer.send('set-show-bookmarks-bar', false);
    });
    appendContextMenuItem(bookmarkContextMenu, t('bookmarks.addFavorite'), () => openAddFavoriteDialog());
  }
  bookmarkContextMenu.hidden = false;
  bookmarkContextMenu.style.left = '0px';
  bookmarkContextMenu.style.top = '0px';
  const rect = bookmarkContextMenu.getBoundingClientRect();
  const left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 4));
  const top = Math.max(4, Math.min(y, window.innerHeight - rect.height - 4));
  bookmarkContextMenu.style.left = left + 'px';
  bookmarkContextMenu.style.top = top + 'px';
}

// ---- Favorite dialog ----

function setFavoriteDialogError(message) {
  favoriteDialogError.textContent = message || '';
  favoriteDialogError.hidden = !message;
}

function openAddFavoriteDialog() {
  favoriteDialogMode = 'add';
  favoriteDialogTitle.textContent = t('bookmarks.addTitle');
  favoriteDialogUrl.readOnly = false;
  favoriteDialogUrl.value = getCurrentFavoriteUrl() || '';
  favoriteDialogAlias.value = favoriteDialogUrl.value ? getFavoriteAlias(favoriteDialogUrl.value) : '';
  setFavoriteDialogError('');
  favoriteDialog.hidden = false;
  favoriteDialogFocusTrap.activate();
  if (favoriteDialogUrl.value) {
    favoriteDialogAlias.focus();
  } else {
    favoriteDialogUrl.focus();
  }
}

function openFavoriteAliasDialog(url) {
  favoriteDialogMode = 'edit';
  favoriteDialogTitle.textContent = t('bookmarks.editAliasTitle');
  favoriteDialogUrl.readOnly = true;
  favoriteDialogUrl.value = url;
  favoriteDialogAlias.value = getFavoriteAlias(url);
  setFavoriteDialogError('');
  favoriteDialog.hidden = false;
  favoriteDialogFocusTrap.activate();
  favoriteDialogAlias.focus();
  favoriteDialogAlias.select();
}

function closeFavoriteDialog() {
  favoriteDialog.hidden = true;
  setFavoriteDialogError('');
  favoriteDialogFocusTrap.deactivate();
}

function isFavoriteDialogOpen() {
  return !favoriteDialog.hidden;
}

// ---- The favorites list of the settings page ----

function openFavoriteLink(event) {
  event.preventDefault();
  getTabView().newTab(event.currentTarget.dataset.url || event.currentTarget.href);
}

function createFavoritesList() {
  const list = document.createElement('ul');
  list.className = 'favorites-list';
  if (state.favorites.length === 0) {
    const empty = document.createElement('li');
    empty.className = 'favorites-empty';
    empty.textContent = t('overlay.noFavorites');
    list.appendChild(empty);
    return list;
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
    edit.addEventListener('click', () => openFavoriteAliasDialog(url));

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
  return list;
}

// ---- Completion in the address bar ----

// Completes what was typed in the address bar from the favorites list, with the
// completed part selected so that the next keystroke replaces it.
function completeFavorite(event) {
  activeCompletion = null;
  // Only typed text is completed: not while an IME is composing, not on paste, and
  // not on deletions, so Backspace right after a completion undoes it instead of
  // deleting a character of the completion.
  if (event.isComposing || event.inputType !== 'insertText') return;
  const addressBar = getAddressBar();
  const typed = addressBar.value;
  if (!typed || !Array.isArray(state.favorites)) return;
  if (addressBar.selectionStart !== typed.length || addressBar.selectionEnd !== typed.length) return;
  const typedLower = typed.toLowerCase();
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed);
  let matchedUrl = null;
  let matchedDisplay = null;
  for (const url of state.favorites) {
    if (typeof url !== 'string') continue;
    const candidates = hasScheme
      ? [url]
      : [stripScheme(url), url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')];
    for (const candidate of candidates) {
      if (candidate.length > typed.length && candidate.toLowerCase().startsWith(typedLower)) {
        matchedUrl = url;
        matchedDisplay = typed + candidate.slice(typed.length);
        break;
      }
    }
    if (matchedUrl) break;
  }
  if (!matchedUrl) return;
  addressBar.value = matchedDisplay;
  addressBar.setSelectionRange(typed.length, matchedDisplay.length);
  activeCompletion = { display: matchedDisplay, url: matchedUrl };
}

function consumeCompletedFavorite(input) {
  if (!activeCompletion) return null;
  const text = typeof input === 'string' ? input.trim() : '';
  const match = text === activeCompletion.display ? activeCompletion.url : null;
  activeCompletion = null;
  return match;
}

module.exports = {
  init,
  render,
  renderBookmarksBar,
  syncFavoriteButton,
  getCurrentFavoriteUrl,
  createFavoritesList,
  isFavoriteDialogOpen,
  closeFavoriteDialog,
  isBookmarkMenuOpen,
  hideBookmarkContextMenu,
  consumeCompletedFavorite
};
