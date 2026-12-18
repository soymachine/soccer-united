## U21/C — 2026-12-18

Stream C (UI-U21 §6.1 row C): the rest of the manager screens migrated to the v2 UI (full 640×360
and compact 480×270; mouse, keys, pad, touch). Legacy screens stay as the `?ui=legacy` fallback.

- **What changed**
  - `src/game/view/manager-screens.js`: `V2_OF` maps 15 more legacy screens to v2 modules (`mgr`,
    `mgrleague`, `mgrclub`, `mgrcontracts`, `mgrplayer`, `mgrleave`, `mgrfin`, `mgrboard`,
    `mgrtable`, `mgrresults`, `mgrscorers`, `mgrsquad`, `mgrnews`, `mgrreport`, `mgrend`,
    `mgrsacked`); `v2Screen()` serves the entry / pickers without a career and only
    sacked-safe screens after a sack. `offerInit(id)` split out of `openPlayer` (the v2 panel opens a
    renewal without changing screen). v2 api: entry / pick / contract / results helpers (thin
    wrappers over the legacy functions). The entry pokes the v2 runtime when data and save load
    (it redraws on events only, so CONTINUE CAREER appeared only after a mouse move).
  - `src/game/view/mgr-ui/entry.js` (new): MANAGER entry (saved-career card with badge, CONTINUE /
    NEW / IMPORT / BACK, ENTER runs the main button), league pick (table + facts + best clubs),
    club pick (table, badge, home/away UI figures, attack/midfield/defence/keeper meters, best
    players, START CAREER).
  - `src/game/view/mgr-ui/contracts.js` (new): CONTRACTS = list + player panel (renew wage / years
    steppers with what he asks and %, MAKE OFFER, talks left, transfer / loan list toggles,
    RELEASE with a danger modal: cost, months, balance after); row context menu RENEW… /
    TRANSFER LIST / LOAN LIST / VIEW IN MARKET / RELEASE…; compact: list ⇄ panel. CONTRACTS ENDING
    (`mgrleave`): table with what each asks and talks left, RENEW CONTRACTS, LET THEM GO (danger
    modal, CANCEL default) → next season.
  - `src/game/view/mgr-ui/club.js` (new): FINANCES (signed season rows with bars summing to NET, IN /
    OUT, club pane with budgets + wage meter, NET PER MATCHDAY column chart with per-column tips,
    past seasons, ledger table; compact THE CLUB / LEDGER links); THE BOARD (target, standing line,
    confidence meter with 25/40/65 marks, mood, messages, career history with verdicts).
  - `src/game/view/mgr-ui/league.js` (new): LEAGUE (TABLE / RESULTS / SCORERS tabs + one tab per
    league, club colour swatches, user row highlighted and scrolled to, champion / promotion /
    relegation marks and legend), RESULTS (MATCHDAY stepper, fixtures, YOUR MATCH goals in 2–3
    columns, CONTINUE), SCORERS (per league).
  - `src/game/view/mgr-ui/info.js` (new): SQUAD STATUS (form arrows, fitness % + meter, injuries,
    XI, NAT column FRGN / ASSIM / NON-EU, foreign line from `foreignLimits` with tooltip, SQUAD +
    TACTIC button → the unchanged `tactics()` path), NEWS (scrollable, rule news in yellow),
    PRE-SEASON REPORT (NEW RULES band from `c.report.rules` + the season's rules line, leaving /
    youth / risers / fallers), SEASON SUMMARY (result, five-nations table, final table scrolled to
    the user, your scorers, NEXT SEASON / HUB), SACKED (reason, career table, NEW CAREER / MAIN
    MENU, backdrop pane over the demo match).
  - `src/game/view/mgr-ui/common.js`: `bareFrame()` (top + help bars, no rail: entry, pickers,
    sacked), `leagueTabs()`, `signedMoney()`; `model.js`: pure helpers `leagueTabLabel`, `zoneOf`,
    `zoneLegend`, `finRows`, `netByMd`, `foreignLine`, `boardMood`, `careerRows`, `offerPct`,
    `C_SCREENS_MAP` (legacy action → v2 place); `index.js` registers the new screens.
  - `tests/u21-mgr2-ui.test.mjs` (new, 8 tests), `tests/browser-u21-mgr2.test.mjs` (new),
    `tools/qa/u21-mgr2-shots.mjs` (new) → `docs/tracking/rounds/U21/C/c_{full,compact}_*.png`
    (40 shots + `c-shots.json`).
