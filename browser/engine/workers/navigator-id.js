// spec: https://html.spec.whatwg.org/multipage/workers.html#the-workernavigator-object
(function (G) {
  const { constructor, ...members } = Object.getOwnPropertyDescriptors(class {
    get userAgent() { return 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Dweller/0.1'; }
    get appVersion() { return '5.0 (Macintosh; Intel Mac OS X 10_15_7) Dweller/0.1'; }
    get appName() { return 'Netscape'; }
    get appCodeName() { return 'Mozilla'; }
    get product() { return 'Gecko'; }
    get platform() { return ''; }
    get language() { return 'en-US'; }
    get languages() { return ['en-US', 'en']; }
    get onLine() { return true; }
    get hardwareConcurrency() { return 4; }
  }.prototype);

  G.__navigatorMembers = members;
})(globalThis);
