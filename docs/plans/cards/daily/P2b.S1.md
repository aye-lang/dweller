# P2b.S1: style gap against Chrome on the daily sites (diagnosis, 2026-11-30)

Setup: Dweller window `--width 1280 --height 800 --frames 600 --until-idle`
(PNG 2560x1600; the page viewport is 1280x760 under the 40 px toolbar).
Chrome 158 headless, throwaway profile, 1280x800 at scale 2, driven over
CDP (`cdp.py`): a plain `--screenshot` got Cloudflare's "verifying" page on
chatgpt.com and never finished x.com, so the CDP run sets a non-headless
UA, `Accept-Language: en-US` and `prefers-color-scheme: light` (headless
Chrome followed the dark system theme). Image pairs (not committed):
`$SCRATCH/p2b/<page>/dweller.png` and `chrome.png`, where `$SCRATCH` =
`/private/tmp/claude-502/-Users-solemnis-Documents-ayelang/4f4c999a-39cd-4b0c-8e45-7f0430ee4b8b/scratchpad`.
Fixtures: `$SCRATCH/p2b/fx/cases.html`, `$SCRATCH/p2b/fxsrv/var2.html`.

## Pages and main differences

| page | style differences (Dweller vs Chrome) | not CSS |
|---|---|---|
| yt-home | all text Roboto Light; search-button icon 6 px high | – |
| yt-watch | text Light, 500 = 400; search icon high; Subscribe label grey on black | player and the related column are empty |
| yt-search | text Light, bold runs ("Lofi", "22 products") not bold; search icon high | chips row and all `yt-icon`s are missing |
| twitch-home | "Search" placeholder at the top of its box | stuck on skeletons (no data) |
| twitch-dir | both search placeholders at the top; "Search Tags" 121 px wide, Chrome 201.5; no underline on the active tab | cards stay skeletons |
| x-home | close; Google button 334 px wide, Chrome 384 (GSI iframe) | – |
| claude-login | "Enter your email" at the top of the field (8 px high); hero box has square corners | hero `<video>` (mp4) not drawn |
| chatgpt | label at the top of every pill (Log in, Sign up, suggestion, sidebar Log in); all text Arial, not SF (Sign up is 136.7 px wide, Chrome 128.8) | – |

At 1280 the chatgpt pills are not taller than Chrome's: both are 44 px
(`min-height: 44px`, border-box). Dweller makes a button taller only when
it has no author `box-sizing` (cause 5).
## Ranked causes (pages × area)

1. **One variable-font file shared by several `@font-face` weights.**
   Pages: yt-home, yt-watch, yt-search, on all of their text. Google Fonts
   `css2?family=Roboto:wght@300;400;500;700` gives four rules with one
   `src` (the same `…KFO7Cnq…azQ.woff2`, a `wght` axis). Chrome draws each
   at its own weight (fixture widths 317.3 / 323.4 / 328 / 331.9 px).
   Dweller draws 300, 400 and 500 all at 300 and 700 too light (screenshot
   of `var2.html`). The same file as a static 400 TTF draws correctly.
   Suspect: `freetype.addWebFont` reuses the face of the first rule with
   that URL, and that face keeps the first rule's range.
2. **Form-control content is not centred vertically.** Pages: claude-login,
   twitch-home, twitch-dir, yt-home, yt-watch, yt-search (6). Selectors:
   claude `input#email` (`height:40px; line-height:22px; padding:1px 0;
   appearance:none`): Chrome centres the text, Dweller puts the line at
   y+1. Twitch `input.ScInputBase…` (`display:flex; height:36px/32px;
   line-height:21px`): Dweller makes an anonymous block at the top.
   YouTube `button.ytSearchboxComponentSearchButton` (`display:block`,
   inner height 38, 24 px icon): Chrome centres it, Dweller tops it.
   Fixture `cases.html`: `b2` text centred at y=102 in Chrome, at the top
   in Dweller; `i1` line at the top in Dweller, centred in Chrome.
3. **Flex `align-items:center` ignores the height added by `min-height`.**
   Pages: chatgpt (8 elements), yt-watch and yt-search
   (`badge-shape.ytBadgeShapeHost`), claude-login (2 `span.inline-flex`),
   counted in Chrome where the box equals its `min-height` and the
   content is more than 4 px shorter. Example: chatgpt `button.x6s0dn4`
   with `display:inline-flex; align-items:center; min-height:44px;
   line-height:20px`. Chrome puts the label at +12; Dweller puts the line
   at +0 (`d-layout.txt`: button (1053.76, 8) 65.52x44, line at y 8).
   Fixture `cases.html`: `d1` (a div, so not button-specific) has its child
   at 54 in Chrome and 46.6 in Dweller.
4. **`system-ui` / `-apple-system` / `ui-sans-serif` map to Arial.**
   `font.SANS_NAMES` sends them to `freetype.SANS` (Arial/Helvetica);
   Chrome uses SF Pro (`/System/Library/Fonts/SFNS.ttf`, variable). On
   chatgpt all 21 visible text runs start with `-apple-system-body,
   ui-sans-serif, -apple-system`. Widths drift by about 6 % and lines
   wrap in other places (sidebar promo heading). Among the 8 pages only
   chatgpt is hit, but GitHub and most Tailwind sites are too.
