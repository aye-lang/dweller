# Dweller browser

A web browser written in Aye, for two kinds of users at once:

- **Humans** get a window: address bar, back and forward, scrolling,
  links, forms, and pages with CSS and JavaScript.
- **AI agents** get the same engine without pixels: a page as clean
  Markdown, an accessibility tree whose interactive elements carry
  stable refs (`[e12] link "Docs"`), and actions on those refs (`click
  e12`, `type e7 "query"`). Agents talk to it over stdio as an MCP
  server or as JSON lines. A human window can also accept an agent, so
  both can drive one page and see what the other did.

It is the P3 validation of design.md: DOM nodes live in `Pool(Node)`, JS
holds `Handle(Node)`, everything is allocated explicitly, and the engine
only calls C for the platform (SDL2 for windows and input, FreeType for
glyphs, libcurl for HTTP and TLS). Parsing, style, layout, painting,
JavaScript and the agent protocol are Aye.

## Layout of the code

```
browser/
  main.aye        CLI: window mode, `dump`, `screenshot`, `js`, `wpt`,
                  `fuzz`, `gpu-smoke`, `agent`, `mcp`, `connect`, and
                  the internal `--renderer FD`
  url/            URL parsing and resolution (WHATWG subset)
  net/            fetch: file:, data:, http(s) through libcurl, cache
  html/           tokenizer and tree builder (WHATWG subset), entities
  dom/            Node, Document, Pool(Node), queries, mutation; the
                  state of form controls (values, checkedness, focus)
  css/            tokenizer, parser, selectors, cascade, computed style
  layout/         block, inline (line breaking, UAX 14, bidi), lists,
                  tables, flex, grid, floats, positioned and sticky
                  boxes, transforms, framesets, text measurement
  engine/         Page (load, style, layout), Tab (history, scroll),
                  hit testing, find in page, images, default actions
                  and form submission, page scripts (DOM bindings,
                  prelude, event loop)
  image/          PNG (zlib inflate), GIF, JPEG (baseline, progressive,
                  CMYK) and WebP (VP8L, VP8) decoders
  svg/            SVG parsing and rasterizing (paths, shapes, gradients)
  font/           FreeType faces, fallback chain, HarfBuzz shaping
  webfont/        WOFF and WOFF 2 decoding for `@font-face`
  encoding/       WHATWG encodings: windows-1252 and the CJK ones
  paint/          display list, software rasterizer, glyph cache,
                  backgrounds, masks, shadows, PNG
  js/             lexer, parser, interpreter, GC, builtins, host interface
  agent/          snapshot (a11y tree with refs), Markdown, actions,
                  JSON-lines and MCP stdio servers, a window's agents
  ui/             SDL2 window, chrome (address bar, tabs), input, the
                  agent socket (`--agent-socket`, `connect`), Spaces
  sdl/            SDL2's types, shared by `ui/` and `shell/`
  shell/          a window on the engine for native apps: a document
                  built from code, style, layout, paint and input,
                  without `html/`, `js/` or `engine/`
                  (`examples/native/counter`)
  tui/            a cell measurer and a display-list consumer that
                  writes ANSI (`APP --tui`)
  perf/           `DWELLER_TIMING` phase records; local telemetry
  fuzz/           `dweller fuzz`: mutator and fuzz targets (HTML, CSS,
                  URL, JS, images, fonts)
  animation/      CSS transitions and animations: keyframes, easing,
                  interpolation
  audio/          Web Audio: the graph, its nodes, a WAV decoder, SDL
                  output
  csp/            Content Security Policy: parsing and the checks
  gpu/            WebGL 1 and 2 on ANGLE (`docs/webgl.md`)
  idna/           UTS 46 and Punycode for host names
  wasm/           WebAssembly on wasmtime (optional at build time)
  ipc/            the messages between the browser and a renderer
                  process, shared buffers, fd passing
  pageview/       the page half of a window: draw, damage, focus, find
  renderer/       the renderer process and its sandbox
                  (`docs/process-model.md`)
  sessions/       session restore: the saved tabs and their history
  indexeddb/      the IndexedDB store: databases, records, transactions
  serviceworker/  service worker registrations, versions and clients
  tools/          generators, checks and the conformance runners
  tests/          fixtures (HTML/CSS/JS) and golden outputs
```

The Rust tests (`cargo test --test browser`) are in
`tests/browser/<area>.rs`, one file per area; `tests/browser.rs` holds
the shared helpers and one alphabetical `mod` line per file. A new test
goes in the matching area file or in its own
`tests/browser/<area>_<topic>.rs` with one more `mod` line
(`docs/practices/browser.md`, "Put a new Rust test in its own area
file").

### Layers

| Layer | Modules |
|---|---|
| platform | `ui`, `gpu`, `audio`, `font`, `net`, `perf`, `sessions`, `sdl`, `shell`, `tui` |
| render core | `animation`, `css`, `layout`, `paint`, `image`, `svg`, `webfont`, `encoding`, `idna`, `url`, `dom` |
| front end | `html`, `js`, `wasm`, `engine`, `agent`, `pageview`, `renderer` |

A render-core module (and a platform module other than `ui`, the window
shell) imports no front-end module; nothing imports `ui` except the root
files of `browser/`. `browser/tools/check_layers.py` checks it (CI runs
it) and lists the exceptions with the card that removes each.

## Threading model

One thread owns the DOM, the scripts, style, layout and paint of a
page: the main thread of the page's renderer process (the default,
`site`, since Q2.14; also `tab`), or the window's thread with
`DWELLER_PROCESS=single` or `--single-process`; a Space's tabs are always
in renderers (`docs/process-model.md`).
Chromium's rule is the same (`docs/threading_and_tasks.md`: tasks on
sequences, not threads; only the main thread touches the DOM), and the
engine's module-level state (B9) makes any other split a rewrite.

- **Network** is libcurl's multi handle, polled by the loop
  (`net.pumpLoads`); a response becomes a networking task on the page's
  timer queue. No thread waits for a socket.
- **The loop** (`Ui.loop`) runs, in order: input (all pending SDL
  events, then the wheel once), a due frame (relayout and draw), then
  timers and networking tasks until a 50 ms budget is spent
  (`engine.runDueTimersUntil`, TASK_BUDGET_MS); what is still due
  waits for the next iteration, in order. A task is never cut, so an
  iteration's tasks run at most one task over the budget, and a busy page
  delays input by about one budget instead of all its due tasks (the
  timer storm of `window_input_priority`: 694 → 51 ms). The page's own
  scripts run the same way while it loads (`stepPageScripts`). From
  Blink's scheduler (`TaskSchedulingInBlink.md`) only the input queue's
  top priority is taken; its many task queues and frame scheduling
  heuristics are not, until a site shows the need.
- **Image decode** runs on two decode threads
  (`engine/decode-pool.aye`); **raster** stays on the page's thread
  (it draws only the damage since P4.35). Each Worker has a thread of
  its own (`engine/workers/`), and an IO thread wakes the window's loop
  when a renderer's socket is ready (`ui/io-waker.aye`).
- **Spaces** are tabs of the window whose pages run in renderer
  processes (Q2.12e; B9's "a process per Space" was the design until
  2026-11-16).

## Since B9

Features built by the Q steps of `docs/plans/foundations.md`, each with
its card in `docs/plans/cards/`:

- **Renderer processes** (Q2, `docs/process-model.md`). By default (Q2.14)
  each site's pages run in a sandboxed process (`dweller --renderer FD`,
  `renderer/`, `ipc/`), cross-site iframes too (`DWELLER_PROCESS=site`);
  `DWELLER_PROCESS=tab` is one process per tab, and `DWELLER_PROCESS=single`
  or `--single-process` runs the page in the window's process, for
  debugging. The sandbox is seatbelt on macOS
  and Landlock with seccomp on Linux; `DWELLER_NO_SANDBOX=1` turns it
  off with a warning. In a headless run `--processes` (with `--state`)
  adds the renderers' lines. Tests: `tests/browser/window_renderer*.rs`.
- **Session restore** (Q1.9, `sessions/`). A person's window saves its
  tabs and their history to `<profile>/session` (written atomically, at
  most every 500 ms) and restores them at the next start;
  `DWELLER_RESTORE=0` starts fresh and `=1` turns it on in a headless
  run. Tests: `tests/browser/history.rs`.
- **HSTS** (`net/hsts*.aye`). `Strict-Transport-Security` is kept in
  `<profile>/hsts`, beside a preload list (`net/hsts-preload.txt`, from
  `tools/gen_hsts_preload.py`); a known host is upgraded to `https:`.
  Tests: `tests/browser/net.rs`.
- **Content Security Policy** (Q3.6 to Q3.9, `csp/`). Tests:
  `tests/browser/security.rs`, `csp_directives.rs`.
- **WebSocket** (Q5.7, `engine/websocket.js`, `net/socket*.aye`). `ws:`
  and `wss:` over libcurl; a message of at most 16 MiB, at most 255
  sockets a renderer; with renderer processes the connection is the
  browser's (IPC 140 to 143). Tests: `tests/browser/websocket.rs`.
- **EventSource** (Q5.8, `engine/event-source.js`, the parser in
  `engine/event-stream.aye`, `ak.eventStream`). The response is read
  while it runs: a request marked `stream` has no stall limit and no
  preflight (`net/endless-job.aye`), and its parts reach the script
  through a stream task (`engine/stream-turn.aye`, `ak.fetchPart`).
  With renderer processes the browser sends the head and one
  `FetchBody` per part of the held fetch (`ui/send-stream-part.aye`;
  the field `stream` of the IPC message `Fetch`, no new message). In a
  dedicated worker it is a proxy to the page's
  (`engine/workers/worker-event-source.js`). Only `EventSource` uses
  the parts: fetch's `Response.body` and XHR `progress` still get the
  whole body. Tests: `tests/browser/eventsource.rs`.
- **Downloads** (Q5.6, `net/download*.aye`). A response with
  `Content-Disposition: attachment`, or a link with `download`, is
  saved under `DWELLER_DOWNLOADS` (else `~/Downloads`) and the page
  stays; the list is `<profile>/downloads`, shown by `about:downloads`.
  Tests: `tests/browser/downloads.rs`.
- **Permissions** (Q5.12, `engine/permissions.js`,
  `net/permission*.aye`, `ui/permission-*.aye`). Notifications,
  geolocation, camera and microphone: the window asks in a bar under
  the toolbar and keeps the answer per origin in
  `<profile>/permissions`. Tests: `tests/browser/permissions.rs`.
- **IndexedDB** (Q5.11, `indexeddb/`, `engine/idb/*.js`). The
  databases, the records and the order of transactions are the
  browser's, saved in `<profile>/indexeddb/`; the interfaces, keys and
  structured clone are JavaScript in the page's process, which asks
  with one text call (`ak.idb`; IPC 160 to 162 with renderer
  processes). Tests: `tests/browser/indexeddb.rs`.
- **Service workers and the Cache API** (Q5.14, `serviceworker/`,
  `engine/sw/`, `engine/cachestorage/cache.js`). Registrations, versions and clients are
  the browser's, saved in `<profile>/serviceworkers`; the worker's
  script runs in a hidden page of its client's process
  (`engine/worker-page.aye`) and answers
  `fetch` events for the client's subresources and for navigations into
  its scope. `caches` is JavaScript over one reserved IndexedDB
  database per origin. Tests: `tests/browser/serviceworker.rs`,
  `cachestorage.rs`.
- **WebGL** (`gpu/`, `docs/webgl.md`), **WebAssembly** (`wasm/`, on
  wasmtime), **Web Audio** (`audio/`) and **Workers**
  (`engine/workers/`). Tests: `tests/browser/webgl.rs`, `js.rs`,
  `media.rs`.
- **Conformance** (`docs/conformance.md`): `dweller wpt FILE|URL
  [--timeout S]` runs one testharness.js page, `dweller js --test262
  FILE` one test262 file; `tools/conformance.py` runs the areas.

## Identity

`net/` is the one place for the browser's identity: the User-Agent
(the request header, `navigator.userAgent` and `appVersion` in pages
and workers, `net/append-user-agent.aye`) and the UA client hints (the
`Sec-CH-UA*` request headers, `net/client-hint-headers.aye`;
`navigator.userAgentData`, from `net/append-identity-json.aye` through
navigator-id.js). It is what Chrome shows on a Mac, and Dweller names
itself last (`Dweller/` and `DWELLER_VERSION` in the User-Agent, a
`Dweller` brand). `CHROME_MAJOR` follows Chrome stable. The brands
(`net/brand.aye`) are Chromium's list with its GREASE brand, then
Dweller; a brand without a full version gives its major and `.0.0.0`.
`architecture` is the machine the process runs as, which is the build
target's (an x86_64 build under Rosetta runs as x86_64);
`platformVersion` is the macOS version with three parts (`15.5.0`), as
Chrome gives it, and empty off macOS. Only the low-entropy hints are
sent (`Sec-CH-UA`, `-Mobile`, `-Platform`), to trustworthy URLs only,
as Sec-Fetch-*; the high-entropy ones a server asks for with Accept-CH
are not sent yet.

