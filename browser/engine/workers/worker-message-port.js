// spec: https://html.spec.whatwg.org/multipage/web-messaging.html#message-ports
(function (G) {
  G.__makeWorkerPorts = function (report, transferOf) {
    const others = new WeakMap();

    class MessagePort {
      #listeners = new Map();
      #queue = [];
      #started = false;
      #closed = false;
      #onmessage = null;

      get onmessage() { return this.#onmessage; }
      set onmessage(f) { this.#onmessage = typeof f === 'function' ? f : null; this.start(); }
      postMessage(value, transfer) {
        const to = others.get(this);

        if (typeof to === 'function') {
          if (!this.#closed) to(value, transfer);
          return;
        }

        const data = structuredClone(value, { transfer: transferOf(transfer) });

        if (!to || this.#closed) return;

        setTimeout(() => {
          if (!to.#closed) to.dispatchEvent({ type: 'message', data, target: to, currentTarget: to, origin: '', lastEventId: '', ports: [], source: null });
        }, 0);
      }
      start() {
        if (this.#started) return;

        this.#started = true;
        for (const ev of this.#queue.splice(0)) this.dispatchEvent(ev);
      }
      close() { this.#closed = true; }
      addEventListener(type, f) {
        if (!this.#listeners.has(type)) this.#listeners.set(type, []);
        if (f && !this.#listeners.get(type).includes(f)) this.#listeners.get(type).push(f);
      }
      removeEventListener(type, f) {
        const l = this.#listeners.get(type) || [];

        if (l.includes(f)) l.splice(l.indexOf(f), 1);
      }
      dispatchEvent(ev) {
        if (ev.type === 'message' && !this.#started) {
          this.#queue.push(ev);
          return true;
        }

        const on = ev.type === 'message' ? this.#onmessage : null;

        for (const f of [on, ...(this.#listeners.get(ev.type) || [])]) {
          try {
            if (typeof f === 'function') f.call(this, ev);
            else if (f) f.handleEvent(ev);
          } catch (e) {
            report(e);
          }
        }

        return true;
      }
    }
    class MessageChannel {
      constructor() {
        Object.defineProperty(this, 'port1', { value: new MessagePort(), enumerable: true, configurable: true });
        Object.defineProperty(this, 'port2', { value: new MessagePort(), enumerable: true, configurable: true });
        others.set(this.port1, this.port2);
        others.set(this.port2, this.port1);
      }
    }

    function partner(port) {
      const other = others.get(port);
      const msg = 'A MessagePort could not be transferred.';

      if (!(other instanceof MessagePort)) throw typeof G.DOMException === 'function' ? new G.DOMException(msg, 'DataCloneError') : new TypeError(msg);

      return other;
    }

    const entangle = (port, send) => others.set(port, send);

    return { MessagePort, MessageChannel, partner, entangle };
  };
})(globalThis);