5. **Form-control intrinsic sizing.** With an author `display:flex`, an
   input's auto width becomes the width of its content: Twitch "Search
   Tags" box 121 px vs Chrome 201.5; fixture `i2` 1280 vs 169.5; plain
   `i4` 146 vs 153.5. The UA sheet (`css/ua.aye:43`) has no
   `box-sizing:border-box` for buttons, so fixture `b2`
   (`min-height:44px`) is 48 px tall vs 44. Pages: twitch-dir, plus any
   site that does not reset `box-sizing`.

Smaller: the inline-flex baseline adds 2.6 px to the line (`cases.html`
46.6 vs 44); `overflow:hidden` + `border-radius` does not clip the claude
hero; a web font named only in `style=""` is never fetched
(`engine/fonts.familyUsed` reads only sheet declarations).

## Unsupported CSS (telemetry, static CSS only)

Collected from `dump --layout` without `--js`, one profile per page.
`dump --js` on YouTube ran past 170 s and was killed, which writes no
telemetry, and the `--frames` window records none. So Twitch (11) is
undercounted, because its CSS comes through JS. Distinct css names per page:

| chatgpt | yt-watch | yt-home | yt-search | x-home | claude-login | twitch-home | twitch-dir |
|---|---|---|---|---|---|---|---|
| 95 | 76 | 58 | 58 | 52 | 29 | 11 | 11 |

158 distinct names in all, in `$SCRATCH/p2b/tel-perpage.txt`.

Those that can change pixels (pages): `mix-blend-mode` 7;
`backdrop-filter`, `appearance` 6; `display: -ms-flexbox` 5 (YouTube also
`-webkit-flex`, `-webkit-inline-flex`, `box`, `-moz-box`); `anchor()` /
`anchor-size()`, `text-box` 4; some `color-mix()` forms (plain `in srgb`
works), `round()`, `-webkit-gradient()`, `width: -webkit-fit-content` 3;
logical corner radii, `border-block-*` / `border-inline-*` 2. None of
these explains a visible difference in these captures. The rest
(`cursor`, `user-select`, `scrollbar-*`, `scroll-snap-*`, `touch-action`,
`contain`, `content-visibility`, `view-transition-*`) do not change a
static frame.

## Proposed fix steps (one cause each)

- **P2b.S2: shared variable-font file.** In `addWebFont` and `weighted`,
  give each `@font-face` rule its own weight range over the shared file.
  The fixture is `var2.html`: four rules (300/400/500/700) with one Roboto
  variable woff2 and a span per weight. It should render four distinct
  weights, with widths within 1 px of Chrome's 317.3 / 323.4 / 328 /
  331.9 at 40 px. Verify with a window or `screenshot` test, because
  `dump` does not apply web fonts.
- **P2b.S3: centre form-control content vertically.** `<input>`: centre
  the single line in the content box whatever its `display`; `<button>`
  that is not flex or grid: centre the anonymous content box. Fixture
  (`dump --layout` goldens): `<input style="height:40px;line-height:22px;
  padding:1px 12px;box-sizing:border-box">` at y=0 puts the line at y 9,
  and the same with `display:flex`; `<button style="display:block;
  height:40px;padding:0"><svg width=24 height=24>` puts the icon at y 8.
- **P2b.S4: flex cross size from `min-height`.** For a single-line flex
  container, take the line's cross size from the container's inner size
  after `min-height`/`max-height`, then align. The fixture is
  `<div style="display:flex;align-items:center;min-height:44px">
  <span style="line-height:20px">x</span>` and the span should be at y 12.
  Run it for `inline-flex` and `flex-direction:column` with
  `justify-content:center` too.
- **P2b.S5: map system-ui to the system face.** Point `system-ui`,
  `-apple-system`, `BlinkMacSystemFont` and `ui-sans-serif` at
  `/System/Library/Fonts/SFNS.ttf`, a variable font, so weights 400/500/600
  work. Use Arial when the file is missing. Fixture: `font:600 14px
  system-ui` on "Sign up for free" should be 110.7 → ~103 px wide, within
  1 px of Chrome's text width. Its golden runs with `--font system` only;
  `fixed` stays as it is.
- **P2b.S6: form-control intrinsic size.** An input with `width:auto`
  keeps its control width (`size`=20 average chars plus padding) under any
  `display`; the UA sheet gets `box-sizing:border-box` for buttons.
  Fixture `cases.html` rows `i2`, `i3`, `i4` should be 169.5 / 169.5 /
  153.5 wide and `b2` 44 px tall, within 2 px (widths depend on the font).

## Not measured

- YouTube `dump --js` (past 170 s, killed twice), so there are no Dweller
  computed styles for YouTube. The YouTube causes come from Chrome
  computed styles, the pixels and the fixtures.
- Why the YT watch Subscribe label is grey and why Twitch's active-tab
  underline is missing. Both are small; neither is traced.
- The JS-side gaps in the table (YouTube chips, icons, player, related
  column; Twitch data; claude video) belong to the JS and media plans.
