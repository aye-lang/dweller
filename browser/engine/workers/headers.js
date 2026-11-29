// spec: https://fetch.spec.whatwg.org/#headers-class
(function (G) {
  const hidden = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, configurable: true });
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
  const trim = v => String(v).replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, '');

  function headerAppend(h, name, value, method) {
    name = String(name);
    value = trim(value);
    if (!TOKEN.test(name)) throw new TypeError("Failed to execute '" + method + "' on 'Headers': Invalid name");
    if (/[\0\r\n]/.test(value)) throw new TypeError("Failed to execute '" + method + "' on 'Headers': Invalid value");
    h._list.push([name.toLowerCase(), value]);
  }

  class Headers {
    constructor(init) {
      hidden(this, '_list', []);
      if (init === undefined) return;
      if (init === null || (typeof init !== 'object' && typeof init !== 'function')) throw new TypeError("Failed to construct 'Headers': The provided value is not of type '(record<ByteString, ByteString> or sequence<sequence<ByteString>>)'.");
      if (typeof init[Symbol.iterator] === 'function') {
        for (const pair of init) {
          const p = Array.from(pair);
          if (p.length !== 2) throw new TypeError("Failed to construct 'Headers': Invalid value");
          headerAppend(this, p[0], p[1], 'append');
        }
      } else {
        for (const k of Object.keys(init)) headerAppend(this, k, init[k], 'append');
      }
    }
    append(name, value) { headerAppend(this, name, value, 'append'); }
    delete(name) {
      const n = String(name).toLowerCase();
      this._list = this._list.filter(p => p[0] !== n);
    }
    get(name) {
      const n = String(name).toLowerCase();
      const values = this._list.filter(p => p[0] === n).map(p => p[1]);
      return values.length === 0 ? null : values.join(', ');
    }
    getSetCookie() {
      return this._list.filter(p => p[0] === 'set-cookie').map(p => p[1]);
    }
    has(name) {
      const n = String(name).toLowerCase();
      return this._list.some(p => p[0] === n);
    }
    set(name, value) {
      const at = this._list.length;
      headerAppend(this, name, value, 'set');
      const p = this._list[at];
      this._list = this._list.filter((q, i) => q[0] !== p[0] || i === at);
    }
    _sorted() {
      const names = Array.from(new Set(this._list.map(p => p[0]))).sort();
      const out = [];
      for (const n of names) {
        if (n === 'set-cookie') for (const p of this._list) { if (p[0] === n) out.push([n, p[1]]); }
        else out.push([n, this.get(n)]);
      }
      return out;
    }
    forEach(fn, thisArg) {
      for (const [k, v] of this._sorted()) fn.call(thisArg, v, k, this);
    }
    entries() { return this._sorted()[Symbol.iterator](); }
    keys() { return this._sorted().map(p => p[0])[Symbol.iterator](); }
    values() { return this._sorted().map(p => p[1])[Symbol.iterator](); }
    [Symbol.iterator]() { return this.entries(); }
  }
  Object.defineProperty(Headers.prototype, Symbol.toStringTag, { value: 'Headers', configurable: true });
  const HP = Headers.prototype;

  // https://fetch.spec.whatwg.org/#forbidden-request-header
  const FORBIDDEN = new Set(['accept-charset', 'accept-encoding', 'access-control-request-headers', 'access-control-request-method', 'connection', 'content-length', 'cookie', 'cookie2', 'date', 'dnt', 'expect', 'host', 'keep-alive', 'origin', 'referer', 'set-cookie', 'te', 'trailer', 'transfer-encoding', 'upgrade', 'via']);
  function forbidden(name, value) {
    if (FORBIDDEN.has(name) || name.startsWith('proxy-') || name.startsWith('sec-')) return true;
    if (name !== 'x-http-method' && name !== 'x-http-method-override' && name !== 'x-method-override') return false;

    return value.split(',').some(m => ['CONNECT', 'TRACE', 'TRACK'].includes(trim(m).toUpperCase()));
  }

  // https://fetch.spec.whatwg.org/#cors-safelisted-request-header
  function safelisted(name, value) {
    if (value.length > 128) return false;
    if (name === 'accept') return !/[\x00-\x08\x0a-\x1f"():<>?@\[\\\]{}\x7f]/.test(value);
    if (name === 'accept-language' || name === 'content-language') return /^[0-9A-Za-z *,\-.;=]*$/.test(value);
    if (name !== 'content-type' || /[\x00-\x08\x0a-\x1f"():<>?@\[\\\]{}\x7f]/.test(value)) return false;

    const essence = value.split(';')[0].trim().toLowerCase();

    return ['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain'].includes(essence);
  }

  const NO_CORS_NAMES = ['accept', 'accept-language', 'content-language', 'content-type'];
  function allowed(guard, name, value) {
    if (guard === 'request') return !forbidden(name, value);
    if (guard === 'response') return name !== 'set-cookie' && name !== 'set-cookie2';
    if (guard === 'request-no-cors') return NO_CORS_NAMES.includes(name) && safelisted(name, value);

    return true;
  }

  Object.defineProperty(HP, '_guard', {
    set(g) {
      hidden(this, '_guard', g);
      this._list = this._list.filter(p => allowed(g, p[0], p[1]));
    },
    configurable: true,
  });

  // https://fetch.spec.whatwg.org/#concept-headers-append
  function guarded(method, change) {
    const original = HP[method];
    hidden(HP, method, function (name, value) {
      const n = String(name).toLowerCase();
      const v = method === 'delete' ? '' : trim(value);
      if (!TOKEN.test(String(name)) || /[\0\r\n]/.test(v)) return original.apply(this, arguments);

      const guard = own(this, '_guard') ? this._guard : 'none';
      if (guard === 'immutable') throw new TypeError("Failed to execute '" + method + "' on 'Headers': Headers are immutable");
      if (guard === 'request-no-cors' && !change(this, n, v)) return;
      if (guard !== 'request-no-cors' && method !== 'delete' && !allowed(guard, n, v)) return;
      if (guard === 'request' && method === 'delete' && forbidden(n, '')) return;

      return original.apply(this, arguments);
    });
  }
  guarded('append', (h, n, v) => NO_CORS_NAMES.includes(n) && safelisted(n, h.has(n) ? h.get(n) + ', ' + v : v));
  guarded('set', (h, n, v) => NO_CORS_NAMES.includes(n) && safelisted(n, v));
  guarded('delete', (h, n) => NO_CORS_NAMES.includes(n));

  hidden(G, 'Headers', Headers);
})(globalThis);
