// spec: https://html.spec.whatwg.org/multipage/web-messaging.html#message-ports
(function () {
const G = globalThis;
const ak = G.__canvasHost;
const ports = new Map();
const isPort = v => v instanceof G.MessagePort;

const bind = (port, w, key) => {
  port._other = null;
  port._remote = { send: (from, data) => ak.postMessage(w, G.__wire.encode(data, []).json, '*', '', key) };
  ports.set(key, port);

  return port;
};

ak.hasPorts = transfer => Array.from(G.__wire.transferOf(transfer)).some(isPort);

ak.localPost = function (w, message, origin, transfer) {
  const list = Array.from(G.__wire.transferOf(transfer));
  const moved = list.filter(isPort);

  for (const p of moved) if (p._remote || p._closed || !p._other) throw new G.DOMException('A MessagePort could not be transferred.', 'DataCloneError');

  const keys = moved.map(() => ak.newPortKey());
  const json = G.__wire.encode(message, list, p => moved.indexOf(p)).json;

  ak.postMessage(w, json, origin, keys.join(','), 0);
  moved.forEach((p, i) => {
    const kept = p._other;

    p._closed = true;
    bind(kept, w, keys[i]);
  });
};

ak.localMessage = function (json, origin, source, keys, key) {
  if (key) {
    const port = ports.get(key);

    if (port && !port._closed) port._deliver(G.__wire.decode(json, [], []));

    return;
  }

  const made = keys.split(',').map(k => bind(new G.MessagePort(), source, Number(k)));

  ak.messageEvent(G.__wire.decode(json, [], made), origin, source, made);
};
})();
