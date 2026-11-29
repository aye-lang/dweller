// spec: https://streams.spec.whatwg.org/#rs-pipe-through
(function () {
const G = globalThis;
const pipeTo = G.ReadableStream.prototype.pipeTo;
const fail = message => new TypeError(`Failed to execute 'pipeThrough' on 'ReadableStream': ${message}`);

function pipeThrough(transform, options = {}) {
  if (!(this instanceof ReadableStream)) throw fail('Illegal invocation');
  const { readable, writable } = transform;
  if (!(readable instanceof ReadableStream)) throw fail("Failed to read the 'readable' property from 'ReadableWritablePair': Failed to convert value to 'ReadableStream'.");
  if (!(writable instanceof WritableStream)) throw fail("Failed to read the 'writable' property from 'ReadableWritablePair': Failed to convert value to 'WritableStream'.");
  if (options !== null && options.signal !== undefined && !(options.signal instanceof AbortSignal)) throw fail("Failed to read the 'signal' property from 'StreamPipeOptions': Failed to convert value to 'AbortSignal'.");
  if (this.locked) throw fail('Cannot pipe a locked stream');
  if (writable.locked) throw fail('Cannot pipe to a locked stream');

  pipeTo.call(this, writable, options).catch(() => {});

  return readable;
}

Object.defineProperty(G.ReadableStream.prototype, 'pipeThrough', { value: pipeThrough, writable: true, configurable: true });
})();
