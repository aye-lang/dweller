// spec: https://html.spec.whatwg.org/multipage/web-messaging.html#posting-messages
(function () {
const G = globalThis;
const ak = G.__canvasHost;
const ports = new Map();
const isPort = v => v instanceof G.MessagePort;
const staging = { stage: b => ak.stageRemote(b) };

const bind = (port, w, key) => {
  port._other = null;
  port._remote = { send: (from, data) => ak.postMessage(w, G.__wire.send(staging, data, []), '*', '', key) };
  ports.set(key, port);

  return port;
};

ak.localPost = function (w, message, origin, transfer) {
  const wire = G.__wire;
  const list = Array.from(wire.transferOf(transfer));
  const moved = list.filter(isPort);

  for (const p of moved) if (p._remote || p._closed || !p._other) throw new G.DOMException('A MessagePort could not be transferred.', 'DataCloneError');

  const keys = moved.map(() => ak.newPortKey());
  const sent = wire.encode(message, list, p => moved.indexOf(p));

  sent.buffers.forEach(staging.stage);
  if (ak.postMessage(w, sent.json, origin, keys.join(','), 0)) ak.standInMessage(w, wire.decode(sent.json, sent.buffers.map(b => b.slice(0)), []));
  wire.detach(sent.moved);
  moved.forEach((p, i) => {
    const kept = p._other;

    p._closed = true;
    bind(kept, w, keys[i]);
  });
};

ak.setMessageHandler(function localMessage(json, origin, source, id, keys, key) {
  if (key) {
    const port = ports.get(key);
    const got = ak.received(json, id, []);

    if (port && got && !port._closed) port._deliver(got[0]);

    return;
  }

  const made = keys ? keys.split(',').map(k => bind(new G.MessagePort(), source, Number(k))) : [];

  ak.receive(json, id, made, origin, source);
});
})();
