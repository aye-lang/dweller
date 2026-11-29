// spec: https://streams.spec.whatwg.org/#readable-stream-pipe-to
(function () {
const G = globalThis;
const noop = () => {};

function whenErrored(stream, closed, action) {
  if (stream._state === 'errored') action(stream._error);
  else closed.then(noop, action);
}

function whenClosed(stream, closed, action) {
  if (stream._state === 'closed') action();
  else closed.then(action, noop);
}

function closing(dest) {
  return dest._closeRequest !== null || dest._inFlightClose !== null;
}

function closeWithErrorPropagation(writer, dest) {
  if (closing(dest) || dest._state === 'closed') return Promise.resolve();
  if (dest._state === 'errored') return Promise.reject(dest._error);

  return writer.close();
}

function pipe(source, dest, preventClose, preventAbort, preventCancel, signal) {
  const reader = source.getReader();
  const writer = dest.getWriter();
  let shuttingDown = false, reading = false, currentWrite = Promise.resolve();
  let resolve, reject;
  const promise = new Promise((a, b) => { resolve = a; reject = b; });

  const waitForWrites = () => {
    const old = currentWrite;
    return currentWrite.then(() => old !== currentWrite ? waitForWrites() : undefined);
  };

  const finalize = (isError, error) => {
    writer.releaseLock();
    reader.releaseLock();
    if (signal !== undefined) signal.removeEventListener('abort', onAbort);
    if (isError) reject(error);
    else resolve();
  };

  const shutdown = (action, isError, error) => {
    if (shuttingDown) return;

    shuttingDown = true;
    const writing = dest._state === 'writable' && !closing(dest) ? waitForWrites() : Promise.resolve();
    writing.then(action).then(() => finalize(isError, error), e => finalize(true, e));
  };

  const onAbort = () => {
    const error = signal.reason;
    const actions = [];
    if (!preventAbort) actions.push(() => dest._state === 'writable' ? writer.abort(error) : undefined);
    if (!preventCancel) actions.push(() => source._state === 'readable' ? reader.cancel(error) : undefined);
    shutdown(() => Promise.all(actions.map(a => a())), true, error);
  };

  const closeForward = () => shutdown(preventClose ? noop : () => closeWithErrorPropagation(writer, dest), false);

  const pump = async () => {
    while (!shuttingDown) {
      await writer.ready;
      if (shuttingDown) return;

      reading = true;
      const { value, done } = await reader.read();
      reading = false;
      if (done) return closeForward();

      currentWrite = writer.write(value).then(noop, noop);
    }
  };

  if (signal !== undefined) {
    if (signal.aborted) {
      onAbort();
      return promise;
    }

    signal.addEventListener('abort', onAbort);
  }

  whenErrored(source, reader.closed, e => shutdown(preventAbort ? noop : () => writer.abort(e), true, e));
  whenErrored(dest, writer.closed, e => shutdown(preventCancel ? noop : () => reader.cancel(e), true, e));
  whenClosed(source, reader.closed, () => { if (!reading) closeForward(); });
  if (closing(dest) || dest._state === 'closed') {
    const e = new TypeError('the destination writable stream closed before all data could be piped to it');
    shutdown(preventCancel ? noop : () => reader.cancel(e), true, e);
  }
  pump().catch(noop);

  return promise;
}

function pipeTo(destination, options = {}) {
  if (options === null) options = {};
  if (!(this instanceof ReadableStream)) return Promise.reject(new TypeError("Failed to execute 'pipeTo' on 'ReadableStream': Illegal invocation"));
  if (!(destination instanceof WritableStream)) return Promise.reject(new TypeError("Failed to execute 'pipeTo' on 'ReadableStream': parameter 1 is not of type 'WritableStream'."));

  const signal = options.signal;
  if (signal !== undefined && !(signal instanceof AbortSignal)) return Promise.reject(new TypeError("Failed to execute 'pipeTo' on 'ReadableStream': Failed to read the 'signal' property from 'StreamPipeOptions': Failed to convert value to 'AbortSignal'."));
  if (this.locked) return Promise.reject(new TypeError("Failed to execute 'pipeTo' on 'ReadableStream': Cannot pipe a locked stream"));
  if (destination.locked) return Promise.reject(new TypeError("Failed to execute 'pipeTo' on 'ReadableStream': Cannot pipe to a locked stream"));

  return pipe(this, destination, !!options.preventClose, !!options.preventAbort, !!options.preventCancel, signal);
}

Object.defineProperty(G.ReadableStream.prototype, 'pipeTo', { value: pipeTo, writable: true, configurable: true });
})();
