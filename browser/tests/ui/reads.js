// browser/tests/ui/reads.html: a bot check's reads, twice (each is written once).
const seen = [];
for (let i = 0; i < 2; i++) {
  seen.push(navigator.webdriver, navigator.userAgent, window.chrome, 'webdriver' in navigator, screen.width);
  seen.push(typeof foo);
  try { foo; } catch (e) {}
  seen.push(Object.getOwnPropertyDescriptor(Navigator.prototype, 'webdriver'));
  seen.push(navigator['platform']);
  const own = { webdriver: 1, secretField: 2 };
  seen.push(own.webdriver, own.secretField);
}
const w = new Worker('reads-worker.js');
w.onmessage = (e) => { document.title = 'worker ' + e.data; };
