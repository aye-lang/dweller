importScripts('helper.js');

function workerFunction() { return 3; }

const SAMPLE = {
  fetch,
  postMessage,
  Headers,
  WorkerNavigator,
  'get userAgent': Object.getOwnPropertyDescriptor(WorkerNavigator.prototype, 'userAgent').get,
  workerFunction,
  helper,
};
postMessage(Object.entries(SAMPLE).map(([name, f]) => name + ': ' + String(f)));
