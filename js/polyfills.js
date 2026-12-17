/* دوال حديثة ناقصة في متصفحات الجوال القديمة (Safari على الآيفون) — تحتاجها مكتبة pdf.js */
(function () {
  'use strict';

  // أهم سبب لخطأ "undefined is not a function (near '...t of e...')":
  // Safari لا يدعم القراءة من ReadableStream بـ for await ... of
  if (typeof ReadableStream !== 'undefined' && !ReadableStream.prototype[Symbol.asyncIterator]) {
    ReadableStream.prototype.values = function (opts) {
      const preventCancel = !!(opts && opts.preventCancel);
      const reader = this.getReader();
      return {
        async next() {
          try {
            const r = await reader.read();
            if (r.done) reader.releaseLock();
            return r;
          } catch (e) {
            reader.releaseLock();
            throw e;
          }
        },
        async return(value) {
          if (!preventCancel) {
            const c = reader.cancel(value);
            reader.releaseLock();
            await c;
          } else {
            reader.releaseLock();
          }
          return { done: true, value };
        },
        [Symbol.asyncIterator]() { return this; },
      };
    };
    ReadableStream.prototype[Symbol.asyncIterator] = ReadableStream.prototype.values;
  }

  // Safari أقدم من 17.4
  if (!Promise.withResolvers) {
    Promise.withResolvers = function () {
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      return { promise, resolve, reject };
    };
  }

  if (!Object.hasOwn) {
    Object.hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  }

  if (!Array.prototype.at) {
    Object.defineProperty(Array.prototype, 'at', {
      value(n) { n = Math.trunc(n) || 0; if (n < 0) n += this.length; return this[n]; },
      writable: true, configurable: true,
    });
  }
  if (!Array.prototype.findLast) {
    Object.defineProperty(Array.prototype, 'findLast', {
      value(fn, thisArg) { for (let i = this.length - 1; i >= 0; i--) if (fn.call(thisArg, this[i], i, this)) return this[i]; },
      writable: true, configurable: true,
    });
  }
  if (!String.prototype.replaceAll) {
    String.prototype.replaceAll = function (search, rep) {
      if (search instanceof RegExp) return this.replace(search, rep);
      return this.split(String(search)).join(rep);
    };
  }
  if (typeof Uint8Array !== 'undefined' && !Uint8Array.prototype.at) {
    Object.defineProperty(Uint8Array.prototype, 'at', {
      value(n) { n = Math.trunc(n) || 0; if (n < 0) n += this.length; return this[n]; },
      writable: true, configurable: true,
    });
  }
})();
