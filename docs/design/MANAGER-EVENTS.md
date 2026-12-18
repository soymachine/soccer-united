# U21 — Historical rule events by season (manager): build contract

_U21 orchestrator, 2026-12-18. Owner request (U21 prompt §2): a data table of year + effect, applied at NEXT SEASON with a news line ("NEW RULE: …"). Builds on M3/M4 (`MANAGER-M3.md`, `MANAGER-M4.md`, D-U20-R-*)._

All manager modules stay pure and deterministic (seeded `rand` / `seedFrom`, dmath, no `Math.random`, no clock, no DOM).

## 0. Streams and file ownership

| Stream | Owns (only these) | Tests |
|---|---|---|
| **E-MGR** manager rules | `src/game/manager/events.js` (new), `season.js`, `transfer.js`, `contracts.js`, `cpu-market.js`, `market.js`, `people.js`, `pack.js`, `finance.js` (only if needed), `data/manager/events.json` (new) | `tests/manager-u21-events.test.mjs` (new) + keep every `tests/manager-*.test.mjs` green |
| **E-ENG** match engine | `src/game/teams.js`, `src/game/actions.js`, `src/game/ai/*.js`, `src/game/control.js`, `src/game/rules.js`, `src/game/sim.js`, `src/game/state.js`, `src/scenes/play.js`, `src/game/view/tactics-api.js`, `src/game/view/squad.js` (only the subs-max read), `src/game/hud.js` (only if a notice is needed), `data/tuning/gameplay.json` | `tests/u21-match-rules.test.mjs` (new) + the existing engine / golden tests unchanged |

Each stream writes `docs/tracking/rounds/U21/<STREAM>.md`. No commits. The orchestrator wires the manager match config (`manager-screens.js` playMatch → `game.js` matchCfg → `cfg.rules`).

## 1. The table — `data/manager/events.json` + `src/game/manager/events.js` (E-MGR)

One list, sorted by year (`year` = the first season the rule applies, 1991 = 1991–92). Each entry: `{ id, year, leagues?: [country…] | 'all', set: { <rule key>: value }, news: "NEW RULE: …" (≤ 52 chars, uppercase ASCII) }`. Data loaded with the other manager data (`store.js loadManagerData` already loads the folder; if it does not, E-MGR may embed the table as a JS constant in `events.js` instead and leave `store.js` alone — prefer the embedded constant: no extra fetch, no save-format link).

| id | year | leagues | set | news |
|---|---|---|---|---|
| `uefa32` | 1991 | all | `foreignRule: '3+2'` | NEW RULE: 3 FOREIGNERS + 2 ASSIMILATED (UEFA 3+2) |
| `backpass` | 1992 | all | `backPass: true` | NEW RULE: KEEPERS CAN'T HANDLE A BACK PASS |
| `pts3-ita-fra` | 1994 | ITA, FRA | `winPoints: 3` | NEW RULE: 3 POINTS FOR A WIN |
| `pts3-esp-ger` | 1995 | ESP, GER | `winPoints: 3` | NEW RULE: 3 POINTS FOR A WIN |
| `bosman` | 1995 | all | `bosman: true` | BOSMAN RULING: EU PLAYERS NOT FOREIGN, FREE MOVES |
| `subs3` | 1995 | all | `maxSubs: 3` | NEW RULE: 3 SUBSTITUTES A MATCH |

