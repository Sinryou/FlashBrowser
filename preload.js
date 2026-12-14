// Preload script injected before page scripts run in every webview guest.
// Some Flash portals ship a customized swfobject.js that misdetects a working
// Flash Player 32 plugin: it rejects version 32 in a top-level window and only
// accepts plugin filenames ending in .dll (Windows) or .plugin (macOS), so on
// Linux or with the final 32.x plugin it displays a "Flash not supported"
// fallback. Report a legacy-compatible Flash version/filename from
// navigator.plugins so those pages keep using the installed plugin.
(function () {
	if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
	if (typeof Plugin === 'undefined' || !Plugin.prototype) return;

	const flashName = 'Shockwave Flash';

	if (Object.prototype.hasOwnProperty.call(Plugin.prototype, '__flashBrowserCompat')) return;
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
})();
