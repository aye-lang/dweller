// spec: https://w3c.github.io/performance-timeline/#the-performanceobserver-interface
globalThis.__performanceObserver = function (ak, hidden, buffered) {
const G = globalThis;
const SUPPORTED = Object.freeze(['mark', 'measure', 'navigation', 'resource']);
const listed = new WeakMap();
const states = new WeakMap();
const registered = [];
let queued = false;

const byStartTime = list => list.slice().sort((a, b) => a.startTime - b.startTime);
const observeError = m => new TypeError("Failed to execute 'observe' on 'PerformanceObserver': " + m);

class PerformanceObserverEntryList {
  constructor() {
    throw new TypeError('Illegal constructor');
  }
  getEntries() { return byStartTime(listed.get(this)); }
  getEntriesByType(type) { return this.getEntries().filter(e => e.entryType === String(type)); }
  getEntriesByName(name, type) { return this.getEntries().filter(e => e.name === String(name) && (type === undefined || e.entryType === String(type))); }
}

class PerformanceObserver {
  constructor(callback) {
    if (typeof callback !== 'function') throw new TypeError("Failed to construct 'PerformanceObserver': The callback provided as parameter 1 is not a function.");
    states.set(this, { callback, mode: null, types: new Set(), buffer: [], dropped: null });
  }
  observe(options) {
    const o = options === undefined || options === null ? {} : options;
    const s = states.get(this);
    if (o.entryTypes === undefined && o.type === undefined) throw observeError('An observe() call must include either entryTypes or type arguments.');
    if (o.entryTypes !== undefined && (o.type !== undefined || o.buffered !== undefined)) throw observeError('An observe() call must not include both entryTypes and type arguments.');
    const mode = o.entryTypes !== undefined ? 'multiple' : 'single';
    if (s.mode !== null && s.mode !== mode) throw new DOMException("Failed to execute 'observe' on 'PerformanceObserver': This observer has already been registered with " + (s.mode === 'multiple' ? 'entryTypes' : 'type') + '.', 'InvalidModificationError');
    s.mode = mode;
    if (mode === 'multiple') {
      const types = Array.from(o.entryTypes, String).filter(t => SUPPORTED.includes(t));
      if (types.length === 0) return;
      s.types = new Set(types);
    } else {
      const type = String(o.type);
      if (!SUPPORTED.includes(type)) return;
      s.types.add(type);
      if (o.buffered) {
        s.buffer.push(...buffered(type));
        s.dropped = 0;
        schedule();
      }
    }
    if (!registered.includes(this)) registered.push(this);
  }
  disconnect() {
    const at = registered.indexOf(this);
    if (at >= 0) registered.splice(at, 1);
    const s = states.get(this);
    s.buffer = [];
    s.types = new Set();
  }
  takeRecords() {
    const s = states.get(this);
    const taken = s.buffer;
    s.buffer = [];

    return taken;
  }
  static get supportedEntryTypes() { return SUPPORTED; }
}

function schedule() {
  if (queued) return;
  queued = true;
  ak.imageTask(deliver, 0, true);
}

function deliver() {
  queued = false;
  for (const po of registered.slice()) {
    const s = states.get(po);
    if (s.buffer.length === 0) continue;
    const list = Object.create(PerformanceObserverEntryList.prototype);
    listed.set(list, s.buffer);
    s.buffer = [];
    const options = s.dropped === null ? {} : { droppedEntriesCount: s.dropped };
    s.dropped = null;
    try {
      s.callback.call(po, list, po, options);
    } catch (e) {
      ak.report(e);
    }
  }
}

function queueEntry(entry) {
  for (const po of registered) {
    const s = states.get(po);
    if (!s.types.has(entry.entryType)) continue;
    s.buffer.push(entry);
    schedule();
  }
}

for (const C of [PerformanceObserverEntryList, PerformanceObserver]) {
  Object.defineProperty(C.prototype, Symbol.toStringTag, { value: C.name, configurable: true });
  hidden(G, C.name, C);
}

return queueEntry;
};
