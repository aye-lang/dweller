const toString = Function.prototype.toString;
const show = (label, f) => console.log(label + ': ' + toString.call(f));

show('Array.prototype.map', Array.prototype.map);
show('Array.prototype.values', Array.prototype[Symbol.iterator]);
show('Function.prototype', Function.prototype);
show('Function.prototype.toString', Function.prototype.toString);
console.log('toString of toString: ' + Function.prototype.toString.toString());
show('Map', Map);
show('get size', Object.getOwnPropertyDescriptor(Map.prototype, 'size').get);
show('Promise.prototype.then', Promise.prototype.then);
show('DisposableStack', DisposableStack);
show('DisposableStack.prototype.use', DisposableStack.prototype.use);
show('Map.prototype.getOrInsert', Map.prototype.getOrInsert);
show('Promise.allKeyed', Promise.allKeyed);
show('proxy', new Proxy(function f() {}, {}));

function user(a, b) { return a + b; }
show('user', user);
show('bound native', Math.max.bind(null, 1));
show('bound user', user.bind(null, 1));
show('bound named', Object.defineProperty(user.bind(null), 'name', { value: 'x' }));
show('arrow', (x) => x * 2);
show('class', class Point { constructor(x) { this.x = x; } });
show('method', { m(a) { return a; } }.m);
show('getter', Object.getOwnPropertyDescriptor({ get g() { return 1; } }, 'g').get);
show('generator', function* gen() { yield 1; });
show('async', async function af() {});
show('new Function', new Function('a', 'return a'));
show('eval', eval('(function fromEval() { return 1; })'));

const wrapper = function map() { return Array.prototype.map.apply(this, arguments); };
show('wrapper', wrapper);

const renamed = function f() {};
Object.defineProperty(renamed, 'name', { value: 'map() { [native code] }' });
show('renamed', renamed);

for (const v of [{}, 1, 'f', null, undefined, Symbol('s')]) {
  try {
    toString.call(v);
    console.log('no throw', String(v));
  } catch (e) {
    console.log('throws', e instanceof TypeError);
  }
}
