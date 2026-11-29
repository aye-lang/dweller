// spec: https://html.spec.whatwg.org/multipage/web-messaging.html#message-ports
(function (G) {
  G.__makeWorkerPortLink = function (h, wire, ports) {
    const MESSAGE = 0, WITH_PORTS = '\u0004', ON_PORT = '\u0005';
    const linked = new Map();
    let nextKey = 1;

    function link(key, port) {
      linked.set(key, port);
      ports.entangle(port, (value, transfer) => h.post(MESSAGE, ON_PORT + key + '\u0002' + wire.send(h, value, wire.transferOf(transfer))));

      return port;
    }

    function post(value, transfer) {
      const list = Array.from(wire.transferOf(transfer));
      const moved = list.filter(v => v instanceof ports.MessagePort);
      const kept = moved.map(p => ports.partner(p));
      const keys = moved.map(() => 'w' + nextKey++);
      const json = wire.send({ stage: b => h.stage(b), port: p => moved.indexOf(p) }, value, list);

      h.post(MESSAGE, keys.length ? WITH_PORTS + keys.join(',') + '\u0002' + json : json);
      moved.forEach((p, i) => {
        ports.entangle(p, null);
        link(keys[i], kept[i]);
      });
    }

    function toPort(port, json, n) {
      if (!port) return null;

      try {
        port.dispatchEvent({ type: 'message', data: wire.receive(h, json, n), target: port, currentTarget: port, origin: '', lastEventId: '', ports: [], source: null });
      } catch (e) {
        port.dispatchEvent({ type: 'messageerror', data: null, target: port });
      }

      return null;
    }

    function receive(json, n) {
      const at = json.indexOf('\u0002');

      if (json[0] === ON_PORT) return toPort(linked.get(json.slice(1, at)), json.slice(at + 1), n);
      if (json[0] !== WITH_PORTS) return { data: wire.receive(h, json, n), ports: [] };

      const made = json.slice(1, at).split(',').map(key => link(key, new ports.MessagePort()));

      return { data: wire.receive(h, json.slice(at + 1), n, made), ports: made };
    }

    return { post, receive };
  };
})(globalThis);
