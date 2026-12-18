# U21 — UI overhaul: build contract (proposal A + B's context menu + C's drop zones / compact)

_U21 orchestrator, 2026-12-18. Owner decision D-U20-O-5. Mockups: `docs/design/ui-proposals/propA_*.png`, `widgets.png`; mockup code `tools/ui-proposals/{kit,prop-a,prop-c,widgets}.js` (tools only, never imported by the game). Description for the owner: `docs/design/UI-OVERHAUL-PROPOSALS.md`._

Goals: a UI layer with its own resolution (640×360, compact 480×270) and its own integer scale over the live pitch; a fixed frame (top bar, nav rail with badges, bottom help bar with the keys of the device in use); modern pixel widgets (hover, wheel, focus ring, tooltips, toasts, modals, scroll bars, sortable columns, filter chips, drag and drop, context menu, cards / drop zones); mouse, keyboard, pad and touch; migrated screen by screen while the old 320×256 screens keep working. **The match, its 320×256 HUD and the pause / half / full overlays do not change in U21 block 1.** The new layer must not cost the match any fps.

Hard rules (CLAUDE.md): no libraries, no build step, everything rasterized by our code into an indexed layer (no alpha, no anti-aliasing, no DOM widgets; the hidden `<input>` for the OS keyboard and CSS cursors are the only DOM help). Palette colours only. Deterministic UI code (time from the frame/tick counter given to it, no `Date`, no `Math.random`).

## 0. Streams and file ownership

| Stream | Owns (only these files) | When |
|---|---|---|
| **O** orchestrator | this doc, MANAGER-EVENTS.md, tracking, final wiring of `cfg.rules` | — |
| **B-ENG** engine + scene | `src/engine/render/passes/ui.js` (new), `src/engine/render/renderer.js` (register the pass, palette slots), `src/engine/ui/scale.js` (new), `src/engine/input/{index,touch,keyboard,gamepad}.js`, `src/scenes/game.js`, `src/main.js` (only if needed: layout fields, a `uikit` dev scene entry), `src/scenes/uikit.js` (new, optional), `tools/qa/u21-ui-perf.mjs` (new); tests `tests/u21-ui-scale.test.mjs`, `tests/u21-input.test.mjs`, `tests/browser-u21-ui.test.mjs` | phase 1, parallel with B-KIT |
| **B-KIT** widget kit + runtime + frame | `src/game/ui/{palette,kit,runtime,widgets,frame,icons}.js` (new), `tools/qa/u21-kit-shots.mjs` (new, node: layer → PNG), tests `tests/u21-ui-runtime.test.mjs`, `tests/u21-ui-kit.test.mjs` | phase 1, parallel with B-ENG |
| **B-MKT** block 1 screens | `src/game/view/mgr-ui/*.js` (new: hub, market, offers, transfers, shared bits), `src/game/view/manager-screens.js` (bridge + state shared with the new screens), `src/game/menus.js` (only the bridge hook), `tools/qa/u21-ui-shots.mjs` (new) | phase 2, after B-ENG + B-KIT |
| later blocks | contracts / finances / board → squad / tactic → general menus + compact pass | after the owner's look at block 1 |

Every stream writes `docs/tracking/rounds/U21/<STREAM>.md` (a CHANGELOG-format entry + decisions `D-U21-<STREAM>-n`), never CHANGELOG / DECISIONS / STATUS. No `git commit`. A change needed in a file you do not own → "open issues".

## 1. The UI layer and its scale (B-ENG)

### 1.1 Size and mode — `src/engine/ui/scale.js` (pure)

`uiLayout(devW, devH, dpr, { mode = 'auto' } = {}, out = {})` → `{ mode: 'full'|'compact', dw, dh, s, uw, uh, x, y }`:
- Design sizes: full `dw × dh` = 640×360, compact 480×270.
- `mode 'auto'`: compact when 640×360 would get less than 1.5 CSS px per UI pixel, i.e. `devW/dpr < 960 || devH/dpr < 540` (phones, small tablets, small windows); otherwise full. `?ui=full|compact` and an OPTIONS row later (`uiSize: AUTO / FULL / COMPACT`, block 4) force it.
- `s` = the integer device px per UI px: `max(1, floor(min(devW / dw, devH / dh)))`.
- The layer covers the canvas: `uw = floor(devW / s)`, `uh = floor(devH / s)` (always ≥ `dw × dh` except when `s` = 1 on a too small screen: then `uw × uh` is the canvas and layouts must clip, not crash). Leftover device px (< s) split evenly: `x = (devW − uw·s) >> 1`, `y` likewise.
- Portrait phones: compact mode on a `uw < uh` layer is allowed to look poor in U21 (the manager is a landscape mode); the existing "TURN YOUR DEVICE" rule is not extended.

