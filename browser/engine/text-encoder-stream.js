// spec: https://encoding.spec.whatwg.org/#interface-textencoderstream
(function () {
const G = globalThis;
const hidden = (o, k, v) => Object.defineProperty(o, k, { value: v, writable: true, configurable: true });
const highSurrogate = s => /[\ud800-\udbff]$/.test(s);

class TextEncoderStream {
  constructor() {
    const encoder = new TextEncoder();
    let pending = '';
    hidden(this, '_transform', new TransformStream({
      transform(chunk, c) {
        const s = pending + String(chunk);
        pending = highSurrogate(s) ? s.slice(-1) : '';
        const ready = pending ? s.slice(0, -1) : s;
        if (ready) c.enqueue(encoder.encode(ready));
      },
      flush(c) { if (pending) c.enqueue(encoder.encode(pending)); },
    }));
  }
  get encoding() { return 'utf-8'; }
  get readable() { return this._transform.readable; }
  get writable() { return this._transform.writable; }
}

hidden(G, 'TextEncoderStream', TextEncoderStream);
})();
