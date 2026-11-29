// spec: https://w3c.github.io/hr-time/#sec-performance
globalThis.__performanceTimeline = function (ak, hidden, getter, ETP) {
const G = globalThis;
const kinds = G.__performanceEntries(ak, hidden);
const { make, PerformanceMark, PerformanceMeasure, PerformanceNavigationTiming } = kinds;
delete G.__performanceEntries;

const timeOrigin = Date.now() - ak.now();
const nav = {
  name: '', entryType: 'navigation', startTime: 0, duration: 0, initiatorType: 'navigation', deliveryType: '', nextHopProtocol: '',
  workerStart: 0, redirectStart: 0, redirectEnd: 0, fetchStart: 0, domainLookupStart: 0, domainLookupEnd: 0, connectStart: 0,
  connectEnd: 0, secureConnectionStart: 0, requestStart: 0, responseStart: 0, responseEnd: 0, transferSize: 0, encodedBodySize: 0,
  decodedBodySize: 0, responseStatus: 0, serverTiming: [], unloadEventStart: 0, unloadEventEnd: 0, domInteractive: 0,
  domContentLoadedEventStart: 0, domContentLoadedEventEnd: 0, domComplete: 0, loadEventStart: 0, loadEventEnd: 0, type: 'navigate',
  redirectCount: 0,
};
getter(nav, 'name', function () { return ak.url(); });
const navigation = make(PerformanceNavigationTiming, nav);
let navigationQueued = false;

const happened = new Set(['navigationStart', 'fetchStart', 'domainLookupStart', 'domainLookupEnd', 'connectStart', 'connectEnd', 'requestStart', 'responseStart', 'responseEnd', 'domLoading']);
const timing = {};
for (const k of ['navigationStart', 'unloadEventStart', 'unloadEventEnd', 'redirectStart', 'redirectEnd', 'fetchStart', 'domainLookupStart', 'domainLookupEnd', 'connectStart', 'connectEnd', 'secureConnectionStart', 'requestStart', 'responseStart', 'responseEnd', 'domLoading', 'domInteractive', 'domContentLoadedEventStart', 'domContentLoadedEventEnd', 'domComplete', 'loadEventStart', 'loadEventEnd']) {
  Object.defineProperty(timing, k, { enumerable: true, get() {
    return happened.has(k) ? Math.round(timeOrigin + (nav[k] || 0)) : 0;
  } });
}
hidden(timing, 'toJSON', function () { return Object.assign({}, this); });

function pageEvent(type, end) {
  const t = ak.now();
  const keys = type === 'DOMContentLoaded' ? (end ? ['domContentLoadedEventEnd'] : ['domInteractive', 'domContentLoadedEventStart']) : (end ? ['loadEventEnd', 'duration'] : ['domComplete', 'loadEventStart']);
  for (const k of keys) {
    nav[k] = t;
    happened.add(k);
  }
  if (type === 'load' && end && !navigationQueued) {
    navigationQueued = true;
    queueEntry(navigation);
  }
}

let entries = [];
function timeOf(x) {
  if (typeof x === 'number') return x;
  if (x === undefined) return ak.now();
  const name = String(x);
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i].entryType === 'mark' && entries[i].name === name) return entries[i].startTime;
  if (name in timing) {
    if (timing[name] === 0) throw new DOMException("Failed to execute 'measure' on 'Performance': '" + name + "' is empty: either the event hasn't happened yet, or it would provide cross-origin timing information.", 'InvalidAccessError');
    return timing[name] - timeOrigin;
  }
  throw new DOMException("Failed to execute 'measure' on 'Performance': The mark '" + name + "' does not exist.", 'SyntaxError');
}

function measureSpan(start, end) {
  let detail;
  let s = 0, f = ak.now();
  if (start && typeof start === 'object') {
    detail = start.detail;
    if (start.start !== undefined) s = timeOf(start.start);
    if (start.end !== undefined) f = timeOf(start.end);
    if (start.duration !== undefined) {
      if (start.start !== undefined) f = s + Number(start.duration);
      else s = f - Number(start.duration);
    }
  } else {
    if (start !== undefined) s = timeOf(start);
    if (end !== undefined) f = timeOf(end);
  }

  return { s, f, detail: detail === undefined ? null : detail };
}

function record(e) {
  entries.push(e);
  queueEntry(e);

  return e;
}

const byStartTime = list => list.sort((a, b) => a.startTime - b.startTime);

class Performance {
  get timeOrigin() { return timeOrigin; }
  get timing() { return timing; }
  get navigation() { return { type: 0, redirectCount: 0, TYPE_NAVIGATE: 0, TYPE_RELOAD: 1, TYPE_BACK_FORWARD: 2, TYPE_RESERVED: 255 }; }
  now() { return ak.now(); }
  mark(name, opts) {
    if (arguments.length === 0) throw new TypeError("Failed to execute 'mark' on 'Performance': 1 argument required, but only 0 present.");
    return record(new PerformanceMark(name, opts));
  }
  measure(name, start, end) {
    const span = measureSpan(start, end);
    return record(make(PerformanceMeasure, { name: String(name), entryType: 'measure', startTime: span.s, duration: span.f - span.s, detail: span.detail }));
  }
  clearMarks(name) { entries = entries.filter(e => e.entryType !== 'mark' || (name !== undefined && e.name !== String(name))); }
  clearMeasures(name) { entries = entries.filter(e => e.entryType !== 'measure' || (name !== undefined && e.name !== String(name))); }
  clearResourceTimings() { resources.clear(); }
  setResourceTimingBufferSize(n) { resources.setSize(n); }
  getEntries() { return byStartTime([navigation].concat(entries, resources.entries())); }
  getEntriesByType(type) { return this.getEntries().filter(e => e.entryType === String(type)); }
  getEntriesByName(name, type) { return this.getEntries().filter(e => e.name === String(name) && (type === undefined || e.entryType === String(type))); }
  toJSON() { return { timeOrigin, timing: timing.toJSON(), navigation: this.navigation }; }
}
Object.setPrototypeOf(Performance.prototype, ETP);
const performance = new Performance();
hidden(G, 'Performance', Performance);
hidden(G, 'performance', performance);

function buffered(type) {
  if (type === 'navigation') return navigationQueued ? [navigation] : [];
  if (type === 'resource') return resources.entries();

  return entries.filter(e => e.entryType === type);
}

const queueEntry = G.__performanceObserver(ak, hidden, buffered);
const resources = G.__resourceTiming(ak, make, kinds.PerformanceResourceTiming, queueEntry, performance);
delete G.__performanceObserver;
delete G.__resourceTiming;

return { pageEvent, noteFetch: resources.note };
};
