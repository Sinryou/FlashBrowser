// Modal dialog that adds a new favorite or changes the alias of an existing one.
const { ipcRenderer } = require('electron');
const { state, t, normalizeAllowedAddress } = require('./state.js');
const { createFocusTrap } = require('./focus-trap.js');
const { getCurrentFavoriteUrl, getFavoriteAlias } = require('./favorites.js');
const { showToast } = require('./toast.js');

let favoriteDialog = null;
let favoriteDialogFocusTrap = null;
let favoriteDialogTitle = null;
let favoriteDialogForm = null;
let favoriteDialogUrl = null;
let favoriteDialogAlias = null;
let favoriteDialogError = null;
let favoriteDialogCancel = null;
let favoriteDialogMode = 'add';

function init() {
  favoriteDialog = document.getElementById('favorite-dialog');
  favoriteDialogFocusTrap = createFocusTrap(favoriteDialog);
  favoriteDialogTitle = document.getElementById('favorite-dialog-title');
  favoriteDialogForm = document.getElementById('favorite-dialog-form');
  favoriteDialogUrl = document.getElementById('favorite-dialog-url');
  favoriteDialogAlias = document.getElementById('favorite-dialog-alias');
  favoriteDialogError = document.getElementById('favorite-dialog-error');
  favoriteDialogCancel = document.getElementById('favorite-dialog-cancel');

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
    close();
  });
  favoriteDialogCancel.addEventListener('click', close);
  favoriteDialog.addEventListener('click', event => {
    if (event.target === favoriteDialog) close();
  });
}

function setFavoriteDialogError(message) {
  favoriteDialogError.textContent = message || '';
  favoriteDialogError.hidden = !message;
}

function openAdd() {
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

function openEditAlias(url) {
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

function close() {
  favoriteDialog.hidden = true;
  setFavoriteDialogError('');
  favoriteDialogFocusTrap.deactivate();
}

function isOpen() {
  return !favoriteDialog.hidden;
}

module.exports = {
  init,
  openAdd,
  openEditAlias,
  close,
  isOpen
};
