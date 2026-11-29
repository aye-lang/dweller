const channel = new MessageChannel();
const buf = new ArrayBuffer(8);

function bare(name, target) {
  try {
    target.postMessage();

    return name + ' sent';
  } catch (e) {
    return [name, e instanceof TypeError, e.message].join(' ');
  }
}

channel.port2.onmessage = e => postMessage('worker port got ' + e.data);
onmessage = e => {
  postMessage('worker got ' + e.data);
  postMessage(bare('DedicatedWorkerGlobalScope', self));
  postMessage(bare('MessagePort', channel.port1));
  setTimeout(() => {
    postMessage('buffer ' + buf.byteLength);
    channel.port1.postMessage('after');
    setTimeout(() => postMessage('done'), 20);
  }, 20);
};
