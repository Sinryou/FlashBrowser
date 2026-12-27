// Favorite state helpers, the favorite button inside the address bar, and
// inline autocomplete of favorites as the user types in the address bar.
const { ipcRenderer } = require('electron');
const { state, t, isStartPage, normalizeAllowedAddress } = require('./state.js');
const { getAddressBar, getAddressBarWrapper } = require('./navigation.js');
const { ICONS } = require('./icons.js');
const { showToast } = require('./toast.js');

let favoriteButton = null;
let onFavoriteToggled = null;
// Tracks the full URL behind an inline autocomplete suggestion so pressing
// Enter preserves https:// or file:/// instead of falling back to http://.
let activeCompletion = null;
let lastFavoriteButtonState = null;

function init(options = {}) {
  onFavoriteToggled = typeof options.onChange === 'function' ? options.onChange : null;

  // ---- The favorite button inside the address bar ----

  favoriteButton = document.createElement('button');
  favoriteButton.type = 'button';
  favoriteButton.id = 'favorite-button';
  favoriteButton.className = 'address-favorite';
  favoriteButton.disabled = true;
  favoriteButton.innerHTML = ICONS.favoriteOutline;
  getAddressBarWrapper().appendChild(favoriteButton);
  favoriteButton.addEventListener('click', toggleFavorite);

  // ---- Completion of favorites in the address bar ----

  getAddressBar().addEventListener('input', completeFavorite);
  getAddressBar().addEventListener('blur', () => {
    activeCompletion = null;
  });

  syncFavoriteButton();
}

// ---- Favorite button ----

// The address that is favorited: the one shown in the tab, or, while the tab
// cannot be asked (it shows a plugin document, for example), the one in the
// address bar.
function getCurrentFavoriteUrl() {
  const getNormalizedFavoriteAddress = value => {
    const normalized = normalizeAllowedAddress(value);
    return normalized && !isStartPage(normalized) ? normalized : null;
  };
  const webview = document.querySelector('#nav-body-views .nav-views-view.active');
  let url = '';
  if (webview) {
    try {
      url = typeof webview.getURL === 'function' ? webview.getURL() : '';
    } catch (error) {
      url = '';
    }
  }
  return getNormalizedFavoriteAddress(url) || getNormalizedFavoriteAddress(getAddressBar().value || '');
}

function syncFavoriteButton() {
  const url = getCurrentFavoriteUrl();
  const isFavorite = !!url && state.favorites.includes(url);
  const title = url
    ? t(isFavorite ? 'toolbar.unfavorite' : 'toolbar.favorite')
    : t('toolbar.favorite');
  const stateKey = `${url || ''}\n${isFavorite ? '1' : '0'}\n${title}`;
  if (lastFavoriteButtonState === stateKey) return;
  lastFavoriteButtonState = stateKey;
  favoriteButton.disabled = !url;
  favoriteButton.classList.toggle('active', isFavorite);
  favoriteButton.setAttribute('aria-pressed', String(isFavorite));
  favoriteButton.innerHTML = isFavorite ? ICONS.favorite : ICONS.favoriteOutline;
  favoriteButton.title = title;
  favoriteButton.setAttribute('aria-label', title);
}

function toggleFavorite() {
  const url = getCurrentFavoriteUrl();
  if (!url) return;
  if (state.favorites.includes(url)) {
    state.favorites = state.favorites.filter(item => item !== url);
    showToast(t('toast.favoriteRemoved'));
  } else {
    state.favorites = state.favorites.concat(url);
    showToast(t('toast.favoriteAdded'));
  }
  syncFavoriteButton();
  if (onFavoriteToggled) onFavoriteToggled();
  ipcRenderer.send('toggle-favorite', url);
}

// ---- Names of favorites ----

function getFavoriteAlias(url) {
  return state.favoriteAliases && typeof state.favoriteAliases[url] === 'string' ? state.favoriteAliases[url].trim() : '';
}

// The scheme and a leading "www." are left out of what is typed and shown for a
// web favorite; Windows file:/// drive paths keep the drive letter without the
// extra leading slash.
function stripScheme(url) {
  if (/^file:\/\/\/[a-z]:\//i.test(url)) {
    return url.slice('file:///'.length);
  }
  return url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '').replace(/^www\./i, '');
}

function getFavoriteUrlLabel(url) {
  return stripScheme(url).replace(/\/$/, '');
}

function getFavoriteDisplayName(url) {
  return getFavoriteAlias(url) || getFavoriteUrlLabel(url);
}

// ---- Completion in the address bar ----

// Completes what was typed in the address bar from the favorites list, with the
// completed part selected so that the next keystroke replaces it.
function completeFavorite(event) {
  activeCompletion = null;
  // Only typed text is completed: not while an IME is composing, not on paste, and
  // not on deletions, so Backspace right after a completion undoes it instead of
  // deleting a character of the completion.
  if (event.isComposing || event.inputType !== 'insertText') return;
  const addressBar = getAddressBar();
  const typed = addressBar.value;
  if (!typed || !Array.isArray(state.favorites)) return;
  if (addressBar.selectionStart !== typed.length || addressBar.selectionEnd !== typed.length) return;
  const typedLower = typed.toLowerCase();
  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(typed);
  let matchedUrl = null;
  let matchedDisplay = null;
  for (const url of state.favorites) {
    if (typeof url !== 'string') continue;
    const candidates = hasScheme
      ? [url]
      : [stripScheme(url), url.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '')];
    for (const candidate of candidates) {
      if (candidate.length > typed.length && candidate.toLowerCase().startsWith(typedLower)) {
        matchedUrl = url;
        matchedDisplay = typed + candidate.slice(typed.length);
        break;
      }
    }
    if (matchedUrl) break;
  }
  if (!matchedUrl) return;
  addressBar.value = matchedDisplay;
  addressBar.setSelectionRange(typed.length, matchedDisplay.length);
  activeCompletion = { display: matchedDisplay, url: matchedUrl };
}

function consumeCompletedFavorite(input) {
  if (!activeCompletion) return null;
  const text = typeof input === 'string' ? input.trim() : '';
  const match = text === activeCompletion.display ? activeCompletion.url : null;
  activeCompletion = null;
  return match;
}

module.exports = {
  init,
  syncFavoriteButton,
  getCurrentFavoriteUrl,
  getFavoriteAlias,
  getFavoriteUrlLabel,
  getFavoriteDisplayName,
  consumeCompletedFavorite
};