### 1.2 The layer

Same indexed format as the HUD layer: `createLayer(uw, uh)` from `src/engine/render/font.js` (`px` 0 = transparent, v = palette index + 1, 255 = HOLE; `version`, `used`, `dim`). All font.js drawing functions work on it unchanged (same 5×7 font, same shadow rule). The scene owns one UI layer and resizes it with `layer.resize(uw, uh)` when the canvas or the mode changes.

### 1.3 The pass — `src/engine/render/passes/ui.js`

- Runs **after `present`**, onto the canvas (default framebuffer), viewport = the whole canvas. Registered in every renderer (renderer.js pass list, name `'ui'`). Reads `fc.view.uiLayer` and `fc.view.uiLayout` (the `uiLayout` result); no-op (no draw call, no upload) when either is missing or `!layer.used && !layer.dim`.
- Fragment: device px → UI px `u = floor((frag − origin) / s)`; `v = layer[u]`:
  - `v` 1..254 → palette colour `v − 1` (the renderer's palette texture: share the hud pass's or keep its own copy, uploaded on `palette.version`);
  - `v` = 0 → if `layer.dim`: the scene's resolved frame at this device pixel (sample `targets.resolve` with the present mapping: `layout.x/y/scale` + margin), dimmed with the HUD dim remap (`floor(c/2/16)·16`); else `discard`;
  - `v` = 255 (HOLE) → the undimmed frame (for windows onto the 3D kit figures etc.).
- Upload only when `layer.version` changed (640×360 R8UI = 230 kB). No per-frame allocation.
- **Palette slots**: the UI colours are registered in every renderer right after the base 11 and U1/U2, in this fixed order, so their indices are the same in every renderer: `ui:HI` (16,80,16) and `ui:LO` (0,32,0) (proposal A). Use `src/game/ui/palette.js` (B-KIT) as the single list (`UI_RGB`, `UI`), and assert at renderer creation in game.js that the indices match `UI` (warn + fall back to PANEL/BLACK if not). The match HUD never uses them.

### 1.4 Scene wiring — `src/scenes/game.js`

- One `uiLayer`; `uiLayout` recomputed on resize (from `layout.cw/ch` + `devicePixelRatio`). Put both on every RenderView the scene renders (demo view, team-select view, match view while a v2 screen is shown).
- **Bridge.** `menus.v2Screen()` (B-MKT adds it; until then always `null`) returns the current screen's v2 module or null. When non-null:
  - the legacy HUD layer gets nothing from the menus (the demo / pitch still renders behind), `uiLayer.dim = true`, and the scene runs the UI runtime (B-KIT) for that screen every frame;
  - nav events go to the runtime (converted to UI px, §2), not `menus.handle`; the runtime's unconsumed events (`back` on a screen with no overlay, etc.) go to the screen's `event()` then to `menus.handle` as today;
  - `setUiMode` (the 320×256 menu zoom level) is not needed while a v2 screen is up (the pitch behind can use the play level).
- When null: exactly today's behaviour; `uiLayer` cleared once (`used = false` → the pass skips).
- Redraw policy: the UI layer is redrawn on any event, on `ui.dirty` (state change), and at most at 10 Hz for animations (focus ants, toast timers, caret). Measure the draw time (§7).

## 2. Input (B-ENG) — new nav events, all additive

Pointer events carry **client CSS px** `cx, cy` in addition to the existing frame `x, y`; the scene converts with `uiPoint(cx, cy)` → UI px (`(cx·dpr − x) / s`). Existing events keep their meaning so the legacy screens and the match are untouched.