Base rules (1990–91, before any event): `foreignRule: 'limit'` (today's M4 rule: `leagues.json foreignLimit` 3, British/Irish exempt in England), `backPass: false`, `winPoints` from `leagues.json` (England 3, others 2), `bosman: false`, `maxSubs: 2`.

API:
- `EVENTS` (frozen table), `rulesFor(year, country)` → `{ foreignRule, backPass, winPoints, bosman, maxSubs }` folding every event with `year ≤ y` that applies to the country over the base.
- `eventsAt(year)` → the entries that start that year (for the news; a country-restricted entry is news only when the user's league country matches, or say the country: "ITALY AND FRANCE: 3 POINTS FOR A WIN" — E-MGR decides, ≤ 52 chars).
- `bosmanYear()` = the first year of the `bosman` event (1995). **`contracts.js BOSMAN_YEAR` and `transfer.js MKT.bosmanYear` must derive from it** (owner: unify) — keep the exported names so nothing else changes; avoid an import cycle (`events.js` imports nothing from the manager).

## 2. Effects (E-MGR)

- **Points**: `leagueTable` uses `rulesFor(c.year, country).winPoints` instead of `ld.winPoints` alone (England stays 3; the data value is the base). Board expectations / finance that read points keep working (check `board.js`, `seasonSummary`).
- **UEFA 3+2** (from 1991 until Bosman): the registration rule becomes "at most 3 foreign players **plus** at most 2 *assimilated* foreign players (≥ 5 consecutive seasons playing in that country)". A new signing is refused when the club is at its limit for his class (`canRegister` reason `'foreign'`); the market flags and the card text say which limit. Assimilation needs "seasons in the country": add an overlay field (`cy`: the first season of his current uninterrupted spell in that country) set when a foreigner joins a club of another country (transfer / free / loan); for the data players the spell start is estimated deterministically (no join year in the data): `cy = 1990 − k`, k from a seeded draw weighted by age (a 30-year-old has a fair chance of ≥ 5 years, a 22-year-old none). Document the estimate as a decision and give the share of assimilated foreigners it yields per league (expect a minority, e.g. 15–35 % of foreigners). Clubs above the limits keep their players (grandfathered, as in M4). The CPU market respects the new rule (`cpu-market.js`).
- **Bosman** (1995): (a) EU nationals are not foreign in any EU league (EU of 1995: AUT BEL DEN ENG FIN FRA GER GRE IRL ITA LUX NED NIR POR SCO ESP SWE WAL; data codes may differ: check `players.json` `nat` codes and map them); the non-EU limit stays at 3 (no assimilation rule any more); (b) end of retention = today's `BOSMAN_YEAR` behaviour, now from the table.
- **3 substitutes** (1995) and **2 before**: manager matches played with the real engine get `rules.maxSubs` (2 until 1994–95, 3 from 1995–96). Export `matchRules(c)` from `season.js` → `{ maxSubs, backPass }` for the user's next fixture. Cup / friendly / online matches keep `gameplay.match.maxSubs` (5). The quick sim does not model subs (no change).
- **Back pass** (1992): `matchRules(c).backPass = true` from 1992–93 (E-ENG implements the match side). The quick sim: no change (document).
- **News**: at NEXT SEASON (`advanceSeason`), one news line per event starting in the new year (before the market lines), plus the PRE-SEASON REPORT gains a "NEW RULES" line if any (season.js; the report screen in `manager-screens.js` is not E-MGR's file: if the screen needs a change, open issue; the news line is enough).
- A career started in a later year (not possible today; data is 1990) must still get the right rules from `rulesFor`, never from "events seen".

## 3. Pending items E-MGR also takes (owner's list, U21)

- **35-man data squads** (Manchester, Nottingham) cannot buy until they sell: raise `MAX_SQUAD` 35 → 40 for registration (1990 had no squad cap; wages / budgets still constrain), keep the CPU's own size targets (it trims above 30). Check every use of `MAX_SQUAD` / the `'full'` reason.
- **`c.mkt.tx` compaction** in `pack.js` (20–48 kB a season verbatim): pack the season's tx list compactly (ids via the player table, club codes, kind as one char, fee in 5K units), round-trip exact; report the size before / after on Luton seed 7 over 5 seasons.
- Not in U21: data-id freeze before a regeneration, the two date-corrected records (owner's decision), job offers after a sacking (M6).

## 4. Match side (E-ENG)

### 4.1 Per-match rules in the setup
`cfg.rules = { maxSubs?, backPass? }` → `setup.rules` (scenes/play.js / teams.js matchSetup, whichever builds the setup) → read by the engine. Absent = today's behaviour (`gameplay.match.maxSubs` 5, no back-pass rule), so **every golden / determinism test stays byte-identical**. `subsLeft` and every reader of the max (`tactics-api.js`, `view/squad.js` BENCH line) use the per-match value. If the setup is hashed for online/replay, include `rules` only when present (keeps old hashes).

### 4.2 Back-pass rule — investigate first, then implement if the cost is small
Rule: when a team-mate **deliberately kicks** the ball to his own keeper (a foot kick: pass / lofted / through / clearance by a team-mate; not a header, chest, deflection, a block or a ball off an opponent), the keeper may not take it in his hands: he plays it with his feet (owner without `HELD`), and must clear or pass it. No indirect free kick (the keeper simply never handles it; as in most games of the era). A throw-in to the keeper counts too (1997, not needed).
- Where the keeper takes the ball in his hands today: `actions.js catchBall` callers (save at ~1159, smother/claim ~1202, the gather in `possession` ~1353). With `rules.backPass` and "last touch = a deliberate foot kick by a team-mate", the save / gather paths must give a feet possession instead (or a parry for a fast shot-like ball, as the save code already can).
- The keeper with the ball at his feet in his box: CPU keeper AI must pass / clear (look at the sweeper code of U17 J2 and the outfield carrier AI: can the keeper reuse `carrier.js` decisions?), a human keeper gets the outfield controls (control.js already gives them when he sweeps out of the box: reuse it). A pressing opponent may tackle him.
- CPU team-mates: the back pass to the keeper stays allowed (it is legal), but the CPU should do it less when the rule is on (optional, if cheap).
- **Cost gate**: first write in `docs/tracking/rounds/U21/E-ENG.md` a short cost note (files, functions, risks to the AI goldens and to the fun metrics). If the change stays within: the three catch sites + keeper AI with the ball at his feet + control.js reuse + tuning keys, and the goldens with the rule OFF stay byte-identical → implement it. If it needs more (new animations, a rewrite of keeper decision logic, changes with the rule OFF), **stop after the note**, implement only `maxSubs`, and the orchestrator asks the owner.
- Measure with the rule ON (fun harness, e.g. `tools/qa/fun.mjs` or the headless CPU-vs-CPU used in earlier rounds, ≥ 40 matches): goals, keeper feet-touches per match, back passes per match, any stuck keeper (ball at his feet > 6 s), own goals. Compare with the rule OFF.

### 4.3 Tests
`tests/u21-match-rules.test.mjs`: maxSubs 2 / 3 / default 5 enforced (subs refused past the limit, BENCH line uses it); back pass: a scripted team-mate pass into the keeper's box is not caught (no `HELD`), a shot / a header / an opponent's ball still is; the keeper at his feet releases the ball within a few seconds in CPU-vs-CPU; with `rules` absent the goldens (`tests/*golden*`) are unchanged.
