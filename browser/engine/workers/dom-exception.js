(function (G) {
  class DOMException extends Error {
    constructor(message, name) {
      super(message === undefined ? '' : String(message));
      this.name = name === undefined ? 'Error' : String(name);
    }
  }

  Object.defineProperty(G, 'DOMException', { value: DOMException, writable: true, configurable: true });
})(globalThis);
