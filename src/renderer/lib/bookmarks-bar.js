// The bookmarks bar below the toolbar and its right-click menu.
const { ipcRenderer } = require('electron');
const { state, t } = require('./state.js');
const contextMenu = require('./context-menu.js');
const { getTabView } = require('./navigation.js');
const { createIcon } = require('./icons.js');
const { getFavoriteDisplayName } = require('./favorites.js');
const favoriteDialog = require('./favorite-dialog.js');
const find = require('./find.js');

let bookmarksBar = null;

function init() {
  bookmarksBar = document.getElementById('bookmarks-bar');
  bookmarksBar.addEventListener('contextmenu', event => {
    event.preventDefault();
    event.stopPropagation();
    const target = event.target && event.target.closest ? event.target.closest('.bookmark-item') : null;
    const url = target && target.dataset ? target.dataset.url : '';
    showBookmarkContextMenu(event.clientX, event.clientY, url);
  });
}

function render() {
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

// Without a url the menu belongs to the bar itself, with one it belongs to that bookmark.
function showBookmarkContextMenu(x, y, url) {
  const index = state.favorites.indexOf(url);
  const items = url
    ? [
      { label: t('bookmarks.editAlias'), action: () => favoriteDialog.openEditAlias(url) },
      {
        label: t('bookmarks.moveEarlier'),
        action: () => ipcRenderer.send('move-favorite', url, -1),
        disabled: index <= 0
      },
      {
        label: t('bookmarks.moveLater'),
        action: () => ipcRenderer.send('move-favorite', url, 1),
        disabled: index < 0 || index >= state.favorites.length - 1
      },
      { separator: true },
      { label: t('bookmarks.delete'), action: () => ipcRenderer.send('remove-favorite-url', url), danger: true }
    ]
    : [
      {
        label: t('bookmarks.hideBar'),
        action: () => {
          state.showBookmarksBar = false;
          render();
          ipcRenderer.send('set-show-bookmarks-bar', false);
        }
      },
      { label: t('bookmarks.addFavorite'), action: () => favoriteDialog.openAdd() }
    ];
  contextMenu.show(x, y, items);
}

module.exports = {
  init,
  render
};
