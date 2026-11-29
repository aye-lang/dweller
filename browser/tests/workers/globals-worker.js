const ADDED = ['navigator', 'WorkerNavigator', 'crypto', 'atob', 'btoa', 'reportError', 'isSecureContext', 'DOMException', 'CustomEvent'];

function thrown(f) {
  try {
    f();
    return 'none';
  } catch (e) {
    return e.name + ' ' + (e instanceof DOMException);
  }
}

function increases() {
  const start = performance.now();

  for (let i = 0; i < 1e6; i++) {
    if (performance.now() > start) return true;
  }

  return false;
}

postMessage('typeof ' + ADDED.map(n => n + '=' + typeof self[n]).join(' '));
postMessage(['performance', increases(), typeof performance.timeOrigin].join(' '));
postMessage(['crypto', crypto.getRandomValues(new Uint8Array(4)).length === 4, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(crypto.randomUUID()), thrown(() => crypto.getRandomValues(new Float32Array(1)))].join(' '));
postMessage(['base64', btoa('a') === 'YQ==', atob('YQ==') === 'a', atob(btoa('\u00ff\u0000x')) === '\u00ff\u0000x', thrown(() => btoa('\u0100')), thrown(() => atob('a'))].join(' '));
postMessage(['structuredClone', structuredClone({ a: 1 }).a === 1].join(' '));

const ex = new DOMException('m', 'NotFoundError');
postMessage(['DOMException', ex.name, ex.message, ex instanceof Error].join(' '));

const custom = new CustomEvent('x', { detail: 5 });
postMessage(['CustomEvent', custom.detail, custom instanceof Event, String(new CustomEvent('y').detail)].join(' '));
postMessage(['isSecureContext', isSecureContext].join(' '));

addEventListener('error', e => {
  e.preventDefault();
  postMessage(['reportError', e instanceof ErrorEvent, e.message].join(' '));
});
reportError(new Error('reported'));
queueMicrotask(() => postMessage('done'));
