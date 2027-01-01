// Custom context menus rendered by the browser UI. The UI shows them with the
// same DOM component as the menus of the tab strip and the bookmarks bar, so
// they follow the browser theme instead of the native menu appearance.
//
// The main process builds the items from the context-menu event of a
// webContents and keeps the actions. The UI only renders the labels and sends
// back the token and the id of the item the user chose.

const { app, clipboard, screen } = require('electron');
const { preferences, t } = require('./preferences.js');
const { getMainWindow, openUrlInWindow, sendToWindow } = require('./browser-window.js');
const {
  getSearchUrl,
  isAllowedAddress,
  isDisallowedCrossSchemeNavigation
} = require('../shared/url-utils.js');
const { saveImageAs } = require('./downloads.js');

// The search item names the search engine the settings chose.
const SEARCH_LABEL_KEYS = {
  google: 'contextMenu.searchWithGoogle',
  baidu: 'contextMenu.searchWithBaidu',
  bing: 'contextMenu.searchWithBing'
};

let nextToken = 1;
// The menu that is currently shown: its token, target and action table.
let pending = null;

function createMenuBuilder() {
  const items = [];
  const actions = new Map();
  let nextAction = 1;

  function item(label, action, options = {}) {
    const id = String(nextAction++);
    if (typeof action === 'function' && !options.disabled) {
      actions.set(id, action);
    }
    const entry = {
      id,
      label,
      disabled: !!options.disabled
    };
    if (options.danger) entry.danger = true;
    items.push(entry);
  }

  function separator() {
    if (items.length > 0 && !items[items.length - 1].separator) {
      items.push({ separator: true });
    }
  }

  function finish() {
    while (items.length > 0 && items[items.length - 1].separator) {
      items.pop();
    }
    return { items, actions };
  }

  return { item, separator, finish };
}

function getSearchLabel() {
  const key = SEARCH_LABEL_KEYS[preferences.getSearchEngine()] || SEARCH_LABEL_KEYS.google;
  return t(key);
}

function searchSelection(selectionText) {
  const query = typeof selectionText === 'string' ? selectionText.trim() : '';
  if (!query) return;
  openUrlInWindow(getSearchUrl(query, preferences.getSearchEngine()));
}

function truncateSelection(text) {
  const value = typeof text === 'string' ? text.trim() : '';
  return value.length > 25 ? value.slice(0, 25) + '…' : value;
}

// Clicking a menu item in the browser UI can take focus away from a guest
// page, so editing commands focus their target first.
function focusEditor(target) {
  if (typeof target.focus === 'function') {
    target.focus();
  }
}

function selectAllInPage(target) {
  if (typeof target.executeJavaScript === 'function') {
    // webContents.selectAll() does not execute the command on a guest webview
    // in Electron 11, so run the editing command in the page.
    target.executeJavaScript('document.execCommand("selectAll")').catch(error => {
      console.error('Failed to select all in page:', error);
    });
  } else if (typeof target.selectAll === 'function') {
    target.selectAll();
  }
}

function getLinkURL(props) {
  return typeof props.linkURL === 'string' ? props.linkURL : '';
}

function getMediaType(props) {
  return typeof props.mediaType === 'string' ? props.mediaType : 'none';
}

// The item for a link in a new tab of this browser. It is only offered for the
// links a click could follow, so not for addresses of other schemes, and not
// for local files linked from a web page (see the navigation guards in index.js).
function canOpenLink(target, linkURL) {
  if (!linkURL || !isAllowedAddress(linkURL)) return false;
  let currentUrl = '';
  try {
    currentUrl = typeof target.getURL === 'function' ? target.getURL() : '';
  } catch (error) {
    currentUrl = '';
  }
  return !isDisallowedCrossSchemeNavigation(currentUrl, linkURL);
}

function addOpenLinkItem(builder, linkURL) {
  builder.item(t('contextMenu.openLinkInNewTab'), () => openUrlInWindow(linkURL));
}

function addCopyLinkItem(builder, props) {
  const linkURL = getLinkURL(props);
  if (!linkURL) return;
  builder.item(t('contextMenu.copyLink'), () => {
    clipboard.write({
      bookmark: typeof props.linkText === 'string' ? props.linkText : '',
      text: linkURL
    });
  });
}

function addImageItems(builder, target, props) {
  const srcURL = typeof props.srcURL === 'string' ? props.srcURL : '';
  builder.item(t('contextMenu.saveImageAs'), () => saveImageAs(srcURL));
  builder.item(t('contextMenu.copyImage'), () => {
    if (typeof target.copyImageAt === 'function') {
      target.copyImageAt(props.x, props.y);
    }
  });
}

function addInspectItem(builder, target, props) {
  if (app.isPackaged || typeof target.inspectElement !== 'function') return;
  builder.item(t('contextMenu.inspect'), () => {
    target.inspectElement(props.x, props.y);
    if (target.isDevToolsOpened() && target.devToolsWebContents) {
      target.devToolsWebContents.focus();
    }
  });
}