| event | source | notes |
|---|---|---|
| `hover { cx, cy }` | mouse/pen `pointermove` without buttons | coalesced to at most one per poll |
| `pdown / pmove / pup / pcancel` | existing (U6) | + `cx, cy, button` (0 left, 2 right) |
| `tap` | existing | + `cx, cy`; not emitted after a long press or a drag |
| `ctx { cx, cy }` | right click (button 2); touch long press 0.5 s with < 8 px of movement; keyboard ContextMenu key / Shift+F10 / `M`(menus only); pad X (button 2) **in menus** | the native context menu stays suppressed |
| `wheel { dy, cx, cy }` | wheel in menus | lines: deltaMode 1 → ×16 px; in play the wheel keeps zooming (`zoomIn/zoomOut`, unchanged); the scene decides by flow |
| `info` | pad SELECT/BACK button (8) or `I` / F1 | show the focused item's tooltip |
| `pageUp / pageDown / home / end` | keys; pad LT / RT (in menus) for pages | |
| `tabNext / tabPrev` | existing (Tab, Q/E, pad LB/RB) | + Shift+Tab = tabPrev |
| `fire / back / up / down / left / right` | existing | Enter = fire, Esc = back as today |
| `char / paste` | existing text entry | the market NAME box uses it |

- `lastDevice()` → `'key' | 'pad' | 'touch' | 'mouse' | null` (mouse split from touch by `pointerType`; hover counts as mouse use).
- `setCursor(kind)` — `'arrow' | 'hand' | 'grab' | 'none'`: CSS cursor on the canvas built once per scale from the pixel cursor shapes of `src/game/ui/icons.js` (`CURSORS`; B-KIT) as PNG data URLs at the UI scale (hard pixels, hotspot from the shape). Hidden while the pad / keys are in use (`none` after a key/pad event, back on mouse move).
- Pad X in **play** stays SHOOT; the `ctx` mapping applies only in `setMode('menu')`.

## 3. The UI runtime (B-KIT) — `src/game/ui/runtime.js`

An immediate-mode UI: every frame the screen draws itself and **declares regions**; events are resolved against the regions of the last drawn frame.

```js
const ui = createUI({ pal: UI, mode: 'full' | 'compact' });
// per frame (scene):
ui.frame(layer, tick, { device, hints })         // start: clears the region list
screen.draw(ui, ctx)                              // draws + declares regions
ui.end()                                          // overlays: context menu, tooltip, toasts, modal, drag ghost, focus ring
// per event (scene): handled = ui.event(ev)      // ev in UI px (x, y) + type; returns { used, action? }
```

