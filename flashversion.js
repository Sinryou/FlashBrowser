const fs = require('fs');
const path = require('path');

// Version reported when the real one cannot be read from the plugin file:
// the Windows DLLs bundled with the v0.81 installers, and the Linux and macOS
// plugins that are in this repository. They are not the same on every platform.
const SHIPPED_VERSION = {
  win32: '32.0.0.363',
  linux: '32.0.0.371',
  darwin: '32.0.0.303'
};

// Flash versions always have four numeric parts. The Windows version resource
// writes them comma-separated, e.g. "32,0,0,363".
function normalize(version) {
  const parts = String(version).split(/[^\d]+/).filter(Boolean);
  return parts.length === 4 ? parts.join('.') : null;
}

// macOS plugin bundle: the version is in Contents/Info.plist.
function readBundleVersion(pluginPath) {
  const plist = fs.readFileSync(path.join(pluginPath, 'Contents', 'Info.plist'), 'utf8');
  const match = /<key>CFBundleVersion<\/key>\s*<string>([^<]*)<\/string>/.exec(plist);
  return match ? normalize(match[1]) : null;
}

// Windows DLL: the version resource stores its strings as UTF-16LE. The value
// follows the key after at most 3 bytes of alignment padding.
function readResourceVersion(data) {
  for (const key of ['FileVersion', 'ProductVersion']) {
    const needle = Buffer.from(key + '\0', 'utf16le');
    const keyStart = data.indexOf(needle);
    if (keyStart === -1) continue;
    const keyEnd = keyStart + needle.length;
    let start = keyEnd;
    while (start < keyEnd + 3 && data[start] === 0) start++;
    let end = start;
    while (end + 1 < data.length && (data[end] !== 0 || data[end + 1] !== 0)) end += 2;
    const version = normalize(data.toString('utf16le', start, end));
    if (version) return version;
  }
  return null;
}

// Linux .so and macOS binary: the version is embedded as ASCII text,
// e.g. "32.0.0.371 (64-bit)".
function isVersionByte(byte) {
  return (byte >= 48 && byte <= 57) || byte === 46;
}

function readEmbeddedVersion(data) {
  for (const bits of ['64', '32']) {
    const suffix = Buffer.from(' (' + bits + '-bit)');
    for (let end = data.indexOf(suffix); end !== -1; end = data.indexOf(suffix, end + 1)) {
      let start = end;
      while (start > 0 && isVersionByte(data[start - 1])) start--;
      const version = normalize(data.toString('latin1', start, end));
      if (version) return version;
    }
  }
  return null;
}

// Reads the version of the Flash plugin at pluginPath, so that the browser
// reports the version that is really installed instead of a fixed number.
function getFlashVersion(pluginPath) {
  const fallback = SHIPPED_VERSION[process.platform] || null;
  let stat;
  try {
    stat = fs.statSync(pluginPath);
  } catch (error) {
    return null;
  }
  if (!stat.isDirectory() && !stat.isFile()) {
    return null;
  }
  try {
    if (stat.isDirectory()) {
      return readBundleVersion(pluginPath) || fallback;
    }
    const data = fs.readFileSync(pluginPath);
    return readResourceVersion(data) || readEmbeddedVersion(data) || fallback;
  } catch (error) {
    return fallback;
  }
}

module.exports = getFlashVersion;
