// Custom context menus rendered by the browser UI. The UI shows them with the
// same DOM component as the menus of the tab strip and the bookmarks bar, so
// they follow the browser theme instead of the native menu appearance.
//
// The main process builds the items from the context-menu event of a
// webContents and keeps the actions. The UI only renders the labels and sends
// back the token and the id of the item the user chose.

const { app } = require('electron');
const { preferences, t } = require('./preferences.js');
const { getMainWindow, openUrlInWindow, sendToWindow } = require('./browser-window.js');
const { getSearchUrl } = require('../shared/url-utils.js');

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

// The menu of the browser UI itself is only for text: the fields the user can
// edit, and selected text. The rest of the interface (tab strip, toolbar,
// window controls) has nothing for it to act on, so no menu is shown there.
function isTextTarget(props) {
  return !!(props && (props.isEditable ||
    (typeof props.selectionText === 'string' && props.selectionText.trim() !== '')));
}

function buildTextMenu(builder, target, props) {
  const hasText = typeof props.selectionText === 'string' && props.selectionText.length > 0;
  const isEditable = !!props.isEditable;
  const editFlags = props.editFlags || {};
  const can = type => !!(editFlags[`can${type}`] && hasText);
  const misspelled = isEditable && hasText && !!props.misspelledWord;
  const suggestions = Array.isArray(props.dictionarySuggestions) ? props.dictionarySuggestions : [];

  if (misspelled) {
    if (suggestions.length > 0) {
      for (const suggestion of suggestions) {
        builder.item(suggestion, () => target.replaceMisspelling(suggestion));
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
    builder.item(t('contextMenu.lookUpSelection'), () => {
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
    builder.item(t('contextMenu.cut'), () => target.cut(), { disabled: !can('Cut') });
  }
  if (isEditable || hasText) {
    builder.item(t('contextMenu.copy'), () => target.copy(), { disabled: !can('Copy') });
  }
  if (isEditable) {
    builder.item(t('contextMenu.paste'), () => target.paste(), { disabled: !editFlags.canPaste });
  }
  if (process.platform !== 'darwin') {
    builder.item(t('contextMenu.selectAll'), () => target.selectAll());
  }
  builder.separator();

  if (!app.isPackaged && typeof target.inspectElement === 'function') {
    builder.item(t('contextMenu.inspect'), () => {
      target.inspectElement(props.x, props.y);
      if (target.isDevToolsOpened() && target.devToolsWebContents) {
        target.devToolsWebContents.focus();
      }
    });
  }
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

// Attaches the custom text context menu to the browser UI window. Returns a
// function that removes the listener again.
function attachUiContextMenu(window) {
  const contents = window.webContents;
  if (!contents) return () => {};
  const handleContextMenu = (_event, props) => {
    if (!isTextTarget(props)) return;
    const builder = createMenuBuilder();
    buildTextMenu(builder, contents, props);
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
  handleAction,
  handleDismiss
};
