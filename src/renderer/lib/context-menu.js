// The pop-up menus of the interface that are not about text: the menu of a
// bookmark and the menu of a tab. They share one element, so only one menu is
// open at a time, and it closes on anything that happens outside of it.
// A menu is a list of items: { label, action, disabled, danger }, or
// { separator: true }.

let menu = null;

function init() {
  menu = document.getElementById('context-menu');
  // The menu closes on anything that happens outside of it. The listeners run
  // first, in the capture phase, so that whatever then opens another menu on
  // that same click finds the old one closed already. A click inside the menu
  // is handled by the item it hits.
  const hideIfOutside = event => {
    if (menu.hidden || menu.contains(event.target)) return;
    hide();
  };
  document.addEventListener('click', hideIfOutside, true);
  document.addEventListener('contextmenu', hideIfOutside, true);
  document.addEventListener('scroll', hide, true);
  window.addEventListener('blur', hide);
  window.addEventListener('resize', hide);
}

function isOpen() {
  return !!menu && !menu.hidden;
}

function hide() {
  if (menu) menu.hidden = true;
}

// Shows the items of a menu at (x, y), in place of the menu that is open.
function show(x, y, items) {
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
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      hide();
      if (!button.disabled) item.action();
    });
    menu.appendChild(button);
  }
  menu.hidden = false;
  // Measured at the top-left corner first, then kept inside the window.
  menu.style.left = '0px';
  menu.style.top = '0px';
  const rect = menu.getBoundingClientRect();
  const left = Math.max(4, Math.min(x, window.innerWidth - rect.width - 4));
  const top = Math.max(4, Math.min(y, window.innerHeight - rect.height - 4));
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
}

module.exports = { init, isOpen, hide, show };
