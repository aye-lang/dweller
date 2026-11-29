// spec: https://streams.spec.whatwg.org/#ws-class
(function () {
const G = globalThis;
const hidden = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, configurable: true });
const CLOSE = {};
const RELEASED = 'This writable stream writer has been released and cannot be used';

function deferred() {
  const d = { state: 'pending' };
  d.promise = new Promise((resolve, reject) => {
    d.resolve = v => { d.state = 'resolved'; resolve(v); };
    d.reject = e => { d.state = 'rejected'; reject(e); };
  });

  return d;
}

function rejectSlot(w, key, e) {
  if (w[key].state !== 'pending') w[key] = deferred();
  w[key].promise.catch(() => {});
  w[key].reject(e);
}

function sinkAlgorithm(sink, name) {
  const f = sink[name];
  if (f === undefined) return () => Promise.resolve();
  if (typeof f !== 'function') throw new TypeError(`Failed to construct 'WritableStream': '${name}' is not a function.`);

  return (...args) => { try { return Promise.resolve(f.apply(sink, args)); } catch (e) { return Promise.reject(e); } };
}

function closing(s) {
  return s._closeRequest !== null || s._inFlightClose !== null;
}

function desiredSize(c) {
  return c._hwm - c._queueSize;
}

function updateBackpressure(s, backpressure) {
  const w = s._writer;
  if (w !== null && backpressure !== s._backpressure) {
    if (backpressure) w._ready = deferred();
    else w._ready.resolve();
  }
  s._backpressure = backpressure;
}

function rejectCloseAndClosed(s) {
  if (s._closeRequest !== null) s._closeRequest.reject(s._error);
  s._closeRequest = null;
  if (s._writer !== null) rejectSlot(s._writer, '_closed', s._error);
}

function finishErroring(s) {
  const c = s._controller;
  const abort = s._pendingAbort;
  const settle = finish => v => { finish(v); rejectCloseAndClosed(s); };
  s._state = 'errored';
  c._queue = [];
  c._queueSize = 0;
  for (const d of s._writeRequests.splice(0)) d.reject(s._error);
  s._pendingAbort = null;
  if (abort === null) return rejectCloseAndClosed(s);

  if (abort.wasAlreadyErroring) return settle(abort.reject)(s._error);

  c._sink.abort(abort.reason).then(settle(abort.resolve), settle(abort.reject));
}

function startErroring(s, reason) {
  s._error = reason;
  s._state = 'erroring';
  if (s._writer !== null) rejectSlot(s._writer, '_ready', reason);
  if (s._inFlightWrite === null && s._inFlightClose === null && s._controller._started) finishErroring(s);
}

function dealWithRejection(s, e) {
  if (s._state === 'writable') startErroring(s, e);
  else finishErroring(s);
}

function errorIfNeeded(c, e) {
  if (c._stream._state === 'writable') startErroring(c._stream, e);
}

function finishInFlightClose(s) {
  s._inFlightClose.resolve();
  s._inFlightClose = null;
  if (s._state === 'erroring') {
    s._error = undefined;
    if (s._pendingAbort !== null) s._pendingAbort.resolve();
    s._pendingAbort = null;
  }
  s._state = 'closed';
  if (s._writer !== null) s._writer._closed.resolve();
}

function finishInFlightCloseWithError(s, e) {
  s._inFlightClose.reject(e);
  s._inFlightClose = null;
  if (s._pendingAbort !== null) s._pendingAbort.reject(e);
  s._pendingAbort = null;
  dealWithRejection(s, e);
}

function dequeue(c) {
  c._queueSize = Math.max(0, c._queueSize - c._queue.shift().size);
}

function processClose(c) {
  const s = c._stream;
  s._inFlightClose = s._closeRequest;
  s._closeRequest = null;
  dequeue(c);
  c._sink.close().then(() => finishInFlightClose(s), e => finishInFlightCloseWithError(s, e));
}

