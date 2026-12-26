const { app, Menu } = require('electron');
const contextMenu = require('electron-context-menu');
const { t } = require('./preferences.js');
const { getMainWindow, toggleFullScreen } = require('./browser-window.js');

// Texts for the items of the page context menu, by the ids electron-context-menu
// gives them. "dictionarySuggestions" is left out on purpose: its items are the
// suggestions themselves.
const CONTEXT_MENU_LABEL_KEYS = {
  learnSpelling: 'contextMenu.learnSpelling',
  lookUpSelection: 'contextMenu.lookUpSelection',
  searchWithGoogle: 'contextMenu.searchWithGoogle',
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

// Every menu shares this labels object, so a new language reaches them all.
const contextMenuOptions = {
  showSaveImageAs: true,
  labels: {}
};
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
