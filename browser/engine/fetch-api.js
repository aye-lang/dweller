(function () {
const G = globalThis;
const hidden = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, configurable: true });
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

const requestHeaders = Object.getOwnPropertyDescriptor(Request.prototype, 'headers').get;
Object.defineProperty(Request.prototype, 'headers', {
  get() {
    const h = requestHeaders.call(this);
    if (!own(h, '_guard')) h._guard = this.mode === 'no-cors' ? 'request-no-cors' : 'request';

    return h;
  },
  configurable: true,
});

// https://fetch.spec.whatwg.org/#concept-response-type
Object.defineProperty(Response.prototype, 'type', { get() { return own(this, '_type') ? this._type : 'default'; }, configurable: true, enumerable: true });
Object.defineProperty(Response.prototype, 'redirected', { get() { return own(this, '_redirected') && this._redirected; }, configurable: true, enumerable: true });

function headerLines(raw) {
  const h = new Headers();
  for (const line of raw.split('\n')) {
    const colon = line.indexOf(':');
    if (colon <= 0) continue;

    try {
      h.append(line.slice(0, colon), line.slice(colon + 1));
    } catch (e) {
    }
  }

  return h;
}

hidden(Response, 'error', function error() {
  const r = new Response(null, { status: 200 });
  r.status = 0;
  r.ok = false;
  hidden(r, '_type', 'error');
  r.headers._guard = 'immutable';

  return r;
});

// https://fetch.spec.whatwg.org/#dom-response-redirect
hidden(Response, 'redirect', function redirect(url, status) {
  let href;
  try {
    href = new URL(url, document.baseURI).href;
  } catch (e) {
    throw new TypeError("Failed to execute 'redirect' on 'Response': Invalid URL");
  }

  const s = status === undefined ? 302 : Number(status) & 0xffff;
  if (![301, 302, 303, 307, 308].includes(s)) throw new RangeError("Failed to execute 'redirect' on 'Response': Invalid status code");

  const r = new Response(null, { status: 200 });
  r.status = s;
  r.ok = false;
  r.headers.set('location', href);
  r.headers._guard = 'immutable';

  return r;
});

// https://fetch.spec.whatwg.org/#dom-response-json
hidden(Response, 'json', function json(data, init) {
  const body = JSON.stringify(data);
  if (body === undefined) throw new TypeError("Failed to execute 'json' on 'Response': The data is not JSON serializable");

  const options = init === undefined || init === null ? {} : init;
  const headers = new Headers(options.headers);
  if (!headers.has('content-type')) headers.set('content-type', 'application/json');

  return new Response(body, { status: options.status, statusText: options.statusText, headers });
});

const CORS_SAFE = ['cache-control', 'content-language', 'content-length', 'content-type', 'expires', 'last-modified', 'pragma'];
function corsFiltered(res, credentials) {
  const exposed = (res.headers.get('access-control-expose-headers') || '').split(',').map(s => s.trim().toLowerCase());
  const all = exposed.includes('*') && credentials !== 'include';
  res.headers._list = res.headers._list.filter(p => p[0] !== 'set-cookie' && p[0] !== 'set-cookie2' && (CORS_SAFE.includes(p[0]) || exposed.includes(p[0]) || all));
}

function opaque(res, type, url) {
  hidden(res, '_type', type);
  res.status = 0;
  res.ok = false;
  res.statusText = '';
  res.url = url;
  res.headers._list = [];
  hidden(res, '_body', null);
  hidden(res, '_stream', null);
}

const withoutHash = u => u.split('#')[0];
const local = u => u === '' || /^(data|blob|about):/.test(u);
const originOf = u => local(u) ? location.origin : new URL(u).origin;

// https://fetch.spec.whatwg.org/#main-fetch
function filtered(req, res) {
  const url = withoutHash(res.url || req.url);
  const redirected = url !== withoutHash(req.url);
  if (res._fetched && res._fetched.headers) res.headers = headerLines(res._fetched.headers);
  hidden(res, '_redirected', redirected);
  if (redirected && req.redirect === 'error') throw new TypeError('Failed to fetch: redirect mode is error');

  if (redirected && req.redirect === 'manual') opaque(res, 'opaqueredirect', req.url);
  else if (originOf(url) === location.origin || local(req.url)) hidden(res, '_type', 'basic');
  else if (req.mode === 'same-origin') throw new TypeError('Failed to fetch: mode is same-origin');
  else if (req.mode === 'no-cors') opaque(res, 'opaque', '');
  else {
    corsFiltered(res, req.credentials);
    hidden(res, '_type', 'cors');
  }

  res.headers._guard = 'immutable';

  return res;
}

const fetchOriginal = G.fetch;
hidden(G, 'fetch', function fetch(input, init) {
  let req;
  try {
    req = new Request(input, init);
  } catch (e) {
    return Promise.reject(e);
  }

  if (req.mode === 'same-origin' && !local(req.url) && originOf(req.url) !== location.origin) return Promise.reject(new TypeError('Failed to fetch: mode is same-origin'));

  const p = fetchOriginal(req);

  return req.signal.aborted ? p : p.then(res => filtered(req, res));
});

// https://xhr.spec.whatwg.org/#the-getresponseheader()-method
function xhrHeaders(x) {
  if (x.readyState < 2 || !x._fetched) return null;

  const h = x._fetched.headers ? headerLines(x._fetched.headers) : new Headers(x._type ? [['content-type', x._type]] : []);
  h._guard = 'response';
  if (!local(x.responseURL) && originOf(x.responseURL) !== location.origin) corsFiltered({ headers: h }, x.withCredentials ? 'include' : 'same-origin');

  return h;
}
hidden(XMLHttpRequest.prototype, 'getResponseHeader', function getResponseHeader(name) {
  const h = xhrHeaders(this);

  return h === null ? null : h.get(String(name));
});
hidden(XMLHttpRequest.prototype, 'getAllResponseHeaders', function getAllResponseHeaders() {
  const h = xhrHeaders(this);
  if (h === null) return '';

  let out = '';
  for (const [k, v] of h) out += k + ': ' + v + '\r\n';

  return out;
});
})();