// The menu of the browser UI itself is only for text: the fields the user can
// edit, and selected text. The rest of the interface (tab strip, toolbar,
// window controls) has nothing for it to act on, so no menu is shown there.
function isTextTarget(props) {
  return !!(props && (props.isEditable ||
    (typeof props.selectionText === 'string' && props.selectionText.trim() !== '')));
}

// ---- Menus of the browser UI text fields ----

function buildLinkPrepend(builder, target, props) {
  const linkURL = getLinkURL(props);
  if (!canOpenLink(target, linkURL)) return;
  addOpenLinkItem(builder, linkURL);
  builder.separator();
}

function buildTextItems(builder, target, props) {
  const hasText = typeof props.selectionText === 'string' && props.selectionText.length > 0;
  const isEditable = !!props.isEditable;
  const editFlags = props.editFlags || {};
  const can = type => !!(editFlags[`can${type}`] && hasText);
  const misspelled = isEditable && hasText && !!props.misspelledWord;
  const suggestions = Array.isArray(props.dictionarySuggestions) ? props.dictionarySuggestions : [];

  if (misspelled) {
    if (suggestions.length > 0) {
      for (const suggestion of suggestions) {
        builder.item(suggestion, () => {
          focusEditor(target);
          target.replaceMisspelling(suggestion);
        });
      }
    } else {
      builder.item(t('contextMenu.noGuesses'), null, { disabled: true });
    }
    builder.separator();
    builder.item(t('contextMenu.learnSpelling'), () => {
      if (target.session && typeof target.session.addWordToSpellCheckerDictionary === 'function') {
        target.session.addWordToSpellCheckerDictionary(props.misspelledWord);
      }
    });
    builder.separator();
  }

  if (process.platform === 'darwin' && hasText && !props.linkURL) {
    const lookUpLabel = t('contextMenu.lookUpSelection', {
      selection: truncateSelection(props.selectionText)
    });
    builder.item(lookUpLabel, () => {
      if (typeof target.showDefinitionForSelection === 'function') {
        target.showDefinitionForSelection();
      }
    });
    builder.separator();
  }

  if (hasText) {
    builder.item(getSearchLabel(), () => searchSelection(props.selectionText));
    builder.separator();
  }

  if (isEditable) {
    builder.item(t('contextMenu.cut'), () => {
      focusEditor(target);
      target.cut();
    }, { disabled: !can('Cut') });
  }
  if (isEditable || hasText) {
    builder.item(t('contextMenu.copy'), () => {
      focusEditor(target);
      target.copy();
    }, { disabled: !can('Copy') });
  }
  if (isEditable) {
    builder.item(t('contextMenu.paste'), () => {
      focusEditor(target);
      target.paste();
    }, { disabled: !editFlags.canPaste });
  }
  if (process.platform !== 'darwin') {
    builder.item(t('contextMenu.selectAll'), () => {
      focusEditor(target);
      target.selectAll();
    });
  }
  builder.separator();
}

function buildPageItems(builder, target, props) {
  const mediaType = getMediaType(props);
  if (mediaType === 'image') {
    addImageItems(builder, target, props);
    builder.separator();
  }
  const linkURL = getLinkURL(props);
  if (linkURL && mediaType === 'none') {
    addCopyLinkItem(builder, props);
    builder.separator();
  }
}

// ---- Menus of web pages, grouped with separators between sections ----

function buildPageSpellingSection(builder, target, props) {
  const hasText = typeof props.selectionText === 'string' && props.selectionText.length > 0;
  const isEditable = !!props.isEditable;
  if (!isEditable || !hasText || !props.misspelledWord) return;

  const suggestions = Array.isArray(props.dictionarySuggestions) ? props.dictionarySuggestions : [];
  if (suggestions.length > 0) {
    for (const suggestion of suggestions) {
      builder.item(suggestion, () => {
        focusEditor(target);
        target.replaceMisspelling(suggestion);
      });
    }
  } else {
    builder.item(t('contextMenu.noGuesses'), null, { disabled: true });
  }
  builder.item(t('contextMenu.learnSpelling'), () => {
    if (target.session && typeof target.session.addWordToSpellCheckerDictionary === 'function') {
      target.session.addWordToSpellCheckerDictionary(props.misspelledWord);
    }
  });
}

function buildPageTextSection(builder, target, props) {
  const hasText = typeof props.selectionText === 'string' && props.selectionText.length > 0;
  const isEditable = !!props.isEditable;
  const editFlags = props.editFlags || {};
  const can = type => !!(editFlags[`can${type}`] && hasText);

  if (process.platform === 'darwin' && hasText && !props.linkURL) {
    const lookUpLabel = t('contextMenu.lookUpSelection', {
      selection: truncateSelection(props.selectionText)
    });
    builder.item(lookUpLabel, () => {
      if (typeof target.showDefinitionForSelection === 'function') {
        target.showDefinitionForSelection();
      }
    });
  }

  if (hasText) {
    builder.item(getSearchLabel(), () => searchSelection(props.selectionText));
  }

  if (isEditable) {
    builder.item(t('contextMenu.cut'), () => {
      focusEditor(target);
      target.cut();
    }, { disabled: !can('Cut') });
  }
  if (isEditable || hasText) {
    builder.item(t('contextMenu.copy'), () => {
      focusEditor(target);
      target.copy();
    }, { disabled: !can('Copy') });
  }
  if (isEditable) {
    builder.item(t('contextMenu.paste'), () => {
      focusEditor(target);
      target.paste();
    }, { disabled: !editFlags.canPaste });
  }

  builder.item(t('contextMenu.selectAll'), () => {
    focusEditor(target);
    selectAllInPage(target);
  });
}

