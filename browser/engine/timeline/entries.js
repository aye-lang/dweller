// spec: https://w3c.github.io/performance-timeline/#the-performanceentry-interface
globalThis.__performanceEntries = function (ak, hidden) {
const G = globalThis;
const token = Symbol('performance entry');
const fieldsOf = new WeakMap();
const names = new Map();

class PerformanceEntry {
  constructor(t) {
    if (t !== token) throw new TypeError('Illegal constructor');
  }
  toJSON() {
    const chain = [];
    for (let p = Object.getPrototypeOf(this); names.has(p); p = Object.getPrototypeOf(p)) chain.unshift(p);
    const out = {};
    for (const p of chain) for (const k of names.get(p)) out[k] = this[k];

    return out;
  }
}

class PerformanceMark extends PerformanceEntry {
  constructor(name, options) {
    super(token);
    if (arguments.length === 0) throw new TypeError("Failed to construct 'PerformanceMark': 1 argument required, but only 0 present.");
    const startTime = options && options.startTime !== undefined ? Number(options.startTime) : ak.now();
    if (startTime < 0) throw new TypeError("Failed to construct 'PerformanceMark': 'startTime' cannot be negative.");
    const detail = options && options.detail !== undefined ? options.detail : null;
    fieldsOf.set(this, { name: String(name), entryType: 'mark', startTime, duration: 0, detail });
  }
}

class PerformanceMeasure extends PerformanceEntry {}
class PerformanceResourceTiming extends PerformanceEntry {}
class PerformanceNavigationTiming extends PerformanceResourceTiming {}

function attributes(C, list) {
  names.set(C.prototype, list);
  for (const k of list) {
    Object.defineProperty(C.prototype, k, {
      get() {
        const fields = fieldsOf.get(this);
        if (fields === undefined) throw new TypeError('Illegal invocation');

        return fields[k];
      },
      enumerable: true,
      configurable: true,
    });
  }
  Object.defineProperty(C.prototype, Symbol.toStringTag, { value: C.name, configurable: true });
  hidden(G, C.name, C);
}

attributes(PerformanceEntry, ['name', 'entryType', 'startTime', 'duration']);
attributes(PerformanceMark, ['detail']);
attributes(PerformanceMeasure, ['detail']);
attributes(PerformanceResourceTiming, ['initiatorType', 'deliveryType', 'nextHopProtocol', 'workerStart', 'redirectStart', 'redirectEnd', 'fetchStart',
  'domainLookupStart', 'domainLookupEnd', 'connectStart', 'connectEnd', 'secureConnectionStart', 'requestStart', 'responseStart',
  'responseEnd', 'transferSize', 'encodedBodySize', 'decodedBodySize', 'responseStatus', 'serverTiming']);
attributes(PerformanceNavigationTiming, ['unloadEventStart', 'unloadEventEnd', 'domInteractive', 'domContentLoadedEventStart',
  'domContentLoadedEventEnd', 'domComplete', 'loadEventStart', 'loadEventEnd', 'type', 'redirectCount']);

function make(C, fields) {
  const e = Object.create(C.prototype);
  fieldsOf.set(e, fields);

  return e;
}

return { make, PerformanceMark, PerformanceMeasure, PerformanceResourceTiming, PerformanceNavigationTiming };
};