function processWrite(c, chunk) {
  const s = c._stream;
  s._inFlightWrite = s._writeRequests.shift();
  c._sink.write(chunk, c).then(() => {
    s._inFlightWrite.resolve();
    s._inFlightWrite = null;
    dequeue(c);
    if (!closing(s) && s._state === 'writable') updateBackpressure(s, desiredSize(c) <= 0);
    advanceQueue(c);
  }, e => {
    s._inFlightWrite.reject(e);
    s._inFlightWrite = null;
    dealWithRejection(s, e);
  });
}

function advanceQueue(c) {
  const s = c._stream;
  if (!c._started || s._inFlightWrite !== null) return;
  if (s._state === 'erroring') return finishErroring(s);
  if (c._queue.length === 0) return;

  const { chunk } = c._queue[0];
  if (chunk === CLOSE) processClose(c);
  else processWrite(c, chunk);
}

function streamAbort(s, reason) {
  if (s._state === 'closed' || s._state === 'errored') return Promise.resolve();

  s._controller._abortController.abort(reason);
  if (s._state === 'closed' || s._state === 'errored') return Promise.resolve();
  if (s._pendingAbort !== null) return s._pendingAbort.promise;

  const d = deferred();
  d.wasAlreadyErroring = s._state === 'erroring';
  d.reason = d.wasAlreadyErroring ? undefined : reason;
  s._pendingAbort = d;
  if (!d.wasAlreadyErroring) startErroring(s, reason);

  return d.promise;
}

function streamClose(s) {
  if (s._state === 'closed' || s._state === 'errored') return Promise.reject(new TypeError('The stream is closed or errored.'));

  const d = deferred();
  s._closeRequest = d;
  if (s._writer !== null && s._backpressure && s._state === 'writable') s._writer._ready.resolve();
  s._controller._queue.push({ chunk: CLOSE, size: 0 });
  advanceQueue(s._controller);

  return d.promise;
}

function chunkSize(c, chunk) {
  try { return c._size(chunk); } catch (e) { errorIfNeeded(c, e); return 1; }
}

function writerWrite(w, chunk) {
  const s = w._stream;
  const c = s._controller;
  const size = chunkSize(c, chunk);
  if (s !== w._stream) return Promise.reject(new TypeError(RELEASED));
  if (s._state === 'errored') return Promise.reject(s._error);
  if (closing(s) || s._state === 'closed') return Promise.reject(new TypeError('Cannot write to a closing writable stream'));
  if (s._state === 'erroring') return Promise.reject(s._error);

  const d = deferred();
  s._writeRequests.push(d);
  if (!(typeof size === 'number' && size >= 0 && size < Infinity)) {
    errorIfNeeded(c, new RangeError('The return value of a queuing strategy\'s size function must be a finite, non-NaN, non-negative number.'));
    return d.promise;
  }

  c._queue.push({ chunk, size });
  c._queueSize += size;
  if (!closing(s) && s._state === 'writable') updateBackpressure(s, desiredSize(c) <= 0);
  advanceQueue(c);

  return d.promise;
}

class WritableStreamDefaultController {
  constructor(stream, sink, hwm, size) {
    hidden(this, '_stream', stream);
    hidden(this, '_sink', { write: sinkAlgorithm(sink, 'write'), close: sinkAlgorithm(sink, 'close'), abort: sinkAlgorithm(sink, 'abort') });
    hidden(this, '_hwm', hwm);
    hidden(this, '_size', size);
    hidden(this, '_queue', []);
    hidden(this, '_queueSize', 0);
    hidden(this, '_started', false);
    hidden(this, '_abortController', new AbortController());
  }
  get signal() { return this._abortController.signal; }
  error(e) { errorIfNeeded(this, e); }
}

