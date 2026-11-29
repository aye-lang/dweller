// spec: https://encoding.spec.whatwg.org/#interface-textdecoderstream
(function () {
const G = globalThis;
const hidden = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, configurable: true });

class TextDecoderStream {
  constructor(label = 'utf-8', options = {}) {
    const decoder = new TextDecoder(label, options);
    const enqueue = (c, s) => { if (s) c.enqueue(s); };
    hidden(this, '_decoder', decoder);
    hidden(this, '_transform', new TransformStream({
      transform(chunk, c) { enqueue(c, decoder.decode(chunk, { stream: true })); },
      flush(c) { enqueue(c, decoder.decode()); },
    }));
  }
  get encoding() { return this._decoder.encoding; }
  get fatal() { return this._decoder.fatal; }
  get ignoreBOM() { return this._decoder.ignoreBOM; }
  get readable() { return this._transform.readable; }
  get writable() { return this._transform.writable; }
}

hidden(G, 'TextDecoderStream', TextDecoderStream);
})();