On the wire a request is Chrome's (P1.S4c). Dweller gives libcurl every
header in Chrome's order (`requestHeaders`, `net/http.aye`): the kept
Basic Authorization, the `Sec-CH-UA*` hints, Origin, the request's own
headers and its Content-Type, `Upgrade-Insecure-Requests: 1` (documents),
User-Agent, Accept, `Sec-Fetch-Site`, `-Mode`, `-User`, `-Dest`,
Referer, Accept-Encoding (`gzip, deflate, br, zstd`, which libcurl
decodes), Accept-Language (as `navigator.languages`), Cookie, Priority.
Priority (`net/priority-of.aye`) and the HTTP/2 stream weight
(`net/stream-weight.aye`) follow Blink's load priority of the request's
kind: a document `u=0, i` (weight 256), a sheet or a font `u=0` (256),
a script or a worker `u=1` (220), a fetch `u=1, i` (220), an image,
audio or video `i` (147); libcurl sends Priority on HTTP/2 only, as
Chrome. Accept names only the image formats Dweller decodes: WebP and
SVG of Chrome's list, not AVIF, APNG or JPEG XL. The HTTP/2 frames
(SETTINGS, the windows, pseudo-header order, HEADERS priority) come
from our patches of libcurl and nghttp2 (`third_party/net/README.md`).
A WebSocket handshake (HTTP/1.1) has Chrome's order too
(`net/handshake-lines.aye`, `net/socket-request.aye`).

A redirect's target (`net/redirect-target.aye`) is libcurl's
CURLINFO_REDIRECT_URL but with the Location's user name and password
kept (libcurl 8.23 drops them, 8.7 did not): Fetch needs them, as a
CORS redirect to a URL with credentials fails. The Location is resolved
against the request's URL as libcurl does.

## Scripted window input (`--events`)

Headless tests of the window feed `--events "..."` to the same handler
as SDL's events, one space-separated word at a time, after the first
frame (`browser/ui/script.aye`):

