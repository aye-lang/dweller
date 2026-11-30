// spec: https://html.spec.whatwg.org/multipage/workers.html#the-workernavigator-object
// spec: https://wicg.github.io/ua-client-hints/#interface
(function (G) {
  // The browser's identity (browser/net/identity.aye), from the window's
  // or the worker's native.
  const raw = (G.__ak || G.__worker).identity();
  const id = JSON.parse(raw);
  const HIGH_ENTROPY = ['architecture', 'bitness', 'formFactors', 'fullVersionList', 'model', 'platformVersion', 'uaFullVersion', 'wow64'];
  const brands = Object.freeze(id.brands.map(b => Object.freeze(b)));
  let making = true;

  class NavigatorUAData {
    constructor() {
      if (!making) throw new TypeError('Illegal constructor');
    }
    get brands() { return brands; }
    get mobile() { return id.mobile; }
    get platform() { return id.platform; }
    getHighEntropyValues(hints) {
      return new Promise(resolve => {
        const asked = Array.from(hints, String);
        const fresh = JSON.parse(raw);
        const values = { brands: fresh.brands, mobile: fresh.mobile, platform: fresh.platform };
        for (const hint of HIGH_ENTROPY) if (asked.includes(hint)) values[hint] = fresh[hint];
        resolve(values);
      });
    }
    toJSON() {
      return { brands: JSON.parse(raw).brands, mobile: id.mobile, platform: id.platform };
    }
  }
  Object.defineProperty(NavigatorUAData.prototype, Symbol.toStringTag, { value: 'NavigatorUAData', configurable: true });
  const data = new NavigatorUAData();
  making = false;
  Object.defineProperty(G, 'NavigatorUAData', { value: NavigatorUAData, writable: true, configurable: true });

  const { constructor, ...members } = Object.getOwnPropertyDescriptors(class {
    get userAgent() { return id.userAgent; }
    get appVersion() { return id.userAgent.slice('Mozilla/'.length); }
    get appName() { return 'Netscape'; }
    get appCodeName() { return 'Mozilla'; }
    get product() { return 'Gecko'; }
    get platform() { return 'MacIntel'; }
    get language() { return 'en-US'; }
    get languages() { return ['en-US', 'en']; }
    get onLine() { return true; }
    get hardwareConcurrency() { return 4; }
    get userAgentData() { return data; }
  }.prototype);

  G.__navigatorMembers = members;
})(globalThis);
