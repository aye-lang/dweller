# Plan: the owner's daily sites (2026-11-30)

Goal: the owner signs in to Claude, ChatGPT, YouTube, Twitch and X in
Dweller and does the day's work there (chat, watch videos and streams,
read and post), with input that answers as in Chrome, and does not open
Chrome for these sites.

This plan sets the order of work from 2026-11-30. `foundations.md` keeps
its cards; its open lanes (Q6 conformance, the T cards) take work only
when a step here names a failure they own. The "Mac queue" ends: a
session on the owner's Mac runs the window itself and closes what it
measures.

Ids: phases and steps are `P<n>.S<m>` of this file. Cards go to
`cards/daily/P<n>.S<m>.md` (the names `P1.S7` and `P1.S10` in `cards/`
belong to an older plan).

## Why the old order did not get here

The scoreboard measured 20 pages without a login, WPT areas and
test262. The owner's sites were the last acceptance step (Q7.2, P3.80),
and everything only the Mac can show (real codecs, a real input method,
live sites) waited in a queue. So the suite is green and the five sites
do not work. From now on the five sites are the scoreboard.

## Measured on 2026-11-30 (installed build of 11-30 00:11, live)

| Site | What happens | Cause, as far as known |
|---|---|---|
| Claude | stops at Cloudflare's "Performing security verification" (HTTP 403) | never diagnosed; no card. The User-Agent is `Mozilla/5.0 (Macintosh; …) Dweller/0.1` with no WebKit or Chrome token, `navigator.vendor` is empty, no client hints, `crypto.subtle` has `digest` only |
| ChatGPT | the same challenge; the build of 11-24 got "Browser not supported" | the same |
| YouTube | watch page: "Your browser can't play this video". Results page live: 0 video rows. The owner's session of 11-29 (telemetry): first paint 18.9 s, 275 loops over 100 ms (median 133 ms, p95 334 ms, longest 2.3 s, all script), `document.querySelectorAll is not a function`, a thumbnail type not decoded | no real decoder exists (PCM and raw RGBA only; `isTypeSupported` and `canPlayType` say no to H.264, AAC, VP9, Opus); the JS VM is 5 to 11 times slower than `node --jitless`; one script task cannot be interrupted |
| Twitch | the front page renders with live channels; the player's worker throws `s is not a function`; no video | the same missing decoders; the worker error is not diagnosed |
| X | the logged-out front page renders; a profile and `/i/flow/login` show "Something went wrong" | not diagnosed (the page's API calls fail) |

Input in the real window, from reading the code (not reproduced; each is
a step that starts with a failing test):
- `click` fires at mouse down, not at mouse up, with `clientX`/`clientY`
  0 (`renderer/click-at.aye`); `preventDefault` of `pointerdown` and
  `mousedown` is ignored.
- `activationTarget` and `focusableElement` (`engine/forms.aye`) stop at
  a shadow root and refuse `tabindex=-1`. YouTube is custom elements
  with shadow trees.
- No `keypress`, no Cmd/Ctrl chords as `keydown`, no `touch*`, no
  `showModal` or popover on the real path. The agent path is other code
  (`engine/feed-pointer.aye`, `feed-key.aye`), which is why agent tasks
  pass where the owner's clicks do not.
- A real input method was never tried on the Mac (Q5.4's Left); the
  `swallow` flags can drop committed text.
- W7 gates wheel scroll only. Nothing gates click-to-frame or
  key-to-frame time.

## Decisions (CTO, 2026-11-30)

1. The scoreboard is journeys on the five sites, run live on the Mac in
   the real window with real input events. A step is done when its
   journey line turns green, not when a WPT number moves.
2. Real input and agent input become one path. Two paths is how the
   tests passed while the window failed.
3. Identity: a Chrome-compatible User-Agent, `navigator` values and
   client hints that agree with each other, with a `Dweller/x` token
   kept. No lie about features: an API that is missing stays missing.
   The TLS and HTTP/2 handshake match Chrome's, so that the UA and the
   handshake agree (owner confirmed, 2026-11-30).
4. Codecs: H.264 and AAC first, by VideoToolbox and AudioToolbox loaded
   with `dlopen` (as ANGLE is). YouTube and Twitch both serve them.
   VP9, Opus and AV1 only if a journey needs them. No EME (none of the
   journeys plays DRM media).
5. Speed: no JIT in this plan. The budgets are per journey (P3). If the
   interpreter cannot meet them after P3, a baseline JIT gets its own
   plan with the numbers that show it.
6. Journeys with a side effect (post, send, subscribe) run to the send
   control and stop. Chat journeys send one short fixed prompt.
7. Out of this plan: password manager, autofill, passkeys, the two
   profiles and the window's design. They are `docs/plans/window.md`.
   Here, a sign-in that needs a passkey uses the site's other method.

For the owner (one item): sign in once on each site in the window when
P1 says a site is ready. If a site's sign-in cannot be passed (Google
refuses browsers it does not know), the fallback is P1.S9, which reads
the Chrome profile's cookies with the owner's Keychain approval; the
owner says yes or no to that when it comes up.

## Phases

A phase has one outcome the owner can see. A step is one change with
one verify, sized for one agent in about 30 minutes; a step that turns
out larger is split in its card before it is dispatched. "After" names
what it waits for; steps without one run in parallel.

Order: P0 first. Then P1, P2, P3 and P4 in parallel (different
modules: net and identity; input; js; media). P5 per site as P1 and P4
open it. P6 last and then weekly.

### P0: the truth, in one command

Outcome: `python3 browser/tools/daily.py run` prints one line per
journey (pass or fail, the first failing step, click-to-frame and
key-to-frame p95, loops over 100 ms) and saves the evidence of each
failure.

| Step | Change | Verify | After |
|---|---|---|---|
| P0.S1 | `browser/tools/daily.json`: the journeys below, each as steps (URL, real-input words of `ui/script.aye`, a selector or text to wait for) | the file loads; `daily.py list` prints 22 journeys | – |
| P0.S2 | `daily.py run`: starts the window on a copy of the profile (`DWELLER_PROFILE`), feeds the steps through the real event path (`--events`, `--agent-socket` only to read state), writes `target/daily/<date>/<journey>/` (result, screenshot, console, telemetry lines) | run on `browser/tests/` fixtures: a passing and a failing journey give the right lines | P0.S1 |
| P0.S3 | evidence the telemetry lacks: fetch/XHR/WebSocket responses of status 400 and more (origin, path pattern, status), unhandled rejections, worker errors | window test with a fixture that 403s a fetch: the line is in the evidence | – |
| P0.S4 | timing of a click and of a key to the frame that shows it, per journey step (`input_to_frame` exists in `ui/note-input-acked.aye`) | window test: a fixture with a 300 ms handler reports 300 ms or more | – |
| P0.S5 | first full run, logged out; a ranked failure list; one card per failure under the phase that owns it | the run's table is in this file | P0.S2–S4 |
| P0.S6 | a key in the window ("report this page") that saves the same evidence folder for the page shown, so a complaint is one key press | window test: the folder exists with its files | P0.S3 |
| P0.S7 | an unhandled rejection's `evidence:` line names where the promise was rejected (script URL:line): the engine keeps no stack for Error objects today, so the line has the message only (found in P0.S3) | window test: a rejection in a page script gives its URL:line | P0.S3 |
| P0.S7b | IndexedDB requests keep the page call site of `indexedDB.open`, `transaction`, `get`... so a DOMException made later in `I.task` (`browser/engine/idb/*.js`) names it (YouTube's `UnknownError`, found in P0.S7) | window test: a failing IndexedDB open names its call line | P0.S7 |
| P0.S8 | line numbers of an inline `<script>` count from the start of the document, as browsers do, not from the script's first line (found in P0.S7) | window test: an error in the second inline script reports its document line | – |
| P0.S9 | an uncaught exception (a script's or a handler's throw, not a rejection) gives an `evidence: uncaught ...` line with `at URL:line`, and `ErrorEvent.filename`/`lineno` and `window.onerror`'s arguments carry them (today 0; found in P0.S8) | window test: a throw in an external script and in a click handler give their lines; `onerror` sees them | P0.S8 |

Journeys (22; the first count of 18 was wrong):
- YouTube: home feed shows; type a query with the keyboard and submit;
  open a video and it plays with sound for 30 s; seek, pause, change
  quality, fullscreen; open the account menu and a video's menu; scroll
  comments; type in the search box with the Zhuyin input method.
- Claude: open the app signed in; send a prompt and the answer streams;
  open an old chat from the sidebar; attach a file; copy a code block.
- ChatGPT: open signed in; send a prompt and the answer streams; open
  an old chat.
- Twitch: front page; open a live channel and it plays with sound for
  30 s; chat lines arrive; type in the chat box (not sent).
- X: home timeline signed in and scrolls three screens; open a post
  with its replies; write a post to the send button (not sent).

### P1: get in (bot walls and sign-in)

Outcome: the owner is signed in to all five sites in Dweller.

| Step | Change | Verify | After |
|---|---|---|---|
| P1.S1 | diagnose Cloudflare's challenge on claude.ai: log every global and method the challenge script reads and what it got (the `unsupported` hook, extended to reads that return undefined), its errors and its requests; the same list from Chrome | a card with the differences, ranked; no code change | – |
| P1.S2 | the identity of decision 3: UA string for requests, `navigator` (page and workers), `userAgentData`, `Sec-CH-UA*` headers, one source for all | unit test: the values agree; the claude.ai challenge is run again and its result is noted | – |
| P1.S3 | what the network stack shows: TLS ClientHello and HTTP/2 settings of our libcurl against Chrome's (a capture of each) | a card: equal, or the differences and what libcurl can change | – |
| P1.S4.. | one step per cause of P1.S1 and P1.S3, in rank order (known candidate: `crypto.subtle` beyond `digest`) | each with its unit test; the last one: Claude and ChatGPT journeys reach the sign-in page | P1.S1, S3 |
| P1.S4e | Claude's sign-in page: `this.#n.get is not a function` at `signin-*.js:2` (private field read); find the engine case and fix it | a JS test that fails before; `claude.open` reaches the sign-in form | – |
| P1.S4f | ChatGPT's front page: `a.item is not a function` at `chatgpt.com/:149`; find which list lacks `item()` | a JS or WPT test that fails before; `chatgpt.open` finds `#prompt-textarea` | – |
| P1.S4f2 | own keys of host lists as Chrome: `Object.keys`, `getOwnPropertyNames`, `for-in` and spread on NodeList/HTMLCollection give the indices, and the hidden `__nodes`/`__childNodes` helpers are not listed (a bot check can see them) | WPT `NodeList-Iterable` back to 8/8; a check that `getOwnPropertyNames` gives only indices, failing before | P1.S4f |
| P1.S4g | ChatGPT: the Octane #77 rejection in `unauth-mweb/assets/a-*.js`; find what it needs | a test that fails before; `chatgpt.open` finds `#prompt-textarea` | P1.S4f |
| P1.S5 | X: why the profile page and `/i/flow/login` fail (the failing API call and what it wants) | a card with the cause; then one step per cause | P0.S3 |
| P1.S6 | Google sign-in for YouTube: try it; record where it stops | a card; then one step per cause | P1.S2 |
| P1.S7 | Twitch and ChatGPT sign-in: the same | a card each | P1.S2 |
| P1.S8 | OAuth popups ("Continue with Google") end to end on a fixture: `window.open`, redirect back, `postMessage`, the cookie set in the opener's jar | window test | – |
| P1.S9 | fallback, only with the owner's yes: import a site's cookies from the Chrome profile | the YouTube journey "home feed" shows the owner's feed | owner |

Risk, said plainly: Cloudflare and Google can refuse a browser for what
it is, not for a bug. If P1.S3 shows a fingerprint libcurl cannot
change, the step after it is a network stack choice (curl-impersonate's
approach or BoringSSL), with its own card.

### P2: every click and key lands

Outcome: on YouTube the owner types in the search box (Zhuyin too),
presses buttons and opens menus, and each answers.

| Step | Change | Verify | After |
|---|---|---|---|
| P2.S1 | window test that fails today: archived YouTube results page (`DWELLER_REPLAY`), real `click:` on the search box, `text:`, Enter; a button and a menu | the test fails for the reasons it names | – |
| P2.S2 | `click` at mouse up on the element both down and up hit, with real coordinates, `detail`, buttons | window test on a fixture; WPT `uievents/click` subset | – |
| P2.S3 | canceled `pointerdown`/`mousedown` stops focus and text selection, as the standard says | window test | – |
| P2.S4 | focus and activation across shadow roots, and focus by click on `tabindex=-1` | window test with a custom element fixture | – |
| P2.S5 | one input path: the agent's `click`, `type`, `press` call the real path's functions; the second path is deleted | the agent suite and the window suite pass | P2.S2–S4 |
| P2.S6 | `keypress`; Cmd/Ctrl chords reach the page as `keydown` before the browser's own shortcut | window test | – |
| P2.S7 | the macOS input method in the real window: Zhuyin composes and commits in `<input>`, `<textarea>`, `contenteditable`; `composition*` events in order | by hand through computer use on the Mac, then a `compose:` test of what was wrong | – |
| P2.S8 | `document.querySelectorAll is not a function` on YouTube: find which document object lacks it | a JS test of that case | – |
| P2.S9 | `<dialog>.showModal` and popover, if P2.S1 or P0.S5 shows a menu needs them | WPT subset | P2.S1 |
| P2.S10 | P2.S1's test passes; the three YouTube input journeys are green | `daily.py run --site youtube` | all above |
| P2.S11 | `input::window_pointer_lock` fails at origin/main too (found 2026-11-30): `move:70,90,13,-7` under pointer lock gives an extra `pointermove m0,0` before the real `m13,-7` | the test passes | – |

### P2b: it looks as in Chrome

Outcome: the five sites' pages look as in Chrome; the owner reported
(2026-11-30) styles that are plainly wrong. The journeys check that
elements exist, not how they look, so this needs its own measure.

| Step | Change | Verify | After |
|---|---|---|---|
| P2b.S1 | (agent) the visual gap: the sites' logged-out pages (YouTube home, watch, results; Twitch front, channel; X front; any Claude or ChatGPT page that loads) in Dweller (`dump --save`, 1280×800) and in a fresh headless Chrome at the same size; `unsupported` `css_property` / `css_value` counts from telemetry; each visible difference ranked by area, with the CSS feature behind it (Chrome's computed style against ours) | a card with the ranked list and the image pairs; no code change | – |
| P2b.S2 | one variable web-font file shared by several `@font-face` weights (Google Fonts' Roboto): each rule gets its own weight over the shared file; YouTube draws all text as Light today | window/screenshot test on `var2.html` (four rules 300/400/500/700, one woff2): four distinct weights, widths within 1 px of Chrome's 317.3 / 323.4 / 328 / 331.9 at 40 px | P2b.S1 |
| P2b.S3 | form-control content centred vertically: `<input>` centres its line in the content box under any `display`; a non-flex/grid `<button>` centres its content | `dump --layout` fixture: input height 40 / line-height 22 / padding 1 puts the line at y 9 (also with `display:flex`); block button with a 24 px svg puts it at y 8 | P2b.S1 |
| P2b.S4 | flex line cross size after `min-height`/`max-height`, then align (`align-items:center` in a `min-height` box) | fixture: `display:flex;align-items:center;min-height:44px` with a 20 px line puts it at y 12; also `inline-flex` and column + `justify-content:center` | P2b.S1 |
| P2b.S5 | `system-ui`, `-apple-system`, `BlinkMacSystemFont`, `ui-sans-serif` map to the system face (SFNS, variable), Arial if missing | fixture under `--font system`: `600 14px system-ui` "Sign up for free" within 1 px of Chrome's width | P2b.S1 |
| P2b.S6 | form-control intrinsic size: `width:auto` inputs keep the control width under any `display`; UA sheet `box-sizing:border-box` for buttons | fixture rows: inputs 169.5 / 169.5 / 153.5 wide, button with `min-height:44px` 44 tall, within 2 px | P2b.S1 |
| P2b.S6a | text field intrinsic width as Blink's `TextFieldIntrinsicInlineSize` (`ceil(c*size + max(0, round(ascent) - c))`, c = width of 'x'; '0' for fonts on `layout_text_control.cc`'s list), under any `display` | golden rows i2/i3/i4 (fixture and DFixed font in scratch `p2b/s6/`): today 800/162/146 wide, Chrome 168/168/152 with 2 px borders, so 166/166/150 with our 1 px | P2b.S6 |
| P2b.S6b | block-level controls get fit-content width (`ShouldBlockContainerChildStretchAutoInlineSize`); UA sheet `box-sizing:border-box` for `button`, input buttons and `select` (`html.css`) | golden rows b2 (44 tall) and the block button (28×40 in Chrome, now 800×42); `control_centering` moves toward Chrome | P2b.S6a |
| P2b.S6c | UA borders of inputs and buttons as Chrome (2 px computed, ours 1 px) | the S6 golden rows equal Chrome's numbers exactly; every other golden diff checked against Chrome | P2b.S6b |
| P2b.S6d | control intrinsic sizes as Chrome (`html.css`, `LayoutTheme`): range 129×16 with 2 px margin (ours 160×16, 0), color 50×27 border-box with 1 px border and `1px 2px` padding (ours 44×22), meter 80×16 (ours 160×16), radio margin `3px 3px 0 5px` (ours left 4). (Planned first as "block-level controls stop stretching"; the agent showed they already do not stretch: they are replaced boxes.) | golden rows, each control inline and `display:block`, = Chrome's numbers (scratch `p2b/s6d/chrome.txt`) | P2b.S6c |
| P2b.S6e | the S6c leftovers: textarea padding `2px`; `input[type=file]` `appearance:none`, no border/padding; box-shadow unthemes only text fields and selects; `getComputedStyle(...).appearance` reports `auto` as Chrome (bot checks read it); theme colours for disabled, dark, hover, pressed; why Twitch "Search Tags" is 188 not 202 | goldens moved toward Chrome; one computed-style check; Twitch field width as Chrome | P2b.S6c |
| P2b.S7 | SVG on the sites: why YouTube's `yt-icon`s (search, chips, menu) are missing while ChatGPT's inline icons draw; count which SVG features the 8 P2b.S1 pages use that `browser/svg` lacks (filters, `<text>`, `<pattern>`, `<image>`, `<foreignObject>`, markers) | a card ranked by pages × area; then one step per cause | P2b.S1 |
| P2b.S8 | text width residue: SF pair kerning for OS fonts (Blink shapes all text with HarfBuzz), optical size on the HarfBuzz path, and the chatgpt.com sidebar promo that wraps one word later than Chrome | fixture widths within 0.2 px of Chrome at 14/28/64 px; the promo's line breaks as Chrome | P2b.S5 |
| P2b.Sn | the S1 pages again: none of the top differences left | the S1 pairs | all above |

### P3: it answers in time

Outcome: on the five sites a click or a key shows its result in under
100 ms (p95), YouTube's first paint is under 3 s, and no loop passes
200 ms after the load.

| Step | Change | Verify | After |
|---|---|---|---|
| P3.S1 | where YouTube's 18.9 s to first paint goes on the Mac, live: network, parse, compile, run, style, layout (`DWELLER_TIMING`) | a table in the card; the top three become steps | – |
| P3.S2 | the same for the loops over 100 ms during the input journeys: the functions and natives they spend in | the same | P0.S4 |
| P3.S3 | functions compile at first call, and a parse tree is freed after compiling (youtube-search holds 350 MB of trees) | jsbench not slower; the renderer's memory on the archive drops | – |
| P3.S4 | a compiled-script cache on disk by URL and hash | the second load of the archive skips parse and compile | P3.S3 |
| P3.S5 | input first: between script tasks the renderer handles queued input and draws before the next timer; mouse moves coalesce | window test: a page with a chain of 40 ms timers answers a click in under 100 ms | – |
| P3.S6.. | one step per hot spot of P3.S1 and P3.S2, in rank order (VM dispatch, property access, DOM natives) | jsbench and the journey's p95 | P3.S1, S2 |
| P3.S7 | the perf gate takes the journey numbers: click-to-frame and key-to-frame p95, first paint | `perf_gate.py` fails on a build made slower on purpose | P0.S4 |

### P4: video and streams play

Outcome: a YouTube video and a Twitch stream play with picture and
sound, seek, change quality and go fullscreen.

| Step | Change | Verify | After |
|---|---|---|---|
| P4.S1 | `dlopen` binding of AudioToolbox, VideoToolbox, CoreMedia from Aye | unit test on the Mac: one AAC frame and one H.264 key frame decode | – |
| P4.S2 | decoder sessions: the decoder process keeps state per stream (codec configuration, reference frames); IPC open carries `avcC` / `esds` | the existing PCM and RGBA tests pass through sessions | – |
| P4.S3 | MP4 `ctts` and edit lists: presentation order for B-frames | unit tests with a hand-built `stbl` and `trun` | – |
| P4.S4 | AAC backend | an `.m4a` plays in the window; samples compared with `afconvert` | P4.S1, S2 |
| P4.S5 | H.264 backend | an `.mp4` plays; frames at three times compared with reference PNGs | P4.S1–S3 |
| P4.S6 | the answers: `canPlayType`, `isTypeSupported`, `MediaCapabilities.decodingInfo` from what the backends accept | `dump` golden | P4.S4, S5 |
| P4.S7 | the decoder under the renderer's macOS sandbox (`renderer/sandbox.sb`) | the P4.S5 test in site mode | P4.S5 |
| P4.S8 | frames by shared memory, not strings over IPC (`ipc/make-shared.aye`) | 1080p30 plays with no dropped frame in `window_perf.py` | P4.S5 |
| P4.S9 | the clock is the audio device's | a clip with a beep and a flash: under 40 ms apart after 60 s | P4.S4 |
| P4.S10 | MSE for adaptive players: a new initialization segment and `changeType` reach the decoder; coded frame eviction and `QuotaExceededError` | `dump` golden; WPT `media-source` rises | P4.S5 |
| P4.S11 | YouTube watch journey: fix what is left, one card per failure | the journey is green | P4.S6–S10 |
| P4.S12 | Twitch: the worker error `s is not a function`; `MediaSource` in workers if the player wants it | the Twitch play journey is green | P4.S6–S10 |
| P4.S13 | fullscreen and the players' keys (space, f, arrows) | the two "seek, fullscreen" journeys | P2.S6 |
| P4.S14 | VP9, Opus (system or a BSD library), only if a journey shows a stream with no H.264/AAC form | – | P4.S11 |

### P5: each site, every journey

Outcome: all 22 journeys are green, signed in.

Steps are cut from the scoreboard: one failing journey step, one card,
one fix, the journey as verify. They cannot be listed before P0.S5 and
before the sign-in. Known to come: streaming answers and the editors of
Claude and ChatGPT (`contenteditable`, ProseMirror), file attach and
drag and drop (`DragEvent.dataTransfer` is a stub), X's timeline
(virtual list, video by MSE), Twitch chat (WebSocket), `Intl` beyond
English, thumbnails served as `application/octet-stream`.

| Step | Site | After |
|---|---|---|
| P5.S1.. | YouTube | P2, P4.S11 |
| P5.S2.. | Claude | P1.S4 |
| P5.S3.. | ChatGPT | P1.S4, P1.S7 |
| P5.S4.. | Twitch | P1.S7, P4.S12 |
| P5.S5.. | X | P1.S5 |

### P6: a week without Chrome

Outcome: the owner uses only Dweller for the five sites for seven days;
what goes wrong is a card the next morning without the owner writing it.

| Step | Change | Verify |
|---|---|---|
| P6.S1 | a daily job on the Mac: `daily.py run` and `telemetry.py summary`, new failures and the top issues opened as cards | two days of reports |
| P6.S2 | a new site is one entry in `daily.json` (the "etc." of the owner's list) | add one and it runs |
| P6.S3 | memory: a site's renderers at most 1.5 times Chrome's (M1; YouTube is 6.9 times) | Q2.13's measure |
| P6.S4 | the week; each report is fixed or planned within a day | 7 days, all journeys green each day |

## Progress

| Step | Commit | Result |
|---|---|---|
| P0.S1 | 4e230345 | `daily.py list` prints 22 journeys; a bad step kind exits 1 |
| P0.S2a | 0e682044 | `find:`, `click:found`, `until:`, `timeout:` words; `window_events_find_until` passes (rerun in main). A miss ends the script with exit 0; the log line is the signal |
| P0.S2b | f8879023 + main fix | `daily.py run` on fixtures: test.click, test.go2, test.file PASS, test.miss FAIL at step 2. Main added: a later `go` waits for the new document; a journey `file` answers the picker (`DWELLER_PICKER`) |
| P0.S3 | e4b38636 | `evidence:` lines for HTTP >= 400 (fetch, xhr, refused ws), rejections, worker errors; `evidence.log` per journey; `window_evidence_lines` passes (rerun in main). A rejection has no location yet: P0.S7 |
| P0.S4 | 7984abaa | click/key to frame per step, p95 and loops>100ms in the line and result.json; test.slow: click 304, key 304, loops 2 (rerun in main) |
| P0.S5 | a681487a | the table and ranked list below; 5 cards; evidence query fix |
| P0.S6 | 61b5df0e | Cmd+Shift+E saves `<profile>/reports/<UTC day>/<HHMMSS>-<host>/` (report.json, screen.png, console.log, evidence.log, telemetry.jsonl); console and evidence lines now reach the browser process always (IPC `ReportLines`); `window_report_key` passes (rerun in main). Not kept: a cross-site iframe's lines |
| P0.S7 | 1e48c421 | an Error keeps the page call site that made it; rejection lines say `at URL:line (from api)`; jsbench geomean 1.019, none slower than 2%; `window_evidence_lines` passes (rerun in main) |
| P0.S7b | 5ff5cea6 + main fix | IndexedDB errors name the page call (`... at evidence.html:16 (from indexedDB.open)`). Main fix: `evidence:` lines reach stderr only with DWELLER_CONSOLE, so `dump` stderr is as before (`cachestorage` had failed since P0.S3). Full suite: 451 passed, 1 failed (`window_pointer_lock`, fails at origin/main too: P2.S11) |
| P0.S8 | 124e9497 | inline script lines count from the document (+9 in the fixture); `window_evidence_lines` passes (rerun in main). Not covered: inline modules, handlers, eval, document.write |
| P0.S9 | a24cd760 | uncaught throws (script, listener, timer) give `evidence: uncaught ... at URL:line`; `ErrorEvent.filename`/`lineno` and `onerror` get them (colno 0); `window_evidence_lines` passes (rerun in main) |
| P1.S1a | 5ca51dee | `DWELLER_READS=1`: `reads: Kind.name -> type @ script` per (kind, name) on platform objects, `in`, getOwnPropertyDescriptor, missing globals; `reads.log` per journey |
| P1.S1a2 | 60dc362f | read hooks only on cache-miss paths; instructions at or below 0 against a base built here the same way (the +3.7% dom was a build difference between worktrees) |
| P1.S1b | (main) | 1,146 reads of Cloudflare and Kasada against Chrome, ranked in `cards/daily/P1.S1.md` |
| P1.S2 | fa349aa0 | one identity (`browser/net/identity.aye`): Chrome/158 UA with `Dweller/0.1`, `userAgentData` on the prototypes, `Sec-CH-UA*` on trustworthy URLs, vendor `Google Inc.`, platform `MacIntel`; `window_identity_agrees` failed before, passes after. Live (main): Claude and ChatGPT still stop at "Verifying..." with no page error; Twitch's Kasada error now names `ips.js:3`. Decided: hide `userAgentData` on insecure pages (P1.S4a); keep the `NavigatorUAData` global; Linux `platformVersion` "" dropped (daily runs on macOS); WebSocket client hints and header order wait for P1.S3 |
| P1.S3 | (main) | system libcurl 8.7.1 + LibreSSL 3.3.6 cannot match Chrome: JA4 `t13d497h2` vs Chrome `t13d1517h2`, H2 SETTINGS, pseudo-header and header order differ. Decided: own libcurl on BoringSSL + nghttp2, static; steps P1.S4a-d in `cards/daily/P1.S3.md` |
| P1.S4a | 1467c701 | own static libcurl 8.23.0 on BoringSSL 0.20260929.0 + nghttp2 1.71.0, brotli, zstd (`third_party/net/build.sh`); T1 `curl_version` names BoringSSL failed before, passes after; net:: 33, websocket:: 2 pass. Live (main): JA4 now `t13d1710h2` (Chrome `t13d1517h2`), a real https page loads. Binary +4.1 MB. Decided: CI first (P1.S4a2); raise the BoringSSL pin when curl 8.24 ships (2026-12-09); ldap/smb/NTLM/Kerberos dropped (unused); woff2's second brotli copy left (works) |
| P1.S4a2 | 7cfe0a44 | CI workflows cache and build the net stack (`net-<os>-<arch>-hash(third_party/net)`); the Linux branch fixed (static lib lookup, CA bundle path) and built in Docker ubuntu:24.04 arm64; x86_64 is checked by the PR's CI |
| P1.S4b | 21df3b43 | ClientHello as Chrome 158's (`browser/net/client-hello.aye` + a 21-line libcurl patch for ALPS and ECH GREASE): `net_client_hello` failed before (`t13d1710h2`), passes after; live (main): JA4 `t13d1517h2_8daaf6152771_cb7bf5808d99` equals Chrome's on two connections with different extension order. 51764 is trust_anchors (sent empty, as BoringSSL documents) |
| P1.S0t | 1d11928e, 97c5fe3e, 444ca511, 9cc9e0f8 | CI's `check_taste.py` failed on P0 and P1 code (pushed to main past the checks): ~300 comment lines, 160 blank-line, 40 long functions. Split by the code-taste rules into one-function files, design notes moved to `docs/browser.md` (Identity, `DWELLER_READS`, `--events`); check passes; full suite 454 passed, 1 failed (`window_pointer_lock`, P2.S11); JA4 still Chrome's |
| P1.S4c | 657a54a7 | HTTP/2 as Chrome 158 (3 patches: curl SETTINGS/window/priority, pseudo-header order, nghttp2 request priority) and Chrome's header order and values: `net_h2_frames` failed before, passes after; live (main): akamai `1:65536;2:0;4:6291456;6:262144|15663105|0|m,a,s,p` equals Chrome's, JA4 still Chrome's. Decided (main): `application/signed-exchange` dropped from Accept (decision 3: not supported). Owner asked why Chrome: research found Ladybird keeps its token in a Chrome-compatible UA, does not copy Chrome's TLS, and passed Turnstile by web-compat fixes; Cloudflare runs a Browser Developer Program (owner to apply). So P1.S4d is an A/B: Chrome ClientHello against BoringSSL defaults; if TLS does not change the result, the Chrome ClientHello goes |
| P1.S4d | (main) | A/B, live, empty profile, 5 rounds each: ChatGPT past Cloudflare 5/5 with Chrome's ClientHello, 2/5 with BoringSSL defaults (3 stuck at "Verifying...", `401` from challenges.cloudflare.com); Claude reaches its sign-in script 5/5 with either; Twitch front PASS 3/4. Decided: Chrome's ClientHello stays. Before S4c both sites stopped at Cloudflare. What stops them now is our JS: P1.S4e, P1.S4f. ChatGPT's buttons show the P2b gap (text at the top of pill buttons) |
| P1.S4e | 31b1064e | private names per class body (a subclass's `#n` replaced the base's `#n = new Map` in claude.ai's signin.js): `303_private_names_per_class` failed before, passes after; js_conformance, test262_runner, `--module js` pass. Live (main, screenshot): claude.ai/login draws the full sign-in form, 0 evidence lines; `claude.open` now waits on sign-in (owner). Its email placeholder sits at the top of the box (the P2b gap). Found: direct eval in a class method lost private names (regression, P1.S4e2); a class evaluated twice shares its private names (spec gap, existed before, left) |
| P1.S4e2 | 96f21cdf | direct eval in a class body resolves the enclosing classes' private names (innermost wins, undeclared is a SyntaxError): `304_private_names_in_eval` failed before, passes after (= node); js_conformance, test262_runner, `--module js` pass. Left (existed before 31b1064e): `#x` in indirect eval, `new Function` or outside any class gives undefined instead of a SyntaxError |
| P1.S4f | 84848129 | `querySelectorAll` returns a static NodeList (it was a plain Array; chatgpt.com line 149 calls `a.item(a.length-1)`): `jsdom/static_node_list` failed before, passes after; WPT dom/nodes NodeList+querySelector net +6, but `NodeList-Iterable` 7/8 to 6/8 (Object.keys gives `[]`: host objects cannot list index keys; P1.S4f2). Live: the `a.item` error is gone; the first error is now Octane #77 in `unauth-mweb/assets/a-*.js:2` (P1.S4g). Left: the extra list slot per call is unmeasured (jsbench `dom` A/B when the machine is quiet) |
| P1.S4f2 | d3d38c2f, db305030 | host own-keys hook: NodeList/HTMLCollection list their indices (HTMLCollection also its names, non-enumerable) in keys/getOwnPropertyNames/ownKeys/for-in/spread; list and element helpers (`__nodes`, `__childNodes`, `__style`, `__dataset`…) under hidden atoms, so `getOwnPropertyNames(el)` is `[]` as in Chrome: fixture failed before (`__nodes`, `__style,__dataset`), passes after; WPT no losses, `NodeList-Iterable` back to its 7/8 baseline, `NodeList-live-mutations` 4/4, `HTMLCollection-supported-property-names` 1/6 to 4/6. Left, for the P1.S4a property list: DOMStringMap (`dataset`) and NamedNodeMap keys; WebIDL members enumerable on prototypes (Chrome's for-in also gives `length`, `item`); live for-of misses nodes added during the loop (`arrayValues` copies; the remaining NodeList-Iterable subtest) |
| P1.S4g | 8221c5d4 | Octane #77 ("Hydration binding leases require active fixed native views"): object spread, `Object.assign` and object rest dropped symbol keys (ECMA-262 CopyDataProperties), so ChatGPT's `Symbol.for("octane.binding-handoff")` handle was lost: `305_copy_symbol_keys` failed before, passes after (= node); js_conformance passes; test262 object/assign/dstr no pass-to-fail, +8. Live (main, screenshot): chatgpt.com logged out hydrates, the composer has the caret, 0 evidence lines. `chatgpt.open` is a signed-in journey (`#prompt-textarea`; logged out it is `#mobile-composer-prompt`), so it waits on sign-in (owner). Left: Proxy symbol keys in spread/assign (5 test262 `*-proxy-*`, existed before; `proxyOwnKeys` must give both kinds from one trap call); the window shows "The page is busy" on chatgpt.com (P3) |
| P2b.S1 | (agent, uncommitted images in scratch) | 8 pages, Dweller and Chrome at 1280×800 ×2, ranked in `cards/daily/P2b.S1.md`: (1) a variable web-font file shared by several weights draws as Light (all YouTube text); (2) form-control content not centred vertically (6 pages; claude.ai email); (3) flex `align-items:center` ignores `min-height` (chatgpt pills); (4) `system-ui` falls back to Arial (chatgpt, ~6% wider); (5) form-control intrinsic size and the UA sheet's button `box-sizing`. 158 unsupported CSS names, none behind a visible difference here. Steps P2b.S2–S6 |
| P2b.S2 | 2f40057f | `addWebFont` reused the first rule's face for every rule with the same URL, so Google Fonts' shared Roboto file drew 300/400/500/700 all at 300: one FreeType face per rule over the shared bytes, adjacent same-URL rules not fetched again; `web_fonts::shared_variable_file_weights` failed before (`318.164` ×4), passes after (within 0.1 px of Chrome 158); font module 11 pass with leak check. Live (agent, by eye): YouTube results text Regular, bold runs bold. OFL text added beside the test font |
| P2b.S3 | f78d0a23 | controls centre their content as Blink (`html.css` `-internal-align-content-block:center`, `AlignBlockContent`, text inputs always block flow): `control_centering` golden failed before (line y 2/52/102/152), after y 9/59/109/159 = Chrome; button svg 206.83 vs Chrome 206.25 (the brief's 8 was wrong: an inline svg sits on a text line); `window_ime_caret_rect` caret 2 px lower, as Chrome. Live (main, crops): claude.ai email placeholder centred as Chrome. Left for P2b.S6: button `box-sizing:border-box` and `display:block` button width |
| P2b.S4 | f369aed4 | single-line flex line cross size and column main size clamped by min/max before alignment, as Blink's `flex_layout_algorithm.cc` (Flexbox §9.4 step 15): `flex_min_cross` golden failed before (y 0 / +0 / +0 / 162), after 12 / +12 / +12 / 157 = Chrome; no other golden changed; WPT css-flexbox subset (579 files) +9, 0 losses. Live (main, crops): chatgpt.com pill labels centred as Chrome (font still Arial: P2b.S5). Left: aspect-ratio and orthogonal items as definite main sizes; fieldset has no anonymous content box |
| P2b.S5 | 9d1515e9 | `system-ui` and `BlinkMacSystemFont` draw in SF (SFNS.ttf, weight axis, optical size = font size, `trak` tracking), as Blink's `font_matcher_mac.mm` / `font_platform_data_mac.mm`; `-apple-system`, `ui-sans-serif` are unknown to Chrome and now fall through as there; Arial if SFNS is missing: `os_font_families_system_ui` failed before (95.7 vs Chrome 99.75), after 100.26 / 104.52 (Chrome 99.75 / 104.08); optical size now also applies to web fonts with an `opsz` axis. Live (agent): chatgpt.com text in SF, button widths as Chrome. Left: OS-font pair kerning without HarfBuzz (~0.5 px); HarfBuzz path lacks optical size; larger sizes ~1–2 px wide; chatgpt sidebar promo wraps one word later (box width?); `ui-monospace` mapping to check against Chrome |
| P2b.S6 | (research only) | cut off by a network error; no code. Kept: fixture and DFixed font (same metrics as `--font fixed`) in scratch `p2b/s6/`, Chrome numbers, Blink's formula and files. Split into S6a–S6c |
| P2b.S6a | ec8b8914 + main | text field width as Blink's `TextFieldIntrinsicInlineSize`, and a block-level control with `width:auto` keeps its own width: `control_intrinsic` golden failed before (800 / 162 / 146), after 166 / 166 / 150 = Chrome's 168 / 168 / 152 less our 1 px borders (S6c); `control_centering` inputs 800 to 170 (Chrome 172). Main checked the invalid-width family list against Blink's source: `Kai` was missing, added. Left: textarea width (avg char + scrollbar) |
| P2b.S6b | 477b836a | UA `box-sizing:border-box` for buttons, input buttons, `select`, `input[type=color]` (`html.css`); block-level buttons shrink to fit (`ShouldBlockContainerChildStretchAutoInlineSize`): golden rows written by hand before the fix, failed before (49×48, 800×42), pass after (49×44, 26×40 = Chrome 51×44, 28×40 less 1 px borders); `ua_defaults.style`, `control_centering`, `dialogs_prompt.png` moved toward Chrome. Left (P2b.S6d): block-level checkbox, radio, range, color, progress, meter still stretch |
| P2b.S6c | 5dc0e7ff | UA borders as `html.css` (text inputs `2px inset`, buttons `2px outset buttonborder`, textarea/select 1 px), `appearance` property with Blink's `IsControlStyled` drop to `none`, themed paint for `appearance:auto` (2 px radius fill, 1 px ring, after `native_theme_base.cc`); `dweller screenshot --scale`: `control_intrinsic` now equals Chrome (168/168/152, 51×44, 28×40), new 2× paint golden failed with the hook off; 9 goldens moved toward Chrome (forms.html computed styles checked); `aye test browser` 391 pass. Left (P2b.S6e): textarea padding 2px, `input[type=file]` `appearance:none`, box-shadow only unthemes text fields/selects, computed `appearance` stays `auto` as Chrome, theme colours for disabled/dark/hover/pressed; Twitch "Search Tags" 188 vs 202 (page sets border 0; older gap) |
| P2b.S6d | 132268eb | (planned as "block-level controls stop stretching"; the agent showed they never stretched, so it became:) control intrinsic sizes as `html.css` / `SliderIntrinsicInlineSize`: range 129×16 margin 2, color 50×27 border-box, meter 80×16, radio margin `3px 3px 0 5px`; checkbox/radio baseline at the border box (`layout_theme.cc`): hand-written golden rows failed before, pass after; `decoded.layout`, forms goldens moved toward Chrome. Found: PR #454 CI shard 4 `agent::` goldens (long_page a11y boxes, sessions misc/scroll) not re-blessed after S6c's 2 px borders (shards 1–3 died on an Ubuntu apt mirror). Left: color input `ButtonFace` background; progress/meter `vertical-align:-0.2em` |
| P2b.S6f, S6g | 7973296a, 3b74694f | PR #454 CI and a full local run found 13 tests the S3/S6a–S6d agents had not run. S6f: 8 goldens moved only by the intended control sizes (agent a11y boxes, sessions, spaces, jsdom `layout_unseen`, native counter png/out), each read by hand and re-blessed. S6g: 5 window tests failed 3/3 on the branch and passed at its base 3daf7303; cause 477b836a (buttons `border-box`, 4 px shorter): click points and frame rows moved to the new, Chrome-like layout. The 13 pass after; CI on PR #454 is the full re-check. Rule from here: a step that changes the UA sheet or layout runs the full browser suite once before its commit |

### P0.S5: the first run (2026-11-30 08:30, live, real window, empty profile)

`python3 browser/tools/daily.py run --profile <empty>`: 1 passed, 21 failed.

| Journey | Result | First failing step | loops>100ms |
|---|---|---|---|
| youtube.home | FAIL | 2 wait:ytd-rich-item-renderer | 3 |
| youtube.search | FAIL | 2 click:input[name=search_query] | 4 |
| youtube.play | FAIL | 2 click:ytd-rich-item-renderer a#thumbnail | 3 |
| youtube.controls | FAIL | 2 wait:video | 63 |
| youtube.menus | FAIL | 2 wait:ytd-rich-item-renderer | 3 |
| youtube.comments | FAIL | 2 wait:video (the journey now waits for ytd-watch-metadata) | 5 |
| youtube.zhuyin | FAIL | 2 click:input[name=search_query] | 50 |
| claude.open, .send, .old_chat, .attach, .copy_code | FAIL | 2 (the editor or sidebar) | 5-6 |
| chatgpt.open, .send, .old_chat | FAIL | 2 (#prompt-textarea or sidebar) | 4-5 |
| twitch.front | PASS | - | 78 |
| twitch.play, .chat, .chat_type | FAIL | 2 click:[data-a-target=preview-card-image-link] | 12-14 |
| x.home, .post, .compose | FAIL | 2 (a tweet or the editor) | 13 |

Ranked failures (journeys blocked), each a card under its owner:
1. Bot walls, 11: Cloudflare stays at "Verifying..." on claude.ai and
   chatgpt.com; Twitch's directory cards never load while Kasada's
   `ips.js` (k.twitchcdn.net) rejects with `Cannot read properties of
   null (reading 'length')`. Card `cards/daily/P1.S1.md`.
2. YouTube home stays a gray skeleton (no masthead search box) after
   15 s; the watch page draws its masthead. 5. Card `cards/daily/P3.S1.md`.
3. YouTube watch page has no `<video>` element at all; 3 rejections
   `UnknownError: The operation failed`. 2. Card `cards/daily/P4.S11.md`.
4. X needs the sign-in (expected logged out), 3; its own errors: a
   rejection `Cannot assign to read only property 'name' of object`
   (abs.twimg.com Cw-9YlpW.js:2) and 404s on api.x.com
   `/1.1/flow/timeline.json`. Card `cards/daily/P1.S5.md`.
5. A YouTube worker throws `document.querySelectorAll is not a
   function` (watch page and zhuyin). Card `cards/daily/P2.S8.md`.
Slow loops: twitch.front 78, youtube.controls 63, youtube.zhuyin 50
(P3.S2).

Found by the run and fixed in it: a rejection's `at URL` kept the query
(`ips.js?KP_UIDz=...`); evidence lines now cut it (`window_evidence_lines`
loads the worker with `?k=secret`).
