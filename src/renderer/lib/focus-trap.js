// Keeps keyboard focus inside the topmost open dialog/settings page and moves
// focus back to the element that opened it when it closes.

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(',');

const trapStack = [];

function isVisible(element) {
  return !!element && typeof element.getClientRects === 'function' &&
    element.getClientRects().length > 0;
}

function getFocusableElements(container) {
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter(isVisible);
}

function handleTabKey(event) {
  if (event.key !== 'Tab' || event.ctrlKey || event.metaKey || event.altKey) return;
  const trap = trapStack[trapStack.length - 1];
  if (!trap) return;

  const focusable = getFocusableElements(trap.container);
  if (focusable.length === 0) {
    event.preventDefault();
    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  const active = document.activeElement;

  if (!trap.container.contains(active)) {
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return;
  }
  if (event.shiftKey && active === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && active === last) {
    event.preventDefault();
    first.focus();
  }
}

document.addEventListener('keydown', handleTabKey, true);

function createFocusTrap(container) {
  let active = false;
  let previousFocus = null;
  const trap = { container };

  return {
    activate() {
      if (active) return;
      active = true;
      previousFocus = document.activeElement;
      trapStack.push(trap);
      if (!container.contains(document.activeElement)) {
        const focusable = getFocusableElements(container);
        if (focusable.length > 0) {
          focusable[0].focus();
        } else if (typeof container.focus === 'function') {
          container.focus();
        }
      }
    },

    deactivate() {
      if (!active) return;
      active = false;
      const index = trapStack.lastIndexOf(trap);
      const wasTop = index === trapStack.length - 1;
      if (index !== -1) {
        trapStack.splice(index, 1);
      }
      if (!wasTop) return;
      if (previousFocus && previousFocus.isConnected && isVisible(previousFocus) &&
        typeof previousFocus.focus === 'function') {
        previousFocus.focus();
      } else {
        const nextTrap = trapStack[trapStack.length - 1];
        if (nextTrap) {
          const focusable = getFocusableElements(nextTrap.container);
          if (focusable.length > 0) {
            focusable[0].focus();
          }
        }
      }
    }
  };
}

module.exports = { createFocusTrap };