| Word | What it does |
|---|---|
| `key:NAME` | A key down. NAME is a letter or `return`, `escape`, `backspace`, `delete`, `left`, `right`, `up`, `down`, `home`, `end`, `pageup`, `pagedown`, `space`, `tab`, `[` or `]`, or a KeyboardEvent.code (`KeyW`, `ShiftLeft`, `ArrowUp`, `Numpad5`, `F5`). Prefixes `cmd+`, `shift+`, `alt+` and `ctrl+` add modifiers (`key:cmd+f`); `repeat+` makes it an auto-repeated key down. |
| `keyup:NAME` | A key goes up (the same names and prefixes). |
| `text:STRING` | Typed text (`_` stands for a space). |
| `click:X,Y` | A left click at a window point; `click:X,Y,right` (or `middle`) presses another button. |
| `move:X,Y` | The mouse moves there; `move:X,Y,DX,DY` gives the relative motion (SDL's xrel and yrel, what movementX/Y report; without it the motion from the last position). |
| `release:X,Y` | Releases the left button (after a slider drag); `release:X,Y,right` releases another button. |
| `window:NAME` | A window event: `hidden`, `shown`, `blur`, `leave`. |
| `wheel:Y` | A wheel event of SDL's deltas (negative: down); a whole Y is that many notches of a wheel, a fractional one a trackpad's delta (10 px a unit). |
| `wheel:X,Y` | The same with X (positive: right); `,flipped` after Y sets SDL_MOUSEWHEEL_FLIPPED (natural scrolling: the deltas are already inverted). |
| `agents:N` | No event: the words after it wait until agents made N requests (`--agent-socket`, `agents.aye`). |
| `pause:N`, `resume:N`, `stop:N` | The person pauses Space N (`--spaces`, `spaces.aye`), resumes it, or stops it. |
| `frame` | No event: the words after it wait for the next frame (with `--frames`). |
| `painted` | No event: the words after it wait until the page was painted for the first time (the `ui_first_paint` record; with `--frames`). |
| `find:SEL` | No event: the words after it wait until the shown tab's document has an element that matches CSS selector SEL and whose border box is not empty; the centre of that box (a window point) is kept (`script: found SEL at X,Y after N ms` on stderr). |
| `click:found` | A left click at the point `find:` kept (without one: a miss). |
| `until:JS` | No event: the words after it wait until expression JS is truthy in the shown tab's page (`script: until JS after N ms`). |
| `timeout:MS` | How long a later `find:` or `until:` waits (15000 by default); when it passes, `script: miss find:SEL after N ms` (or `until:JS`) and no later word runs. |

SEL and JS are percent-encoded (`%20` a space, `%25` a `%`): a space
ends a word. `--state` prints the tab's state when the window closes,
and `--save FILE.png` writes the last frame.

## Telemetry

The person's window, its Spaces, and any run with `DWELLER_PROFILE`
set (`dump` too) append events to
`<profile>/telemetry/YYYY-MM-DD.jsonl` (the date in UTC; the profile is
`DWELLER_PROFILE`, else `~/.dweller`). Nothing leaves the machine. A
headless test window (`--frames`, `--events`, `--exit-when-idle`) and
`dump` without a profile record nothing. It is off with
`DWELLER_TELEMETRY=0` or a line `telemetry=off` in `<profile>/settings`.
`perf/telemetry.aye` writes it: off, every hook is a test of one
global; on, records go to a fixed 64 KB buffer written out when it
fills, every 5 s from the window's loop, at exit, and from the crash
handler. A day file past 5 MB is renamed to `YYYY-MM-DD-1.jsonl`
(`-2`, ...); at start the oldest files past 30 are deleted. A run
writes an identical record (but its time) once, and at most 5000
records.

Each line is one JSON object: `t` (RFC 3339, UTC, seconds), `ev`, `site`
(the origin of the page whose code ran), and the event's fields:

| `ev` | fields | where |
|------|--------|-------|
| `crash` | `signal` (SIGSEGV, SIGBUS, SIGABRT, SIGFPE, SIGILL), `backtrace` (return addresses as offsets in their file, for `addr2line -e`), `actions` (the last 8 window actions: `key`, `text`, `click`, `wheel`, `resize`) | a signal handler; then the signal's previous action (a sent signal is sent again) |
| `js_error` | `type` (the Error's name, or `(not an Error)` with no message), `message`, `script` (origin of the script's URL), `line` (in the script; 0 unknown) | `engine/script.aye`: uncaught exceptions and unhandled rejections |
| `unsupported` | `feature`: `css_property` (`name` the property), `css_value` (`name` "property: keyword, function() or unit": the first one, or in a math function the one `calc()` cannot evaluate, so `max(0px, env(x))` is `env()`); a property is known when `css.isProperty` (the cascade's longhands and shorthands, logical and `-webkit-` aliases) knows it, `js_global` (a ReferenceError for an undefined global, also when caught), `js_method` (a call of an undefined property: its name) | `css/parser.aye` (dropped declarations, not in `@supports`, not vendor-prefixed, not the UA sheet), `js/interp.aye` |
| `slow_loop` | `ms` (the iteration without its wait), `phases` {`net`, `style`, `layout`, `paint`, `script`, `decode`} in ms, summed from the `DWELLER_TIMING` phases (nested ones overlap); at most three a second | `ui/window.aye` `Ui.loop` |
| `page` | `first_paint_ms` and `load_ms` from the start of the navigation | `engine/tab.aye`, `ui/window.aye` |
| `scroll` | `frames`, `p50_ms`, `p95_ms` of the frames drawn after a scroll, when the page is left | `ui/window.aye` |
| `load_failed` | `kind` (`document`, `stylesheet`, `image`, `script`, `fetch`), `status` (0: no response), `origin` of the resource | `net/net.aye` `request`, `net/loader.aye` background loads |
| `image_decode` | `format` (sniffed, else the response's type), `error`, `origin` of the image | `engine/images.aye` |

Privacy: a record names a site, script or resource by its origin only
(scheme, host, port; never a user name, path, query or fragment).
Messages are cut to 200 bytes on one line and every URL in them is
reduced to its origin; a page that puts its own text in an error message
gets that text recorded. No page text, form value, cookie or header is
recorded.

`python3 browser/tools/telemetry.py summary [--days N] [--profile DIR]`
reads the last N days (default 7), groups the events into issues (an
error's type and message with origins and numbers masked, a feature, a
failed load's kind and status, a decode's format and error, a slow
loop's largest phase, a crash's signal and top frame), and ranks them
by count times sites affected, then lists each site's median first
paint, load and scroll frame times.

### What page scripts read (`DWELLER_READS`)

For the bot checks (Cloudflare, Kasada) that refuse Dweller: with
`DWELLER_READS=1`, each property read on a platform object and each
global name lookup by page script is written to stderr once per
(object kind, name), with the type of the value and the URL (no query)
of the script of the first read:

    reads: Navigator.webdriver -> boolean @ https://example.com/x.js
    reads: global.chrome -> undefined @ https://example.com/x.js
    reads: Navigator.webdriver ?in -> true @ https://example.com/x.js
    reads: Navigator.webdriver ?desc -> undefined @ https://example.com/x.js

A worker writes `reads(worker): `; `daily.py` copies the lines to
`reads.log`. The kind of an object is the interface of the first object
of its prototype chain that the platform made (the prototypes of the
global constructors and the global singletons such as `screen`),
before an object with its own `constructor` (the page's classes, object
literals and arrays end there). Reads by the engine's built-in JS are
not written.

The switch costs nothing on the fast paths: it is checked only on an
inline-cache miss. While it is on, a property cache stays megamorphic
and a global load finds no cached cell, so every read reaches the slow
path once. An engine without the platform's set-up writes nothing.

Not covered: `hasOwnProperty`, `Object.getOwnPropertyNames`, keyed reads
with a number or symbol key, and objects that getters return without
an interface.

## Fuzzing

`dweller fuzz TARGET [--seconds N] [--corpus DIR] [--seed S]` (`fuzz/`)
runs every file of the corpus (default `browser/tests/fuzz/TARGET/`)
once, then for N seconds (default 60) mutates them and parses each
mutant with the target's entry point. A mutant is 1 to 8 stacked
mutations of a corpus file: a bit flip, a random byte inserted, a range
deleted, a splice with another corpus file, or a token from the
target's dictionary inserted. Before each input the binary writes it to
`target/fuzz/TARGET/current`, so a panic or a signal leaves the input
behind. Built with `browser/build.sh --coverage --mode debug` (or
`fuzz.py run TARGET --coverage`, which builds `target/dweller-fuzz-cov`)
it is coverage-guided: it clears the edge counters of `std.coverage`
before each input, ORs the counters (in 8 hit-count buckets) into a
`seen` map after it, and keeps an input that sets a new bit in the
in-memory corpus and as a file in the corpus directory (`--corpus`, else
`target/fuzz/TARGET/corpus`; the file name is the FNV-1a of the bytes).
Parents are drawn from the corpus with the newer of two draws, and every
20 s a line `coverage TARGET: N s, corpus C, edges E/T` is printed.
Without `--coverage` it is blind: the corpus is the seeds. With `--seconds 0` it only runs the corpus, which is how a
single input is replayed.

Targets: `html` parses the input as a document (`html.parse`) and as
the markup of `innerHTML` (`html.parseWith`, no declarative shadow
roots). `css` parses the input as a style sheet (`css.parseSheet`) and
as a `style` attribute (`css.parseInline`), then serializes it as the
CSSOM does: the text before each `{` through `css.selectorText` when it
parses as a selector list, each `prop: value` of the block through
`css.specifiedValue`. `url` resolves the input against a fixed base
(`url.resolve`), parses its `href` again and panics unless that parses
to the same `href` (the serializer is idempotent). `js` parses the
input in a fresh realm as a classic script and as a module
(`Interp.parseCode`, which also resolves scopes) and compiles each that
parses to bytecode (`compileScript` for the script, `compileFunction`
for every function the parse made), without running it, as V8's
`test/fuzzer/parser.cc` does. `image` decodes the input as an `img`
response is decoded (`image.headerSize` for a lazy image, then
`image.decode`, which sniffs PNG, GIF, JPEG, WebP and ICO, with the
page's size limits) and panics when the bitmap is not
`width * height * 4` bytes. `font` turns the input into the file
FreeType reads, as `@font-face` loading does (`webfont.sfntOf`: WOFF
inflated, WOFF 2 through Brotli and the glyf/loca/hmtx transforms).

`python3 browser/tools/fuzz.py run TARGET --minutes M [--coverage]`
drives a safe build (`target/dweller-fuzz`, built by `browser/build.sh` when
missing): it restarts the binary after each crash, keeps the first
input of each unique crash (by the panic's `file:line:col`, else the
signal) as `target/fuzz/TARGET/crashes/<hash>` with `<hash>.txt` (the
panic), minimizes it by deleting byte ranges (at most 300 tries) into
`<hash>.min`, and prints one line per unique crash. Exit 0 without a
crash, 1 with one. Run it through `scripts/capped.sh`.

A new target is one file in `fuzz/`: a dictionary, a function
`fn(Allocator, []u8) AllocError!void` that parses the input, and a
`Target` value, listed in `fuzz/targets.aye`; its seed corpus goes in
`browser/tests/fuzz/<target>/` (text files under 4 KB; binary files
under 64 KB, at most 50 and 1 MB per format).

## Milestones

Same rules as `milestones.md`: tests first; a milestone is done when its
acceptance tests pass. Tests run headless and offline (`file:` fixtures
and a local test server), so CI needs no network and no display.

**Status.** B1–B7 and B9 are done; B8 is under way:

| | State | Tests (`cargo test --test browser`) |
|---|---|---|
| B1 fetch, HTML, DOM | done | 31 `dump --tree`/`--text` fixtures, `data:`, `http:` (local server) |
| B2 CSS and style | done | 25 `dump --style` fixtures |
| B3 layout | done | 31 `dump --layout` fixtures (fixed font), system-font check |
| B4 paint and window | done | 13 golden PNGs, PNG checks, headless window tests |
| B5 forms and images | done | form sessions over HTTP, window form scripts, image decoder unit tests, form and image screenshots |
| B6 JavaScript | done | 212 conformance scripts (`dweller js`), 30 DOM fixtures (`dump --tree --js`, also under GC stress), a to-do app session, window script test, GC unit tests |
| B7 agent interface | done | 17 snapshot/Markdown fixtures, session and MCP transcripts (with `eval` and `wait`), shared-window sessions over its socket (JSON lines, MCP through `dweller connect`, pause, pointing, tabs) |
| B8 the real web | in progress | net over the local server (`net_http`, the `net_cookies` and `base` agent sessions), HTML/CSS fixtures (templates, quirks, hints, `var()`/`calc()`, at-rules, `@import`), layout fixtures of site shapes (floats, positioned boxes, grid, `details`), hit testing by layer (`window_hit_layers`), JS conformance scripts for generators, async, Symbol, the web APIs and ES modules (231–237, 242–245), DOM fixtures for module scripts, layout queries, Shadow DOM, custom elements, `MutationObserver` and Web Animations, background image loads (`net/bg_images.html`, `net/bg_image_events.html`), BigInt and property descriptor scripts (246–250), `fetch`/XHR methods and a failed image over the local server (`net/fetch_methods.html`, `net/xhr_methods.html`, `net/failed_image_once.html`), session history (`jsdom/history.html`, the `history` and `history_paths` agent sessions), Reflect, `setPrototypeOf` and Map/Set scripts (251–254), DOM fixtures for the body mixin, DOMParser, `IntersectionObserverEntry`, the virtual clock and endless feeds, replaced sizing layout fixtures (`replaced_sizing`, `replaced_minmax`) |
| B9 agents without disturbing the user | done (P9, Spaces by default, 2026-10-17) | R1, R3: `window_spaces` `isolation` (agents act in their own tabs; the person's tab, scroll, selection, focus, field text and page height stay); R2: `window_spaces` (sessions in Spaces), `window_spaces_responsive` (`loop_max_ms` under 50 while agents load and `eval` for 1.5 s), `window_spaces_crash` (a killed renderer fails only its tab; a killed window ends its renderers); R4: `window_spaces_parallel` (three agents in three Spaces navigate, type and read at once, each one's answers equal its answers alone; pausing one leaves the others working; the person's strip keeps one tab); R6 control: `window_spaces_control` (two agents: pause, resume and stop one while the other works; `spaces`, a done Space attached to, `space_close`) and the `spaces/` sessions `pause`, `pointing`, `attach`; R6 chips: `window_spaces_chips` (pause and stop from a Space's chip, its state and last action, the golden `browser/tests/ui/spaces_chips.png`); R6 watching: `window_spaces_watch` (a click on a Space's chip shows its green page in the window's page area, `loop_max_ms` under 50); R6 take over: `window_spaces_takeover` and the `spaces/` session `takeover` (the person's click takes a tab, the agent's acting commands fail, the other Space goes on, `handback:1` gives it back); R5: `window_spaces_logins` (a shared Space sends the person's cookies and the person's page sees the Space's cookie and `localStorage` item; an isolated Space sees and shares none) |

All the front ends share `engine/`: the window, `screenshot` and the
agent sessions load pages through `engine.load` and keep history in a
`Tab`. What remains:

- **B8:** event listeners on another frame's nodes, moving nodes
  between documents, one joint session history for a tab and its
  frames (a frame's `history.length` counts only its own entries);
  calendar, color and file pickers, `datalist`; rotations and skews
  other than quarter turns are not drawn; sticky only against the viewport; no AVIF;
  page loads are slow on big sites (in progress), and so is the JS
  interpreter (in progress). The list of public sites is in
  [`docs/browser-sites.md`](browser-sites.md), their expected state in
  `browser/tools/sites.json` (22 sites, 2026-10-08: 16 ✅, 4 ⚠️, 2
  excluded, both bot walls; the run of 2026-10-06, before the work
  below, had 8 ✅, 7 ⚠️, 5 ❌ of 20).

The remaining work, in phases and steps, is in
[`docs/plans/browser.md`](plans/browser.md). Since 2026-10-15 it goes
foundations first, in three layers: (0) the core architecture (an async
event loop and networking, an incremental rendering pipeline for the
window, the threading model; the agent Spaces of B9 alongside), measured
by interactivity and first-paint criteria and a CI perf gate; (1) the
components, measured by the standard conformance suites (WPT, test262)
in a per-area table, `docs/conformance.md`; (2) real sites (the list
below and the sites the user uses) as the final check rather than the
driver.

The compiler gaps the browser met, and which of them M9.5/M9.6 fixed,
are in `browser/COMPILER_GAPS.md`.

### B1: Fetch, HTML, DOM, text

- URL parsing and relative resolution; fetch for `file:`, `data:`,
  `http:` and `https:` (libcurl), with redirects and charset sniffing
  (UTF-8 and Latin-1).
- HTML tokenizer (data, tags, attributes, comments, doctype, character
  references, raw text for `script`/`style`, RCDATA for `title`/
  `textarea`) and a tree builder with implied `html`/`head`/`body`,
  void elements, auto-closing `p`/`li`/`td`/... and misnested formatting
  tags handled simply. It never fails.
- DOM in `Pool(Node)`: elements, text, comments; attributes;
  `getElementById`, `getElementsByTagName`, parent/children/siblings.
- **Acceptance:** `dweller dump --tree FILE` and `dweller dump --text
  FILE` golden tests on 20 fixtures, including malformed HTML.

### B2: CSS and style

- CSS tokenizer and parser (rules, declarations, `@media` with
  `screen`/width conditions, other at-rules skipped).
- Selectors: type, `.class`, `#id`, `*`, attribute (`[a]`, `[a=v]`),
  descendant, child, sibling combinators, `:first-child`, `:last-child`,
  `:not()`, `:hover`, `:link`, lists.
- Cascade with specificity, `!important`, inline `style`, a UA
  stylesheet, inheritance, `inherit`/`initial`.
- Computed values: display, position (static, relative, absolute,
  fixed; sticky as relative), float, clear, z-index, color,
  background-color, font-size/weight/style/family, line-height,
  margin/padding/border (widths, colors, styles), width/height/min/max,
  text-align, text-decoration, white-space, list-style-type, visibility,
  overflow; units px, em, rem, %, vw/vh, named and hex/rgb() colors.
- Adding a longhand: append one `Property { ... }` line to the end of
  `PROPERTIES` (`browser/css/css.aye`), then run
  `python3 browser/tools/gen_property_ids.py`. Its id is its position, its
  constant its name in upper case (`border-collapse` is
  `css.BORDER_COLLAPSE`), both in the generated `css/property-ids.aye`. Two
  branches that each add one conflict only on that last line of the table
  (keep both) and in the generated file (regenerate). CI runs it with
  `--check`.
- **Acceptance:** `dweller dump --style` golden tests.

### B3: Layout

- Block formatting (margins with collapsing between siblings), inline
  formatting with line breaking and `white-space`, `text-align`, list
  markers, `<br>`, `<hr>`, replaced elements with intrinsic size
  (`img` placeholder boxes), simple tables (auto column widths), simple
  flexbox (row/column, gap, justify-content, align-items, flex-grow).
- Text measurement through FreeType with a bundled-path fallback font;
  headless tests use a fixed-metric font so goldens are stable.
- **Acceptance:** `dweller dump --layout` golden tests (box tree with
  coordinates).

### B4: Paint and window

- Display list (rects, borders, text runs, images); software rasterizer
  into an RGBA buffer with alpha-blended glyphs from a glyph cache.
- `dweller screenshot FILE -o out.png` (PNG encoder in Aye).
- SDL2 window: address bar, back/forward/reload, scrolling (wheel and
  keys), hover cursor on links, clicking links, window resize, Cmd+L,
  Cmd+[ and Cmd+], find in page (Cmd+F).
- Window input (`ui/window.aye` `wheel`, `flushWheel`): wheel and
  trackpad deltas as macOS gives them. SDL's fractional deltas come from
  a precise device (trackpad, Magic Mouse: NSEvent `deltaY`, which is
  `scrollingDeltaY` / 10) and scroll 10 px a unit, with the momentum
  events macOS sends (no smoothing of our own); a whole delta is a wheel
  notch of 40 px, unless a fractional one came within 500 ms. The sign
  already follows the system's scrolling direction (natural scrolling
  sets `SDL_MOUSEWHEEL_FLIPPED` on deltas SDL inverted already), so it
  is not flipped again. X scrolls a wide page sideways; Y scrolls the
  frame under the mouse, else the page. The wheel events of one loop
  iteration are summed: one `wheel` event at the element under the
  mouse (deltaMode 0, CSS px, positive right and down; canceling it
  stops the scroll, but listeners of the window, document, root and
  body are passive by default), one scroll, one repaint without layout.
- **Acceptance:** screenshot golden tests compared by pixel hash; a
  manual checklist run once per milestone for the window.
- Done: `dweller screenshot FILE|URL -o out.png [--width W] [--height
  H] [--font fixed|system] [--full] [--wait-class NAME] [--scale S]` and `dweller [open] FILE|URL`.
  Golden PNGs (`browser/tests/paint/`, fixed font, compared byte for
  byte), PNG checks, and headless window tests (SDL's dummy driver,
  `--frames N` with scripted `--events`, `--state`, `--save`; see
  "Scripted window input" above). The interactive checks are in
  `docs/browser-manual-checklist.md`. Simplifications: positioned boxes
  are painted after the rest of their layer in z-index order (negative
  ones first) and hit testing searches in the reverse order (since B8
  opacity, filters and transforms make layers too, and overflow clips
  follow `border-radius`),
  the 3-D border styles are solid, and the style sheets are parsed again
  when the window is resized.

### B5: Forms and images

- `input` (text, password, checkbox, radio, submit), `button`,
  `textarea`, `select`; focus and keyboard editing; form submission by
  GET and POST (urlencoded).
- Images: PNG (zlib inflate in Aye) and GIF first frame; JPEG through
  a later milestone.
- **Acceptance:** a fixture form submitted to the local test server
  produces the expected request; image fixtures render to golden
  screenshots.
- Done:
  - *State* (`dom/controls.aye`): one place for what the window, the
    agent and scripts share: `doc.controls` keyed by node (a field's
    value and dirty flag, checkedness, the selectedness of options, the
    caret and selection, a field's scroll offset) and the focus.
    Attributes keep the defaults; a reset forgets the state. Functions:
    `dom.valueOf`/`setValue`, `isChecked`/`setChecked` (radio groups
    exclusive), `selectedOption`/`selectOption`/`isSelected`/
    `selectedIndex`, `formOwner`, `isDisabled` (fieldsets, optgroups),
    `resetForm`, and editing (`insertText`, `deleteBackward`,
    `deleteForward`, `moveCaret`, `selectAll`, `setCaret`). CSS matches
    `:checked`, `:disabled`, `:enabled` and `:focus` against it.
  - *Default actions* (`engine/forms.aye`), for the event loop to call
    after dispatching (unless the default was prevented):
    `engine.activate(page, node)` returns what the caller does next:
    `Follow { target }` (a link), `Submit { form, submitter }` (fire
    `submit`, then `engine.submitForm`), `OpenSelect { el }`, `Changed`
    (a checkbox, radio button, reset button, label, summary, or the
    focus moved: style and lay out again) or `Nothing`.
    `engine.implicitSubmit(page, field)` is Enter in a text field (the
    first submit button, or no button when the form has one field).
    `engine.submitForm` builds the request: GET (fields in the query)
    or POST as application/x-www-form-urlencoded, multipart/form-data
    (a fixed boundary; file inputs send an empty file) or text/plain;
    `formaction`, `formmethod`, `formenctype`; the submitter's name and
    value, an image button's `x`/`y`. `engine.navigateTo(tab, sub)`
    loads it (POST through `net.fetchWith` with a body and
    `Content-Type`; a redirect after a POST continues with a GET). The
    history keeps URLs only: going back to a POST result loads it by
    GET. Focus: `setFocus`, `nextFocus` (Tab order with `tabindex`).
  - *Layout and paint* (`layout/controls.aye`): text fields, selects and
    input buttons are inline-blocks with generated text (bullets for a
    password, the placeholder in gray, the selected option's label);
    `size`, `cols`, `rows` give default sizes; a `select` with
    `multiple` or `size` > 1 is a list box with its selected options
    highlighted; a `textarea` wraps; text fields scroll to their caret;
    checkboxes and radio buttons are drawn replaced boxes; disabled
    controls are gray (UA sheet). `fieldset`/`legend` are plain blocks
    with a border (the legend does not sit on the border).
    Vertical centring (`layout/center-control.aye`, after Blink's
    `-internal-align-content-block: center` in `html.css` and
    `AlignBlockContent` in `block_layout_algorithm_utils.cc`): a text
    field, an input button and a `button` laid out as a block container
    move their content down by half the free height of the content box;
    a text field also centres a line taller than the box (unsafe), a
    button only shifts down (safe). A text field with `display: flex` or
    `grid` is still a block container, as Blink's
    `LayoutTextControlSingleLine` is a block flow; a flex or grid
    `button` keeps the flex/grid rules.
    Text-field width (`layout/text-field-width.aye`, after Blink's
    `TextFieldIntrinsicInlineSize` in `layout_box.cc`,
    `GetAvgCharWidth` and `HasValidAvgCharWidth` in
    `forms/layout_text_control.cc`, and `simple_font_data.cc`): with
    `width: auto` the content width is `ceil(c * size + max(0,
    round(ascent) - c))`, `c` the larger of the advance of `x` and its
    rounding (macOS's average and maximum character widths); a first
    family on Blink's invalid-average-width list uses `size` times the
    advance of `0`. A block-level control (`display: block`, or a text
    field with `display: flex`) keeps this width instead of filling its
    containing block, as a flex item does.
    Buttons (`layout/fit-content.aye`, after `html.css` and Blink's
    `ShouldBlockContainerChildStretchAutoInlineSize` in `space_utils.cc`,
    used by `block_layout_algorithm.cc`): `button`, input buttons,
    `select` and `input type=color` are `box-sizing: border-box` in the
    UA sheet, so `height` and `min-height` include the border and
    padding; a block-level `button` or input button with `width: auto`
    is shrink-to-fit instead of filling its containing block.
    Other replaced controls keep their own size at any display (after
    `html.css` and `SliderIntrinsicInlineSize` / `ThemePartIntrinsicSize`
    in `core/layout/layout_box.cc`): checkbox and radio 13 x 13 with
    margins `3px 3px 3px 4px` and `3px 3px 0 5px`, range 129 x 16 with a
    `2px` margin, color `50px` x `27px` border box with a `1px` border
    and `1px 2px` padding, progress `10em` x `1em` and meter `5em` x
    `1em` (160 x 16 and 80 x 16 at 16 px); the baseline of a checkbox or
    radio button is its bottom border edge (`AdjustCheckboxStyle` and
    `AdjustRadioStyle` in `core/layout/layout_theme.cc`).
    Borders and their paint (`css/ua.aye`, `css/fix-appearance.aye`,
    `paint/themed-control.aye`, after `html.css`, `IsControlStyled` in
    `core/layout/layout_theme.cc`, `ThemePainterDefault` in
    `core/paint/theme_painter_default.cc` and `PaintTextField` /
    `PaintButton` in `ui/native_theme/native_theme_base.cc`): text
    fields have a `2px inset` border and buttons `2px outset
    ButtonBorder`, which layout uses; `textarea` and `select` keep `1px
    solid`. The four controls are `appearance: auto`; an author
    declaration of a background, border, border radius, border image or
    box shadow makes it `none` (Blink keeps `auto` as the computed value
    and changes only the used appearance). With `auto` the border box is
    painted as Chrome's theme instead of the CSS background and border:
    a fill rounded by 2 px and a 1 px ring in the border color (outer
    radius 2.5 px, inner 1.5 px), the same for every control; with
    `none` the CSS border is painted (inset and outset as solid).
  - *Window* (`ui/forms.aye`): click, Tab and Shift+Tab focus; a focus
    ring; typing (SDL text input, so IME and UTF-8), Backspace, Delete,
    arrows, Home/End, Shift to select, Cmd+A/C/X/V (SDL clipboard);
    Enter submits (a new line in a `textarea`), Space toggles and
    presses; a `select` opens a dropdown over the page (arrows, Enter,
    Escape, clicks). `--state` adds the focused element and its value.
  - *Agent*: `click` on a submit button and `type` with `submit` submit
    for real; `type`, `select`, `press` and the snapshot use the same
    state as the window.
  - *Images* (`image/`, `engine/images.aye`): PNG (inflate with stored,
    fixed and dynamic Huffman blocks; every color type and bit depth,
    `PLTE`, `tRNS`, Adam7), GIF (first frame, LZW, transparency,
    interlace), baseline JPEG (Huffman, IDCT, YCbCr, chroma
    subsampling, restart markers). Images are fetched once per URL
    (relative, `data:`) before each layout for elements that have none
    yet; the natural size and aspect ratio feed layout (`width`/`height`
    attributes and CSS), and paint scales them (bilinear, alpha
    blended). `srcset`, background images and progressive JPEG came
    in B8; not yet: animation.
  - Tests: `agent_forms_http` (sessions over the local server's
    `/echo`, which shows the request), `window_forms`, `fill_form`,
    the `image` module's decoder tests (PngSuite-like fixtures made by
    `browser/tests/image/make_fixtures.py`), the `paint/forms`,
    `paint/decoded` and `layout/images` goldens.

### B6: JavaScript

- Lexer, parser and tree-walking interpreter for an ES5 core plus
  `let`/`const`, arrow functions, template literals, classes,
  destructuring (simple), spread, `for...of`; closures, prototypes,
  exceptions; `Object`, `Array`, `String`, `Number`, `Math`, `JSON`,
  `Date.now`, `console`.
- Mark-and-sweep GC over the interpreter's own heap.
- DOM bindings following design.md's JS boundary: wrappers hold
  `Handle(Node)` and a `js_refs` count. `document.getElementById`,
  `querySelector(All)`, `createElement`, `appendChild`,
  `removeChild`, `textContent`, `innerHTML` (set), `setAttribute`,
  `classList`, `style.*`, `addEventListener` (click, input, submit,
  keydown, DOMContentLoaded, load), `setTimeout`, `fetch` (simple).
- **Acceptance:** a JS conformance suite of 150 small scripts with
  golden console output; DOM fixtures whose `dump --tree` after scripts
  matches goldens; a to-do app fixture that works in the window.

**The engine core (done).** `dweller js FILE` runs a
script; `browser/tests/js/` holds the conformance scripts with Node's
output as goldens.

- *Pipeline:* tokens (all up front) → AST in one `List(Node)` per engine
  → a resolver that gives every variable an environment slot (`depth`,
  `slot`) → the bytecode compiler and VM (`js/compiler.aye`, `js/vm.aye`,
  `js/BYTECODE.md`), the only execution path since P4.78e (the
  tree-walking interpreter is gone; a construct the compiler does not
  handle is a SyntaxError naming it). Exceptions are the Aye error
  `JsError.Thrown` (the value in `Interp.exception`), so they pass through
  native functions with `try`.
- *Strings:* WTF-8 bytes (UTF-8 that can hold lone surrogates) with the
  UTF-16 length cached, as decided in design.md: the DOM and the engine
  share UTF-8, and `length`, `charCodeAt` and indices follow UTF-16.
  ASCII strings index their bytes; others are decoded when an operation
  needs positions. String comparison is by bytes (code point order,
  which differs from UTF-16 order only between astral characters and
  U+E000..U+FFFF). A concatenation of 64 bytes or more makes a rope that
  is copied flat only when its bytes are needed, so `s += x` in a loop
  is linear.
- *Heap and GC:* objects, strings and environments are `u32` indices into
  three lists with free lists; mark and sweep from the roots (global
  object, intrinsics, environments, the value stack, frames, pending
  exception and return value, host roots), every 2× live allocations.
  A value held across an allocation must be on the interpreter's stack
  (calls take `[f, this, args...]` from it). `DWELLER_JS_GC=stress`
  collects at every allocation to check that discipline.
- *Console echo:* headless test windows keep the console off stderr; `DWELLER_CONSOLE=1` keeps it there too (used by `browser/tools/game_check.py`).
- *Host interface:* native functions are a table of `fn(*mut Interp,
  Args) JsError!Value`; `Interp.newHostObject(proto, tag, index,
  generation)` makes a wrapper that holds a `Handle(Node)` as three
  integers, and `Interp.host: ?dyn Host` gets `finalize(tag, index,
  generation)` when the collector frees one (the `js_refs` decrement).
  `addRoot`/`removeRoot` keep values (event listeners) alive.
- *Generators and async functions* (B8, `js/coroutine.aye`): a call
  that can stop in the middle of the tree walk runs on a `std.coro`
  coroutine (a C stack of its own, M12; a thread and two channels
  before), with its own value stack and frames, on the engine's thread. Promise
  and the job queue are the engine's (`js/lib.aye`, `Interp.queueJob`);
  `await` hands the value to a driver written in JavaScript that resumes
  the coroutine when the promise settles; `for await` and async
  generators go through the same driver.
- *Not yet:* time zones (local time is UTC), full
  Unicode case mapping and normalization. (`BigInt64Array` and
  `BigUint64Array` exist, and every view of an `ArrayBuffer` reads and
  writes the same bytes, `js/typed.aye`.)
  A plain function call gets `this === undefined` (strict-mode rule);
  a script's top-level `this` is the global object, and top-level
  `var`/`function` are properties of it. HTML-like comments (`<!--`,
  and `-->` first on a line) are comments, as in classic scripts.

**Pages (done).** `engine/script.aye` gives every page an engine
(`Page.script`) when scripting is on: the window and the agent turn it
on (`--no-js` turns it off), `dump` with `--js`.

- *Loading:* after the parse, the `script` elements run in document
  order (inline, or `src` fetched relative to the page); external
  `defer` and `async` scripts run after the others (async as defer);
  module scripts run with the deferred ones (B8, below), data types are
  skipped; then DOMContentLoaded
  (`readyState` "interactive") and load ("complete"). An uncaught
  exception is a console message and the next script runs; so is a
  promise still rejected with no handler at the end of a microtask
  checkpoint ("Uncaught (in promise) ..."). With
  scripts on, `noscript` is `display: none` (a UA rule).
- *Bindings:* a node's wrapper is a host object holding its
  `Handle(Node)`, one per node (`Script.wrappers`), each counting in
  the node's `js_refs` (also the `style` and `dataset` objects). A
  collected wrapper decrements it (`Host.finalize`), and a tree out of
  the document is freed once no node of it is held
  (`Document.releaseIfUnused`). The collector asks the host to keep
  alive (`Host.trace`) the wrappers of nodes in the document and in any
  tree a reachable wrapper is in, so listeners and expando properties
  last as long as their nodes. A stale handle is a TypeError, never a
  use after free. Natives (`dom_api.aye`): Node (tree, text,
  `appendChild`/`insertBefore`/`removeChild`/`replaceChild`/`remove`,
  `cloneNode`, `contains`), Element (attributes, `id`, `className`,
  `innerHTML` get/set through the HTML parser with the context's table
  or select wrapping, `outerHTML`, `children`, `matches`, `closest`,
  `querySelector(All)` through the CSS selector matcher,
  `getElementsBy*`), Document (`body`, `head`, `title` get/set,
  `readyState`, `activeElement`, `currentScript`, `create*`), and form
  state through `doc.controls` (`value`, `checked`, `selected`,
  `selectedIndex`, focus). `style.camelCase` and `dataset.camelCase`
  are named host properties (`Host.getNamed`/`setNamed`) over the
  `style` and `data-*` attributes. `childNodes`, `children`,
  `getElementsBy*` and `options` are live lists (B8, `lists.aye`);
  `querySelectorAll` gives an array made at the call.
- *Prelude* (`prelude.aye`, JavaScript): EventTarget with capture,
  target (capturing listeners first) and bubble phases through the
  window, `once`, `stopPropagation`, `stopImmediatePropagation`,
  `preventDefault`; Event, CustomEvent, MouseEvent, KeyboardEvent,
  FocusEvent, InputEvent; `onclick`-style properties and attributes
  (compiled when first needed, last writer wins, `return false`
  cancels); `append`/`prepend`/`before`/`after`/`replaceWith`,
  `insertAdjacentHTML`, `classList`, reflected attributes, `click()`
  (the click event, then `engine.activate` unless canceled), `focus()`;
  timers, `requestAnimationFrame`, `queueMicrotask`, `location`
  (setting it navigates after the script returns), `history` (session
  history in B8, below),
  `localStorage` and `sessionStorage` (Web Storage, B8 below), `alert`/`confirm`/`prompt` (console messages, never
  blocking), microtasks (the engine's job queue, which Promise uses),
  and `fetch` (synchronous underneath, settling in a microtask;
  `text()`, `json()`, an aborted `signal`; methods and bodies in B8,
  below).
- *More web APIs* (B8, prelude): `URL` and `URLSearchParams` (parsed
  by `url/`), `atob`/`btoa`, `TextEncoder`/`TextDecoder` (UTF-8),
  `EventTarget` as a constructor, `AbortController`/`AbortSignal`,
  `matchMedia` (the CSS media queries against the viewport),
  `XMLHttpRequest` (on the same fetch; any method, B8 below),
  `crypto.getRandomValues` and `randomUUID` (from `Math.random`), `requestIdleCallback`,
  `reportError`, `Image`, `Option`, `origin`, and `customElements`
  (B8, below). Observer entries are `IntersectionObserverEntry` objects
  (a global, values in prototype getters), so a feature test finds it
  and does not install a polyfill (`jsdom/intersection_observer_entry.html`).
  `IntersectionObserver` checks its targets against the layout and the
  scroll offsets (`engine/geometry.aye`), so content below the fold is
  not intersecting until scrolled into view; `ResizeObserver` reports
  each target once. `loading="lazy"` images and iframes load at once,
  as if in view.
- *Event loop:* timers (ordered by due time, then by scheduling) and
  microtasks after every task. Time is virtual for `dump` and the agent
  (the loop jumps to the next timer, and inside a task the clock moves
  1 ms per million steps, so a scheduler that runs until `Date.now()`
  passes a deadline yields; `STEPS_PER_MS`, `engine/script.aye`;
  `dump --js` runs until no timer is
  left, at most 30 s of page time) and real in the window, whose
  `SDL_WaitEventTimeout` wakes for the next timer. Clicks and keys
  (window, agent) fire their events first and skip the default action
  when canceled; checkbox toggles fire `input` and `change`; a submit
  fires `submit`. A scroll of the window by the user, an agent or a
  script fires `scroll` at the document (bubbling to the window) as a
  task; the agent's viewport follows a script's `scrollTo`.
- *Scrolling through for dumps:* `dump --js` (every mode, `--md` and
  `--a11y` too) then scrolls through the page as a reader would, so
  that what scripts load when it comes into view (observed sections,
  lazy images, infinite lists) is in the dump
  (`engine.scrollThrough`): 500 ms of page time where the page is.
  Only a page that listens for the window's or document's `scroll` or
  observes intersections (`watches_scroll`) is then stepped down, one
  viewport height at a time (firing `scroll`) with 500 ms after each,
  until the bottom is shown and the document stopped growing, after 2
  growth rounds, or after 20 steps (`--scroll-steps N`; `--no-scroll`
  turns it off). A growth round is a step after which the content
  changed and the document is at least half a viewport taller
  (`SCROLL_GROWTH_ROUNDS`): an endless feed stops there, since a dump
  reads what a reader sees near the top (youtube-search loaded ~10 more
  pages of results before; `jsdom/endless_feed.html`), while a page that
  loads its lazy content once still scrolls to the bottom. After a
  step that changed no text or element (`contentSignature`), it stops
  if nothing changed since the load; else it jumps once to the bottom
  (where an infinite list loads more) and stops if that changed
  nothing either.
  The window then goes back to the top at once, without the page
  reacting, so content it would drop out of view stays in the dump. It
  is deterministic (virtual time). The agent's `read` and `snapshot` do not scroll:
  an agent scrolls with `scroll`, then `wait`. After scripts changed the document (`domVersion`),
  the front end styles (style sheets parsed again) and lays out again;
  a navigation they asked for (`takeNavigation`) happens then.
- *Console:* messages ("[log] ...", "[error] Uncaught ...") go to
  stderr for `dump --js` and the window, and with the agent's
  responses (`console`).
- *Stack:* page scripts run on the main thread, so a task may use 5 MB
  of its stack and nest 3000 calls (a RangeError beyond).
- *Budget:* a task (a script, a timer callback, an event, the
  microtasks of a checkpoint) that uses more than 100M steps (in the
  window also 2 s of processor time; on the virtual clock steps alone,
  so where a task ends does not depend on the machine's load, with a
  120 s backstop) ends with a console error, which no `catch` or
  `finally` sees.

### B7: Agent interface

- `dweller agent`: JSON lines on stdio. Commands: `navigate`, `back`,
  `forward`, `reload`, `snapshot` (accessibility tree with refs, roles,
  names, values, states), `read` (Markdown of the main content with
  link refs), `click`, `type`, `select`, `press`, `scroll`, `eval`,
  `screenshot`, `wait` (for load or a selector), `tabs`.
- `dweller mcp`: the same commands as MCP tools over stdio JSON-RPC.
- `dweller --agent-socket PATH` with the window: each agent works in a
  Space of its own (tabs in renderer processes, at most 8) and
  the person watches, pauses, stops or takes over a Space.
  `dweller connect PATH [--mcp]` bridges stdio to that socket, so an
  MCP client can drive the window a person sees.
- **Acceptance:** scripted agent sessions over fixtures (fill and submit
  a form, follow a link by ref, read a JS-rendered list) with golden
  transcripts; an MCP handshake and `tools/list` golden.
- The protocol is in `docs/agent-protocol.md`. Done so far: snapshot,
  read, navigation, click, type, select, press, scroll, find, `eval`
  and `wait` (scripts run; actions fire their events), `dump --a11y`
  and `dump --md` (`--js` to run scripts).
- The shared window (`ui/agents.aye`, `ui/socket.aye`, `ui/tabs.aye`,
  `agent/shared.aye`): the window polls a non-blocking Unix socket
  between its events; a connection starts with the token of
  `PATH.token`, and since B9 its page commands go to the renderer of
  its Space's tab, while the window answers the tab and Space commands
  itself (before B9 requests ran on the window's thread, each tab an
  agent session laid out with the window's fonts). Tabs (Cmd+T, Cmd+W,
  Cmd+1..9, a tab strip) and the commands `tabs`, `tab_new`,
  `tab_select`, `tab_close` (an agent can work in a background tab);
  visible activity (a fading outline with the ref, an `AI` badge, the
  status line); pause (button, Cmd+Shift+P: actions fail with "paused
  by user"); Cmd+Shift+K sends a `user_pointed` event, and
  `user_context` returns the selection, the hovered and focused refs,
  the scroll offset and the URL. `wait` takes real time there.

### B8: The real web

- HTTPS sites render readably and agents can operate them: a fixed list
  of public pages (example.com, a Wikipedia article, Hacker News, a
  documentation site) checked manually and recorded in
  [`docs/browser-sites.md`](browser-sites.md); cookies, gzip, `<meta charset>`, `<base>`,
  `<noscript>`.
- Done so far:
  - *Net* (`net/session.aye`, `net/cookies.aye`, `net/http.aye`): one
    session per process with one libcurl handle (connections, TLS
    sessions and DNS kept), gzip/deflate/br, a cookie jar (Domain, Path,
    Expires, Max-Age, Secure, HttpOnly, SameSite, `__Secure-`/`__Host-`,
    the public suffix list; kept in the profile directory, below;
    `document.cookie` reads and writes it; SameSite and third parties
    below), a subresource cache,
    redirects followed by hand (each hop stores its cookies), Accept by
    kind, Accept-Language, Referer (strict-origin-when-cross-origin), a
    User-Agent with "Dweller" (also `navigator.userAgent`), 32 MB / 16
    MB size limits. TLS (`net/set-tls.aye`, Q3.4): peer and host
    verification, TLS 1.2 or later and libcurl's built-in CA store, set
    on every request; a certificate that is expired, self-signed or from
    an unknown issuer, or for another host, or a server without TLS 1.2,
    gives a top-level navigation the "Your connection is not private"
    page with the host and the reason (in a window a bar offers Advanced,
    then "Proceed to HOST (unsafe)", which allows that certificate's key
    for the run, `ui/press-cert.aye`, `net/allow-cert.aye`; a host with
    HSTS gets no bar), the agent's
    navigate a failure with the reason, and frames, subresources, fetch
    and XHR a network error. `<base href>` for links, forms, images,
    sheets, scripts, `fetch` and `location`. A page's images, sheets and
    scripts are fetched concurrently (libcurl multi, 6 connections per
    host). The `<meta charset>` prescan follows WHATWG's (all the labels
    of windows-1252 and UTF-8). Background loads (`net/loader.aye`)
    share one multi handle driven by the main thread between tasks.
  - *Cookies: SameSite, third parties, credentials* (P10.21,
    `net/cookies.aye`, `net/psl.aye`): RFC 6265bis, kept simple.
    `SameSite=Strict|Lax|None` is parsed; a cookie without it (or with
    an unknown value) is Lax; `None` without `Secure` is rejected. A
    `Domain` that is a public suffix (`co.uk`, `github.io`, `com`) is
    rejected unless it is the host itself (then host-only); name and
    value over 4096 bytes are rejected. The public suffix list is
    Mozilla's, pinned (`net/psl.txt`: VERSION 2026-10-07_07-28-19_UTC,
    COMMIT 3929462652695bad04f0a27afb600974014a3c8b, MPL 2.0; both
    sections, punycode, sorted) and embedded with `@embedFile`; a rule
    is found by binary search over the bytes. `python3 -I
    browser/tools/gen_psl.py public_suffix_list.dat` makes the file from
    a newer list. A site is a host's registrable domain (the host itself
    when it has none: an IP address, `localhost`); schemes are not
    compared. Each request (each hop of a redirect) has a context
    (`contextOf`): a top-level navigation is same-site unless its
    initiator (the page that navigates; the first URL of the chain when
    the person typed it) or a hop so far is of another site; then Lax
    and None cookies go on GET and HEAD, only None ones on a POST.
    Every other request (a subresource, a frame's document, `fetch`,
    XHR) is third-party when the top-level page (`Request.top`, else the
    page of its referrer, else the referrer; frames are noted with
    `net.noteFrame`) or its initiator is of another site than the URL.
    **Third-party cookies are blocked** (as in Safari and Firefox's
    Enhanced Tracking Protection): such a request sends no cookie and
    its `Set-Cookie` is not stored, whatever the SameSite, and
    `document.cookie` in a third-party frame reads "" and writes
    nothing; there are no exceptions yet (no Storage Access API, no
    per-site allow list). `fetch` honours `credentials` (`same-origin`,
    the default, sends and stores cookies only for the page's origin on
    each hop; `omit` never; `include` as any request), XHR sends
    `include` with `withCredentials` and `same-origin` without. net
    enforces CORS for a cross-origin `fetch` (mode `cors`) and XHR
    (`net/cors-check.aye`, Chromium's `CheckAccess`): the response is a
    network error unless `Access-Control-Allow-Origin` is the page's
    origin, or `*` for a request without credentials, and a credentialed
    one also needs `Access-Control-Allow-Credentials: true`. A request
    with a method or header outside the CORS safelist is sent only after
    a preflight (`net/preflight.aye`, Chromium's `PreflightController`):
    an `OPTIONS` without credentials whose answer must be 2xx, pass the
    same check and list the method and headers. Its result is cached per
    origin, URL and credentials mode for `Access-Control-Max-Age` (5 s
    by default, 2 h at most; per process until net moves to the browser
    process). On each redirect of a CORS request the redirect response
    is checked too, a URL with credentials fails, a cross-origin hop
    makes the origin `null`, and the new URL gets its own preflight.
    Not done: the "Lax+POST" two-minute allowance of Chrome, schemeful
    same-site, partitioned cookies (CHIPS). Tests: `net_samesite`, unit
    tests "net: public suffixes...", "net: SameSite, the public suffix
    list...", "net: cookie contexts...".
  - *Profile directory* (P4.50, `net/profile.aye`, `net/session.aye`):
    the window keeps what lasts between runs in `~/.dweller`;
    `DWELLER_PROFILE=DIR` names another (made with mode 0700 if
    missing). `dump`, `screenshot`, `agent`, `mcp`, headless windows
    (`--frames`, `--exit-when-idle`, so the tests) use none unless
    `DWELLER_PROFILE` is set. A `shared` Space uses the window's jar and
    `localStorage` through the window; an `isolated` one has a partition
    in memory (Q2.12c). Layout:
    `cookies` (the jar), `lock`, `storage/`, `hsts`, `permissions`,
    `downloads`, `session`, `indexeddb/`, `serviceworkers`, `settings`
    and `telemetry/`. The jar is loaded at the start and
    written after any change, at most once a second (the window's loop),
    and at exit, so a killed window loses at most a second of cookies.
    Each write goes to a temporary file (mode 0600) renamed over
    `cookies`. Format: one cookie per line, tab-separated: domain,
    host-only, path, secure, http-only, expiry (seconds since 1970; `0`
    for a session cookie), SameSite (`strict`, `lax`, `none`), name,
    value; a line without the SameSite field (an older file) loads as
    Lax. Session cookies (no Expires or
    Max-Age) are saved and restored like a browser that restores its
    session, so a restart or a crash keeps those logins; expired cookies
    are dropped on load. One process writes a profile: it holds `flock`
    on `lock`; a second window on the same profile loads the cookies but
    never writes them (its own changes end with it), so it cannot
    corrupt the file. `DWELLER_COOKIE_FILE=FILE` still works and takes
    the place of `<profile>/cookies`, with the persistent cookies only
    (as before profiles).
  - *HTTP Basic authentication* (P10.22, `net/auth.aye`,
    `ui/auth.aye`; RFC 7617): a 401 with `WWW-Authenticate: Basic
    realm="..."` on the person's navigation in the window opens a
    sign-in sheet under the toolbar ("Sign in to host:port", the realm,
    Username, Password masked, Cancel and Sign in). The focus stays in
    the sheet while it is open (Tab between the fields; clicks elsewhere
    and window shortcuts wait, but Cmd+Q); Enter or Sign in loads the
    page again with `Authorization: Basic`, and a wrong password brings
    the sheet back with the username kept; Escape or Cancel closes it
    and leaves the 401 page. `--state` prints `auth REALM user NAME`
    while it is open and the focus `auth_user` or `auth_password`.
    Credentials are kept per origin and realm for the process only
    (never in the profile) and sent at once to the origin's paths under
    the directory they were given for; a 401 naming a kept realm
    elsewhere on the origin is asked again once with them (document
    requests; subresources, `fetch` and XHR only send what applies at
    once and never prompt); a 401 to credentials sent drops them. URL
    userinfo (`http://user:pass@host/`) is sent by libcurl and, once the
    server takes it, kept for the origin's directory like the sheet's
    (realm unknown); the address bar leaves `user:pass@` out. Agents and
    Spaces never get the sheet: their navigation shows the 401 page and
    the reply has `auth_required` (agent-protocol.md), so the agent
    retries with userinfo. `dump` shows the 401 page. Digest and proxy
    authentication are not done. Tests `window_login_basic`,
    `window_login_basic_prompt` (with the golden
    `browser/tests/ui/auth_prompt.png`), `window_login_basic_cancel`,
    `net_basic_auth`.
  - *Web Storage* (P4.51, `engine/storage.aye`): `localStorage` is per
    origin and shared by every page of the process. With a profile, an
    origin's items are read from `<profile>/storage/<origin>` (the
    origin's bytes other than letters, digits, `.` and `-` written as
    `_XX`: `http_3a_2f_2f127.0.0.1_3a8000`) when a page of the origin
    first touches them, and written back like the jar: atomically, mode
    0600, at most once a second after a change (the window's loop), when
    the last page closes and at exit; an emptied origin's file is
    removed; a read-only profile never writes. Format: per item, in
    order, `<key bytes> <value bytes>\n`, the key, the value and `\n`.
    Without a profile (`dump`, tests, isolated Spaces) it lives in
    memory while a page is open. `sessionStorage` is per top-level
    browsing context (a tab or popup, `engine/contexts.aye`) and origin,
    in memory: it lasts across the tab's navigations and reloads, goes
    with the tab, and a tab opened by a page (`window.open`,
    `target=_blank`) starts with a copy of its opener's, unless
    `noopener`. Each area holds 5 MB of keys and values (UTF-8 bytes); a
    `setItem` past it throws a `QuotaExceededError` DOMException and
    changes nothing. A change (a new value, a removal, a `clear()` that
    removed something) queues a `storage` event (`key`, `oldValue`,
    `newValue`, `url`, `storageArea`; `onstorage`) at every other page
    and frame of the origin that shares the area: all tabs for
    `localStorage`, the same tab for `sessionStorage`. Not done:
    named-property access (`localStorage.token`), a SecurityError for
    opaque origins, IndexedDB. Tests: `window_login_storage`,
    `storage_quota`, `storage_between_tabs`.
  - *HTML and CSS:* `template` contents in an inert fragment, foster
    parenting, quirks mode from the doctype, `noscript` following
    scripting in the dumps, svg/math text kept out of them;
    presentational hints (`bgcolor`, `font`, `align`, `width`, table
    `border`, `cellpadding`, ...) and legacy color parsing; custom
    properties and `var()`, `calc()`/`min()`/`max()`/`clamp()` (also in
    media queries); `@supports`, `@layer` (as plain rules), `@import`
    (relative to the importing sheet, at most 4 deep), media queries
    level 4, `hsl()`, `light-dark()`, system colors; `font-family`
    names map to sans, serif or monospace faces, serif by default.
  - *Layout and paint:* floats and `clear`; `position: absolute` and
    `fixed` (out of flow, laid out last in the containing block);
    `display: grid` (track lists with `fr`, `minmax`, `repeat`, areas,
    line placement, auto-placement); replaced boxes (svg, iframe,
    embed, object, video, canvas) sized 300x150 by default, their
    `width`/`height` attributes presentational hints (any author value
    wins; `img` and `video` also get `aspect-ratio: auto W / H`), min
    and max sizes by the full CSS 2.1 §10.4 table, keeping the ratio
    (`layout/replaced_sizing.html`, `layout/replaced_minmax.html`); z-index
    layers in paint and hit testing; frames shown as links; a closed
    `details` shows only its `summary`.
  - *JavaScript:* generators and async functions, Symbol and the
    iterator protocol, iterator helpers (`Iterator.prototype.map`,
    `filter`, `take`, `drop`, `flatMap`, `reduce`, `toArray`,
    `forEach`, `some`, `every`, `find`, `Iterator.from`; `js/lib.aye`,
    `browser/tests/js` 240–241), `Function` and `eval` of strings, the
    web APIs above, a processor-time budget per task (B6, above).
    BigInt (`js/bigint.aye`, by GPT-6.1-sol through pi): literals,
    conversions, exact arithmetic, bitwise operations and comparisons
    with Numbers (`browser/tests/js` 246–248; limits in
    [`browser/js/BIGINT.md`](../browser/js/BIGINT.md)).
    `Object.defineProperty` follows ValidateAndApplyPropertyDescriptor:
    a generic descriptor keeps an accessor, a non-configurable property
    changes only as the spec allows (`js/builtins.aye`, 249–250).
    ToPropertyDescriptor checks run before any definition (a
    non-callable getter, value mixed with get/set); `Reflect`'s boolean
    methods return false only for a rejected operation and throw for a
    non-object target (251); `setPrototypeOf` rejects cycles,
    non-extensible objects and immutable prototypes, `Object.` and
    `__proto__` throwing, `Reflect.` returning false (252). ES modules
    (`js/modules.aye`, `js/lib.aye`): static imports and exports,
    `import()`, `import.meta`, cycles as cyclic module records (TDZ,
    top-level await), every re-export form with `export *` ambiguity,
    JSON modules, import maps, `<script type=module>` and
    `modulepreload`; checked against Node in `browser/tests/js`
    231–237 and 242–245. What is not supported is in
    [`browser/js/MODULES.md`](../browser/js/MODULES.md).
  - *JS and DOM APIs for real sites:* the init of a `for` loop is
    resolved (jQuery 3, minified bundles); Annex B block functions;
    sloppy-mode `this`; `\u` escapes in identifiers; `Proxy`; Array
    methods on array-likes. `createElementNS`, `DocumentFragment`,
    `CustomEvent`/`initCustomEvent`, the Event constructors, interface
    globals per tag that work with `instanceof` and prototype patching;
    select `add`/`remove`/`options`/`selectedIndex`, `:scope`,
    `performance` timing/navigation/mark/measure, live collections,
    `document.write` while parsing, TreeWalker/NodeIterator, Range,
    DOMParser (through the HTML parser; parsed nodes keep their node
    document until inserted elsewhere, which adopts the whole subtree;
    `jsdom/dom_parser.html`), Blob/File/FileReader, FormData, MessageChannel,
    constructable style sheets, `a` URL parts, Navigator;
    `getComputedStyle` styles only the element and its ancestors;
    `document.baseURI` and `Node.baseURI`. Custom elements (upgrades,
    reactions, `:defined`); shadow roots (`attachShadow`, declarative
    `shadowrootmode`, slots, `:host`, `::slotted()`, `::part()`; the
    flat tree is rendered; `dom/shadow.aye`, `engine/components.aye`);
    `MutationObserver` records from the document's mutation log. Web
    Animations basics (`Element.animate`, `Animation`, `KeyframeEffect`,
    `document.timeline`): an animation keeps time and fills write the
    inline style, no frame is interpolated (CSS transitions and CSS
    animations do interpolate, `animation/`). Layout queries
    (`engine/geometry.aye`): `getBoundingClientRect`, `getClientRects`,
    `offsetTop`/`Left`/`Width`/`Height`/`Parent`, `client*`,
    `scrollTop`/`Left`/`Width`/`Height`, `scroll`/`scrollTo`/`scrollBy`
    of elements and the window, `scrollX`/`scrollY`, `scrollIntoView`,
    through a forced synchronous layout; transforms are ignored and
    ranges have no geometry. The
    checklist's scripted sites (Python docs, rustdoc, CNN Lite,
    react.dev, YouTube, go.dev, BBC, Google, ZOL) log no errors.
  - *Fetch and XHR* (`engine/prelude.aye`, `net/http.aye`): `Request`,
    `Headers` (every method, sorted iteration, `set-cookie` kept
    apart), and the body mixin shared by Request and Response (`text()`,
    `json()`, `arrayBuffer()`, `blob()`, `formData()` of multipart and
    urlencoded bodies, `bodyUsed`, `body` as a minimal `ReadableStream`
    with `getReader`, and `tee` for `clone()` of either;
    `jsdom/body_mixin.html`);
    `new Response(body, init)` takes the standard arguments. `fetch` and `XMLHttpRequest` (`send(body)`,
    `setRequestHeader`) send any method, request headers and a string,
    URLSearchParams, FormData, Blob or ArrayBuffer body with its
    Content-Type default; redirects follow the Fetch method rules (a
    303, and a 301 or 302 of a POST, continue as a GET without the
    body). Tests: `jsdom/request.html`, `net/fetch_methods.html`,
    `net/xhr_methods.html`.
  - *Session history* (`engine/history.aye`, `engine/tab.aye`): one
    history per tab and per frame; `pushState`/`replaceState` add or
    change entries without loading (an empty URL resolves to the base
    URL, dropping the fragment; an omitted or null one keeps the URL),
    back and forward within a document
    fire `popstate` (and `hashchange` when the fragment changed),
    `history.length`, `state` and `scrollRestoration`. The agent's
    `url` follows (`docs/agent-protocol.md`).
  - *Canvas 2D* (`engine/canvas_api.aye`, `engine/canvas_prelude.aye`,
    by GPT-6.1-sol through pi): paths and Path2D, fills, strokes
    (joins, caps, dashes), transforms, clipping, linear and radial
    gradients, patterns, shadows, Porter-Duff composites, text and
    metrics, `drawImage` from images, canvases and ImageBitmap,
    ImageData, PNG `toDataURL`/`toBlob`, hit tests, OffscreenCanvas;
    cross-origin draws taint the canvas. Drawing reuses SVG's paths and
    coverage and paint's sampling and blur, and a draw renders only the
    pixels it can change (31–636x faster, `browser/tests/canvasbench`).
    Tests and limits are in
    [`browser/tests/canvas/README.md`](../browser/tests/canvas/README.md).
  - *Layout of current CSS:* `transform` and `transform-origin` (the
    translation moves the box after layout; scales, flips and quarter
    turns are drawn and hit-tested); a transformed box is a layer and
    the containing block of its absolute and fixed descendants.
    `position: fixed` boxes stay in the viewport while scrolling and
    `sticky` ones stick within their parent (`layout/scroll.aye`).
    `::before`/`::after` with `content` (strings, `attr()`, quotes);
    `:is()`/`:where()`; logical properties; `aspect-ratio`;
    `object-fit`; `clip: rect()` and `clip-path: inset()`. Percentage
    table columns and `<center>` around auto-width tables; grid gaps
    under spanning items; flex items that clip their overflow have no
    automatic minimum. `text-transform` (inherited) changes the case
    of inline text before it is measured (`layout/inline.aye`).
    A single-line flex container with an auto height takes its line's
    cross size (row) or its main size (column) from its content height
    clamped by `min-height`/`max-height`, then aligns, so
    `align-items: center` and `justify-content: center` use the height
    that `min-height` adds (`layout/clamp-inner-height.aye`, after
    Blink's `flex_layout_algorithm.cc`: `MainAxisContentExtent`, and
    `GiveItemsFinalPositionAndSize` where a single line's cross size is
    the container's; CSS Flexbox §9.4 step 15). A column item flexed in
    such a container keeps its percentage children indefinite unless its
    flex basis is definite (`layout/definite-main.aye`, Blink's
    `is_initial_block_size_indefinite`; Flexbox §9.8). A `fieldset`
    flex container is not clamped (its anonymous content box is).
  - *SVG* (`svg/`): inline `<svg>` and SVG images (`<img>`, CSS
    images, `data:` URLs) become pictures: `path` (all commands, arcs as
    cubics), `rect` (rounded), `circle`, `ellipse`, `line`, `polyline`,
    `polygon`, `g`, nested `svg`, `use`/`symbol`, `transform`, `viewBox`
    and `preserveAspectRatio`. Presentation attributes are hints in the
    cascade, with the properties `fill`, `stroke`, their opacities,
    `stroke-width`, `fill-rule`, caps, joins, dashes, `opacity`,
    `stop-color`; `currentColor` works. Linear and radial gradients are
    paint servers; group `opacity` is drawn into its own layer;
    `clip-path` from a `clipPath`. Curves are flattened, strokes become
    polygons, fills use antialiased scanlines (nonzero and even-odd).
  - *Backgrounds:* `background-image` (images and linear, radial,
    conic and repeating gradients), several layers, `-position`,
    `-size`, `-repeat` (including space and round), `-origin`, `-clip`,
    a basic `fixed` attachment, the `background` shorthand; images in
    style sheets are fetched with the page's and resolved against their
    sheet. `mask-image` (and `mask`, `-webkit-` names), `border-radius`,
    blurred outer and inset `box-shadow`.
  - *Images:* progressive JPEG, Adobe CMYK and YCCK, EXIF orientation;
    WebP lossless (VP8L) and lossy (VP8, bit-exact with libwebp) with
    VP8X, ALPH alpha and the first frame of an animation; formats are
    sniffed. `picture` sources, `srcset` (x and w) and `sizes` pick an
    image's URL; image requests accept WebP. A script-visible http(s)
    `img` request loads in the background; then a task decodes it, sets
    `complete`, `naturalWidth` and `naturalHeight`, fires `load` or
    `error` and lays the page out again (`engine/image_api.aye`). The
    window's `load` event waits for those tasks, and `decode()` promises
    settle with them. A page fetches a failed image URL once
    (`engine/images.aye`, `net/failed_image_once.html`).
  - *Fonts and text* (`font/`, `webfont/`, `css/fontface.aye`,
    `layout/bidi.aye`, `layout/linebreak.aye`): a character the font
    lacks comes from a chain of system fallback fonts (PingFang,
    Hiragino, Apple SD Gothic Neo, Arial Unicode, Apple Symbols, STIX,
    Apple Color Emoji; Noto and DejaVu on Linux). Text is shaped by
    HarfBuzz when it is installed (complex scripts, emoji sequences,
    ligatures), and layout measures with the same shaping. East Asian
    line breaks follow basic UAX 14; bidi basics (`direction`, `dir`,
    levels, lines reordered). `@font-face` in TTF, OTF, WOFF and WOFF 2
    (Brotli), matched by family, weight, style and unicode-range, icon
    font ligatures included. A named family is the OS font of that name
    (Q6.21: only the fonts that ship with the OS, `/System/Library/Fonts`
    or `/usr/share/fonts`, indexed on the first named family; the fixed
    set under `DWELLER_RECORD`, `DWELLER_REPLAY`,
    `DWELLER_FONT_SET=fixed` and in `dump`). `system-ui` and
    `BlinkMacSystemFont` are the macOS system face, SF Pro
    (`/System/Library/Fonts/SFNS.ttf`, `SFNSItalic.ttf` for italic),
    as in Chrome: Blink turns `BlinkMacSystemFont` into `system-ui`
    (`core/css/resolver/style_builder_converter.cc`) and resolves it with
    `CTFontCreateUIFontForLanguage` (`MatchSystemUIFont` in
    `platform/fonts/mac/font_matcher_mac.mm`, from `font_cache_mac.mm`).
    The face is drawn at the CSS weight on its `wght` axis and at the
    font size on its `opsz` axis (any variable face with `opsz` gets it,
    as Blink's automatic optical sizing does in
    `font_platform_data_mac.mm`), with the `trak` table's tracking at
    that size that CoreText adds. Chrome does not know `-apple-system`
    or `ui-sans-serif`, so they are passed over and the next family
    decides; `ui-serif`, `ui-monospace` and `ui-rounded` still end the
    list at the generic face. Without SFNS.ttf (Linux) and in the fixed
    set, `system-ui` is the sans-serif face as before.
  - *Encodings and frames:* Shift_JIS, EUC-JP, ISO-2022-JP, GBK,
    gb18030, Big5 and EUC-KR (WHATWG decoders and encoders, tables
    generated from the index files) in the meta prescan and
    Content-Type; forms submit in the page's encoding or
    `accept-charset`. `<frameset>`/`<frame>`: the frameset replaces the
    body, rows and columns (px, %, *) are laid out, each frame's
    document is loaded, laid out, painted and scrolled in its
    rectangle; `--md` puts each frame under `## Frame: URL`, the
    snapshot has `frame` nodes.
  - *Agent Markdown:* invisible list items are dropped, layout tables
    are read row by row, `pre` keeps its line breaks (also in the
    snapshot).
  - *Iframes:* `srcdoc`, `src` or about:blank load as pages of their
    own; `sandbox` turns off scripts and gives the frame its own
    origin; at most 3 deep and 1000 frames per tab. Scripts use
    `parent`, `top`, `frames[i]`, `frameElement`, `contentWindow` and
    `contentDocument` (same origin), `postMessage` between frames and
    iframe `load` events; iframes added by scripts, or whose `src`
    changes, load at the next layout. Links and forms follow their
    `target`. The snapshot and `read` give refs inside frames and agent
    actions work there; in the window, clicks reach the frame's
    document.
  - *Popups and other tabs* (P4.52, `engine/contexts.aye`):
    `window.open(url, name, features)` returns the new tab's window
    at once and the window opens the tab (shown; a popup is a tab)
    once the script returned; `target=_blank` links and forms, and a
    target name no frame or tab has, open a tab too. `_blank` links
    get no opener unless `rel=opener`; `noopener`/`noreferrer` (rel or
    features) drop it, and window.open then returns null. A named
    target (window.open's or a link's) loads in the tab of that name.
    `window.opener`, `window.name`, `window.close()` (for a tab a
    script opened), `popup.close()`, `popup.closed`, `popup.location`
    and `postMessage` between tabs with its origin check and
    `event.source`/`event.origin`; a closed popup's tab gives way to
    its opener's. A tab an agent's page opens is an agent's tab, in
    the background (in a Space, the Space's); names never reach across
    the person's and the agents' tabs. Without a window (`dump --js`,
    `screenshot`, `dweller agent` and `mcp`) the new context loads in
    memory: its scripts run, the navigations they ask for are
    followed (16 rounds at most per pump), it reaches its opener by
    `opener` and `postMessage` and closes, but it is never shown or
    dumped; the page's dump shows what it received. Popup blocking
    (only after a click) is not done yet.
  - *HTML5 forms* (by GPT-6.1-sol through pi): text-like and calendar
    inputs (date, time, datetime-local, month, week), number controls,
    draggable range sliders, color swatches, file placeholders,
    `output`, `progress` and `meter`. Constraint validation (required,
    pattern, lengths, numeric and calendar bounds and steps, email and
    URL mismatches, custom errors) with live `ValidityState`,
    `checkValidity`/`reportValidity`/`setCustomValidity`,
    `requestSubmit`, `reset` and FormData from the form's entries.
    Invalid submissions fire `invalid`, focus the first invalid control
    and show a tooltip in the window or a message to the agent. Form
    owners (`form=`), labels, disabled fieldsets, submitter overrides
    (`formaction`, `formmethod`, `formenctype`, `formnovalidate`),
    `multipart/form-data`, the state pseudo-classes, and the a11y roles
    and states (spinbutton, slider, required, invalid).
  - *Load time and measurement:* computed styles are kept when no
    style input changed (`css/inputs.aye`: a fingerprint of the trees,
    the classes the sheets name, form state, viewport and container
    sizes). `browser/tools/page_load.py` captures every listed site to
    an archive (`target/sites/`) and replays it offline, with median
    wall time, CPU time and load average (each run's output goes to
    `target/page-load-out/<site>/last.stdout` and `last.stderr`, never
    into the archive; the CPU/wall warning needs a run of 1 s or more); `check` replays every site
    against `browser/tools/sites.json` (status, most console errors,
    Markdown it must contain) and prints each site's visual verdict
    and the W3 count, `check --agent` also runs one agent task
    per site (`browser/tools/agent_tasks/`). Capture also records what
    the `--screens` screenshot fetches (web fonts, images); on replay a
    non-GET request without a record of its body gets the latest
    response recorded for its URL ("archive fallback:"), so moved
    beacons do not fail a replay; the archive keeps each response's
    headers (an older entry without them replays permissive CORS
    headers for a script's request); `--screens` paints a contact sheet
    (`target/screens/index.html`), `run --live` loads from the network,
    `rebless --site X` stores today's replay as the archive's reference
    after an intended dump change, and `capture` refuses a page that
    misses its `sites.json` strings. Details and numbers in
    [`browser/engine/PERF.md`](../browser/engine/PERF.md).
  - *Performance on big pages:* layout changes deduplicated before the
    full-restyle cap (4096), the ancestor filter outside shadow trees, a
    rule index of its own for `::before`/`::after`, computed-style
    arrays shared between elements with equal values, a hash index for
    Map and Set keys, a shape table of 262144 shapes, and the document
    base URL cached per document. youtube-search CPU ~77 s → ~11.6 s
    (with the scroll budget above); a 40K-element page's peak RSS 5.58 →
    1.99 GB.

### B9: Agents without disturbing the user

Goal (2026-10-14): agents operate the browser while the person keeps
using it, and nothing the agents do changes what the person sees or
does. Each agent works in its own **Space**, a set of tabs inside the
same browser; the person sees which Spaces have an agent working, can
watch one, pause or stop its agent, and take a tab over. Agents use the
person's logins. The reference is ego lite (citrolabs/ego-lite): one
Space per agent, Spaces in parallel, and a "code mode" where one
request runs a script that calls the browser's tools. Plan: P9 in
[`docs/plans/browser.md`](plans/browser.md).

**Today (measured 2026-10-14 on `main` 6e2e701).** Probes drove a
headless window (`SDL_VIDEODRIVER=dummy`, `--agent-socket`) from two
connections; the person's page had a focused text field with a
selection and was scrolled to 200 px.

| | Requirement | Today | Evidence |
|---|---|---|---|
| R1 | No agent action changes the person's selected tab, focus, selection, scroll or pointer | done (P9.1, 2026-10-14; kept by Spaces, P9.9) | A connection acts on a tab of its own (opened on its first command that needs a page, or by `tab_new`); the person's tabs are look-only (actions fail with "this is the user's tab: open your own with tab_new"); `show` is refused; the tab strip row stays while the window listens. Test: `window_spaces` `isolation`. Before P9.1: in a background tab (`tab_new`), navigate, type, click, scroll, eval and `tab_close` left the person's scroll (200), selection and focus as they were. But a connection acts on the shown tab until it opens or selects another (`connSlot`, `ui/agents.aye`): a second connection's `type` replaced the person's text and cleared the selection. `tab_new`/`tab_select` with `show` switch the person's tab (`ui/agents.aye` `windowCommandOf`); the second tab makes the tab strip appear and the page viewport 28 px shorter, and closing it makes it taller (`openTab`, `removeTab` in `ui/tabs.aye`). The OS pointer is never moved. |
| R2 | No agent request blocks the window (input within 16 ms, frames unchanged) | done (P9.2, 2026-10-14; the default since P9.9) | Each connection is served by a Space process (`ui/spaces.aye`) and the window only copies bytes: while A ran a 1.5 s `eval` and B loaded a page whose server waited 1.5 s, C's `tabs` took 11 ms and the window's `loop_max_ms` was 13 (the test's debug build, during the full browser suite; 8 to 32 ms across runs on a loaded machine, 3 when idle), against 3122 ms (C: 2834 ms) before Spaces. A Space answers its first request about 20 to 35 ms after the connection's first line and takes about 43 MB after a small form page; it starts with `posix_spawnp`, about 1 ms of the window's loop. Tests: `window_spaces_responsive`, `window_spaces_crash`. Before P9.2: requests run on the window's thread (`pollAgents` in `Ui.loop`, `ui/window.aye`). While connection A loaded a page whose server took 2 s, connection B's `user_context` waited 1733 ms; during a 2 s `eval` loop, 1714 ms; the person's input waits the same way. `wait` does not block (B answered in 4 ms during A's 2 s `wait`), nor did a small `screenshot`. Every request also laid out the shown tab again (`afterAgent`; since P9.1 only a request served on the shown tab or that changed it), and answers come at most every 15 ms (`POLL_MS`). Background tabs run their timers only during a `wait` (`checkWait`). |
| R3 | Each agent's tabs form a Space, shown apart from the person's tabs | done (P9.9, 2026-10-17) | Every connection has a Space process with tabs of its own, so the person's strip shows only the person's tabs and `tabs` lists the Space's; the in-process acting path is gone from the window (the Space still runs the same request code on its own tabs). `--spaces` stays as a flag that does nothing. Before P9.9: agent tabs are appended to the person's tab strip (`openTab`), count against the same 16 tabs, and `tabs` lists every tab; an agent can `tab_select` any tab, including the one the person sees. |
| R4 | Several agents at once, each in its own Space | done (P9.2, P9.3, 2026-10-15; P9.9, 2026-10-17) | Each connection in a Space of its own, by default, at most 8 (P9.2, P9.9); the person pauses, resumes or stops one Space while the others work, the hello names a Space or attaches to a done one, `spaces` lists them (P9.3, `window_spaces_control`); three agents at once give what each gives alone (P9.9, `window_spaces_parallel`). Before P9.2: up to 8 connections (`MAX_AGENTS`), each with its own tab. But one agent's load or `eval` stalls all the others (R2), pause is for all of them, and the activity line and outline show only the last action of any agent. |
| R5 | Spaces use the person's cookies and storage; an isolated profile is an option | done (P9.7, 2026-10-17) | A `shared` Space (the default) starts with the window's jar (session cookies too) and its `localStorage` in memory, and reads the origins it lacks from the window's profile (read-only); after that each side sends the other every cookie it stores (`cookie`: the `Set-Cookie` line or `document.cookie` assignment and its URL, replayed with `Jar.store`) and every `localStorage` write (`storage`), and the window passes a Space's on to the other shared Spaces. `"profile":"isolated"` starts empty and sends and gets nothing. A change is seen by the other side's next request, not the one running; two writes settle by arrival order; no `storage` event fires for a change from another process. Test: `window_spaces_logins`. Before P9.7: one net session and one `localStorage` per process, so a Space did not see the person's logins. |
| R6 | The person sees which Spaces work, watches one live, pauses or stops one, takes over a tab | done (P9.3, P9.4, 2026-10-15; P9.5, 2026-10-17; P9.6, 2026-10-17) | The control connection carries pause, resume and stop per Space (events `paused`, `resumed`, `stopped`), the person's context and Cmd+Shift+K pointing to every Space, and each Space's status (state, last action, tabs); `--state` lists `space ID "NAME" STATE: LAST`. Cmd+Shift+P and the Pause button pause every Space. The toolbar shows "You" and a chip per Space (a dot by its state, its name; the mouse over it shows `NAME (STATE): LAST` in the status line); a click opens its menu: Pause/Resume and Stop for that Space (P9.4, `window_spaces_chips`; in tests also the `--events` words `pause:N`, `resume:N`, `stop:N`). The status line shows each Space's new last action. A click on a chip (or Cmd+Shift+1..8; Cmd+Shift+0 for "You") shows that Space: its frames, through a file both processes map, in the window's page area (P9.5, `window_spaces_watch`). While a Space is shown the person's clicks, keys, text and wheel go to it as `input`; the first takes the Space's shown tab over (`taken_over`, its acting commands fail), Hand back in the chip menu gives it back (`handed_back`; P9.6, `window_spaces_takeover`, `spaces/takeover`). Before P9.3: one `AI` badge for all agents and one status line (`drawAgentChrome`, `agentStatus`). An agent's background tab can be watched by clicking it in the strip. Pause is global (`togglePause`); no stop per agent; input in an agent's tab does not stop the agent. |
| R7 | Code mode: one request runs a script calling snapshot, click, fill, wait, navigate, read, screenshot | done (P9.8, 2026-10-17) | `run` executes `code` as a function body in a realm of its own (a separate interpreter, `agent/run.aye`) whose functions send the session's commands; it answers `value`, `log`, `calls`; pause, stop and `ms` are checked between calls; in `dweller agent`, `dweller mcp` (`browser_run`) and Spaces. Tests: `agent_sessions` `run`, `run.mcp`; `window_spaces` `run`; `jsdom_gc_stress` (the run under GC stress). Before P9.8: `eval` runs a script in the page's realm and returns its last value: it can read the DOM and call `el.click()`, but has no refs, snapshot, `wait` or screenshot, and a navigation ends the realm it runs in. |

The probes were throwaway scripts; P9.1 and P9.2 turn them into tests.

**Acceptance checks.** Each one is a test in `tests/browser/window_spaces.rs` (P9
cards say which):

- R1: with the person's page scrolled, a text field focused and text
  selected (scripted events), agents in their Spaces navigate, type,
  click, scroll, `eval` and close tabs; then `--state` and
  `user_context` show the same tab, scroll, focus, selection, address
  bar text and page viewport height as before. An agent cannot act on
  a tab of the person's.
- R2: while one agent runs a 1.5 s `eval` loop and another loads a page
  whose server waits 1.5 s, the window's longest loop iteration
  (`loop_max_ms` in `--state`) stays under 50 ms (the target is 16 ms;
  50 leaves room for CI machines), and a third connection's `spaces`
  is answered in under 100 ms.
- R3: `tabs` in a Space lists only that Space's tabs; the person's tab
  strip and Cmd+1..9 never include them; `tab_new` in a Space puts the
  tab in that Space; the person's tab count and order are unchanged.
- R4: three agents in three Spaces work at once (each navigates, types
  and reads); each one's answers are the same as when it runs alone,
  and pausing one Space leaves the other two working.
- R5: a cookie the person's tab got (test server login) is sent by an
  agent's Space; a cookie a Space got is sent by the person's next
  request; the same for `localStorage`; a Space opened with `"profile":
  "isolated"` sends neither.
- R6: `--state` lists each Space with its state and last action; Pause
  and Stop act on one Space; input in a Space's tab makes that tab's
  actions fail with "the user took over tab N" until Hand back, while
  the Space's other tabs and the other Spaces go on; watching shows the
  Space's frames.
- R7: one `run` request navigates, types, clicks, waits and reads, and
  returns a JSON value, its log and the number of calls; an error names
  the failing call.

**Since Q2.12e (2026-11-16) a Space is a group of the window's tabs in
renderer processes** (`docs/process-model.md` §8, `docs/agent-protocol.md`
"Spaces"); the Space process, its control connection, the copied
cookies and storage and the frame file described in the R table above
and from here to the end of this section are the design of P9 as it was built and are gone from
the code. R1 to R7 hold with the same tests.

**Threading model: a process per Space.** R2 fails because the window
runs agent work on its own thread. Three ways out were weighed:

- *Cooperative slices on the window thread* (load with the libcurl
  multi handle the loader already has, run scripts on the coroutines
  generators already use, and yield every few ms). This fixes network
  waits and long scripts, but not style and layout of big pages
  (YouTube search: 11.6 s of CPU), which would need yield points inside
  the cascade, where module-level state lives.
- *A thread per Space.* The engine keeps process-wide state in about 26
  module-level variables: the net session and loader
  (`net/session.aye`, `net/loader.aye`), `localStorage`
  (`engine/window_api.aye`), the CSS scratch state of `css/calc.aye`,
  `css/selector.aye`, `css/media.aye` and `css/vars.aye`, and script
  flags (`engine/script.aye`). Every one would move into a per-engine
  context first; std.thread also wants an allocator per thread, and a
  panic in any thread ends the program, so a page that crashes an agent
  closes the person's window.
- *A process per Space* (chosen). The window already runs headless
  (`SDL_VIDEODRIVER=dummy`) with `--agent-socket`, which every window
  agent test uses: a Space is that program, started by the window. It
  starts in about 25 ms with about 45 MB resident on a small page. Its
  globals are its own, a crash ends only that Space, and its event loop
  runs its own tabs' timers. The costs: memory per Space, cookies and
  `localStorage` copied between processes (R5), and frames copied to
  the window when the person watches (R6).

How it works:

- `dweller space --control FD [--width W --height H]` (internal) is the
  window program, headless, with a private agent socket (in a
  directory only the user can read) and a control connection to its
  parent window (a `socketpair`, JSON lines).
- The window keeps its socket. For each new connection it reads the
  first line (the hello, below), starts or finds the Space, and from
  then on copies bytes both ways between the agent and the Space's
  socket without reading them (non-blocking, as `dweller connect`
  does). The window's thread does no agent work, so its loop time does
  not depend on what agents do.
- The Space serves the whole protocol, MCP included, as the window
  serves it today; the commands that need the person (`user_context`,
  pause) are answered from what the window sent over the control
  connection.
- The person's tabs stay in the window process. Agents can look at the
  shown one (`user_context` with `snapshot`) but not act on it.

The control connection (internal; both ways JSON lines, `{"ctl":...}`):

| From | `ctl` | Members | Meaning |
|---|---|---|---|
| window | `pause`, `resume`, `stop` | | the person paused, resumed or stopped this Space's agent |
| window | `input` | `events`: words of `--events` (`click:X,Y text:abc`) | the person's input while watching, in the Space's window coordinates |
| window | `watch` | `on` (bool), `width`, `height`, `scale` | send frames (or stop); resize the Space's window |
| window | `hand_back` | `tab` | the person gives a tab back to the agent |
| window | `context` | the members of `user_context` | the person's context, sent when it changes |
| window | `pointed` | the members of the `user_pointed` event | Cmd+Shift+K |
| both | `cookie` | `url`, `line` (a Set-Cookie line), `clock` | a cookie the sender's jar stored |
| both | `storage` | `origin`, `key`, `value` (null: removed; key null: cleared) | a `localStorage` change |
| Space | `status` | `state`, `last`, `tabs`, `title`, `url` | for the Space's chip |
| Space | `frame` | `seq`, `width`, `height` | a new frame is in the Space's frame file (RGBA, the canvas size) |

**The Space model.**

- A Space has an id (a number, never reused), a name (from the hello,
  else "Agent N"), a profile (`shared` or `isolated`), its tabs (ids
  are the Space's own, from 1) and a state: `working` (a request is
  running), `waiting` (a `wait` or a load), `idle`, `paused`,
  `taken_over` (the person has at least one of its tabs), `done` (its
  agent left), `crashed`.
- A new connection gets a new Space by default; its first tab is
  opened on its first request that needs a page. At most 8 Spaces.
- When the agent leaves, the Space stays (`done`) so the person can
  look at it, until the person closes it or an agent attaches to it
  (`"space": N` in the hello). A crashed Space is shown as such; its
  connection gets an error event and is closed.
- `profile: "shared"` (default): the Space starts with the window's
  cookies and `localStorage` and both sides send each other every
  change (the jar's `store`, the store's writes). Cookies of the
  session (no Expires) are copied too. `isolated`: an empty jar and
  store, nothing sent either way.

**Protocol additions** (the JSON lines of
[`agent-protocol.md`](agent-protocol.md); MCP tools are `browser_` and
the name).

The hello, extended. The first line may be an object without `cmd`
and without `jsonrpc`; no response:

```
{"mcp":true,"name":"Claude Code","space":"new","profile":"shared"}
```

`mcp` (bool, default false), `name` (string), `space` (`"new"`, the
default, or the id of a `done` Space to attach to), `profile`
(`"shared"`, the default, or `"isolated"`). `dweller connect PATH
[--mcp] [--name NAME] [--space N] [--isolated]` writes it.

| `cmd` | arguments | response fields |
| --- | --- | --- |
| `spaces` | | `result` ("2 spaces"), `spaces`: `[{"id":3,"name":"Claude Code","mine":true,"state":"working","last":"click button \"Sign in\" [e3]","tabs":2,"profile":"shared","watched":false}]` |
| `space_close` | | `result`; closes this connection's Space and then the connection |
| `tabs`, `tab_new`, `tab_select`, `tab_close` | as today, without `show` | only this Space's tabs; `show` is refused: "the user chooses what they see" |
| `user_context` | `snapshot` (bool) | as today, plus `snapshot` of the person's shown tab when asked (to look at; its refs do not act) |
| `run` | `code` (the body of a function, at most 1 MB), `ms` (at most this long, default 60000) | `result` ("ran 4 calls in 812 ms"), `value` (what the code returned, as JSON; `undefined` is `null`), `log` (array of strings), `calls`, `url`, `title`; an error: `error` ("click: no such ref e99 (call 3)"), `log`, `calls` |

Events (as `user_pointed`: a JSON line, or an MCP
`notifications/message`):

```
{"event":"paused","space":3}
{"event":"resumed","space":3}
{"event":"taken_over","space":3,"tab":2}
{"event":"handed_back","space":3,"tab":2}
{"event":"stopped","space":3}
```

Refusals: actions fail with `"paused by user"` while the Space is
paused, `"the user took over tab 2 (wait for handed_back)"` on a tab
the person has, and after `stopped` the connection is closed.

**Code mode (`run`).** The code runs in a realm of its own in the Space
process (not the page's, so a navigation does not end it and the page
cannot see it), with these functions. Each one does what the command of
the same name does, waits for it, and returns its response object
without `id` and `ok` (`url`, `title`, `snapshot` or `diff`, `result`,
...); a failure throws an `Error` whose message is the error:
`navigate(url)`, `back()`, `forward()`, `reload()`, `snapshot(opts)`,
`read(opts)`, `find(text)`, `click(ref)`, `type(ref, text, opts)`
(alias `fill`), `select(ref, option)`, `press(key)`, `scroll(refOrDy)`,
`wait(opts)`, `evaluate(expression)` (in the page; its `result`),
`screenshot(opts)` (`width`, `height`, `png`), `tabs()`, `tabNew()`,
`tabSelect(id)`, `tabClose(id)`, `log(...values)`. Between calls the
Space reads its control connection, so pause and stop take effect at
the next call. Example:

```
{"id":4,"cmd":"run","code":"navigate('browser/tests/agent/site/form.html'); fill('e2', 'Ada'); click('e4'); return snapshot().snapshot.includes('[checked]')"}
{"id":4,"ok":true,"result":"ran 4 calls in 40 ms","value":true,"log":[],"calls":4,"url":"file:///.../form.html","title":"Sign up"}
```

**What the person sees.** Kept small; nothing in the window changes
height because of agents:

- The toolbar's agent area (where the `AI` badge and Pause are now)
  holds one chip per Space: a dot (purple working or waiting, grey
  idle or done, amber paused, blue taken over, red crashed) and the
  name; the status bar shows a chip's last action when the mouse is
  over it. The area grows sideways (the address bar gets shorter), never
  downwards.
- A click on a chip shows that Space: the page area shows the Space's
  window (its own toolbar, its tab strip of the Space's tabs, its page)
  from its frames, live, with Pause/Resume, Stop and, for a taken-over
  tab, Hand back in the agent area. A click on "You" (the first chip)
  or Cmd+Shift+0 goes back to the person's tabs; Cmd+Shift+1..8 show a
  Space.
- The person's tab strip shows only the person's tabs. The strip's row
  is kept while the window listens for agents, so it never appears or
  goes away because of them.
- Input (click, key, text, wheel) in a shown Space goes to that Space
  and takes the tab over; moving the mouse does not.
- Cmd+Shift+P pauses the shown Space, or every Space when the person's
  tabs are shown.

**Risks.**

- *Logins across processes (R5).* Cookies and `localStorage` are copied
  by messages, so a Space and the window can disagree for a moment (a
  login in one is seen by the next request of the other, not the
  current one), and two writes of one cookie settle by arrival order.
  `sessionStorage`, IndexedDB and in-memory page state are not shared
  (Dweller has no IndexedDB). `localStorage` is saved in the window's
  profile (P4.51); a shared Space gets them by messages (P9.7) and
  never writes the profile.
- *Frames (R6).* A 1600×1200 canvas (800×600 at scale 2) is 7.7 MB per
  frame; frames are sent only while the person watches, at most 30 per
  second, through a file both processes map.
- *Memory.* About 45 MB per idle Space, far more on big pages; at most 8
  Spaces.
- *Code mode (R7).* A second JS realm in a process whose page scripts
  run at the same time, with calls from that realm into actions that
  run page scripts: the interpreter has run one realm per page so far.
  The engine's script flags (`engine/script.aye`) are process-wide.
  P9.8 starts with a test of two realms before it adds the functions.
- *Compatibility.* Connections no longer act on the person's tab by
  default, and `show` is gone: `shared.jsonl` and the MCP instructions
  change (P9.1).
