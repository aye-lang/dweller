const mine = new MessageChannel();

mine.port1.onmessage = e => {
  postMessage('worker port got ' + e.data.text);
  postMessage('give');
};
postMessage('take', [mine.port2]);
mine.port1.postMessage({ text: 'sent before the page listened' });

onmessage = e => {
  const port = e.ports[0];
  const sent = { text: 'from the worker' };

  postMessage(['worker got', e.ports.length, 'port', port instanceof MessagePort, e.data.port === port].join(' '));
  setTimeout(() => {
    port.onmessage = ev => {
      postMessage('worker port got ' + ev.data.text);
      port.postMessage(sent);
      sent.text = 'changed';
    };
  }, 5);
};
