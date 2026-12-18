## U21/B-MKT — 2026-12-18

Block 1 of the v2 interface (UI-U21.md §5 + the §1.4 bridge): the manager HUB, TRANSFER MARKET (+ the
player card as its right pane), OFFERS and TRANSFERS on the 640×360 UI layer, full and compact
(480×270) layouts. Started by one agent (stopped while running the last browser tests) and finished
by a second one; this entry covers both.

**What changed (files)**
- `src/game/view/mgr-ui/` (new):
  - `index.js` — `createMgrUi(ms, api)`: the four screen modules + the shared shell.
  - `common.js` — shell: frame from the career (top bar with club / season / MD / position / balance /
    transfer and wage budgets / window pill; rail `MGR_NAV` = frame.js NAV_ITEMS + TRANSFERS; badges:
    offers count, expiring contracts), rail actions (v2 screens or the legacy 320×256 screens), compact
    tab popups (SQUAD / CLUB / LEAGUE), the SAVE modal (export / save and quit), toasts for new CPU
    bids (click = OFFERS), the compact MARKET | OFFERS | TRANSFERS tab row, drawing helpers.
  - `model.js` — pure helpers: frame model, filter chips ↔ `searchPlayers` filters, sort mapping
    (search-side vs within the page), row flags + tooltips (BUDG, NFS + reason, SHUT, FULL, foreign
    flags from E-MGR `foreignText(reg)`, TRIB, LIST, FREE, LOAN, ASSIM), the tricolour bid-bar zones
    from the seller stance / counter, shortlist ops on `c.short` (max, dedupe, clean after a deal),
    transfers rows, legacy hub row map.
  - `hub.js` — next match (PLAY MATCH / SIMULATE / TACTIC, sim style stepper, badges, conditions),
    league mini-table around the user, inbox, board confidence, money, last results; season over →
    NEXT SEASON (expiring contracts still go through the legacy `mgrleave` flow) + SEASON SUMMARY;
    compact: renew-contracts strip. Sacked careers stay on the legacy screens.
  - `market.js` — filter chips + "+ ADD" popup menus, NAME box (keyboard / OS keyboard), result count,
    sortable / wheel / scroll-bar table, flag tooltips, row context menu (VIEW CARD, BID…, LOAN…,
    SHORTLIST), card pane (figure, facts, 10 attribute bars, phase 1 fee stepper + tricolour slider +
    warnings incl. key-player price and retained tribunal fee; phase 2 wage / years / sign-on;
    MAKE BID / LOAN / OFFER TERMS confirmed by modals; answers as toast + inline line), SHORTLIST
    card strip (drag rows in, × removes, persisted in `c.short`), drop a player on the club badge =
    open his bid, results pager. Compact: the card is a sub-view (◀ LIST).
  - `offers.js` — bids table + detail, ACCEPT (modal; danger border and CANCEL default for a key
    player) / REJECT / ASK FOR MORE. `transfers.js` — sortable season moves, scope tabs YOUR LEAGUE /
    ALL CLUBS / YOUR CLUB.
- `src/game/view/manager-screens.js` — `v2Screen()` (mgrhub / mgrmarket / mgrcard → market with the
  card's player / mgroffers / mgrtrf; null with `?ui=legacy`, without a career, when sacked, or
  without a market); `cardInit()` split from `openCard()`; the `v2api` bridge; `reasonText()` uses
  `canRegister` + `foreignText` for 'foreign' / 'full' (no hard-coded limit or "35 PLAYERS").
- `src/game/menus.js` — `menus.v2Screen()`.
- `src/scenes/game.js` — a focused v2 text box (`rt.textFocus`) turns on `env.textEntry` (letters
  as chars, OS keyboard on touch) and off when the v2 UI goes idle.
- Finishing pass (second agent): compact market table adds NAT (foreign / assimilated ink + tooltip),
  VALUE and WAGE/M columns and widens NAME when the table is wider than the base columns (the right
  half was empty); TRANSFERS spreads FROM / TO over the free width; a row over budget that is also
  not for sale is flagged NFS (the real reason; matches the card); the results pager reads
  "PAGE n/m"; the shortlist hint line in grey (was unreadable on the dimmed pitch);
  `tools/qa/u21-ui-shots.mjs` parks the mouse on a spot with no region (the market shot had the
  BALANCE tooltip over the table header).
- `tools/qa/u21-ui-shots.mjs`, `tests/u21-mgr-ui.test.mjs` (11 tests), `tests/browser-u21-mgr.test.mjs`;
  shots in `docs/tracking/rounds/U21/ui/` (32 PNG + `u21-ui-shots.json`).

**Why** — UI-U21.md §5 block 1 / D-U20-O-5: the owner sees the frame + market before the other
screens are migrated; legacy screens keep working during the transition.

