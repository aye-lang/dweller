// spec: https://webidl.spec.whatwg.org/#dfn-overload-resolution-algorithm
(function () {
const G = globalThis;

function requireArguments(o, iface, required, names, rejects) {
  for (const name of names.split(' ')) {
    const operation = o[name];
    const checked = {
      [name]() {
        if (arguments.length >= required) return operation.apply(this, arguments);

        const error = new TypeError("Failed to execute '" + name + "' on '" + iface + "': " + required + ' argument' + (required > 1 ? 's' : '') + ' required, but only ' + arguments.length + ' present.');

        if (rejects) return Promise.reject(error);
        throw error;
      },
    }[name];

    Object.defineProperty(checked, 'length', { value: required, configurable: true });
    Object.defineProperty(o, name, { ...Object.getOwnPropertyDescriptor(o, name), value: checked });
  }
}

requireArguments(EventTarget.prototype, 'EventTarget', 2, 'addEventListener removeEventListener');
requireArguments(G, 'Window', 2, 'addEventListener removeEventListener');
requireArguments(G, 'Window', 1, 'setTimeout setInterval atob btoa matchMedia');
requireArguments(G, 'Window', 1, 'fetch', true);
requireArguments(Node.prototype, 'Node', 1, 'isEqualNode lookupNamespaceURI lookupPrefix isDefaultNamespace');
requireArguments(Document.prototype, 'Document', 1, 'createElement createAttribute createEvent execCommand');
requireArguments(Document.prototype, 'Document', 2, 'createElementNS createAttributeNS getElementsByTagNameNS elementFromPoint elementsFromPoint caretPositionFromPoint');
requireArguments(Element.prototype, 'Element', 1, 'toggleAttribute getAttributeNode animate');
requireArguments(Element.prototype, 'Element', 2, 'getAttributeNS removeAttributeNS hasAttributeNS getElementsByTagNameNS insertAdjacentElement insertAdjacentHTML insertAdjacentText');
requireArguments(Element.prototype, 'Element', 3, 'setAttributeNS');
requireArguments(DOMTokenList.prototype, 'DOMTokenList', 1, 'contains toggle item');
requireArguments(DOMTokenList.prototype, 'DOMTokenList', 2, 'replace');
requireArguments(Storage.prototype, 'Storage', 1, 'key getItem removeItem');
requireArguments(Storage.prototype, 'Storage', 2, 'setItem');
requireArguments(Headers.prototype, 'Headers', 1, 'delete get has');
requireArguments(Headers.prototype, 'Headers', 2, 'append set');
requireArguments(FormData.prototype, 'FormData', 1, 'delete get getAll has');
requireArguments(FormData.prototype, 'FormData', 2, 'append set');
requireArguments(URLSearchParams.prototype, 'URLSearchParams', 1, 'delete get getAll has');
requireArguments(URLSearchParams.prototype, 'URLSearchParams', 2, 'append set');
requireArguments(XMLHttpRequest.prototype, 'XMLHttpRequest', 1, 'getResponseHeader overrideMimeType');
requireArguments(XMLHttpRequest.prototype, 'XMLHttpRequest', 2, 'open setRequestHeader');
requireArguments(IntersectionObserver.prototype, 'IntersectionObserver', 1, 'observe unobserve');
requireArguments(ResizeObserver.prototype, 'ResizeObserver', 1, 'observe unobserve');
})();
