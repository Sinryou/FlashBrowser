// JavaScript compatibility shims for pages running in Chromium 87.
// Modern frameworks call a few APIs that only arrived in later Chromium
// releases; defining them here keeps those pages from failing at startup.
// Every shim is installed only when the browser does not provide it already.

(function () {
  function defineValue(target, name, value) {
    if (!target || typeof target[name] === 'function') return;
    try {
      Object.defineProperty(target, name, {
        value: value,
        configurable: true,
        writable: true
      });
    } catch (error) {
      // Some built-ins cannot be extended; leave them alone.
    }
  }

  // Object.hasOwn (Chrome 93)
  defineValue(Object, 'hasOwn', function hasOwn(object, property) {
    return Object.prototype.hasOwnProperty.call(object, property);
  });

  // Array/String/TypedArray.prototype.at (Chrome 92)
  function at(index) {
    const length = this.length;
    let position = Math.trunc(Number(index)) || 0;
    if (position < 0) {
      position += length;
    }
    if (position < 0 || position >= length) {
      return undefined;
    }
    return this[position];
  }
  defineValue(Array.prototype, 'at', at);
  defineValue(String.prototype, 'at', at);
  if (typeof Uint8Array !== 'undefined') {
    defineValue(Object.getPrototypeOf(Uint8Array.prototype), 'at', at);
  }

  // Array.prototype.findLast / findLastIndex (Chrome 97)
  function findLast(callback, thisArg) {
    if (typeof callback !== 'function') {
      throw new TypeError('callback is not a function');
    }
    for (let index = this.length - 1; index >= 0; index--) {
      if (callback.call(thisArg, this[index], index, this)) {
        return this[index];
      }
    }
    return undefined;
  }
  function findLastIndex(callback, thisArg) {
    if (typeof callback !== 'function') {
      throw new TypeError('callback is not a function');
    }
    for (let index = this.length - 1; index >= 0; index--) {
      if (callback.call(thisArg, this[index], index, this)) {
        return index;
      }
    }
    return -1;
  }
  defineValue(Array.prototype, 'findLast', findLast);
  defineValue(Array.prototype, 'findLastIndex', findLastIndex);

  // Copying array methods from ES2023 (Chrome 110)
  function toReversed() {
    return Array.prototype.slice.call(this).reverse();
  }
  function toSorted(compareFn) {
    if (compareFn !== undefined && typeof compareFn !== 'function') {
      throw new TypeError('compareFn is not a function');
    }
    return Array.prototype.slice.call(this).sort(compareFn);
  }
  function toSpliced() {
    const copy = Array.prototype.slice.call(this);
    copy.splice.apply(copy, arguments);
    return copy;
  }
  function withValue(index, value) {
    const length = this.length;
    let position = Math.trunc(Number(index)) || 0;
    if (position < 0) {
      position += length;
    }
    if (position < 0 || position >= length) {
      throw new RangeError('Invalid index');
    }
    const copy = Array.prototype.slice.call(this);
    copy[position] = value;
    return copy;
  }
  defineValue(Array.prototype, 'toReversed', toReversed);
  defineValue(Array.prototype, 'toSorted', toSorted);
  defineValue(Array.prototype, 'toSpliced', toSpliced);
  defineValue(Array.prototype, 'with', withValue);

  // URL.canParse (Chrome 120)
  if (typeof URL !== 'undefined') {
    defineValue(URL, 'canParse', function canParse(url, base) {
      try {
        if (base === undefined) {
          new URL(url);
        } else {
          new URL(url, base);
        }
        return true;
      } catch (error) {
        return false;
      }
    });
  }

  // crypto.randomUUID (Chrome 92)
  if (typeof crypto !== 'undefined' && crypto && typeof crypto.getRandomValues === 'function') {
    defineValue(crypto, 'randomUUID', function randomUUID() {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      bytes[6] = (bytes[6] & 0x0f) | 0x40;
      bytes[8] = (bytes[8] & 0x3f) | 0x80;
      let uuid = '';
      for (let index = 0; index < 16; index++) {
        if (index === 4 || index === 6 || index === 8 || index === 10) {
          uuid += '-';
        }
        uuid += (bytes[index] + 0x100).toString(16).slice(1);
      }
      return uuid;
    });
  }

  // Promise.withResolvers (Chrome 119)
  if (typeof Promise !== 'undefined') {
    defineValue(Promise, 'withResolvers', function withResolvers() {
      let resolve;
      let reject;
      const promise = new Promise((resolvePromise, rejectPromise) => {
        resolve = resolvePromise;
        reject = rejectPromise;
      });
      return { promise: promise, resolve: resolve, reject: reject };
    });
  }
})();

// GitHub's client-side router and Turbo navigation update the URL and replace
// the page through scripted navigation. In Chromium 87 that stalls after the
// URL changes because GitHub queries CSS4 selector lists such as
// `:not([a], [b])` and `:modal` through the DOM APIs. For anonymous browsing,
// let ordinary left-clicks on same-origin GitHub links perform a normal
// full-document navigation instead, which the compatibility layer already
// handles like a directly opened URL.
(function () {
  const host = window.location.hostname;
  if (window.top !== window || (host !== 'github.com' && host !== 'www.github.com')) {
    return;
  }

  function findAnchor(event) {
    const target = event.target;
    if (target && typeof target.closest === 'function') {
      const anchor = target.closest('a[href]');
      if (anchor) return anchor;
    }
    if (typeof event.composedPath === 'function') {
      for (const node of event.composedPath()) {
        if (node && node.nodeType === 1 && typeof node.tagName === 'string' &&
          node.tagName.toLowerCase() === 'a' && node.hasAttribute('href')) {
          return node;
        }
      }
    }
    return null;
  }

  window.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 ||
      event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    const anchor = findAnchor(event);
    if (!anchor) return;
    if (anchor.hasAttribute('download')) return;
    if (anchor.target && anchor.target.toLowerCase() !== '_self') return;
    const rawHref = anchor.getAttribute('href');
    if (!rawHref || rawHref.trim() === '' || rawHref.startsWith('#')) return;
    let url;
    try {
      url = new URL(anchor.href, window.location.href);
    } catch (error) {
      return;
    }
    if ((url.protocol !== 'http:' && url.protocol !== 'https:') ||
      url.origin !== window.location.origin) {
      return;
    }
    // Same-document hash links keep their native behavior.
    if (url.hash && url.pathname === window.location.pathname &&
      url.search === window.location.search) {
      return;
    }
    event.preventDefault();
    event.stopImmediatePropagation();
    window.location.assign(url.href);
  }, true);
})();
