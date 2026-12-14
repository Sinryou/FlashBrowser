const electron = require('electron');
const path = require('path');
const fs = require('fs');

class Store {
  constructor(opts = {}) {
    const userDataPath = (electron.app || electron.remote.app).getPath('userData');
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
    fs.writeFileSync(this.path, JSON.stringify(this.data));
  }

  delete(key) {
    if (!Object.prototype.hasOwnProperty.call(this.data, key)) {
      return;
    }
    delete this.data[key];
    fs.writeFileSync(this.path, JSON.stringify(this.data));
  }
}

function parseDataFile(filePath, defaults) {
  const data = Object.assign({}, defaults);
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.assign(data, parsed);
    }
  } catch(error) {
    // Missing or invalid config file: fall back to defaults.
  }
  return data;
}

module.exports = Store;