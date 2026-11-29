(function (G, h, wire) {
  const MESSAGE = 0, ERROR = 1, CONSOLE = 2;
  const def = (name, value) => Object.defineProperty(G, name, { value, writable: true, configurable: true });
  const listeners = new Map();
  const timers = new Map();
  let nextTimer = 1;
  const relayedSource = G.__wEventSource;
  const relayedSocket = G.__wWebSocket;
  const relayed = line => relayedSource(line) || relayedSocket(line);
  delete G.__wEventSource;
  delete G.__wWebSocket;
  function describe(e) {
    return e instanceof Error ? e.name + ': ' + e.message : String(e);
  }
  let reporting = false;
  function report(e) {
    const message = 'Uncaught ' + describe(e);
    if (reporting) return h.post(ERROR, message);
    reporting = true;
    const go = fire(new ErrorEvent('error', { message, error: e, cancelable: true }));
    reporting = false;
    if (go) h.post(ERROR, message);
  }
  function handlers(ev) {
    const on = G['on' + ev.type];
    const listed = listeners.get(ev.type) || [];
    if (typeof on !== 'function') return listed.slice();
    if (ev.type !== 'error' || !(ev instanceof ErrorEvent)) return [on, ...listed];
    return [e => { if (on.call(G, e.message, e.filename, e.lineno, e.colno, e.error) === true) e.preventDefault(); }, ...listed];
  }
  const fire = ev => events.dispatch(G, ev, handlers(ev), true);
  const events = G.__makeWorkerEvents(h, report);
  const { MessageEvent, ErrorEvent } = events;
  delete G.__makeWorkerEvents;
  function bytes(s) {
    const u = new Uint8Array(s.length);
    h.latin1Into(u, s);
    return u;
  }
  function loadScript(url) {
    try {
      return h.load(url);
    } catch (e) {
      const msg = "Failed to execute 'importScripts' on 'WorkerGlobalScope': The script at '" + url + "' failed to load.";
      throw typeof G.DOMException === 'function' ? new G.DOMException(msg, 'NetworkError') : Object.assign(new Error(msg), { name: 'NetworkError' });
    }
  }
  class WorkerLocation {
    constructor(href) { this.href = href; }
    get hash() { return this.href.includes('#') ? this.href.slice(this.href.indexOf('#')) : ''; }
    get origin() { return new URL(this.href).origin; }
    get protocol() { return new URL(this.href).protocol; }
    get host() { return new URL(this.href).host; }
    get hostname() { return new URL(this.href).hostname; }
    get port() { return new URL(this.href).port; }
    get pathname() { return new URL(this.href).pathname; }
    get search() { return new URL(this.href).search; }
    toString() { return this.href; }
  }
  if (typeof G.URL !== 'function') def('URL', G.__makeWorkerUrl(h));
  delete G.__makeWorkerUrl;
  function WorkerGlobalScope() { throw new TypeError('Illegal constructor'); }
  function DedicatedWorkerGlobalScope() { throw new TypeError('Illegal constructor'); }
  function SharedWorkerGlobalScope() { throw new TypeError('Illegal constructor'); }
  WorkerGlobalScope.prototype = Object.create(Object.getPrototypeOf(G), { constructor: { value: WorkerGlobalScope, writable: true, configurable: true } });
  for (const [C, name] of [[DedicatedWorkerGlobalScope, 'DedicatedWorkerGlobalScope'], [SharedWorkerGlobalScope, 'SharedWorkerGlobalScope']]) {
    C.prototype = Object.create(WorkerGlobalScope.prototype, { constructor: { value: C, writable: true, configurable: true }, [Symbol.toStringTag]: { value: name, configurable: true } });
  }
  Object.setPrototypeOf(G, h.shared ? SharedWorkerGlobalScope.prototype : DedicatedWorkerGlobalScope.prototype);
  def('WorkerGlobalScope', WorkerGlobalScope);
  def(h.shared ? 'SharedWorkerGlobalScope' : 'DedicatedWorkerGlobalScope', h.shared ? SharedWorkerGlobalScope : DedicatedWorkerGlobalScope);
  def('self', G);
  def('Event', events.Event);
  def('MessageEvent', MessageEvent);
  def('ErrorEvent', ErrorEvent);
  def('CustomEvent', events.CustomEvent);
  function WorkerNavigator() { throw new TypeError('Illegal constructor'); }
  Object.defineProperties(WorkerNavigator.prototype, G.__navigatorMembers);
  Object.defineProperty(WorkerNavigator.prototype, Symbol.toStringTag, { value: 'WorkerNavigator', configurable: true });
  delete G.__navigatorMembers;
  def('WorkerNavigator', WorkerNavigator);
  def('navigator', Object.create(WorkerNavigator.prototype));
  def('crypto', G.__makeCryptoRandom(h.randomFill));
  delete G.__makeCryptoRandom;
  def('reportError', function reportError(e) { report(e); });
  def('isSecureContext', true);
  def('location', new WorkerLocation(h.href));
  def('origin', new URL(h.href).origin);
  def('onmessage', null);
  def('onmessageerror', null);
  def('onerror', null);
  if (h.shared) {
    def('name', h.name);
    def('onconnect', null);
  } else {
    def('postMessage', function postMessage(value, transfer) {
      if (arguments.length === 0) throw new TypeError("Failed to execute 'postMessage' on 'DedicatedWorkerGlobalScope': 1 argument required, but only 0 present.");
      links.post(value, transfer);
    });
  }
  const ports = new Map();
  const workerPorts = G.__makeWorkerPorts(events, wire.transferOf);
  const { MessagePort, MessageChannel } = workerPorts;
  const links = G.__makeWorkerPortLink(h, wire, workerPorts);
  delete G.__makeWorkerPorts;
  delete G.__makeWorkerPortLink;
  def('MessagePort', MessagePort);
  def('MessageChannel', MessageChannel);
  class ConnectPort extends MessagePort {
    #id;
    constructor(id) { super(); this.#id = id; }
    postMessage(value, transfer) { h.post(MESSAGE, this.#id + '\u0002' + wire.send(h, value, wire.transferOf(transfer))); }
    close() { super.close(); ports.delete(this.#id); }
  }
  function sharedDeliver(json, n) {
    if (json.startsWith('\u0003')) {
      const port = new ConnectPort(json.slice(1));
      ports.set(json.slice(1), port);
      fire(new MessageEvent('connect', { data: '', ports: [port], source: port }));
      return;
    }
    const at = json.indexOf('\u0002');
    const port = ports.get(json.slice(0, at));
    if (!port) return;
    let data;
    try {
      data = wire.receive(h, json.slice(at + 1), n);
    } catch (e) {
      workerPorts.deliver(port, 'messageerror', null);
      return;
    }
    workerPorts.deliver(port, 'message', data);
  }
  def('addEventListener', function (type, f) {
    if (!listeners.has(type)) listeners.set(type, []);
    if (f && !listeners.get(type).includes(f)) listeners.get(type).push(f);
  });
  def('removeEventListener', function (type, f) {
    const l = listeners.get(type) || [];
    if (l.includes(f)) l.splice(l.indexOf(f), 1);
  });
  def('dispatchEvent', function dispatchEvent(ev) { return events.dispatch(G, ev, handlers(ev), false); });
  def('close', function close() { h.close(); });
  def('importScripts', function importScripts(...urls) {
    for (const u of urls) (0, eval)(new TextDecoder().decode(bytes(loadScript(String(u)))));
  });
  def('setTimeout', function setTimeout(f, ms, ...args) {
    const id = nextTimer++;
    timers.set(id, { f, args, due: h.now() + Math.max(0, Number(ms) || 0), every: -1 });
    return id;
  });
  def('setInterval', function setInterval(f, ms, ...args) {
    const id = G.setTimeout(f, ms, ...args);
    timers.get(id).every = Math.max(1, Number(ms) || 0);
    return id;
  });
  def('clearTimeout', function clearTimeout(id) { timers.delete(id); });
  def('clearInterval', function clearInterval(id) { timers.delete(id); });
  def('performance', { now: () => h.now(), timeOrigin: Date.now() - h.now() });
  function loaded(url) {
    try {
      return h.connect(url);
    } catch (e) {
      return null;
    }
  }
  def('fetch', function fetch(input) {
    return new Promise((resolve, reject) => {
      const url = new URL(String(input && input.url !== undefined ? input.url : input), h.href).href;
      const raw = loaded(url);
      if (raw === null) {
        reject(new TypeError('Failed to fetch'));
        return;
      }
      const text = () => Promise.resolve(new TextDecoder().decode(bytes(raw)));
      resolve({
        ok: true, status: 200, statusText: 'OK', url, type: 'basic', redirected: false,
        headers: { get: () => null, has: () => false },
        text, json: () => text().then(JSON.parse),
        arrayBuffer: () => Promise.resolve(bytes(raw).buffer),
      });
    });
  });
  def('XMLHttpRequest', G.__makeWorkerXhr(h, loaded, bytes));
  delete G.__makeWorkerXhr;
  for (const level of ['log', 'info', 'debug', 'warn', 'error']) {
    console[level] = function (...a) { h.post(CONSOLE, JSON.stringify([level, a.map(String).join(' ')])); };
  }
  def('__wDeliver', function (json, n) {
    if (relayed(json)) return;
    if (h.shared) return sharedDeliver(json, n);
    let got;
    try {
      got = links.receive(json, n);
    } catch (e) {
      fire(new MessageEvent('messageerror'));
      return;
    }
    if (got) fire(new MessageEvent('message', { data: got.data, ports: got.ports }));
  });
  def('__wTick', function () {
    let now = h.now();
    let due;
    while ((due = [...timers].filter(([, t]) => t.due <= now).sort((a, b) => a[1].due - b[1].due || a[0] - b[0])[0])) {
      const [id, t] = due;
      if (t.every >= 0) t.due = now + t.every;
      else timers.delete(id);
      try {
        typeof t.f === 'function' ? t.f(...t.args) : (0, eval)(String(t.f));
      } catch (e) {
        report(e);
      }
      now = h.now();
    }
    let next = -1;
    for (const t of timers.values()) if (next < 0 || t.due - now < next) next = Math.max(0, t.due - now);
    return next;
  });
  if (h.worklet) {
    // https://html.spec.whatwg.org/multipage/worklets.html#workletglobalscope
    for (const k of ['postMessage', 'importScripts', 'fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'location', 'setTimeout', 'setInterval', 'clearTimeout', 'clearInterval', 'close', 'onmessage', 'onmessageerror', 'onerror', 'self', 'WorkerGlobalScope', 'DedicatedWorkerGlobalScope', 'navigator', 'WorkerNavigator']) delete G[k];
    function WorkletGlobalScope() { throw new TypeError('Illegal constructor'); }
    WorkletGlobalScope.prototype = Object.create(Object.getPrototypeOf(WorkerGlobalScope.prototype), { constructor: { value: WorkletGlobalScope, writable: true, configurable: true } });
    const paint = h.worklet === 1;
    const name = paint ? 'PaintWorkletGlobalScope' : 'AudioWorkletGlobalScope';
    function Scope() { throw new TypeError('Illegal constructor'); }
    Scope.prototype = Object.create(WorkletGlobalScope.prototype, { constructor: { value: Scope, writable: true, configurable: true }, [Symbol.toStringTag]: { value: name, configurable: true } });
    Object.setPrototypeOf(G, Scope.prototype);
    def('WorkletGlobalScope', WorkletGlobalScope);
    def(name, Scope);
    const registered = new Map();
    function register(kind, what, ctor) {
      what = String(what);
      if (what === '') throw new TypeError("Failed to execute '" + kind + "': The empty string is not a valid name.");
      if (registered.has(what)) throw new DOMException("Failed to execute '" + kind + "': A class with name:'" + what + "' is already registered.", 'NotSupportedError');
      if (typeof ctor !== 'function') throw new TypeError("Failed to execute '" + kind + "': The provided callback is not a function.");
      registered.set(what, ctor);
    }
    if (paint) {
      def('registerPaint', function registerPaint(what, ctor) { register('registerPaint', what, ctor); });
      def('devicePixelRatio', 1);
    } else {
      def('registerProcessor', function registerProcessor(what, ctor) { register('registerProcessor', what, ctor); });
      def('sampleRate', 48000);
      def('currentFrame', 0);
      def('currentTime', 0);
    }
  }
  delete G.__worker;
})(globalThis, globalThis.__worker, globalThis.__wire);
