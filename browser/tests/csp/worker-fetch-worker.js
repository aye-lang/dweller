const other = 'http://localhost:' + location.port;
const failed = e => e.name + ' ' + (e instanceof TypeError);

async function run() {
  postMessage('self ' + await fetch('/fetch-echo').then(r => r.status, failed));
  postMessage('other ' + await fetch(other + '/fetch-echo').then(r => r.status, failed));
  postMessage('done');
}

run();
