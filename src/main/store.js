const { app } = require('electron');
const path = require('path');
const fs = require('fs');

class Store {
  constructor(opts = {}) {
    const userDataPath = app.getPath('userData');
    this.path = path.join(userDataPath, opts.configName + '.json');
    this.defaults = (opts.defaults && typeof opts.defaults === 'object') ? opts.defaults : {};
    this.data = parseDataFile(this.path, this.defaults);
  }

  get(key, defaultValue) {
    if (Object.prototype.hasOwnProperty.call(this.data, key)) {
      return this.data[key];
    }
    if (Object.prototype.hasOwnProperty.call(this.defaults, key)) {
      return this.defaults[key];
    }
    return defaultValue;
  }

  set(key, val) {
    this.data[key] = val;
    this._persist();
  }

  delete(key) {
    if (!Object.prototype.hasOwnProperty.call(this.data, key)) {
      return;
    }
    delete this.data[key];
    this._persist();
  }

  _persist() {
    const tmpPath = `${this.path}.${process.pid}.tmp`;
    try {
      fs.mkdirSync(path.dirname(this.path), { recursive: true });
      fs.writeFileSync(tmpPath, JSON.stringify(this.data));
      fs.renameSync(tmpPath, this.path);
    } catch (error) {
      console.error(`Failed to save store file (${this.path}):`, error);
      try {
        fs.unlinkSync(tmpPath);
      } catch (cleanupError) {
        // Nothing to clean up.
      }
    }
  }
}

function parseDataFile(filePath, defaults) {
  const data = Object.assign({}, defaults);
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.assign(data, parsed);
    }
  } catch (error) {
    // Missing config file is expected on first launch; warn on corrupt content or read errors.
    if (!error || error.code !== 'ENOENT') {
      console.warn(`Failed to read store file (${filePath}), falling back to defaults:`, error);
    }
  }
  return data;
}

module.exports = Store;