- **Why**: block 2–4 of the U21 migration order (contracts and finances, then the league /
  info screens and the manager's own menus), with every legacy action reachable.
- **How verified**
  - `node --test tests/lint.test.mjs tests/manager-*.test.mjs tests/u21-*.test.mjs`: 237 pass,
    3 fail: two timing gates (manager search speed, Luton 5 seasons) that pass when run alone, and
    the B-MKT test below (expected by this migration).
  - `tests/u21-mgr2-ui.test.mjs`: finRows sums to NET on a real season, chart = ledger total,
    zones / foreign lines / mood / career rows, legacy rows of `mgrleave/results/end/report` all
    mapped, every screen drawn full + compact (entry → pick → season → summary → leave → report →
    sacked), renew by keyboard (ACCEPTED, contract longer), release by the context menu + modal
    (CANCEL keeps him, RELEASE removes him), LET THEM GO (ESC keeps the season, confirm → report),
    `?ui=legacy` → no v2.
  - `tests/browser-u21-mgr2.test.mjs` (Chromium): entry by ENTER → league → club (v2), every rail
    screen opens with the UI layer drawn, renew + release by keyboard, NEXT SEASON confirmation,
    `?ui=legacy` keeps the old entry / contracts; no page errors. Passes; `browser-u21-ui` passes.
  - `node tools/qa/u21-mgr2-shots.mjs`: OK 40 shots, no page errors; every PNG looked at
    (overlaps fixed: league DIV column, club pick labels, board history, table swatches, results
    score, squad FITNESS/STATUS, summary widths, scorers / report numbers under scroll bars,
    compact board lines wrapped on two lines, compact goals in 3 columns).
- **Open issues**
  - `tests/u21-mgr-ui.test.mjs` (B-MKT, line 168) and `tests/browser-u21-mgr.test.mjs` (B-MKT,
    "FINANCES (legacy) from the rail") assert that FINANCES has no v2 screen; it has one now.
    Suggested fix (not my files): `m.screen = 'mgrfin'; assert.equal(ms.v2Screen()?.id, 'fin');`
    and in the browser test expect `active: true` on `mgrfin` (ESC still returns to the hub).
  - The FINANCES chart reads `c.fin.log`, which is capped: early matchdays drop off late in a
    season (the season rows are exact).
  - Entry / pickers / sacked are drawn over the dimmed demo match (like the main menus);
    the sacked screen has a backdrop pane, the entry does not.
  - Compact LEAGUE / RESULTS / SCORERS share the LEAGUE tab; compact NEWS opens from the hub's inbox
    rows. SQUAD STATUS has no compact tab: the shots open it through the menus, a hub entry point
    in compact was not checked (the SQUAD tab belongs to stream S).
  - Not migrated here (other streams): SQUAD / TACTICS (S), cup screens and team editor (G2),
    main menus (G1).

### D-U21-C-1 — v2 screens stay views over the legacy state
The new modules read and call `manager-screens.js` (ms.offer, ms.rRound, ms.cSel, items(), makeOffer,
doRelease, goNextSeason…) instead of owning state, as D-U21-B-MKT-1. `offerInit` was split from
`openPlayer` so the CONTRACTS panel can start a renewal in place. Legacy and v2 always agree, and
`?ui=legacy` switches back without migration.

### D-U21-C-2 — CONTRACTS list and player panel are one screen
`mgrplayer` maps to the CONTRACTS module: full layout shows the list and the selected player's
panel side by side; compact shows one at a time (row FIRE → panel, ◀ LIST / ESC → list). The
context menu on a row gives RENEW… / TRANSFER LIST / LOAN LIST / VIEW IN MARKET / RELEASE….
Destructive actions (RELEASE, LET THEM GO) always go through a danger modal with CANCEL as the
default button.

### D-U21-C-3 — bare frame before a career and after a sack
Entry, league pick, club pick and SACKED use `bareFrame()` (top bar + help bar, no rail): the rail's
actions need a career. RESULTS / LEAGUE / SCORERS / NEWS / SUMMARY stay open after a sack (bare
frame), the rest of the career screens return `null` there and the legacy fallback handles them.

### D-U21-C-4 — club pick draws UI figures and the badge, not the 3D kit figures
The legacy pick showed two 3D kit figures through `env.actions('figures')`; the v2 pick draws the
badge and two kit figures with `kit.figure` in the UI layer (palette colours, scale 3 / 2 compact)
and clears the 3D figures once per league. One renderer per screen, no layering problems with the
modal / tooltips.

### D-U21-C-5 — league screens share sub-tabs
TABLE / RESULTS / SCORERS are one rail entry (LEAGUE) with sub-tabs, plus one tab per league
(ENG 1 … FRA 2) on TABLE and SCORERS, so the compact layout keeps its five tabs.

### D-U21-C-6 — v2 screens swallow non-back events
Each new screen's `event()` returns true for anything but `back`, so an unconsumed FIRE / arrow
never reaches the legacy `menus.handle` (which would act on a hidden legacy selection). `back`
falls through to the legacy handler, keeping the old back behaviour (hub, play, league…).

### D-U21-C-7 — FINANCES chart from the ledger
NET PER MATCHDAY sums `c.fin.log` by matchday (`netByMd`); no new saved data. The log cap limits
the chart to the recent matchdays; the season totals come from `c.fin.season`.
