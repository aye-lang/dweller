// spec: https://html.spec.whatwg.org/multipage/web-messaging.html#message-ports
(function (G) {
  G.__makeWorkerPortLinkPage = function (h, wire, live) {
    const WITH_PORTS = '\u0004', ON_PORT = '\u0005';
    const linked = new Map();
    let nextKey = 1;

    function link(id, key, port) {
      const send = (from, data) => {
        if (live(id)) h.post(id, ON_PORT + key + '\u0002' + wire.send({ stage: b => h.stage(id, b) }, data, []));
      };

      port._other = null;
      port._remote = { send };
      linked.set(id + ':' + key, port);

      return port;
    }

    function post(id, value, transfer) {
      const list = Array.from(wire.transferOf(transfer));
      const moved = list.filter(v => v instanceof G.MessagePort);

      for (const p of moved) if (p._remote || p._closed || !p._other) throw new DOMException('A MessagePort could not be transferred.', 'DataCloneError');

      const keys = moved.map(() => 'p' + nextKey++);
      const json = wire.send({ stage: b => h.stage(id, b), port: p => moved.indexOf(p) }, value, list);

      h.post(id, keys.length ? WITH_PORTS + keys.join(',') + '\u0002' + json : json);
      moved.forEach((p, i) => {
        const kept = p._other;

        p._other = null;
        p._closed = true;
        link(id, keys[i], kept);
      });
    }

    function toPort(port, host, json, n) {
      let data;

      try {
        data = wire.receive(host, json, n);
      } catch (e) {
        return null;
      }

      if (port && !port._closed) port._deliver(data);

      return null;
    }

    function receive(id, json, n) {
      const host = { size: i => h.size(id, i), fill: (i, b) => h.fill(id, i, b) };
      const at = json.indexOf('\u0002');

      if (json[0] === ON_PORT) return toPort(linked.get(id + ':' + json.slice(1, at)), host, json.slice(at + 1), n);
      if (json[0] !== WITH_PORTS) return { data: wire.receive(host, json, n), ports: [] };

      const made = json.slice(1, at).split(',').map(key => link(id, key, new G.MessagePort()));

      return { data: wire.receive(host, json.slice(at + 1), n, made), ports: made };
    }

    return { post, receive };
  };
})(globalThis);