**How verified**
- `node --test tests/lint.test.mjs tests/manager-*.test.mjs tests/u21-*.test.mjs` → 211/211 pass
  (u21-mgr-ui 11/11: chips/filters/sort, flags incl. 3+2 / Bosman / ASSIM / NFS-over-budget, bid
  zones, shortlist ops + save/load, all legacy hub rows mapped (in season and season over), four
  screens draw full + compact, keyboard bid flow, header sort by mouse, ESC → hub, headless redraw
  ≤ 4 ms, compact columns NAT/VALUE/WAGE and touch targets ≥ 9×9 incl. rail / tabs / chips / NAME /
  rows / steppers / card buttons).
- Browser: `browser-u21-mgr`, `browser-u21-ui`, `browser-boot` 3/3; `browser-coop`, `cup-coop`,
  `debug`, `front-online`, `poses`, `u18-online-solo`, `hud` 9/9. (`browser-coop` rewrote 11 PNGs
  under `docs/tracking/rounds/U18/J3/`; restored with `git checkout`.)
- `node tools/qa/u21-ui-shots.mjs` → OK (no page errors; v2 active on each screen; hub keyboard
  focus; header sort; wheel scroll; drag onto the shortlist; bid → counter → fee agreed → terms;
  offers accept modal; legacy FINANCES from the rail draws at the menu zoom and BACK returns to the
  v2 hub; shortlist survives serialize/load). Every PNG looked at.
- Perf (Chromium, `__SU.game.ui.stats`, 30 forced market redraws): full avg 1.54 ms (max 2.7),
  compact avg 1.02 ms (max 1.3) — gate ≤ 4 ms. Match fps not re-measured here (these screens are
  never up during a match; B-ENG owns the pass cost).
- Scene checks: Backspace already arrives as `{ type: 'back', code: 'Backspace' }` (input
  `onKey` and the hidden touch input) and the runtime deletes a char with it; the weather grade
  is applied to the ramp table only — the UI pass reads `palette.colours` (ungraded), so the UI is
  not tinted (the dimmed pitch behind it is graded, as intended).

**Open issues**
- The card's default bid is the player's VALUE (legacy `cardInit`), which can be above a lower
  asking price (e.g. 940K bid vs 880K asking). Kept as in M4; consider defaulting to
  min(value, asking) in a market pass.
- The dimmed live pitch shows through the gaps between panels (UI-U21.md §1, `layer.dim`); on the
  compact market the pitch lines are visible above the table. If the owner prefers a solid
  background, the frame could fill the content rect (kit change, `src/game/ui/frame.js`).
- Compact OFFERS still leaves ~60 px at the right of its table; fine, but could get the same
  column spreading.
- `browser-coop` writes tracked PNGs under `docs/tracking/rounds/U18/J3/` every run (pre-existing
  test behaviour); it should write to a temp dir.
- Pending blocks (2–4) per UI-U21.md §6; CONTRACTS / FINANCES / BOARD / SQUAD / LEAGUE / RESULTS /
  NEWS still open the legacy screens from the rail.

### D-U21-B-MKT-1 — the v2 screens are a view over the legacy screen state
`manager-screens.js` keeps the state and actions (`ms.card`, `cardBid`, `cardTerms`, `stepCard`,
`goNextSeason`…); the v2 modules call them through `v2api`. `mgrcard` maps to the market with the
card's player selected. Why: one source of truth for the M4 negotiation rules while both UIs live;
`?ui=legacy` and the existing tests keep working; block 4 can delete the legacy drawing only.

### D-U21-B-MKT-2 — flows that are not migrated stay legacy
Sacking, the expiring-contracts confirmation (`mgrleave`), season summary, reports and the rail's
unmigrated screens (CONTRACTS, FINANCES, BOARD, SQUAD, LEAGUE, RESULTS, NEWS) open the legacy
320×256 screens; BACK from them returns to the v2 hub. Why: the contract's transition rule; each
is migrated in its own block.

### D-U21-B-MKT-3 — shortlist in `c.short` (id list, max `SHORT_MAX`)
Persisted as a top-level career key (kept by the save; checked by save/load tests); signed or
retired players are cleaned after a deal. Drag a row onto the strip, R-click / context menu /
card button to add, × to remove; a player dropped on the club badge opens his bid.

### D-U21-B-MKT-4 — the market table grows with its width
Base columns NAME POS AGE OVR POT CLUB PRICE + flag; a wider table (compact, where the card is a
sub-view and the table takes the full width) adds NAT, WAGE/M, VALUE in that order of usefulness
and gives NAME up to 60 px more. Sorting by VALUE / WAGE goes to `searchPlayers` (whole result);
NAME / POS / CLUB / NAT sort within the page (500 rows, said in the header tooltip).

### D-U21-B-MKT-5 — NFS beats BUDG in the flag column
A player both over budget and not for sale shows NFS (with the reason, e.g. "a key player for
them"): a bigger budget alone would not buy him, and the card says NOT FOR SALE. BUDG stays for
players who are for sale but too dear.
