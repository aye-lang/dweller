function cloneSample() {
  const shared = { s: 1 };
  const buf = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]).buffer;
  const sparse = [1, , 3];
  const cycle = { name: 'cycle' };

  sparse.extra = 'x';
  cycle.self = cycle;

  return {
    undef: undefined, inArray: [undefined, NaN], nan: NaN, inf: Infinity, ninf: -Infinity, nzero: -0,
    big: 12345678901234567890n, date: new Date(86400000), re: /a+b/gi,
    map: new Map([[1, 'one'], [shared, shared]]), set: new Set([1, 'two', shared]),
    buf, u8: new Uint8Array(buf, 2, 4), dv: new DataView(buf, 1, 3), f64: new Float64Array([1.5, -0]),
    err: new TypeError('bad'), range: new RangeError('far'),
    num: new Number(3), str: new String('s'), bool: new Boolean(false), bigBox: Object(5n),
    sparse, cycle, a: shared, b: shared, deep: { list: [shared] }, bare: Object.create(null),
    inst: new (class Point { constructor() { this.x = 1; } })(),
    blob: new Blob(['hi'], { type: 'text/plain' }),
  };
}

function describe(v, seen = new Map()) {
  if (typeof v === 'number') return Object.is(v, -0) ? '-0' : String(v);
  if (typeof v === 'bigint') return v + 'n';
  if (typeof v === 'string') return JSON.stringify(v);
  if (v === null || typeof v !== 'object') return String(v);
  if (seen.has(v)) return '#' + seen.get(v);

  seen.set(v, seen.size);

  const proto = Object.getPrototypeOf(v);

  return '#' + seen.get(v) + ' ' + (proto ? proto.constructor.name : 'null') + ' {' + body(v, x => describe(x, seen)) + '}';
}

function body(v, d) {
  const tag = Object.prototype.toString.call(v);

  if (v instanceof Date) return v.toISOString();
  if (v instanceof RegExp) return String(v);
  if (v instanceof Error) return v.name + ': ' + v.message;
  if (v instanceof Map) return Array.from(v, ([k, x]) => d(k) + ' => ' + d(x)).join(', ');
  if (v instanceof Set) return Array.from(v, d).join(', ');
  if (v instanceof ArrayBuffer) return Array.from(new Uint8Array(v)).join(' ');
  if (v instanceof DataView) return d(v.buffer) + ' at ' + v.byteOffset + ' bytes ' + v.byteLength;
  if (ArrayBuffer.isView(v)) return d(v.buffer) + ' at ' + v.byteOffset + ': ' + Array.from(v, d).join(' ');
  if (v instanceof Blob) return (v.name === undefined ? '' : v.name + ' ' + v.lastModified + ' ') + v.type + ' ' + v.size;
  if (['[object Number]', '[object String]', '[object Boolean]', '[object BigInt]'].includes(tag)) return d(v.valueOf());

  return Object.keys(v).map(k => k + ': ' + d(v[k])).join(', ') + (Array.isArray(v) ? ' length ' + v.length : '');
}

function posts(w, log) {
  const buf = new Uint8Array([9, 8, 7]).buffer;

  w.postMessage(cloneSample(), '*');
  w.postMessage(undefined, '*');
  w.postMessage(NaN, '*');
  w.postMessage({ file: new File(['abc'], 'a.txt', { type: 'text/plain', lastModified: 7 }), image: new ImageData(new Uint8ClampedArray([1, 2, 3, 4]), 1, 1) }, '*');
  w.postMessage({ buf, view: new Uint8Array(buf, 1) }, '*', [buf]);
  log('sent buffer byteLength', buf.byteLength);
  for (const [name, bad] of [['function', () => 1], ['node', document.body], ['symbol', Symbol('s')]]) {
    try {
      w.postMessage({ bad }, '*');
      log(name, 'posted');
    } catch (e) {
      log(name, e.name, e instanceof DOMException, e.code);
    }
  }
  w.postMessage('end', '*');
}
