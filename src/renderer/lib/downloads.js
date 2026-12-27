// The downloads panel: what is being downloaded, how far each one is, and a
// way to cancel it. The main process owns the list (see main/downloads.js) and
// sends all of it whenever anything in it changes; nothing of it is kept here
// beyond what the panel shows.
const { ipcRenderer } = require('electron');
const { t } = require('./state.js');
const i18n = require('./i18n.js');
const { ICONS } = require('./icons.js');

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB'];
// The speed of a download is taken from what it received during this time.
const SPEED_WINDOW_MS = 2000;

let panel = null;
let listElement = null;
let cancelAllButton = null;
let button = null;
let badge = null;
let entries = [];
// The parts of the list, by the id of their download, so that an update
// changes them in place: a cancel button the mouse is over must not be
// replaced between the press and the release.
const itemElements = new Map();
// For each running download, what it had received when: the basis of its speed.
const samples = new Map();
// Whether the user closed the panel while downloads were going. It then stays
// closed until the list is empty, instead of opening again on every download.
let closedByUser = false;

function isRunning(entry) {
  return entry.state === 'choosing' || entry.state === 'progressing';
}

function formatBytes(bytes) {
  let value = Math.max(0, Number(bytes) || 0);
  let unit = 0;
  while (value >= 1024 && unit < BYTE_UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value.toFixed(unit === 0 || value >= 100 ? 0 : 1)} ${BYTE_UNITS[unit]}`;
}

// The speed in bytes per second, from the snapshots of the last few seconds;
// null until there are two of them.
function measureSpeed(entry) {
  const now = Date.now();
  let history = samples.get(entry.id);
  if (!history) {
    history = [];
    samples.set(entry.id, history);
  }
  history.push({ time: now, received: entry.received });
  while (history.length > 2 && now - history[0].time > SPEED_WINDOW_MS) {
    history.shift();
  }
  const first = history[0];
  const last = history[history.length - 1];
  const elapsed = last.time - first.time;
  if (history.length < 2 || elapsed < 400) return null;
  return Math.max(0, (last.received - first.received) * 1000 / elapsed);
}

function getFraction(entry) {
  return entry.total > 0 ? Math.min(1, entry.received / entry.total) : null;
}

function describe(entry) {
  if (entry.state === 'choosing') return t('downloads.waiting');
  if (entry.state === 'completed') return t('downloads.completed');
  if (entry.state === 'interrupted') return t('downloads.failed');
  const parts = [];
  if (entry.total > 0) {
    parts.push(`${Math.round(getFraction(entry) * 100)}%`);
  }
  parts.push(entry.total > 0
    ? `${formatBytes(entry.received)} / ${formatBytes(entry.total)}`
    : formatBytes(entry.received));
  const speed = measureSpeed(entry);
  if (speed !== null) parts.push(`${formatBytes(speed)}/s`);
  return parts.join(' · ');
}

function createItemElement(entry) {
  const root = document.createElement('div');
  root.className = 'download-item';
  const info = document.createElement('div');
  info.className = 'download-info';
  const name = document.createElement('div');
  name.className = 'download-name';
  const status = document.createElement('div');
  status.className = 'download-status';
  info.appendChild(name);
  info.appendChild(status);
  const track = document.createElement('div');
  track.className = 'download-progress';
  track.setAttribute('role', 'progressbar');
  track.setAttribute('aria-label', entry.filename || entry.url);
  const fill = document.createElement('div');
  fill.className = 'download-progress-fill';
  track.appendChild(fill);
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'download-cancel';
  cancel.innerHTML = ICONS.close;
  cancel.addEventListener('click', event => {
    event.stopPropagation();
    ipcRenderer.send('cancel-download', entry.id);
  });
  root.appendChild(info);
  root.appendChild(track);
  root.appendChild(cancel);
  return { root, name, status, track, fill, cancel };
}

function updateItemElement(element, entry) {
  const running = isRunning(entry);
  element.root.className = 'download-item' + (running ? '' : ` download-item--${entry.state}`);
  element.name.textContent = entry.filename || entry.url;
  element.name.title = entry.url || entry.filename;
  element.status.textContent = describe(entry);
  const fraction = running ? getFraction(entry) : entry.state === 'completed' ? 1 : 0;
  const indeterminate = fraction === null;
  element.track.classList.toggle('indeterminate', indeterminate);
  element.fill.style.width = indeterminate ? '' : `${Math.round(fraction * 100)}%`;
  if (indeterminate) {
    element.track.removeAttribute('aria-valuenow');
  } else {
    element.track.setAttribute('aria-valuenow', String(Math.round(fraction * 100)));
  }
  element.cancel.hidden = !running;
  if (running) {
    const label = `${t('downloads.cancel')}: ${entry.filename || entry.url}`;
    element.cancel.title = label;
    element.cancel.setAttribute('aria-label', label);
  }
}

function positionPanel() {
  // Below the toolbar, whatever height the title bar and the tabs have on
  // this platform.
  const toolbar = document.getElementById('nav-body-ctrls');
  const bottom = toolbar ? toolbar.getBoundingClientRect().bottom : 64;
  panel.style.top = `${Math.round(bottom) + 4}px`;
}

function render() {
  if (!panel) return;
  const running = entries.filter(isRunning);
  button.hidden = entries.length === 0;
  badge.hidden = running.length === 0;
  badge.textContent = String(running.length);
  button.setAttribute('aria-label', running.length > 0
    ? `${t('toolbar.downloads')} (${running.length})`
    : t('toolbar.downloads'));
  cancelAllButton.hidden = running.length < 2;
  cancelAllButton.textContent = t('downloads.cancelAll');

  const seen = new Set();
  for (const entry of entries) {
    seen.add(entry.id);
    let element = itemElements.get(entry.id);
    if (!element) {
      element = createItemElement(entry);
      itemElements.set(entry.id, element);
    }
    updateItemElement(element, entry);
    // Appending a node that is already in the list takes it out and puts it
    // back, which starts its animations over on every update. The entries
    // come in the order of the list, so the one that is last is in place.
    if (listElement.lastElementChild !== element.root) {
      listElement.appendChild(element.root);
    }
  }
  for (const [id, element] of itemElements) {
    if (!seen.has(id)) {
      element.root.remove();
      itemElements.delete(id);
      samples.delete(id);
    }
  }

  if (entries.length === 0) {
    hide(false);
    closedByUser = false;
  } else if (!closedByUser && !isOpen()) {
    show();
  }
}

// ---- Showing and hiding ----

function isOpen() {
  return !!panel && !panel.hidden;
}

function show() {
  positionPanel();
  panel.hidden = false;
  button.setAttribute('aria-expanded', 'true');
}

// byUser: the user closed it, so it does not open again by itself while the
// downloads go on.
function hide(byUser) {
  if (!panel || panel.hidden) return;
  panel.hidden = true;
  button.setAttribute('aria-expanded', 'false');
  if (byUser) closedByUser = true;
}

function toggle() {
  if (isOpen()) {
    hide(true);
  } else {
    closedByUser = false;
    show();
  }
}

// Has to run after the toolbar, which creates the button.
function init() {
  panel = document.getElementById('downloads-panel');
  listElement = document.getElementById('downloads-list');
  cancelAllButton = document.getElementById('downloads-cancel-all');
  button = document.getElementById('downloads-button');
  badge = document.createElement('span');
  badge.className = 'downloads-badge';
  badge.hidden = true;
  button.appendChild(badge);
  button.setAttribute('aria-expanded', 'false');
  button.setAttribute('aria-haspopup', 'dialog');
  button.hidden = true;

  cancelAllButton.addEventListener('click', () => ipcRenderer.send('cancel-all-downloads'));
  // The panel closes on anything that happens outside of it. The button is
  // left alone here because it toggles the panel itself.
  const hideIfOutside = event => {
    if (panel.hidden || panel.contains(event.target) || button.contains(event.target)) return;
    hide(true);
  };
  document.addEventListener('click', hideIfOutside, true);
  document.addEventListener('contextmenu', hideIfOutside, true);
  window.addEventListener('blur', () => hide(false));
  window.addEventListener('resize', () => {
    if (isOpen()) positionPanel();
  });

  ipcRenderer.on('downloads-changed', (_event, snapshot) => {
    entries = Array.isArray(snapshot) ? snapshot : [];
    render();
  });
  i18n.onRender(render);
  render();
}

module.exports = { init, isOpen, hide, toggle };
