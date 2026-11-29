// spec: https://dom.spec.whatwg.org/#interface-event
(function (G) {
  G.__makeWorkerEvents = function (h, report) {
    const define = Object.defineProperty;
    let isTrusted, dispatch;

    class Event {
      #trusted = false;
      #stopNow = false;

      static {
        isTrusted = function () { return this.#trusted; };
        dispatch = (target, ev, handlers, trusted) => {
          if (!(ev instanceof Event)) throw new TypeError("Failed to execute 'dispatchEvent' on 'EventTarget': parameter 1 is not of type 'Event'.");

          ev.#trusted = trusted;
          ev.target = ev.currentTarget = target;
          ev.eventPhase = 2;

          for (const f of handlers) {
            if (ev.#stopNow) break;

            try {
              if (typeof f === 'function') f.call(target, ev);
              else if (f) f.handleEvent(ev);
            } catch (e) {
              report(e);
            }
          }

          ev.#stopNow = false;
          ev.currentTarget = null;
          ev.eventPhase = 0;

          return !ev.defaultPrevented;
        };
      }

      constructor(type, init) {
        if (arguments.length === 0) throw new TypeError("Failed to construct 'Event': 1 argument required, but only 0 present.");

        init = init || {};
        this.type = String(type);
        this.bubbles = !!init.bubbles;
        this.cancelable = !!init.cancelable;
        this.composed = !!init.composed;
        this.defaultPrevented = false;
        this.target = null;
        this.currentTarget = null;
        this.eventPhase = 0;
        define(this, 'isTrusted', { get: isTrusted, enumerable: true });
        this.timeStamp = h.now();
      }
      preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
      stopPropagation() {}
      stopImmediatePropagation() { this.#stopNow = true; }
    }
    class MessageEvent extends Event {
      constructor(type, init) {
        super(...arguments);
        init = init || {};
        this.data = init.data === undefined ? null : init.data;
        this.origin = init.origin === undefined ? '' : String(init.origin);
        this.lastEventId = init.lastEventId === undefined ? '' : String(init.lastEventId);
        this.source = init.source || null;
        this.ports = Object.freeze(Array.from(init.ports || []));
      }
    }
    class ErrorEvent extends Event {
      constructor(type, init) {
        super(...arguments);
        init = init || {};
        this.message = init.message === undefined ? '' : String(init.message);
        this.filename = init.filename === undefined ? '' : String(init.filename);
        this.lineno = init.lineno >>> 0;
        this.colno = init.colno >>> 0;
        this.error = init.error;
      }
    }

    class CustomEvent extends Event {
      constructor(type, init) {
        super(...arguments);
        this.detail = init && init.detail !== undefined ? init.detail : null;
      }
    }

    return { Event, MessageEvent, ErrorEvent, CustomEvent, dispatch };
  };
})(globalThis);
