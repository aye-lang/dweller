const MEMBERS = ['appCodeName', 'appName', 'appVersion', 'platform', 'product', 'userAgent', 'language', 'languages', 'onLine', 'hardwareConcurrency'];

function construct() {
  try {
    new WorkerNavigator();
    return 'constructed';
  } catch (e) {
    return e.name;
  }
}

const rest = [
  self.navigator === navigator, navigator instanceof WorkerNavigator,
  Object.getPrototypeOf(navigator) === WorkerNavigator.prototype,
  MEMBERS.every(m => !Object.hasOwn(navigator, m) && typeof Object.getOwnPropertyDescriptor(WorkerNavigator.prototype, m).get === 'function'),
  construct(),
];

postMessage({
  members: MEMBERS.map(m => [m, navigator[m]]),
  tag: Object.prototype.toString.call(navigator),
  userAgentData: typeof navigator.userAgentData,
  rest: rest.join(' '),
});
