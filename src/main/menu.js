const { app, Menu } = require('electron');
const contextMenu = require('electron-context-menu');
const { preferences, t } = require('./preferences.js');
const { getMainWindow, openUrlInWindow, toggleFullScreen } = require('./browser-window.js');
const {
  getSearchUrl,
  isAllowedAddress,
  isDisallowedCrossSchemeNavigation
} = require('../shared/url-utils.js');
const { saveImageAs } = require('./downloads.js');

// Texts for the items of the page context menu, by the ids electron-context-menu
// gives them. "dictionarySuggestions" is left out on purpose: its items are the
// suggestions themselves. So is "searchWithGoogle": its text names the search
// engine, see replaceActions().
const CONTEXT_MENU_LABEL_KEYS = {
  learnSpelling: 'contextMenu.learnSpelling',
  lookUpSelection: 'contextMenu.lookUpSelection',
  cut: 'contextMenu.cut',
  copy: 'contextMenu.copy',
  paste: 'contextMenu.paste',
  selectAll: 'contextMenu.selectAll',
  saveImage: 'contextMenu.saveImage',
  saveImageAs: 'contextMenu.saveImageAs',
  saveVideo: 'contextMenu.saveVideo',
  saveVideoAs: 'contextMenu.saveVideoAs',
  copyImage: 'contextMenu.copyImage',
  copyImageAddress: 'contextMenu.copyImageAddress',
  copyVideoAddress: 'contextMenu.copyVideoAddress',
  copyLink: 'contextMenu.copyLink',
  saveLinkAs: 'contextMenu.saveLinkAs',
  inspect: 'contextMenu.inspect',
  services: 'contextMenu.services'
};

// The search item names the search engine the settings chose.
const SEARCH_LABEL_KEYS = {
  google: 'contextMenu.searchWithGoogle',
  baidu: 'contextMenu.searchWithBaidu',
  bing: 'contextMenu.searchWithBing'
};

// Every menu shares this labels object, so a new language reaches them all.
const contextMenuOptions = {
  showSaveImageAs: true,
  labels: {},
  prepend: prependItems
};

// Searches the selected text with the search engine of the settings, in a new
// tab of this browser instead of the default browser of the system.
function searchSelection(selectionText) {
  const query = typeof selectionText === 'string' ? selectionText.trim() : '';
  if (!query) return;
  openUrlInWindow(getSearchUrl(query, preferences.getSearchEngine()));
}

// The "prepend" hook of electron-context-menu, run while the menu is
// assembled: gives two of its items other actions, and returns the items that
// go in front of the menu.
function prependItems(defaultActions, props, win) {
  replaceActions(defaultActions, props);
  return linkItems(defaultActions, props, win);
}

// electron-context-menu offers no option to give one of its own items another
// action, but its menu is made of the very objects its actions hand out, so
// their actions are swapped while the menu is assembled.
function replaceActions(defaultActions, props) {
  const search = defaultActions.searchWithGoogle();
  search.label = t(SEARCH_LABEL_KEYS[preferences.getSearchEngine()]);
  search.click = () => searchSelection(props.selectionText);
  // The built-in action downloads through electron-dl, which expects a window
  // and fails on the page of a tab: no dialog, and nothing saved.
  defaultActions.saveImageAs().click = () => saveImageAs(props.srcURL);
}

// The item for a link, in a new tab of this browser: electron-context-menu
// only copies and saves link addresses. It is offered for the links a click
// could follow, so not for addresses of other schemes, and not for local
// files linked from a web page (see the navigation guards in index.js).
// win is the webContents of a page in a tab, or the window of the UI itself.
function linkItems(defaultActions, props, win) {
  const linkURL = props.linkURL;
  const contents = win.webContents || win;
  if (!linkURL || !isAllowedAddress(linkURL) ||
      isDisallowedCrossSchemeNavigation(contents.getURL(), linkURL)) {
    return [];
  }
  return [
    {
      label: t('contextMenu.openLinkInNewTab'),
      click: () => openUrlInWindow(linkURL)
    },
    defaultActions.separator()
  ];
}

// The menu of the browser UI itself is only for text: the fields the user can
// edit, and selected text. The rest of the interface (tab strip, toolbar,
// window controls) has nothing for it to act on, so no menu is shown there.
function isTextTarget(_event, props) {
  return !!(props && (props.isEditable ||
    (typeof props.selectionText === 'string' && props.selectionText.trim() !== '')));
}

// Has to happen before any window is created: without a window the menu is
// attached to every window that appears later. Pages in tabs get the complete
// menu (see attachContextMenu).
contextMenu({
  ...contextMenuOptions,
  shouldShowMenu: isTextTarget
});

// electron-navigation's bundled electron-context-menu@0.9.1 calls the removed
// webview.getWebContents(). Its menu is disabled in the renderer; the main process
// attaches this one to each guest webContents instead. Returns a function that removes it again.
function attachContextMenu(webContents) {
  return contextMenu({
    ...contextMenuOptions,
    window: webContents
  });
}

// Build and set menu inside ready event (required on macOS). Keep standard
// Edit roles so copy/paste/undo work on macOS.
function buildApplicationMenu() {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{
      label: app.name,
      submenu: [
        { role: 'about', label: t('menu.about') },
        { type: 'separator' },
        { role: 'services', label: t('menu.services') },
        { type: 'separator' },
        { role: 'hide', label: t('menu.hide') },
        { role: 'hideOthers', label: t('menu.hideOthers') },
        { role: 'unhide', label: t('menu.unhide') },
        { type: 'separator' },
        { role: 'quit', label: t('menu.quit') }
      ]
    }] : [{
      label: t('menu.file'),
      submenu: [{ role: 'quit', label: t('menu.quit') }]
    }]),
    {
      label: t('menu.edit'),
      submenu: [
        { role: 'undo', label: t('menu.undo') },
        { role: 'redo', label: t('menu.redo') },
        { type: 'separator' },
        { role: 'cut', label: t('menu.cut') },
        { role: 'copy', label: t('menu.copy') },
        { role: 'paste', label: t('menu.paste') },
        { role: 'delete', label: t('menu.delete') },
        { type: 'separator' },
        { role: 'selectAll', label: t('menu.selectAll') }
      ]
    },
    {
      label: t('menu.view'),
      submenu: [
        {
          label: t('menu.toggleFullScreen'),
          click() {
            toggleFullScreen();
          }
        }
      ]
    },
    {
      label: t('menu.window'),
      submenu: isMac ? [
        { role: 'minimize', label: t('menu.minimize') },
        { role: 'zoom', label: t('menu.zoom') },
        { type: 'separator' },
        { role: 'front', label: t('menu.front') }
      ] : [
        { role: 'minimize', label: t('menu.minimize') },
        { role: 'close', label: t('menu.close') }
      ]
    }
  ];

  try {
    const menu = Menu.buildFromTemplate(template);
    Menu.setApplicationMenu(menu);
  } catch (error) {
    console.error('ERROR building/setting menu:', error);
  }
}

// Brings the menus into the current language. On every platform other than
// macOS the menu bar stays hidden.
function applyLocaleChrome() {
  buildApplicationMenu();
  for (const [id, key] of Object.entries(CONTEXT_MENU_LABEL_KEYS)) {
    contextMenuOptions.labels[id] = t(key);
  }
  const window = getMainWindow();
  if (process.platform !== 'darwin' && window) {
    window.setMenuBarVisibility(false);
  }
}

module.exports = {
  attachContextMenu,
  applyLocaleChrome
};
