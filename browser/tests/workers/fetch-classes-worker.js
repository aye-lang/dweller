function line(...a) {
  postMessage(a.join(' '));
}

function thrown(f) {
  try {
    f();
    return 'none';
  } catch (e) {
    return e.name;
  }
}

line('typeof', typeof Headers, typeof Request, typeof Response, typeof fetch);

const h = new Headers({ A: '1' });
h.append('b', '2');
h.append('B', '3');
h.append('Set-Cookie', 'x=1');
h.append('set-cookie', 'y=2');

const each = [];
h.forEach((v, k) => each.push(k + '=' + v));
line('headers', h.get('a'), h.has('A'), each.join(','), [...h.keys()].join(','), [...h.values()].join('|'), h.getSetCookie().join(';'));

h.set('A', '9');
h.delete('B');
line('headers changed', [...h.entries()].map(p => p.join('=')).join(','));
line('headers from', new Headers([['x', '1'], ['X', '2']]).get('x'), new Headers(new Headers({ y: 'z' })).get('Y'), thrown(() => new Headers({ 'bad name': 'v' })));

const res = new Response('x', { status: 201, statusText: 'Made', headers: { 'X-A': 'b' } });
line('response', res.status, res.statusText, res.ok, res.type, res.redirected, res.url === '', res.headers.get('content-type'), res.headers.get('x-a'), res.bodyUsed);
line('response throws', thrown(() => new Response('x', { status: 204 })), thrown(() => new Response('', { status: 99 })));

const err = Response.error();
line('error', err.status, err.ok, err.type, thrown(() => err.headers.set('a', 'b')));

const req = new Request('/x', { method: 'put', headers: { 'X-Y': 'z', Cookie: 'no' }, body: 'hi' });
line('request', req.method, req.url, req.headers.get('x-y'), req.headers.has('cookie'), req.headers.get('content-type'), req.mode, req.credentials, req.cache, req.redirect, req.referrer);
line('request throws', thrown(() => new Request('/x', { body: 'a' })), thrown(() => new Request('/x', { mode: 'bad' })), thrown(() => new Request('http://u:p@a/')), thrown(() => new Request('/x', { method: 'TRACE' })));

const copy = req.clone();
line('request clone', copy.method, copy.headers.get('x-y'), copy !== req, copy instanceof Request);

async function bodies() {
  const r = new Response('{"a":1}');
  const c = r.clone();
  line('json', (await r.json()).a, r.bodyUsed, await r.text().catch(e => e.name), c.bodyUsed, await c.text());

  const buffer = await new Response(new Uint8Array([1, 2, 255])).arrayBuffer();
  line('arrayBuffer', buffer instanceof ArrayBuffer, Array.from(new Uint8Array(buffer)).join(','));

  const j = Response.json({ k: 'v' }, { status: 202 });
  line('Response.json', j.status, j.headers.get('content-type'), (await j.json()).k);
  line('request body', await req.text(), req.bodyUsed, thrown(() => req.clone()));
  line('closed port', await fetch('http://127.0.0.1:1/').then(() => 'resolved', e => e.name + ' ' + (e instanceof TypeError)));
  line('bad init', await fetch('/x', { body: 'a' }).then(() => 'resolved', e => e.name));
  line('done');
}

bodies();
