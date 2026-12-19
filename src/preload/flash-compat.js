// Preload script injected before page scripts run in every web page.
(function () {
  // Some Flash portals ship a customized swfobject.js that misdetects a
  // working Flash Player 32 plugin: it rejects version 32 in a top-level
  // window and only accepts plugin filenames ending in .dll (Windows) or
  // .plugin (macOS), so on Linux or with the final 32.x plugin it displays a
  // "Flash not supported" fallback. Report a legacy-compatible Flash
  // version/filename from navigator.plugins so those pages keep using the
  // installed plugin.
  const isWebPage = location.protocol === 'http:' || location.protocol === 'https:';
  if (isWebPage && typeof Plugin !== 'undefined' && Plugin.prototype) {
    const flashName = 'Shockwave Flash';

    if (!Object.prototype.hasOwnProperty.call(Plugin.prototype, '__flashBrowserCompat')) {
      Object.defineProperty(Plugin.prototype, '__flashBrowserCompat', {
        value: true
      });

      const filenameDescriptor = Object.getOwnPropertyDescriptor(Plugin.prototype, 'filename');
      if (filenameDescriptor && typeof filenameDescriptor.get === 'function' && filenameDescriptor.configurable) {
        Object.defineProperty(Plugin.prototype, 'filename', {
          configurable: true,
          enumerable: filenameDescriptor.enumerable,
          get() {
            const filename = filenameDescriptor.get.call(this);
            if (this.name === flashName && typeof filename === 'string' && !/\.(?:dll|plugin)$/i.test(filename)) {
              return 'pepflashplayer.dll';
            }
            return filename;
          }
        });
      }

      const descriptionDescriptor = Object.getOwnPropertyDescriptor(Plugin.prototype, 'description');
      if (descriptionDescriptor && typeof descriptionDescriptor.get === 'function' && descriptionDescriptor.configurable) {
        Object.defineProperty(Plugin.prototype, 'description', {
          configurable: true,
          enumerable: descriptionDescriptor.enumerable,
          get() {
            const description = descriptionDescriptor.get.call(this);
            if (this.name === flashName && typeof description === 'string') {
              const match = /^(Shockwave Flash )(\d+)(\..*)$/.exec(description);
              if (match && parseInt(match[2], 10) >= 32) {
                return match[1] + '31' + match[3];
              }
            }
            return description;
          }
        });
      }
    }
  }

  // Chromium 87's built-in direct SWF viewer creates an <embed width="100%"
  // height="100%"> inside html/body that have no height, so the percentage
  // height collapses to the embed's 150px intrinsic height and the SWF is
  // cropped. Give the plugin document a full viewport height; the SWF stage
  // then scales while preserving its aspect ratio.
  function isFlashDocument() {
    const contentType = (document.contentType || '').toLowerCase();
    if (contentType === 'application/x-shockwave-flash' || contentType === 'application/futuresplash') {
      return true;
    }
    const embed = document.querySelector && document.querySelector('embed#plugin');
    return !!(embed && /shockwave-flash/i.test(embed.getAttribute('type') || ''));
  }

  function fixStandaloneSwfLayout() {
    if (!isFlashDocument()) return;
    if (document.getElementById('__flashBrowserSwfLayout')) return;
    const style = document.createElement('style');
    style.id = '__flashBrowserSwfLayout';
    style.textContent = [
      'html, body { width: 100%; height: 100%; margin: 0; overflow: hidden; }',
      'embed#plugin, embed[type="application/x-shockwave-flash"] { display: block; width: 100%; height: 100%; }'
    ].join('\n');
    (document.head || document.documentElement).appendChild(style);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fixStandaloneSwfLayout, { once: true });
  } else {
    fixStandaloneSwfLayout();
  }
})();
