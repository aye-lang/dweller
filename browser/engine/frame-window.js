// spec: https://html.spec.whatwg.org/multipage/nav-history-apis.html#the-window-object
(function () {
const G = globalThis;
const ak = G.__canvasHost;
const ETP = EventTarget.prototype;
const P = ak.frameWindowProto();
const value = (k, v) => Object.defineProperty(P, k, { value: v, writable: true, configurable: true });
const getter = (k, get) => Object.defineProperty(P, k, { get, configurable: true });

const contentBox = (w, client, start, end) => {
  const f = ak.winFrameElement(w);
  if (!f) return 0;

  const style = G.getComputedStyle(f);

  return f[client] - parseFloat(style[start]) - parseFloat(style[end]);
};

for (const k of ['addEventListener', 'removeEventListener', 'dispatchEvent']) value(k, ETP[k]);
for (const k of ['scrollX', 'scrollY', 'pageXOffset', 'pageYOffset']) value(k, 0);
for (const k of ['scroll', 'scrollTo', 'scrollBy']) value(k, function () {});
value('opener', null);
getter('globalThis', function () { return this; });
getter('frameElement', function () { return ak.winFrameElement(this); });
getter('name', function () { const f = ak.winFrameElement(this); return f ? f.getAttribute('name') || '' : ''; });
getter('innerWidth', function () { return contentBox(this, 'clientWidth', 'paddingLeft', 'paddingRight'); });
getter('innerHeight', function () { return contentBox(this, 'clientHeight', 'paddingTop', 'paddingBottom'); });
ak.defineHandlers(P, Object.getOwnPropertyNames(G).filter(k => k.startsWith('on')).map(k => k.slice(2)));

ak.standInMessage = (w, message) => {
  const data = G.structuredClone(message);

  ak.setTimer(() => {
    const ev = new G.MessageEvent('message', { data, origin: G.origin, source: G });

    ev.isTrusted = true;
    w.dispatchEvent(ev);
  }, 0, false, [], false);
};

Object.defineProperty(G, '__frameWindow', { value: P, configurable: true });
})();
