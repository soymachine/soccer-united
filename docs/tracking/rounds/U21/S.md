## U21/S — 2026-12-18

- **What changed**
  - `src/game/view/squad-ui.js` (new, ~1130 lines): the v2 SQUAD / TACTIC screen on the U21 UI
    layer (UI-U21.md §6.1 row S), full 640×360 and compact 480×270 (633×292 on a phone).
    Pages as tabs: SQUAD (sortable list XI + BENCH with #, NAME, POS, ROLE, OVR, FIT and NRG in
    the pause or CND / FRM when the players carry cup/manager condition and form; pitch board
    with shirt tokens; player card pane with attribute bars, role stepper and ORDERS; C-style
    bench card strip), TACTIC (every legacy row with ◀▶ steppers + team fit, preset text, team
    profile and press zone / back line drawn on the board), ROLES (role of every position +
    every allowed role of the selected one with suitability bars), ORDERS (the legacy per-player
    instruction rows). Top bar: kit badge, team, context (BEFORE THE MATCH / LEAGUE MATCH /
    CUP MATCH / TACTIC / PAUSE), formation + preset, SUBS LEFT n/max pill in the pause (red at
    0). Buttons BACK, AUTO, PLAY / APPLY / SAVE. Bottom bar: help line + device hints.
    Drag & drop between list rows, board tokens and bench cards (swap, sub; refusals from the
    legacy `moveWhy` as red drop targets + a red toast: NO SUBSTITUTIONS LEFT, KEEPER FOR KEEPER
    IN A MATCH, sent off, already subbed off, injured…); fit previews (FIT column + tags on the
    tokens) while hovering an accepted target; keys/pad carry mode (FIRE twice = pick up);
    mouse/touch "arm" (tap twice, then the target); context menu (VIEW CARD, SWAP WITH…,
    SUB OFF… / SUB ON FOR…, SET ROLE (id)… popup, ORDERS…); header sort within XI / bench;
    PG UP / PG DN (pad LT/RT) change page; toasts placed over the board / card pane
    (`ui.content`) so they never cover PLAY or the drop targets.
  - `src/game/view/squad.js` (legacy screen, kept as `?ui=legacy` fallback): `sq.ops` (the
    operations the v2 view calls: setTab, stepDuty, new `setDuty`, tacticChange, instrChange,
    autoLineup, done, leave, rows, locks, subsLeft, labels…); `flash` counts messages
    (`sq.msgN`) so v2 shows them as toasts; `needLine(key)` parametrised. No behaviour change.
  - `src/game/view/board.js`: exports `SHIRT`, new `drawShirtK` (scaled shirt) and `slotPosIn`
    (formation slots in any rect, portrait or landscape).
  - `src/game/menus.js` (minimal): import + `m.registerV2('squad', …)` (lazy `createSquadUi`
    over the legacy `squad` object), `m.squadV2` getter, cfg fields `doneLabel` / `ctxLabel`
    in `openSquad`.
  - Tests: `tests/u21-squad-ui.test.mjs` (11), `tests/browser-u21-squad.test.mjs` (2).
    QA: `tools/qa/u21-squad-shots.mjs` → `docs/tracking/rounds/U21/S/` (32 PNGs + report.json).
- **Why**: U21 block "plantilla y táctica" of the UI overhaul (D-U20-O-5): the squad / tactic
  screen with mouse, keys, pad and touch, drag between list, board and bench, the per-match
  substitution limit (1990 rules: 2) visible and enforced.
