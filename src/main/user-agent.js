// The User-Agent that pages get to see: the one of Chrome 87, which is the
// Chromium inside Electron 11, in the reduced form Chrome has used since its
// User-Agent reduction (https://www.chromium.org/updates/ua-reduction/). The
// default one announces "Electron/11.5.0" and the full Chromium build, which
// some Flash portals take for a browser they do not support.

// What Chrome reports for each system after the reduction: Windows and macOS
// are always shown as their newest supported version, whatever is running.
// Only 64-bit builds are shipped, so the architecture is fixed as well.
const PLATFORM_PARTS = {
  win32: 'Windows NT 10.0; Win64; x64',
  darwin: 'Macintosh; Intel Mac OS X 10_15_7',
  linux: 'X11; Linux x86_64'
};

// The major version of the Chromium that is running, with the three zeros of
// the reduced form.
function getChromeVersionPart(chromeVersion) {
  const major = /^(\d+)\./.exec(String(chromeVersion || ''));
  return major ? `${major[1]}.0.0.0` : '87.0.0.0';
}

function buildUserAgent(platform = process.platform, chromeVersion = process.versions.chrome) {
  const os = PLATFORM_PARTS[platform] || PLATFORM_PARTS.linux;
  return `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${getChromeVersionPart(chromeVersion)} Safari/537.36`;
}

module.exports = {
  buildUserAgent
};
