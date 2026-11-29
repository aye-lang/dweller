// spec: https://streams.spec.whatwg.org/#ts-class
(function () {
const G = globalThis;
const hidden = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, configurable: true });

function deferred() {
  const d = {};
  d.promise = new Promise(resolve => { d.resolve = resolve; });

  return d;
}

function method(transformer, name) {
  const f = transformer[name];
  if (f !== undefined && typeof f !== 'function') throw new TypeError(`Failed to construct 'TransformStream': '${name}' is not a function.`);

  return f;
}

function algorithm(transformer, name, fallback) {
  const f = method(transformer, name);
  if (f === undefined) return fallback;

  return (...args) => { try { return Promise.resolve(f.apply(transformer, args)); } catch (e) { return Promise.reject(e); } };
}

function canEnqueue(r) {
  return r._state === 'readable' && !r._closing;
}

function setBackpressure(s, backpressure) {
  if (s._backpressureChange !== null) s._backpressureChange.resolve();
  s._backpressureChange = deferred();
  s._backpressure = backpressure;
}

function unblockWrite(s) {
  if (s._backpressure) setBackpressure(s, false);
}

function errorWritableAndUnblockWrite(s, e) {
  s._writable._controller.error(e);
  unblockWrite(s);
}

function streamError(s, e) {
  s._readable._controller.error(e);
  errorWritableAndUnblockWrite(s, e);
}

function enqueue(c, chunk) {
  const s = c._stream;
  const r = s._readable;
  if (!canEnqueue(r)) throw new TypeError("Failed to execute 'enqueue' on 'TransformStreamDefaultController': Readable side is not in a state that permits enqueue");

  r._controller.enqueue(chunk);
  const backpressure = r._reads.length === 0;
  if (backpressure !== s._backpressure) setBackpressure(s, true);
}

function terminate(s) {
  const r = s._readable;
  if (canEnqueue(r)) r._controller.close();
  errorWritableAndUnblockWrite(s, new TypeError('TransformStream terminated'));
}

function performTransform(c, chunk) {
  return c._transform(chunk, c).catch(e => {
    streamError(c._stream, e);
    throw e;
  });
}

function sinkWrite(s, chunk) {
  if (!s._backpressure) return performTransform(s._controller, chunk);

  return s._backpressureChange.promise.then(() => {
    if (s._writable._state === 'erroring') throw s._writable._error;
    return performTransform(s._controller, chunk);
  });
}

function once(c, run) {
  if (c._finish === null) c._finish = run();

  return c._finish;
}

function sinkClose(s) {
  const c = s._controller;
  const r = s._readable;

  return once(c, () => c._flush(c).then(() => {
    if (r._state === 'errored') throw r._error;
    if (canEnqueue(r)) r._controller.close();
  }, e => {
    r._controller.error(e);
    throw e;
  }));
}

function sinkAbort(s, reason) {
  const c = s._controller;
  const r = s._readable;

  return once(c, () => c._cancel(reason).then(() => {
    if (r._state === 'errored') throw r._error;
    r._controller.error(reason);
  }, e => {
    r._controller.error(e);
    throw e;
  }));
}

function sourceCancel(s, reason) {
  const c = s._controller;
  const w = s._writable;

  return once(c, () => c._cancel(reason).then(() => {
    if (w._state === 'errored') throw w._error;
    errorWritableAndUnblockWrite(s, reason);
  }, e => {
    errorWritableAndUnblockWrite(s, e);
    throw e;
  }));
}

class TransformStreamDefaultController {
  constructor(stream, transformer) {
    hidden(this, '_stream', stream);
    hidden(this, '_transform', algorithm(transformer, 'transform', chunk => { try { enqueue(this, chunk); return Promise.resolve(); } catch (e) { return Promise.reject(e); } }));
    hidden(this, '_flush', algorithm(transformer, 'flush', () => Promise.resolve()));
    hidden(this, '_cancel', algorithm(transformer, 'cancel', () => Promise.resolve()));
    hidden(this, '_finish', null);
  }
  get desiredSize() {
    const r = this._stream._readable;
    if (r._state === 'errored') return null;
    return r._state === 'closed' ? 0 : 0 - r._queue.length;
  }
  enqueue(chunk) { enqueue(this, chunk); }
  error(e) { streamError(this._stream, e); }
  terminate() { terminate(this._stream); }
}

class TransformStream {
  constructor(transformer, writableStrategy) {
    if (transformer === undefined || transformer === null) transformer = {};
    if (transformer.readableType !== undefined) throw new RangeError("Failed to construct 'TransformStream': Invalid readableType is specified");
    if (transformer.writableType !== undefined) throw new RangeError("Failed to construct 'TransformStream': Invalid writableType is specified");

    const start = method(transformer, 'start');
    const c = new TransformStreamDefaultController(this, transformer);
    const started = deferred();
    hidden(this, '_controller', c);
    hidden(this, '_writable', new WritableStream({
      start: () => started.promise,
      write: chunk => sinkWrite(this, chunk),
      close: () => sinkClose(this),
      abort: reason => sinkAbort(this, reason),
    }, writableStrategy));
    hidden(this, '_readable', new ReadableStream({
      start: () => started.promise,
      pull: () => setBackpressure(this, false),
      cancel: reason => sourceCancel(this, reason),
    }));
    hidden(this, '_backpressure', undefined);
    hidden(this, '_backpressureChange', null);
    setBackpressure(this, true);
    started.resolve(start === undefined ? undefined : start.call(transformer, c));
  }
  get readable() { return this._readable; }
  get writable() { return this._writable; }
}

hidden(G, 'TransformStream', TransformStream);
hidden(G, 'TransformStreamDefaultController', TransformStreamDefaultController);
})();
