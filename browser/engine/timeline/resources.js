// spec: https://w3c.github.io/resource-timing/
globalThis.__resourceTiming = function (ak, make, PerformanceResourceTiming, queueEntry, performance) {
let buffer = [];
let secondary = [];
let limit = 250;
let fullPending = false;

const headerValues = (headers, name) => headers.split('\n').filter(l => l.slice(0, l.indexOf(':')).trim().toLowerCase() === name)
  .flatMap(l => l.slice(l.indexOf(':') + 1).split(',')).map(v => v.trim());
const sameOrigin = href => new URL(href).origin === ak.winOrigin(globalThis);

// spec: https://fetch.spec.whatwg.org/#concept-tao-check
function timingAllowed(r) {
  if (sameOrigin(r.name) && sameOrigin(r.url)) return true;
  const values = headerValues(r.headers, 'timing-allow-origin');

  return values.includes('*') || values.includes(ak.winOrigin(globalThis));
}

function encodedSize(r) {
  if (headerValues(r.headers, 'content-encoding').length === 0) return r.size;
  const length = Number(headerValues(r.headers, 'content-length')[0]);

  return length > 0 ? length : 0;
}

function transferSize(r, encoded) {
  if (r.status === 0 || r.delivery === 'cache') return 0;

  return r.delivery === 'revalidated' ? 300 : encoded + 300;
}

function entryOf(r) {
  const allowed = timingAllowed(r);
  const encoded = allowed ? encodedSize(r) : 0;

  return make(PerformanceResourceTiming, {
    name: r.name, entryType: 'resource', startTime: r.startTime, duration: r.responseEnd - r.startTime,
    initiatorType: r.initiatorType, nextHopProtocol: '', workerStart: 0, redirectStart: 0, redirectEnd: 0, fetchStart: r.startTime,
    domainLookupStart: 0, domainLookupEnd: 0, connectStart: 0, connectEnd: 0, secureConnectionStart: 0, requestStart: 0,
    responseStart: 0, responseEnd: r.responseEnd, transferSize: allowed ? transferSize(r, encoded) : 0, encodedBodySize: encoded,
    decodedBodySize: allowed ? r.size : 0, responseStatus: allowed || r.cors ? r.status : 0, serverTiming: [],
    deliveryType: allowed && r.delivery === 'cache' ? 'cache' : '',
  });
}

// spec: https://w3c.github.io/resource-timing/#dfn-fire-a-buffer-full-event
function fireBufferFull() {
  while (secondary.length > 0) {
    const before = secondary.length;
    if (buffer.length >= limit) performance.dispatchEvent(new Event('resourcetimingbufferfull'));
    while (secondary.length > 0 && buffer.length < limit) buffer.push(secondary.shift());
    if (secondary.length >= before) secondary = [];
  }
  fullPending = false;
}

function add(entry) {
  queueEntry(entry);
  if (!fullPending && buffer.length < limit) {
    buffer.push(entry);
    return;
  }
  if (!fullPending) {
    fullPending = true;
    ak.imageTask(fireBufferFull, 0, true);
  }
  secondary.push(entry);
}

function note(r) {
  if (!/^https?:/.test(r.name)) return;
  add(entryOf(r));
}

function drain() {
  for (const r of ak.takeResources()) note(r);
}

ak.watchResources(drain);

return {
  note,
  entries() {
    drain();

    return buffer.slice();
  },
  clear() { buffer = []; },
  setSize(n) { limit = Number(n) >>> 0; },
};
};
