// spec: https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-window-object
(function () {
const G = globalThis;
const P = G.__frameWindow;
const SHARED = new Set(('console crypto performance setTimeout clearTimeout setInterval clearInterval requestAnimationFrame ' +
  'cancelAnimationFrame queueMicrotask requestIdleCallback cancelIdleCallback parseInt parseFloat isNaN isFinite ' +
  'encodeURIComponent decodeURIComponent encodeURI decodeURI escape unescape atob btoa structuredClone fetch eval ' +
  'reportError createImageBitmap navigator screen getComputedStyle matchMedia devicePixelRatio outerWidth outerHeight ' +
  'isSecureContext localStorage sessionStorage indexedDB caches alert confirm prompt').split(' '));

delete G.__frameWindow;
for (const k of Object.getOwnPropertyNames(G)) {
  if (/^[A-Z]/.test(k) || SHARED.has(k)) Object.defineProperty(P, k, Object.getOwnPropertyDescriptor(G, k));
}
})();
