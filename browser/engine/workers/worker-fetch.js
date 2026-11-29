// spec: https://fetch.spec.whatwg.org/#fetch-method
(function (G, h) {
  const FETCH_REQUEST = 11, PREFIX = '\u0001ft';
  const { Headers } = G;
  const hidden = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, configurable: true });
  const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
  const NULL_BODY = [204, 205, 304];
  const pending = new Map();
  let nextFetch = 1;

  function bytesOf(s) {
    const u = new Uint8Array(s.length);
    h.latin1Into(u, s);

    return u;
  }

  const originOf = href => new URL(href).origin;
  const withCredentials = href => /^[a-z][a-z0-9+.-]*:\/\/[^\/?#]*@/i.test(href);

  function extractBody(b) {
    if (b instanceof ArrayBuffer) return [new Uint8Array(b.slice(0)), null];
    if (ArrayBuffer.isView(b)) return [new Uint8Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), null];

    return [new TextEncoder().encode(String(b)), 'text/plain;charset=UTF-8'];
  }

  function readBody(o, kind, method, as) {
    if (o._bodyUsed) return Promise.reject(new TypeError("Failed to execute '" + method + "' on '" + kind + "': body stream already read"));
    if (o._body === null) return Promise.resolve(new Uint8Array(0)).then(as);

    o._bodyUsed = true;

    return Promise.resolve(o._body).then(as);
  }

  function bodyMethods(C, kind) {
    Object.defineProperty(C.prototype, 'bodyUsed', { get() { return this._bodyUsed; }, configurable: true });
    hidden(C.prototype, 'text', function text() { return readBody(this, kind, 'text', u => new TextDecoder().decode(u)); });
    hidden(C.prototype, 'json', function json() { return readBody(this, kind, 'json', u => JSON.parse(new TextDecoder().decode(u))); });
    hidden(C.prototype, 'arrayBuffer', function arrayBuffer() { return readBody(this, kind, 'arrayBuffer', u => u.slice().buffer); });
    Object.defineProperty(C.prototype, Symbol.toStringTag, { value: kind, configurable: true });
  }

  function responseInit(res, status, statusText, url, headers, body) {
    res.status = status;
    res.ok = status >= 200 && status < 300;
    res.statusText = statusText;
    res.url = url;
    res.headers = headers;
    headers._guard = 'response';
    hidden(res, '_body', body);
    hidden(res, '_bodyUsed', false);

    return res;
  }

  class Response {
    constructor(body, init) {
      if (init === undefined || init === null) init = {};
      const status = init.status === undefined ? 200 : Math.trunc(Number(init.status)) || 0;
      if (status < 200 || status > 599) throw new RangeError("Failed to construct 'Response': The status provided (" + status + ") is outside the range [200, 599].");

      const headers = new Headers(init.headers);
      let b = body === undefined || body === null ? null : body;
      if (b !== null) {
        if (NULL_BODY.includes(status)) throw new TypeError("Failed to construct 'Response': Response with null body status cannot have body");

        let type;
        [b, type] = extractBody(b);
        if (type !== null && !headers.has('content-type')) headers.append('content-type', type);
      }
      responseInit(this, status, init.statusText === undefined ? '' : String(init.statusText), '', headers, b);
    }

    get type() { return own(this, '_type') ? this._type : 'default'; }
    get redirected() { return own(this, '_redirected') && this._redirected; }

    clone() {
      if (this.bodyUsed) throw new TypeError("Failed to execute 'clone' on 'Response': Response body is already used");

      const c = responseInit(Object.create(Response.prototype), this.status, this.statusText, this.url, new Headers(this.headers), this._body);
      if (own(this, '_type')) hidden(c, '_type', this._type);
      if (own(this, '_redirected')) hidden(c, '_redirected', this._redirected);

      return c;
    }

    static error() {
      const r = new Response(null, { status: 200 });
      r.status = 0;
      r.ok = false;
      hidden(r, '_type', 'error');
      r.headers._guard = 'immutable';

      return r;
    }

    // https://fetch.spec.whatwg.org/#dom-response-json
    static json(data, init) {
      const body = JSON.stringify(data);
      if (body === undefined) throw new TypeError("Failed to execute 'json' on 'Response': The data is not JSON serializable");

      const options = init === undefined || init === null ? {} : init;
      const headers = new Headers(options.headers);
      if (!headers.has('content-type')) headers.set('content-type', 'application/json');

      return new Response(body, { status: options.status, statusText: options.statusText, headers });
    }
  }
  bodyMethods(Response, 'Response');

  const REQUEST_ENUMS = {
    mode: ['same-origin', 'no-cors', 'cors', 'navigate'],
    credentials: ['omit', 'same-origin', 'include'],
    cache: ['default', 'no-store', 'reload', 'no-cache', 'force-cache', 'only-if-cached'],
    redirect: ['follow', 'error', 'manual'],
    referrerPolicy: ['', 'no-referrer', 'no-referrer-when-downgrade', 'same-origin', 'origin', 'strict-origin', 'origin-when-cross-origin', 'strict-origin-when-cross-origin', 'unsafe-url'],
  };
  const REQUEST_TYPES = { mode: 'RequestMode', credentials: 'RequestCredentials', cache: 'RequestCache', redirect: 'RequestRedirect', referrerPolicy: 'ReferrerPolicy' };
  const requestError = message => new TypeError("Failed to construct 'Request': " + message);
  const guardOf = mode => mode === 'no-cors' ? 'request-no-cors' : 'request';

  function requestFrom(input) {
    const href = h.resolve(String(input));
    if (href === null) throw requestError('Failed to parse URL from ' + String(input));
    if (withCredentials(href)) throw requestError('Request cannot be constructed from a URL that includes credentials: ' + String(input));

    return { url: href, method: 'GET', headers: null, mode: 'cors', credentials: 'same-origin', cache: 'default', redirect: 'follow', referrer: 'about:client', referrerPolicy: '', integrity: '', keepalive: false };
  }

  function referrerOf(value) {
    const ref = String(value);
    if (ref === '') return '';

    const href = h.resolve(ref);
    if (href === null) throw requestError('Referrer ' + ref + ' is not a valid URL.');

    return href === 'about:client' || originOf(href) !== originOf(h.href) ? 'about:client' : href;
  }

  function methodOf(value) {
    const m = String(value);
    const upper = m.toUpperCase();
    if (!TOKEN.test(m)) throw requestError("'" + m + "' is not a valid HTTP method.");
    if (upper === 'CONNECT' || upper === 'TRACE' || upper === 'TRACK') throw requestError("'" + m + "' HTTP method is unsupported.");

    return ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'POST', 'PUT'].includes(upper) ? upper : m;
  }

  // https://fetch.spec.whatwg.org/#dom-request
  class Request {
    constructor(input, init) {
      if (arguments.length === 0) throw new TypeError("Failed to construct 'Request': 1 argument required, but only 0 present.");
      if (init === undefined || init === null) init = {};

      const from = input instanceof Request ? input : null;
      const r = from ? Object.assign({}, from._r) : requestFrom(input);
      if (init.referrer !== undefined) r.referrer = referrerOf(init.referrer);
      for (const k of Object.keys(REQUEST_ENUMS)) {
        if (init[k] === undefined) continue;

        const v = String(init[k]);
        if (!REQUEST_ENUMS[k].includes(v)) throw requestError("The provided value '" + v + "' is not a valid enum value of type " + REQUEST_TYPES[k] + '.');
        r[k] = v;
      }
      if (init.mode === 'navigate') throw requestError("Cannot construct a Request with a RequestInit whose mode member is set as 'navigate'.");
      if (r.cache === 'only-if-cached' && r.mode !== 'same-origin') throw requestError("'only-if-cached' can be set only with 'same-origin' mode");
      if (init.integrity !== undefined) r.integrity = String(init.integrity);
      if (init.keepalive !== undefined) r.keepalive = !!init.keepalive;
      if (init.method !== undefined) r.method = methodOf(init.method);
      if (r.mode === 'no-cors' && !['GET', 'HEAD', 'POST'].includes(r.method)) throw requestError("'" + r.method + "' is unsupported in no-cors mode.");

      r.headers = new Headers(init.headers !== undefined ? init.headers : from ? from._r.headers : undefined);
      const initBody = init.body === undefined ? null : init.body;
      const inputBody = from ? from._body : null;
      if ((initBody !== null || inputBody !== null) && (r.method === 'GET' || r.method === 'HEAD')) throw requestError('Request with GET/HEAD method cannot have body.');

      let body = inputBody;
      if (initBody !== null) {
        let type;
        [body, type] = extractBody(initBody);
        if (type !== null && !r.headers.has('content-type')) r.headers.append('content-type', type);
      } else if (inputBody !== null) {
        if (from.bodyUsed) throw requestError('Cannot construct a Request with a Request object that has already been used.');
        from._bodyUsed = true;
      }
      r.headers._guard = guardOf(r.mode);
      hidden(this, '_r', r);
      hidden(this, '_body', body);
      hidden(this, '_bodyUsed', false);
    }

    get url() { return this._r.url; }
    get method() { return this._r.method; }
    get headers() { return this._r.headers; }
    get mode() { return this._r.mode; }
    get credentials() { return this._r.credentials; }
    get cache() { return this._r.cache; }
    get redirect() { return this._r.redirect; }
    get referrer() { return this._r.referrer; }
    get referrerPolicy() { return this._r.referrerPolicy; }
    get integrity() { return this._r.integrity; }
    get keepalive() { return this._r.keepalive; }

    clone() {
      if (this.bodyUsed) throw new TypeError("Failed to execute 'clone' on 'Request': Request body is already used");

      const c = Object.create(Object.getPrototypeOf(this));
      const headers = new Headers(this._r.headers);
      headers._guard = guardOf(this._r.mode);
      hidden(c, '_r', Object.assign({}, this._r, { headers }));
      hidden(c, '_body', this._body);
      hidden(c, '_bodyUsed', false);

      return c;
    }
  }
  bodyMethods(Request, 'Request');

  function fetched(r) {
    const res = responseInit(Object.create(Response.prototype), r.status, r.statusText, r.url, new Headers(r.headers), r.body === null ? null : bytesOf(r.body));
    hidden(res, '_type', r.type);
    hidden(res, '_redirected', r.redirected);
    res.headers._guard = 'immutable';

    return res;
  }

  function fetch(input, init) {
    let req;
    try {
      req = new Request(input, init);
    } catch (e) {
      return Promise.reject(e);
    }

    const r = req._r;
    const body = req._body === null ? null : h.latin1Of(req._body);
    const sent = { method: r.method, headers: [...r.headers], body, mode: r.mode, credentials: r.credentials, cache: r.cache, redirect: r.redirect, referrerPolicy: r.referrerPolicy, integrity: r.integrity, keepalive: r.keepalive };

    return new Promise((resolve, reject) => {
      const id = nextFetch++;
      pending.set(id, { resolve, reject });
      h.post(FETCH_REQUEST, JSON.stringify([id, r.url, sent]));
    });
  }

  hidden(G, 'Request', Request);
  hidden(G, 'Response', Response);
  hidden(G, 'fetch', fetch);
  hidden(G, '__wFetch', function (line) {
    if (!line.startsWith(PREFIX)) return false;

    const [id, r] = JSON.parse(line.slice(PREFIX.length));
    const p = pending.get(id);
    pending.delete(id);
    if (p && r.error !== undefined) p.reject(new TypeError(r.error));
    else if (p) p.resolve(fetched(r));

    return true;
  });
})(globalThis, globalThis.__worker);
