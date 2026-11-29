// spec: https://fetch.spec.whatwg.org/#fetch-method
(function (G, h) {
  const PREFIX = '\u0001ft';
  const pageFetch = G.fetch;

  function bytesOf(s) {
    const u = new Uint8Array(s.length);
    h.latin1Into(u, s);

    return u;
  }

  function relayed(res, buffer) {
    return {
      status: res.status,
      statusText: res.statusText,
      url: res.url,
      type: res.type,
      redirected: res.redirected,
      headers: [...res.headers],
      body: res.body === null ? null : h.latin1Of(new Uint8Array(buffer)),
    };
  }

  Object.defineProperty(G, '__workerFetch', { value: function (json, send) {
    const [id, url, init] = JSON.parse(json);
    if (init.body === null) delete init.body;
    else init.body = bytesOf(init.body);

    pageFetch(url, init)
      .then(res => res.arrayBuffer().then(buffer => relayed(res, buffer)))
      .then(r => send(PREFIX + JSON.stringify([id, r])), e => send(PREFIX + JSON.stringify([id, { error: String(e && e.message) }])));
  } });
})(globalThis, globalThis.__workerHost);
