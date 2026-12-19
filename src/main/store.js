const { app } = require('electron');
const path = require('path');
const fs = require('fs');

class Store {
  constructor(opts = {}) {
    const userDataPath = app.getPath('userData');
    this.path = path.join(userDataPath, opts.configName + '.json');
    this.defaults = (opts.defaults && typeof opts.defaults === 'object') ? opts.defaults : {};
    this.data = parseDataFile(this.path, this.defaults);
    // High-frequency values such as window bounds can use setDeferred(), which
    // coalesces writes and persists asynchronously.
    this.writeDelay = Number.isFinite(opts.writeDelay) && opts.writeDelay >= 0 ? opts.writeDelay : 200;
    this._version = 0;
    this._writeTimer = null;
    this._pendingDeferred = false;
    this._asyncWriteInFlight = false;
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
    this._version++;
    this._cancelDeferredWrite();
    this._persist();
  }

  // Updates the value in memory and persists it asynchronously after a short
  // delay. Repeated calls coalesce into one write.
  setDeferred(key, val) {
    this.data[key] = val;
    this._version++;
    this._pendingDeferred = true;
    this._scheduleDeferredWrite();
  }

  delete(key) {
    if (!Object.prototype.hasOwnProperty.call(this.data, key)) {
      return;
    }
    delete this.data[key];
    this._version++;
    this._cancelDeferredWrite();
    this._persist();
  }

  _cancelDeferredWrite() {
    if (this._writeTimer) {
      clearTimeout(this._writeTimer);
      this._writeTimer = null;
    }
    this._pendingDeferred = false;
  }

  _scheduleDeferredWrite() {
    if (this._writeTimer || this._asyncWriteInFlight) {
      return;
    }
    this._writeTimer = setTimeout(() => {
      this._writeTimer = null;
      this._writeDeferred();
    }, this.writeDelay);
  }

  async _writeDeferred() {
    if (!this._pendingDeferred || this._asyncWriteInFlight) {
      return;
    }
    this._pendingDeferred = false;
    const version = this._version;
    const tmpPath = `${this.path}.${process.pid}.async.tmp`;
    this._asyncWriteInFlight = true;
    try {
      const json = JSON.stringify(this.data);
      await fs.promises.mkdir(path.dirname(this.path), { recursive: true });
      await fs.promises.writeFile(tmpPath, json);
      if (this._version !== version) {
        // A newer synchronous or deferred mutation won the race; drop this
        // stale snapshot instead of overwriting the newer data.
        try {
          await fs.promises.unlink(tmpPath);
        } catch (cleanupError) {
          // Nothing to clean up.
        }
        return;
      }
      // Rename synchronously: no await separates the version check from the
      // rename, so a newer write cannot be overtaken by this snapshot.
      fs.renameSync(tmpPath, this.path);
    } catch (error) {
      console.error(`Failed to save store file (${this.path}):`, error);
      try {
        await fs.promises.unlink(tmpPath);
      } catch (cleanupError) {
        // Nothing to clean up.
      }
    } finally {
      this._asyncWriteInFlight = false;
      if (this._pendingDeferred) {
        this._scheduleDeferredWrite();
      }
    }
  }

  _persist() {
    const tmpPath = `${this.path}.${process.pid}.sync.tmp`;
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