- `ui.region(id, x0, y0, x1, y1, opts)`: `opts = { focus?: true, group?: 'list'|..., tip?: [lines], help?: 'bottom bar line', fire?(), ctx?: [menu items], drag?: payload, drop?: { accept(payload) → { ok, label }, onDrop(payload) }, cursor?: 'hand', scroll?: id }`. Returns `{ hover, focus, pressed }` of **this** id (from the previous frame) so the widget draws its state.
- **Focus manager**: one focused id. Arrow keys / d-pad = spatial navigation among focusable regions of the focused group (nearest centre in the pressed direction, with a perpendicular-distance penalty); `tabNext/tabPrev` = next/previous group in declaration order (nav rail, filters, list, detail pane…); FIRE = the region's `fire`; `back` = close the top overlay, else not consumed. Mouse hover never moves the keyboard focus, a click does. The focus ring (yellow/black marching ants, 2 px outside, + the red ▶ for rows) is drawn only while the last device is key / pad.
- **Scroll containers**: `ui.scroll(id, rect, contentH, rowH)` → `{ top }`; wheel over the rect, dragging the thumb, PG UP / PG DN, and "focus follows": moving the focus to a row out of view scrolls it into view. Scroll bar widget (7 px) drawn by `widgets.vscroll`.
- **Tooltips**: mouse still 0.4 s (24 ticks) over a region with `tip` → yellow tooltip with a tail, placed inside the layer; `info` shows it for the focused region; touch long-press shows it when the region has no `ctx`. The bottom help bar always shows `help` (or the tooltip's first line) of the hovered or focused region.
- **Context menu**: `ctx` event over a region with `ctx` items → a menu at the pointer (or at the focused region); items `{ label, key?, disabled?, run() }`, separators; arrows / hover / FIRE / click; `back` or a click outside closes.
- **Toasts**: `ui.toast({ kind: 'info'|'offer'|'done'|'bad', lines, go?() })` → stacked top-right under the top bar (max 3, newest on top), 4 s life with a shrinking timer bar, × closes, click = `go`.
- **Modal**: `ui.modal({ title, lines, buttons: [{ label, kind: 'primary'|'danger'|'normal', run }], danger, def })` → backdrop dimmed by a 50 % black checker over the UI (and the pitch stays dimmed), panel centred, default button focused; FIRE/ENTER = focused button, `back`/ESC = cancel. Blocks every region below it.
- **Drag and drop**: a region with `drag` starts a drag after 4 px of pointer movement (touch: after the long-press threshold is NOT reached and the finger moves… i.e. touch drags start on movement > 8 px from a press on a draggable; long press without movement = ctx/tooltip). While dragging: the source is drawn as a dashed hole by its widget (`state.dragging`), a dithered ghost follows the pointer, drop regions whose `accept` says ok get a yellow dashed border (double when hovered) and a tooltip with `label`; refused ones red with "× FULL"-style label. Release over an accepting drop → `onDrop`. **Keys / pad**: FIRE-hold or `ctx` → "PICK UP" menu item on a draggable puts it in *carry* mode: arrows move between accepting drop regions, FIRE drops, `back` cancels.
- Deterministic and DOM-free: testable in node with a fake layer and synthetic events.

## 4. The widget kit (B-KIT) — `src/game/ui/{palette,kit,widgets,icons,frame}.js`

Port the mockup kit (`tools/ui-proposals/kit.js`, `widgets.js`) to production code (the tools copy stays as it is). Look = the mockups (`widgets.png`, `propA_market.png`).
- `palette.js`: `UI_RGB` (the new slots), `UI` index table (base indices from `hud.js IDX` + U1 = yellow, U2 = cyan + HI, LO), `PAL_NODE` (full rgb list for node PNG shots).
- `kit.js` (primitives): pane (title band), button (normal / hover / pressed / primary / danger / off), focusRing, dashed rect, tooltip, chip (on / add / hover), keycap (key / pad / mouse / touch kinds), hints row, toast, modal panel, menu (context / dropdown), meter, attrBar (2-px segments, yellow ≥ 8), checker dither, ghost (dithered copy), sprite (icons), badge (club badge from kit colours, two colours), miniPitch, token, th (sortable header), triangle.
- `widgets.js` (built on runtime + kit): `button(ui, id, x, y, label, opts)`, `table(ui, id, rect, { columns: [{ key, label, w, align, sort?, fmt?, ink? }], rows, sort, onSort, selected, onSelect, onFire, rowCtx, rowDrag, rowTip, zebra })` (header click = sort, again = reverse; ▲/▼ on the active column; scroll; hover; focus), `chips(ui, id, x, y, chips, { onRemove, onAdd })`, `tabs(ui, id, ...)`, `slider(ui, id, rect, { value, min, max, step, zones })` (the tricolour bid bar), `textBox(ui, id, rect, value, { onChar })`, `cardStrip(ui, id, rect, cards, { drag, drop })` (C-style cards: position stripe, OVR, mini figure in kit colours, name, club, price), `dropZone(ui, id, rect, label, accept, onDrop)`, `vscroll / hscroll`.
- `icons.js`: 7×7-ish pixel icons for the rail (home, shirt, tactic, swap, mail, scroll, money, star, list, ball, news, disk, back), cursors (arrow, hand, grab) as row strings.
- `frame.js` — the fixed chrome:
  - **full (640×360)**: top bar rows 0–16 (club badge + name, season, MD n/N, position, points | BAL, TRF budget, WAGES bill/budget, window pill yellow "SUMMER WINDOW 4 WK" / grey "WINDOW SHUT"); left nav rail x 0–88 (12 items, icons + labels, active = yellow bar + PANEL fill, badges: red count, yellow "!"); bottom bar 14 px (left: help line of the hovered/focused region; right: hints with keycaps for `lastDevice`: key → ENTER/ESC/TAB/◀▶, pad → A B X Y LB RB, mouse → CLICK R-CLICK WHEEL, touch → TAP HOLD). Content rect = the rest (≥ 552×330 at 640×360; grows with the layer).
  - **compact (480×270)**: top bar 13 px (badge, club, BAL, window pill); bottom tab bar 22 px (HUB, SQUAD, MARKET, CLUB, LEAGUE; ≥ 9×9 px touch targets everywhere, tabs 96×22); no rail, no hint bar on touch (the help line moves above the tabs, 1 row). Content rect = the rest.
  - `drawFrame(ui, model, { active, mode })` where `model` = plain data the manager screens compute (`{ club, colours, season, md, pos, pts, bal, trf, wages, window, badges: { offers, contracts, news } }`), nav items = `[{ id, icon, label, screen, badge }]`. The frame declares its regions (rail = focus group `nav`), so TAB reaches it.
- `tools/qa/u21-kit-shots.mjs`: node script drawing a widget sheet (like `widgets.png`) + the empty frame (full and compact) + a runtime state sheet (hover, focus, tooltip, context menu, modal, drag) to PNGs in `docs/tracking/rounds/U21/kit/` (zlib PNG writer, no deps), at ×2.

## 5. Block 1 screens (B-MKT, phase 2) — manager hub and market

Design = `propA_hub.png` / `propA_market.png`, adapted to the real data and the real season API (`season.js`, `market.js`, `transfer.js`). The legacy 320×256 versions stay in `manager-screens.js` (they are the fallback with `?ui=legacy`, and tests use them) until block 4 removes them.
- **HUB** (`mgrhub`): next fixture panel (PLAY / SIMULATE buttons, opponent badge, conditions), league mini-table around the user's club, last results, news feed, money/board strip; the nav rail replaces the 2×10 menu.
- **TRANSFER MARKET** (`mgrmarket` + the card): filter chips (POS, AGE, OVR, PRICE, LEAGUE / FREE AGENTS) with "+ ADD" dropdown, NAME search box, result count; table (NAME, POS, AGE, OVR, POT, CLUB, PRICE, flags) with click-to-sort, wheel, scroll bar, hover tooltips on flags (BUDG, NFS, FRGN, SHUT, FULL, LIST, LOAN, FREE, TRIB…), right click / pad X → context menu (VIEW CARD, BID…, LOAN, SHORTLIST, COMPARE WITH…); right pane = PLAYER CARD (attributes, contract, phase 1 fee: ◀ bid ▶ + tricolour bar, phase 2 terms: wage / years / sign-on, buttons MAKE BID / LOAN / SHORTLIST), answers as toasts + inline line; **SHORTLIST strip** of cards (C) at the bottom of the market (drag a row onto it; a card's × removes; persisted in the career as `c.short` — an id list, kept by pack as an unknown top-level key: check `pack.js` keeps it, else open issue); **drop a player on your club badge** (top bar) = open the bid on him.
- **OFFERS** (`mgroffers`): list of bids + ACCEPT / REJECT / ASK FOR MORE buttons, ACCEPT confirmed by a modal (danger border when he is a key player).
- **TRANSFERS** (`mgrtrf`): sortable table of this season's moves, scope tabs (YOUR LEAGUE / ALL).
- Toasts for events while on these screens: bid answers, a CPU bid received, deal done.
- Nav rail entries for screens not yet migrated open the legacy screen (it must work and come back to the v2 hub with BACK).
- `tools/qa/u21-ui-shots.mjs`: Playwright, 1280×720 (full ×2) and 844×390 @ dpr 3 (compact): frame + hub, market (hover tooltip, context menu open, sorted column, drag onto the shortlist, bid modal), offers, transfers; plus a legacy screen reached from the rail. PNGs in `docs/tracking/rounds/U21/ui/` — these are the ones shown to the owner.

## 6. Later blocks (after the owner's look)

2. CONTRACTS (+ player panel with renew / release modals), FINANCES, BOARD. 3. SQUAD + TACTIC (manager, pre-match and pause: list + board + card in one screen, bench as a card strip, drag between them), LEAGUE / RESULTS / SCORERS / NEWS / SQUAD STATUS / PRE-SEASON REPORT / SEASON END. 4. General menus (mode select, options, controls, team select, cup screens, online room) + OPTIONS `UI SIZE` + compact polish + removing the legacy manager screens. The title screen and the match overlays keep the 320×256 look unless the owner asks.

### 6.1 Blocks 2–4 — streams and ownership (owner approved block 1, 2026-12-18)

The four streams run in parallel. Shared rules: the bridge is `menus.v2Screen()`; manager screens are routed by `manager-screens.js` (`mgr.has` → `mgr.v2Screen()`), every other migrated screen is registered with **`m.registerV2(screen, () => module | null)`** (menus.js, orchestrator; `?ui=legacy` disables every v2 screen). **The legacy 320×256 screens stay as the fallback in U21** (not deleted: tests and `?ui=legacy` use them; their removal is a later decision). Title screen, HUD and the half / full-time overlays keep the 320×256 look; the pause menu stays legacy except its SQUAD / TACTIC sub-screen (stream S). Each screen must work with mouse, keys, pad and touch, in full and compact; shots per stream in `docs/tracking/rounds/U21/<stream>/`, looked at.

| Stream | Screens | Owns |
|---|---|---|
| **C** manager, rest | MANAGER entry (continue / new / import), league pick, club pick, CONTRACTS + player panel (renew / release / list / loan out, modals), CONTRACTS ENDING (`mgrleave`), FINANCES, THE BOARD, LEAGUE table (all leagues, tabs), RESULTS (by round), SCORERS, SQUAD STATUS, NEWS, PRE-SEASON REPORT (+ new-rules lines `c.report.rules`), SEASON SUMMARY / end, SACKED; the flows B-MKT left legacy (expiring contracts, sacking) | `src/game/view/manager-screens.js`, `src/game/view/mgr-ui/*`, `tools/qa/u21-mgr2-shots.mjs`, tests `tests/u21-mgr2-ui.test.mjs`, `tests/browser-u21-mgr2.test.mjs` |
| **S** squad + tactic | the SQUAD / TACTIC screen everywhere it opens: pre-match (friendly, cup, manager), manager hub TACTIC edit, in-match pause (subs at stoppages, online sync unchanged): list + pitch board + player card in one screen, bench as a card strip, drag between list / board / bench (mouse, touch, keyboard carry), formation / tactic presets / roles / player orders pages, subs left with the match rule (`subInfo`) | `src/game/view/squad.js`, `src/game/view/board.js`, new `src/game/view/squad-ui.js` (+ helpers), in `menus.js` only a `m.registerV2('squad', …)` line and the config it passes to the squad screen; tests `tests/u21-squad-ui.test.mjs`, `tests/browser-u21-squad.test.mjs`; `tools/qa/u21-squad-shots.mjs` |
| **G1** general menus | mode select (`play`), OPTIONS (+ new row `UI SIZE`: AUTO / FULL / COMPACT, saved, applied live by the scene), CONTROLS (key remap), HOW TO PLAY, BALL PHYSICS, team select (`teams`; the ×3 kit figures may stay a HOLE / zoom window or be drawn as UI figures — decide and document), PLAYER pick (`pickplayer`), online CREATE / JOIN / LEFT | `src/game/menus.js` (all but the registerV2 lines of S and G2), `src/game/view/ball-physics.js`, new `src/game/view/menus-ui/*`, `src/scenes/game.js` only for the UI SIZE option (and the team-select figures if needed); tests `tests/u21-menus-ui.test.mjs`, `tests/browser-u21-menus.test.mjs`; `tools/qa/u21-menus-shots.mjs` |
| **G2** cup + editor | INTERNATIONAL CUP screens (entry, nation pick, hub, groups, bracket, results, scorers, squad status), TEAM EDITOR (+ Wikipedia import UI) | `src/game/view/cup-screens.js`, `src/game/view/team-editor.js`, new `src/game/view/cup-ui/*`, in `menus.js` only its `m.registerV2(...)` lines; tests `tests/u21-cup-ui.test.mjs`, `tests/browser-u21-cup.test.mjs`; `tools/qa/u21-cup-shots.mjs` |

Nobody edits `src/game/ui/*` (kit) except a tiny bug fix, stated in the report; widget needs → reuse / compose in the stream's own files, or open issue. Nobody edits engine / sim / manager-logic files.

## 7. Performance and tests

- **Match fps**: the ui pass compiled and registered but idle during play must not change the match frame time: `tools/qa/u21-ui-perf.mjs` (Playwright, SwiftShader, the existing perf method of `tools/qa/perf.mjs`) measures match ms/frame with the pass present vs `?nouipass=1` (B-ENG adds the switch), and the menu frame (market screen: UI draw CPU ms, upload, pass GPU ms if timers exist). Gate: play within noise (≤ 2 % or ≤ 0.1 ms); UI draw ≤ 4 ms per redraw in node for the market screen.
- Node tests: scale (modes, sizes, odd canvases, mapping), input (synthetic DOM events → nav events: hover coalescing, ctx from right click and long press, wheel in menus, tap suppressed after drag/long press), runtime (focus spatial nav, tab groups, scroll follow, tooltip timing, ctx menu, modal blocking, drag & drop with mouse and with keys, toasts expiry), kit (pixel checks of a few widgets), screens (B-MKT: market model functions pure where possible).
- Browser: boot + a v2 screen renders (non-empty UI layer, no page errors), the legacy screens and the match still work (existing browser tests pass).
- Known pre-existing failures, not caused by U21: knockout "winner after 90", match-view "22 figures".