class WritableStream {
  constructor(sink, strategy) {
    if (sink === undefined || sink === null) sink = {};
    if (strategy === undefined || strategy === null) strategy = {};
    if (sink.type !== undefined) throw new RangeError("Failed to construct 'WritableStream': Invalid type is specified");

    const hwm = strategy.highWaterMark === undefined ? 1 : Number(strategy.highWaterMark);
    if (Number.isNaN(hwm) || hwm < 0) throw new RangeError("Failed to construct 'WritableStream': Cannot create a stream with a negative or NaN highWaterMark");

    const start = sink.start;
    const fields = { _state: 'writable', _error: undefined, _writer: null, _writeRequests: [], _inFlightWrite: null, _closeRequest: null, _inFlightClose: null, _pendingAbort: null, _backpressure: false };
    for (const k in fields) hidden(this, k, fields[k]);
    const c = new WritableStreamDefaultController(this, sink, hwm, strategy.size === undefined ? () => 1 : strategy.size);
    hidden(this, '_controller', c);
    updateBackpressure(this, desiredSize(c) <= 0);
    const started = typeof start === 'function' ? start.call(sink, c) : undefined;
    Promise.resolve(started).then(() => {
      c._started = true;
      advanceQueue(c);
    }, e => {
      c._started = true;
      dealWithRejection(this, e);
    });
  }
  get locked() { return this._writer !== null; }
  abort(reason) {
    if (this.locked) return Promise.reject(new TypeError("Failed to execute 'abort' on 'WritableStream': Cannot abort a locked stream"));
    return streamAbort(this, reason);
  }
  close() {
    if (this.locked) return Promise.reject(new TypeError("Failed to execute 'close' on 'WritableStream': Cannot close a locked stream"));
    if (closing(this)) return Promise.reject(new TypeError("Failed to execute 'close' on 'WritableStream': Cannot close a writable stream that is already closing"));
    return streamClose(this);
  }
  getWriter() { return new WritableStreamDefaultWriter(this); }
}

class WritableStreamDefaultWriter {
  constructor(stream) {
    if (!(stream instanceof WritableStream)) throw new TypeError("Failed to construct 'WritableStreamDefaultWriter': parameter 1 is not of type 'WritableStream'.");
    if (stream.locked) throw new TypeError("Failed to construct 'WritableStreamDefaultWriter': Cannot create writer when WritableStream is locked");

    hidden(this, '_stream', stream);
    hidden(this, '_ready', deferred());
    hidden(this, '_closed', deferred());
    stream._writer = this;
    const state = stream._state;
    if (state === 'erroring' || state === 'errored') rejectSlot(this, '_ready', stream._error);
    else if (state === 'closed' || closing(stream) || !stream._backpressure) this._ready.resolve();
    if (state === 'errored') rejectSlot(this, '_closed', stream._error);
    else if (state === 'closed') this._closed.resolve();
  }
  get closed() { return this._closed.promise; }
  get ready() { return this._ready.promise; }
  get desiredSize() {
    const s = this._stream;
    if (s === null) throw new TypeError(RELEASED);
    if (s._state === 'errored' || s._state === 'erroring') return null;
    return s._state === 'closed' ? 0 : desiredSize(s._controller);
  }
  abort(reason) { return this._stream === null ? Promise.reject(new TypeError(RELEASED)) : streamAbort(this._stream, reason); }
  close() {
    const s = this._stream;
    if (s === null) return Promise.reject(new TypeError(RELEASED));
    if (closing(s)) return Promise.reject(new TypeError("Failed to execute 'close' on 'WritableStreamDefaultWriter': Cannot close a writable stream that is already closing"));
    return streamClose(s);
  }
  releaseLock() {
    const s = this._stream;
    if (s === null) return;
    const e = new TypeError('This writable stream writer has been released and cannot be used to monitor the stream\'s state');
    rejectSlot(this, '_ready', e);
    rejectSlot(this, '_closed', e);
    s._writer = null;
    this._stream = null;
  }
  write(chunk) { return this._stream === null ? Promise.reject(new TypeError(RELEASED)) : writerWrite(this, chunk); }
}

hidden(G, 'WritableStream', WritableStream);
hidden(G, 'WritableStreamDefaultWriter', WritableStreamDefaultWriter);
hidden(G, 'WritableStreamDefaultController', WritableStreamDefaultController);
})();