- **How verified**
  - `node --test tests/u21-squad-ui.test.mjs`: 11/11 — legacy vs v2 driven with the same edits
    give deep-equal `result()` and `onDone` (swap, bench → XI, role, preset / formation / block,
    an order, PLAY); pause with `subs.max 2`: two subs count down, the third refused with a
    toast, BACK = legacy `onBack`; keeper / sent-off refusals; keys carry, roles, pages, AUTO, P;
    touch arm + drag + long-press menu; context menu; header sort; every page in 640×360,
    683×384, 480×270, 633×292 for pre-match and pause (touch targets ≥ 9×9); redraw ≤ 4 ms.
  - `node --test tests/browser-u21-squad.test.mjs`: 2/2 (real mouse drag swaps two starters,
    TACTIC tab, PLAY → the match uses the line-up, PAUSE → TACTICS → BACK → pause; `?ui=legacy`
    keeps the legacy screen).
  - `node tools/qa/u21-squad-shots.mjs`: OK, 32 shots, no page errors; the manager match runs
    with `aux.rSubs = 2`, SUBS LEFT 2/2 → 0/2, the third sub refused (red targets + toast).
    Looked at every PNG; fixed: every list row dashed during a drag (rows now take drops only
    under the pointer), red outline on every bench card while dragging a bench player (bench
    cards take no drop then), the bench label row unreadable over the dimmed pitch (solid fill),
    landscape token hit boxes offset, compact toasts covering the bench strip.
  - Existing: u3/u4/u5/u6/u8-front, all `u21-*`, lint: 156/156. Browser: browser-hud,
    browser-cup-coop, browser-u21-ui, browser-u21-mgr, browser-u21-mgr2, browser-u21-menus,
    browser-boot, browser-front-online, browser-coop, browser-match, browser-u21-cup pass.
    browser-u18-online-solo failed 2 tests in a long serial run and passes alone (2/2): timing
    under load, it does not open the squad screen. Tracked PNGs under `docs/tracking/rounds/U18/`
    rewritten by the online tests were restored with `git checkout --`.
- **Open issues**
  - No CAPTAIN entry in the context menu: the game has no captain concept.
  - The runtime (`src/game/ui/runtime.js`) outlines every drop target during a drag; the
    screen works around it (list rows only under the pointer: a drop released within one frame
    of entering a row can miss). A runtime option such as `drop.mark: 'hover'` would be cleaner
    (kit owner).
  - Two toasts can stack over the top of the board for ~2 s after two quick substitutions.
  - The compact card pane leaves empty space under the attributes (room for form / history).

### D-U21-S-1 — v2 SQUAD is a view over the legacy state
The v2 screen never keeps its own copy of the line-up / tactic: every edit goes through
`sq.move` and `sq.ops` of the legacy `createSquad`. `result()`, `onDone`, `onBack`, the pause
change list and the online behaviour are the legacy ones by construction (the equivalence test
drives both). `?ui=legacy` keeps the old screen.

### D-U21-S-2 — own chrome, no manager rail
The screen is modal (opened with `onDone` / `onBack` from friendlies, cup, manager and the
pause), so it draws its own top bar (kit badge, context, formation, SUBS LEFT pill) and bottom
help/hints bar instead of the manager frame and rail.

### D-U21-S-3 — pages as tabs; TAB is panels
SQUAD / TACTIC / ROLES / ORDERS are tabs (click / tap), PG UP / PG DN (pad LT / RT) step them;
TAB / LB / RB stay the runtime's "next panel" (list → board → bench → buttons). The pause opens
on TACTIC like the legacy screen.

### D-U21-S-4 — the list shows XI and bench; the strip duplicates the bench as cards
Sorting by a header sorts inside each section (XI, then BENCH) so the 11 starters always read
first; the strip of C-style cards is the bench drop zone and shows lock / injury / condition.

### D-U21-S-5 — moving players: drag, carry, arm
Mouse / touch: drag and drop, or tap a player twice ("armed") and then the target (the legacy
"tap two players"). Keys / pad: FIRE selects, FIRE again picks up (carry), arrows walk tokens
and bench cards, FIRE drops. Refused targets come from `moveWhy` (red outline + label, toast on
drop).

### D-U21-S-6 — feedback placement
Toasts go over the board (full) or the card pane (compact squad), never over PLAY / APPLY or the
drop targets; legacy `flash` messages become toasts through `sq.msgN`.

### D-U21-S-7 — compact layout
480×270: landscape board (own goal left) + a CARD | LIST pane + a 56 px bench strip; TACTIC
shows rows next to a landscape board with the fit / preset text under it; ROLES / ORDERS are
slot list + detail.

### D-U21-S-8 — config fields
`openSquad` passes `doneLabel` (PLAY / SAVE) and `ctxLabel` (LEAGUE MATCH, CUP MATCH, TACTIC,
BEFORE THE MATCH); the pause uses APPLY. Kit colours come from the team (`env.ink`, nearest UI
colour fallback).
