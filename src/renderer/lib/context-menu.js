// The pop-up menus rendered by the browser UI. The bookmark, tab and main
// process menus all share this element and its theme styling, so only one menu
// is open at a time, and it closes on anything that happens outside of it.
// A menu is a list of items: { label, action, disabled, danger }, or
// { separator: true }.

const { ipcRenderer } = require('electron');

let menu = null;
let backdrop = null;
// The token of the menu opened by the main process; null for local menus.
let activeToken = null;

function init() {
  menu = document.getElementById('context-menu');
  backdrop = document.getElementById('context-menu-backdrop');
  // The menu closes on anything that happens outside of it. The listeners run
  // first, in the capture phase, so that whatever then opens another menu on
  // that same click finds the old one closed already. A click inside the menu
  // is handled by the item it hits.
  const hideIfOutside = event => {
    if (!menu || menu.hidden || menu.contains(event.target)) return;
    hide();
  };
  document.addEventListener('click', hideIfOutside, true);
  document.addEventListener('contextmenu', hideIfOutside, true);
  document.addEventListener('scroll', () => hide(), true);
  window.addEventListener('blur', () => hide());
  window.addEventListener('resize', () => hide());

  ipcRenderer.on('context-menu-show', (_event, payload) => showFromMain(payload));
  ipcRenderer.on('context-menu-hide', (_event, token) => hideFromMain(token));
}

function isOpen() {
  return !!menu && !menu.hidden;
}

function hide(notify = true) {
  if (!menu || menu.hidden) return;
  menu.hidden = true;
  if (backdrop) backdrop.hidden = true;
  const token = activeToken;
  activeToken = null;
  if (notify && token !== null) {
    ipcRenderer.send('context-menu-dismiss', token);
  }
}

function renderMenu(x, y, items, token) {
  menu.textContent = '';
  for (const item of items) {
    if (item.separator) {
      const separator = document.createElement('div');
      separator.className = 'context-menu-separator';
      separator.setAttribute('role', 'separator');
      menu.appendChild(separator);
      continue;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'context-menu-item' + (item.danger ? ' context-menu-item--danger' : '');
    button.textContent = item.label;
    button.setAttribute('role', 'menuitem');
    button.disabled = !!item.disabled;
    // Keep the focus on the page or the field the menu belongs to, so that
    // cut, copy and paste still act on the original target.
    button.addEventListener('mousedown', event => event.preventDefault());
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (button.disabled) {
        hide();
        return;
      }
      const action = item.action;
      // Hide visually without dismissing the main process entry before its
      // action has been sent.
      hide(false);
      if (typeof action === 'function') action();
    });
    menu.appendChild(button);
  }
  menu.hidden = false;
  if (backdrop) backdrop.hidden = false;
  // Measured at the top-left corner first, then kept inside the window.
  menu.style.left = '0px';
  menu.style.top = '0px';
  const rect = menu.getBoundingClientRect();
  const left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 4));
  const top = Math.max(4, Math.min(y, window.innerHeight - rect.height - 4));
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
  activeToken = token;
}

// Shows the items of a local menu at (x, y), in place of the menu that is open.
function show(x, y, items) {
  hide();
  renderMenu(x, y, items, null);
}

function hideFromMain(token) {
  if (token !== undefined && activeToken !== token) return;
  hide(false);
}

// Shows a menu described by the main process and sends the chosen item back.
function showFromMain(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.items)) return;
  const items = payload.items.map(item => {
    if (!item || item.separator) return { separator: true };
    return {
      label: typeof item.label === 'string' ? item.label : '',
      disabled: !!item.disabled,
      danger: !!item.danger,
      action: typeof item.id === 'string'
        ? () => ipcRenderer.send('context-menu-action', payload.token, item.id)
        : null
    };
  });
  if (items.length === 0) return;
  hide();
  renderMenu(Number(payload.x) || 0, Number(payload.y) || 0, items, payload.token);
}

module.exports = { init, isOpen, hide, show };
