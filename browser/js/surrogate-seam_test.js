var p = 'x'.repeat(70);
var q = 'x'.repeat(60);
var r = 'y'.repeat(70);
var hi = '\uD83D';
var lo = '\uDE00';
var pair = '\u{1F600}';
var a = p + hi;
var b = lo + r;

var joined = [
  ['flat halves', (q + hi) + (lo + q), q + pair + q],
  ['rope halves', a + b, p + pair + r],
  ['deep ropes', ((p + 'é') + hi) + (lo + ('é' + r)), p + 'é' + pair + 'é' + r],
  ['empty leaves', (a + '') + ('' + b), p + pair + r],
  ['empty string between', a + '' + b, p + pair + r],
];

var split = [
  ['1-byte left', p + 'é' + 'a', b, 0x61, 0xDE00],
  ['2-byte left', p + 'é', b, 0xE9, 0xDE00],
  ['3-byte left', p + '中', b, 0x4E2D, 0xDE00],
  ['4-byte left', p + pair, b, 0xDE00, 0xDE00],
  ['U+D7FF left', p + '퟿', b, 0xD7FF, 0xDE00],
  ['1-byte right', a, 'a' + ('é' + r), 0xD83D, 0x61],
  ['2-byte right', a, 'é' + r, 0xD83D, 0xE9],
  ['3-byte right', a, '中' + r, 0xD83D, 0x4E2D],
  ['4-byte right', a, pair + r, 0xD83D, 0xD83D],
  ['U+D7FF right', a, '퟿' + r, 0xD83D, 0xD7FF],
  ['short right', a, 'é', 0xD83D, 0xE9],
  ['high, high', a, hi + r, 0xD83D, 0xD83D],
  ['low, low', p + lo, b, 0xDE00, 0xDE00],
  ['low, high', p + lo, hi + r, 0xDE00, 0xD83D],
  ['high, low after a letter', a, 'a' + lo + r, 0xD83D, 0x61],
];

function splits(c) {
  var s = c[1] + c[2];
  var n = c[1].length;
  return s.length === n + c[2].length && s.charCodeAt(n - 1) === c[3] && s.charCodeAt(n) === c[4];
}

var failed = joined.filter(c => c[1] !== c[2]).concat(split.filter(c => !splits(c)));
failed.length === 0 ? 'ok' : failed.map(c => c[0]).join(', ');
