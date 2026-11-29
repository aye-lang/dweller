const first = new MessageChannel();
const sent = { list: [1, 2] };
let posted = false;

first.port2.onmessage = e => {
  postMessage(['onmessage', e.data.list.join(','), e.data !== sent, posted, first.port1 instanceof MessagePort].join(' '));
  listen();
};
first.port1.postMessage(sent);
sent.list.push(3);
posted = true;

function listen() {
  const second = new MessageChannel();

  second.port1.addEventListener('message', e => {
    postMessage('addEventListener ' + e.data);
    closed();
  });
  second.port2.postMessage('after start');
  setTimeout(() => second.port1.start(), 5);
}

function closed() {
  const third = new MessageChannel();

  third.port2.onmessage = e => postMessage('closed port got ' + e.data);
  third.port1.postMessage('dropped');
  third.port2.close();
  setTimeout(() => postMessage('done'), 10);
}
