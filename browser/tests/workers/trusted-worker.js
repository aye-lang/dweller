const thrown = new Error('boom');
let saved = null;

function props(e, target) {
  return [
    e instanceof MessageEvent, e instanceof Event, e.isTrusted, e.type, e.data,
    e.origin === '', e.source === null, e.lastEventId === '',
    Array.isArray(e.ports) && Object.isFrozen(e.ports) && e.ports.length,
    e.target === target, e.currentTarget === target, e.bubbles, e.cancelable,
    typeof e.timeStamp, typeof e.preventDefault, typeof e.stopPropagation, typeof e.stopImmediatePropagation,
  ].join(' ');
}

function unforgeable(e) {
  const d = Object.getOwnPropertyDescriptor(e, 'isTrusted');
  let redefined = 'no';

  e.isTrusted = !e.isTrusted;
  delete e.isTrusted;
  try {
    Object.defineProperty(e, 'isTrusted', { value: !e.isTrusted });
    redefined = 'yes';
  } catch (err) {
    redefined = err.name;
  }

  return [e.isTrusted, typeof d.get, d.set === undefined, d.configurable, redefined].join(' ');
}

function forgeries(trusted) {
  class Fake extends MessageEvent {
    get isTrusted() { return true; }
  }

  postMessage('trusted kept ' + unforgeable(trusted));
  postMessage('constructed ' + unforgeable(new MessageEvent('message', { data: 1, isTrusted: true })));
  postMessage('options ' + [new Event('x', { isTrusted: true }).isTrusted, new ErrorEvent('error', { isTrusted: true }).isTrusted, new Fake('message').isTrusted].join(' '));
  self.dispatchEvent(new MessageEvent('message', { data: 'synthetic' }));
  saved = trusted;
}

onmessage = e => {
  if (e.data === 'port') return listen(e.ports[0]);

  postMessage('onmessage ' + props(e, self));
};
addEventListener('message', e => {
  if (e.data === 'stop') {
    e.stopImmediatePropagation();
    self.dispatchEvent(saved);
    postMessage('port?');
  }
});
addEventListener('message', e => {
  postMessage('second listener ' + e.data);
  if (e.data === 'from the page' && e.isTrusted) forgeries(e);
});

function listen(port) {
  port.onmessage = e => {
    postMessage('port ' + props(e, port));
    if (e.data !== 'on the port') return;

    postMessage('port kept ' + unforgeable(e));
    port.dispatchEvent(new MessageEvent('message', { data: 'synthetic on the port' }));
    errors();
  };
}

function errors() {
  onerror = (message, filename, lineno, colno, error) => {
    postMessage(['onerror', message, typeof filename, typeof lineno, typeof colno, error === thrown].join(' '));

    return true;
  };
  addEventListener('error', e => {
    postMessage(['error', e instanceof ErrorEvent, e instanceof Event, e.isTrusted, e.type, e.message, typeof e.filename, typeof e.lineno, typeof e.colno, e.error === thrown, e.target === self, e.cancelable, e.defaultPrevented].join(' '));
  });
  setTimeout(() => { throw thrown; }, 0);
  setTimeout(() => postMessage('done'), 10);
}
