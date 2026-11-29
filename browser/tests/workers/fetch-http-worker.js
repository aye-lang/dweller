const other = 'http://localhost:' + location.port;

function line(...a) {
  postMessage(a.join(' '));
}

const failed = e => e.name + ' ' + (e instanceof TypeError);

function names(headers) {
  const out = [];
  headers.forEach((v, k) => {
    if (k !== 'date' && k !== 'server') out.push(k);
  });

  return out.join(',');
}

async function run() {
  const sent = await fetch('/fetch-echo', { method: 'POST', body: JSON.stringify({ n: 1 }), headers: { 'Content-Type': 'application/json', 'X-Custom': 'yes' } });
  const echo = await sent.json();
  line('post', sent.status, sent.ok, sent.type, echo.method, echo.body, echo.headers['x-custom'], echo.headers['content-type']);

  const bad = await fetch('/fetch-status/400');
  line('400', bad.status, bad.ok, JSON.stringify(bad.statusText), bad.headers.get('X-STATUS'), names(bad.headers), await bad.text());

  const empty = await fetch('/fetch-status/204');
  line('204', empty.status, empty.ok, JSON.stringify(await empty.text()));

  const buffer = await (await fetch('/fetch-status/200')).arrayBuffer();
  line('arrayBuffer', buffer instanceof ArrayBuffer, new TextDecoder().decode(buffer));

  const used = await fetch('/fetch-status/201');
  line('bodyUsed', used.bodyUsed, await used.text(), used.bodyUsed, await used.text().then(() => 'read', failed));

  const moved = await fetch('/fetch-redirect/302');
  line('redirect', moved.status, moved.redirected, moved.url === location.origin + '/fetch-echo?redirected');

  const put = await (await fetch(new Request('/fetch-echo', { method: 'PUT', body: new Uint8Array([104, 105]) }))).json();
  line('put', put.method, put.body, put.headers['content-length']);

  line('cors', await fetch(other + '/fetch-echo').then(r => r.type + ' ' + r.status, failed));
  line('no cors headers', await fetch(other + '/workers/data.json').then(r => 'resolved ' + r.type, failed));
  line('closed port', await fetch('http://127.0.0.1:1/').then(() => 'resolved', failed));
  line('done');
}

run().catch(e => line('error', e.name, e.message));