function buildPageLinkSection(builder, target, props) {
  const linkURL = getLinkURL(props);
  if (!linkURL) return;
  if (canOpenLink(target, linkURL)) {
    addOpenLinkItem(builder, linkURL);
  }
  if (getMediaType(props) === 'none') {
    addCopyLinkItem(builder, props);
  }
}

function buildPageMediaSection(builder, target, props) {
  if (getMediaType(props) === 'image') {
    addImageItems(builder, target, props);
  }
}

function buildPageMenu(builder, target, props) {
  buildPageSpellingSection(builder, target, props);
  builder.separator();
  buildPageTextSection(builder, target, props);
  builder.separator();
  buildPageLinkSection(builder, target, props);
  builder.separator();
  buildPageMediaSection(builder, target, props);
  builder.separator();
  addInspectItem(builder, target, props);
}

function buildMenu(builder, target, props, isPage = false) {
  if (isPage) {
    buildPageMenu(builder, target, props);
    return;
  }
  buildLinkPrepend(builder, target, props);
  buildTextItems(builder, target, props);
  buildPageItems(builder, target, props);
  addInspectItem(builder, target, props);
}

function showMenu(target, builder, x, y) {
  const window = getMainWindow();
  if (!window) return;
  const { items, actions } = builder.finish();
  if (items.length === 0) return;
  const token = String(nextToken++);
  pending = { token, target, actions };
  sendToWindow('context-menu-show', {
    token,
    x: Math.round(x),
    y: Math.round(y),
    items
  });
}

function hidePendingMenu() {
  if (!pending) return;
  const token = pending.token;
  pending = null;
  sendToWindow('context-menu-hide', token);
}

// Attaches the custom text context menu to the browser UI window. Returns a
// function that removes the listener again.
function attachUiContextMenu(window) {
  const contents = window.webContents;
  if (!contents) return () => {};
  const handleContextMenu = (_event, props) => {
    if (pending) hidePendingMenu();
    if (!isTextTarget(props)) return;
    const builder = createMenuBuilder();
    buildMenu(builder, contents, props, false);
    showMenu(contents, builder, props.x, props.y);
  };
  contents.on('context-menu', handleContextMenu);
  const handleClosed = () => {
    if (pending && pending.target === contents) {
      pending = null;
    }
  };
  window.once('closed', handleClosed);
  return () => {
    if (!contents.isDestroyed()) {
      contents.removeListener('context-menu', handleContextMenu);
    }
    if (!window.isDestroyed()) {
      window.removeListener('closed', handleClosed);
    }
  };
}

// Attaches the custom context menu to one guest page's webContents. Returns a
// function that removes the listeners again.
function attachPageContextMenu(contents) {
  if (!contents) return () => {};
  const handleContextMenu = (_event, props) => {
    const window = getMainWindow();
    if (!window) return;
    if (pending) hidePendingMenu();
    const builder = createMenuBuilder();
    buildMenu(builder, contents, props, true);
    const point = screen.getCursorScreenPoint();
    const bounds = window.getContentBounds();
    showMenu(contents, builder, point.x - bounds.x, point.y - bounds.y);
  };
  const handleKeyDown = (_event, input) => {
    if (!input || input.type !== 'keyDown') return;
    if (pending && pending.target === contents) {
      hidePendingMenu();
    }
  };
  const handleNavigate = () => {
    if (pending && pending.target === contents) {
      hidePendingMenu();
    }
  };
  const handleDestroyed = () => {
    if (pending && pending.target === contents) {
      hidePendingMenu();
    }
  };
  contents.on('context-menu', handleContextMenu);
  contents.on('before-input-event', handleKeyDown);
  contents.on('did-start-navigation', handleNavigate);
  contents.once('destroyed', handleDestroyed);
  return () => {
    if (contents.isDestroyed()) return;
    contents.removeListener('context-menu', handleContextMenu);
    contents.removeListener('before-input-event', handleKeyDown);
    contents.removeListener('did-start-navigation', handleNavigate);
    contents.removeListener('destroyed', handleDestroyed);
  };
}

function hasPendingMenu() {
  return !!pending;
}

function handleAction(token, actionId) {
  if (!pending || pending.token !== token) return;
  const action = pending.actions.get(actionId);
  pending = null;
  if (!action) return;
  try {
    action();
  } catch (error) {
    console.error('Failed to run context menu action:', error);
  }
}

function handleDismiss(token) {
  if (pending && pending.token === token) {
    pending = null;
  }
}

module.exports = {
  attachUiContextMenu,
  attachPageContextMenu,
  hidePendingMenu,
  hasPendingMenu,
  handleAction,
  handleDismiss
};
