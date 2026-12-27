const { ipcRenderer } = require('electron');
const { t, normalizeAllowedAddress } = require('./state.js');
const { getActiveWebview, getAddressBar } = require('./navigation.js');
const { toggleFullscreen } = require('./fullscreen.js');
const settings = require('./settings.js');
const downloads = require('./downloads.js');
const { ICONS } = require('./icons.js');
const { showToast } = require('./toast.js');

const MIN_ZOOM_FACTOR = 0.25;
const MAX_ZOOM_FACTOR = 5;
const ZOOM_STEP = 0.2;

let muteButton = null;
let muteButtonMuted = null;

function init() {
  const controlsBar = document.getElementById('nav-body-ctrls');
  const buttons = [
    ['home-button', 'home', 'toolbar.home', setHomepage],
    ['zoom-in-button', 'zoomIn', 'toolbar.zoomIn', () => setZoom(ZOOM_STEP)],
    ['zoom-out-button', 'zoomOut', 'toolbar.zoomOut', () => setZoom(-ZOOM_STEP)],
    ['save-swf-button', 'saveSwf', 'toolbar.saveSwf', saveSwf],
    ['fullscreen-button', 'fullscreen', 'toolbar.fullscreen', toggleFullscreen],
    ['mute-button', 'volumeOn', 'toolbar.mute', toggleMute],
    // Only shown while there are downloads; downloads.js fills in the rest.
    ['downloads-button', 'downloads', 'toolbar.downloads', downloads.toggle],
    ['settings-button', 'settings', 'toolbar.settings', settings.toggle]
  ];
  for (const [id, icon, titleKey, onClick] of buttons) {
    controlsBar.appendChild(createButton(id, icon, titleKey, onClick));
  }
  muteButton = document.getElementById('mute-button');
}

function createButton(id, icon, titleKey, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.id = id;
  button.className = 'fs-button';
  button.innerHTML = ICONS[icon];
  button.dataset.i18nTitle = titleKey;
  button.dataset.i18nAriaLabel = titleKey;
  button.onclick = onClick;
  return button;
}

// An empty address restores the default start page.
function setHomepage() {
  const raw = getAddressBar().value.trim();
  const homepage = raw ? normalizeAllowedAddress(raw) : '';
  if (raw && !homepage) {
    console.warn('Invalid URL protocol:', raw);
    showToast(t('bookmarks.invalidUrl'));
    return;
  }
  ipcRenderer.send('set-homepage', homepage);
  showToast(t(homepage ? 'toast.homepageSet' : 'toast.homepageReset'));
}

// A delta of 0 resets the zoom of the page in the active tab.
function setZoom(delta) {
  const webview = getActiveWebview();
  if (!webview) return;
  try {
    let zoomFactor = delta === 0 ? 1 : webview.getZoomFactor() + delta;
    zoomFactor = Math.min(MAX_ZOOM_FACTOR, Math.max(MIN_ZOOM_FACTOR, zoomFactor));
    zoomFactor = Math.round(zoomFactor * 100) / 100;
    webview.zoomFactor = zoomFactor;
    showToast(t('toast.zoomLevel', { zoom: Math.round(zoomFactor * 100) }));
  } catch (error) {
    console.error('Failed to change zoom:', error);
  }
}

// The main process downloads the SWF of the active tab.
function saveSwf() {
  const webview = getActiveWebview();
  if (!webview) {
    ipcRenderer.send('save-swf', {});
    return;
  }
  let info = {};
  try {
    info = {
      webContentsId: webview.getWebContentsId(),
      url: webview.getURL()
    };
  } catch (error) {
    console.error('Failed to get active tab info:', error);
  }
  ipcRenderer.send('save-swf', info);
}

// Muting is per tab, so the icon follows the active tab and is synced on every tab switch.
function toggleMute() {
  const webview = getActiveWebview();
  if (!webview) return;
  try {
    const muted = !webview.isAudioMuted();
    webview.setAudioMuted(muted);
    syncMuteButton();
    showToast(t(muted ? 'toast.muted' : 'toast.unmuted'));
  } catch (error) {
    console.error('Failed to toggle mute:', error);
  }
}

function syncMuteButton() {
  if (!muteButton) return;
  let muted = false;
  try {
    const webview = getActiveWebview();
    muted = !!(webview && webview.isAudioMuted());
  } catch (error) {
    // The webview of a tab that was just created is not attached yet.
  }
  if (muteButtonMuted === muted) return;
  muteButtonMuted = muted;
  muteButton.innerHTML = muted ? ICONS.volumeOff : ICONS.volumeOn;
  muteButton.setAttribute('aria-pressed', String(muted));
}

module.exports = {
  init,
  setZoom,
  syncMuteButton,
  ZOOM_STEP
};
