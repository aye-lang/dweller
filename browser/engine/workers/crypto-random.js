// spec: https://w3c.github.io/webcrypto/#crypto-interface
(function (G) {
  const { DOMException } = G;

  G.__makeCryptoRandom = fill => ({
    getRandomValues(a) {
      if (!ArrayBuffer.isView(a)) throw new TypeError("Failed to execute 'getRandomValues' on 'Crypto': parameter 1 is not of type 'ArrayBufferView'.");
      if (a instanceof Float32Array || a instanceof Float64Array || a instanceof DataView) throw new DOMException("Failed to execute 'getRandomValues' on 'Crypto': The provided ArrayBufferView is of type '" + a.constructor.name + "', which is not an integer array type.", 'TypeMismatchError');
      if (a.byteLength > 65536) throw new DOMException("Failed to execute 'getRandomValues' on 'Crypto': The ArrayBufferView's byte length (" + a.byteLength + ") exceeds the number of bytes of entropy available via this API (65536).", 'QuotaExceededError');
      fill(a);
      return a;
    },
    randomUUID() {
      const h = [];
      for (let i = 0; i < 32; i++) h.push(Math.floor(Math.random() * 16));
      h[12] = 4;
      h[16] = 8 | (h[16] & 3);
      const s = h.map(x => x.toString(16)).join('');
      return s.slice(0, 8) + '-' + s.slice(8, 12) + '-' + s.slice(12, 16) + '-' + s.slice(16, 20) + '-' + s.slice(20);
    },
  });
})(globalThis);
