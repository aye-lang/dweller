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
4. Codecs: H.264 and AAC first, by VideoToolbox and AudioToolbox loaded
   with `dlopen` (as ANGLE is). YouTube and Twitch both serve them.
   VP9, Opus and AV1 only if a journey needs them. No EME (none of the
   journeys plays DRM media).
5. Speed: no JIT in this plan. The budgets are per journey (P3). If the
   interpreter cannot meet them after P3, a baseline JIT gets its own
   plan with the numbers that show it.
6. Journeys with a side effect (post, send, subscribe) run to the send
   control and stop. Chat journeys send one short fixed prompt.
7. Password manager, autofill and passkeys are P7 (owner, 2026-11-30;
   this replaces "out"). They do not block P0 to P6: until P7, a
   sign-in that needs a passkey uses the site's other method.
8. Two profiles, `You` and `AI` (owner, 2026-11-30). Each has its own
   cookies, storage and passkeys. Agent tabs open in `AI`. One `AI`
   profile for all tasks, so one sign-in serves every task.
9. The agent never holds a secret. It writes `[pass:<name>::<field>]`
   and the browser process puts the value in; what the agent reads back
   (value, DOM, screenshot, console, network) shows the reference.
10. Passkeys live in Dweller's own authenticator, not iCloud Keychain:
    the system one needs the owner's touch on each use, so an agent
    cannot use it alone.
11. Each pass and passkey has one of three settings for the AI: ask
    each time, allowed, never (owner, 2026-11-30). A new item is "ask
    each time". The first time the AI wants an item on a site the owner
    is asked, and the answer is one of: allow this once (it keeps
    asking), always allow, never. The AI's action waits for the answer.
12. The window's design is fixed (owner, 2026-11-30); the source is the
    Paper file `dweller`, artboards 03 to 10. No tab strip and no
    toolbar: one sidebar on the left (248 px) holds the window buttons,
    back, forward, reload, the address, the tabs in a column and the
    `You` / `AI` switch. The sidebar collapses; the page then fills the
    window, and the left edge shows the sidebar over the page while the
    pointer is there. Cmd-L opens one floating bar for an address, a
    tab name or a task for the AI. Colours: ink `#0B0B0C` and white;
    chrome yellow `#FFD400` means the AI and nothing else, and the
    `AI` profile's sidebar is yellow.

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
open it. P6 last and then weekly. P7 after P1 and P2.S5; it does not hold up P5 or P6.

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

### P7: passes and passkeys, for the owner and the AI

Outcome: the owner saves a sign-in once; the AI signs in with
`[pass:<name>::<field>]` or its own passkey, and no secret is in the
agent's transcript. After P1 (sign-in works) and P2.S5 (one input path).

| Step | Change | Verify | After |
|---|---|---|---|
| P7.S1 | profiles `You` and `AI`: separate cookie jar, storage and cache; agent tabs open in `AI`; the window switches between them | a cookie set in one is absent in the other | – |
| P7.S2 | the vault: an item is a name, an origin and named fields; the file is encrypted with a key held in the macOS Keychain; add, edit, delete; a setting per item for the AI: `ask` (at first), `allow`, `never` | unit test: round trip; the file on disk has no clear text | – |
| P7.S3 | for the owner: offer to save on a sign-in submit; fill on focus where the origin matches | fixture sign-in: saved, then filled | P7.S2 |
| P7.S4 | `[pass:<name>::<field>]` in the agent's `type`: the browser process puts the value in, only when the frame's and the tab's origin match the item's and the item's setting lets it: `allow` fills, `never` fails with the reason, `ask` waits for the owner's answer (S8a) | fixture: right origin fills; wrong origin, a cross-origin frame and a `never` item each fail; an `ask` item waits | P7.S2, P2.S5 |
| P7.S5 | a field filled from a pass is marked; the agent's reads (value, DOM text, screenshot, console, network log) show the reference in place of the value | fixture: the secret string is in none of the agent's outputs | P7.S4 |
| P7.S6 | a one-time-code field: `[pass:<name>::otp]` gives the current TOTP code | RFC 6238 vectors | P7.S4 |
| P7.S7 | WebAuthn: `navigator.credentials.create` and `get`, `PublicKeyCredential`, on a software authenticator (ES256, attestation "none"); keys in the vault, per profile | WPT `webauthn/` subset; register and sign in on webauthn.io | P7.S2 |
| P7.S8 | consent: in `You`, each passkey use asks Touch ID; in `AI`, a passkey follows the item's setting as in S4 | fixture: `You` waits for the prompt; `AI` signs in alone on `allow`; `never` fails with the reason | P7.S7 |
| P7.S8a | the question to the owner when the AI wants an `ask` item: it names the item, the field and the site; the answers are allow once, always allow, never; it shows in the window and on the AI's task; no answer in 5 minutes pauses the task | fixture: each answer gives the right result and the right setting after | P7.S4 |
| P7.S9 | a log of each pass and passkey use by the AI (item, field, site, time), on the Passes page | the fixture runs of S4 and S8 show there | P7.S4, P7.S8 |
| P7.S10 | the Passes page, the save prompt and the S8a question, from the Paper file `dweller` | the owner looks at it | P7.S3 |
| P7.S11 | journey: the AI signs in to a fixture site with a pass, an OTP and a passkey | green; grep of the run's folder for the secrets finds nothing | P7.S5–S9 |

### P8: the window of decision 12

Outcome: the window looks and works as the Paper file `dweller` shows.
After P7.S1 for the steps that need the two profiles; the others can
start now. Each step is checked against its artboard by a screenshot.

| Step | Change | Verify | After |
|---|---|---|---|
| P8.S1 | the sidebar replaces the tab strip and the toolbar: window buttons, back, forward, reload, address, tabs in a column, new tab (artboard 06) | screenshot next to 06; the window suite passes | – |
| P8.S2 | collapse: a button and Cmd-\ hide the sidebar and the page fills the window (03); the state is kept over a restart | window test: the page's width is the window's | P8.S1 |
| P8.S3 | peek: with the sidebar hidden, the pointer at the left edge shows it over the page, and it goes when the pointer leaves (10) | window test with real pointer events | P8.S2 |
| P8.S4 | the Cmd-L bar: an address goes, a tab name switches, a sentence becomes a task for the AI; the row for this page has back, reload and copy link (04) | window test for each of the three | P8.S1 |
| P8.S5 | the `You` / `AI` switch, the yellow sidebar with tabs under their tasks, and "The AI is driving this tab" with Take over (07) | screenshot next to 07; Take over stops the AI's input | P7.S1, P8.S1 |
| P8.S6 | with the sidebar hidden and the AI at work: the pill at the bottom, which opens to the steps and Take over, Pause, Stop (03, 05) | window test: each of the three controls acts | P8.S5 |

The Passes page (08) and the AI's question (09) are P7.S10.

## Progress

| Step | Commit | Result |
|---|---|---|
| P0.S1 | 4e230345 | `daily.py list` prints 22 journeys; a bad step kind exits 1 |
| P0.S2a | 0e682044 | `find:`, `click:found`, `until:`, `timeout:` words; `window_events_find_until` passes (rerun in main). A miss ends the script with exit 0; the log line is the signal |
| P0.S2b | f8879023 + main fix | `daily.py run` on fixtures: test.click, test.go2, test.file PASS, test.miss FAIL at step 2. Main added: a later `go` waits for the new document; a journey `file` answers the picker (`DWELLER_PICKER`) |
| P0.S3 | e4b38636 | `evidence:` lines for HTTP >= 400 (fetch, xhr, refused ws), rejections, worker errors; `evidence.log` per journey; `window_evidence_lines` passes (rerun in main). A rejection has no location yet: P0.S7 |
