# Manager M3 — contracts, finances, ageing, board (U19 contract)

_U19 orchestrator, 2026-12-17. Build contract for the three M3 streams. PLAN-U16 §3. Transfers / market are M4 (not here)._

Streams:
- **P (players)**: `src/game/manager/people.js` (overlay, ageing, progression, retirements, youth fill, value) + `src/game/manager/contracts.js` (wage demand, renewal, release, expiry, CPU renewals) + `src/game/manager/names.js` (invented name banks for generated youth). Tests `tests/manager-m3-people.test.mjs`.
- **F (club)**: `src/game/manager/finance.js` (stadium, attendance, gate, TV, prizes, commercial, wages, budget) + `src/game/manager/board.js` (confidence, warnings, sacking, new season goal/budget). Tests `tests/manager-m3-club.test.mjs`.
- **I (integration, after P and F)**: `season.js`, `store.js`, `squad.js` (only what the overlay needs), `src/game/view/manager-screens.js`, the menus hooks; career v1 → v2 migration; QA shots.

All modules: pure, deterministic (seeded PRNG from `src/engine/math/prng.js` `rand`/`seedFrom` keyed by strings, as season.js does), no DOM, no `Math.random`, no clock.

## 1. Money

- One game currency, no symbol (1990: pounds, pesetas, lire, marks, francs → one neutral unit). Shown as `850K`, `1.25M`.
- `players.json contract.wage` is a **monthly** wage (data: 2.4K–34K, median 8K). Annual = 12 × wage.
- A season's wage bill is paid in equal instalments, one per **user matchday** (the user's league rounds), so the bill over a season = 12 × Σ monthly wages (pro-rata for players added / removed mid-season).
- `value` (players.json) is the data-year transfer value; P recomputes it each season with the same formula as `tools/data/manager/build.mjs valueOf` (level³·²·900·ageK, rounded to 1K) plus a potential term for young players.

## 2. The career overlay (`c.people`) — P owns the format

The data files never change. A career keeps what changed since the data year:

```js
c.people = {
  p:   { [playerId]: { a?: [10 ints, tenths: 10..100], pot?: int, club?: clubId|null, k?: { until, wage }, ret?: 1, fa?: year } },
  add: [ /* generated players, the players.json record shape (attrs as ints 1..10), id `y<year>-<clubId>-<n>`, src:'gen', youth:1 */ ],
}
```

- `a` = attributes in **tenths** (so a yearly +0.3 is kept); the world exposes `Math.round(a/10)` clamped 1..10 as the 10 named attrs (the engine, buildTeam and playerOvr see integers as today). Absent `a` = the data's attrs ×10.
- `club: null` = free agent (contract expired, not renewed, not retired). `fa` = the year he became free. `ret: 1` = retired (never shown in a squad).
- `people.js applyPeople(data, people) → data'` returns the three files' objects with the overlay applied (players moved / removed / added, attrs, potential, contract); `indexWorld(applyPeople(data, c.people))` is the career's world. Free agents and retired players are kept out of squads but stay in `world.playerById` (flag `free` / `retired`) so old scorers still resolve.
- Size budget: a career after 5 seasons < 1.2 MB JSON (overlay of ~5,000 players ≈ 60 B each).

## 3. Season-end player pass (P) — `people.js`

`seasonEndPeople(c, world, { minutes }) → { people, report }` (new overlay; does not mutate `c`), run by I at NEXT SEASON, year y → y+1, in this order:

1. **Contracts** (contracts.js `expireContracts`): every contract with `until <= y + 1` ends now. User club: renewed ones already have a later `until`; the rest leave (free agents). CPU clubs: renew with probability by age and level (young/good kept, old/poor let go; ≈ 80 % of expiring renewed overall), new `until` y+2..y+5, wage = demand.
2. **Retirements**: age on 1 Sep of y+1; P(retire) 0 below 32, rising to 1 at 38 (keepers +2 years); better players retire later; free agents of 33+ always retire, others after 2 unsigned seasons. Report lists the user club's retirements.
3. **Ageing / progression** for every remaining player (and free agents): per attribute, delta in tenths from a curve by age and the gap to potential: growth until ~24–27 toward potential (faster when younger, scaled by minutes played: user club from `minutes` = { playerId: fraction of league minutes }, CPU clubs by squad rank: XI 1.0, bench 0.35), plateau to 29–30, decline from 31 (physical attrs — speed, endurance — first and fastest; keeping/positioning/vision/passing slowest; keepers decline 2 years later). Seeded noise per player. Potential is fixed, but never below the current overall.
4. **Youth fill**: every club is topped up to ≥ 22 players with ≥ 2 GK, ≥ 7 DF, ≥ 7 MF, ≥ 4 FW (the M1 fill rule) with generated 17–19-year-olds (club's nationality mostly; name banks in names.js, invented, flagged `src:'gen'`, `youth:1`), level from the club's strength (a bit below its XI), potential higher for big clubs (reputation).
5. **Values** recomputed.

`report` = `{ retired:[ids], left:[ids], renewed:[ids], youth:[ids], risers:[{id,d}], fallers:[{id,d}] }` for the user club (for news and the summary screen), plus league-wide counts for tests.

Targets (tests): over 5 simulated seasons, every club stays valid (18–35 players, ≥ 2 GK, lines ≥ 5/5/3); league mean overall drifts < ±0.3 a season; ~6–10 % of players retire a season; a 19-year-old with potential 8 and overall 5 reaches ≥ 7 by 24 in most seeds; a 34-year-old declines.

## 4. Contracts (P) — `contracts.js`

- `wageDemand(p, { age, clubRep, year }) → monthly wage` (from level, age and the club's reputation; stars ask more; rounded to 10). Same scale as the data (a data player's demand ≈ his current wage ± 30 %).
- `contractStatus(c, world, id)` → `{ until, wage, demand, expiring: until <= year+1, value }`.
- `offerRenewal(c, world, id, { wage, years }) → { ok, reason?, counter? }` years 1..5; accepted when wage ≥ demand·f(years, age) (older players want longer deals, young stars shorter); rejected below 85 % of demand with a counter; each player accepts at most 3 offers' talks per season (`talks` counter, then "won't talk until the summer"). On ok: overlay `k` updated (mutates `c.people`).
- `releasePlayer(c, world, id) → { ok, cost, reason? }`: pays the rest of the contract (remaining months to 30 June of `until`, × 0.5 for a settlement) — the money is F's ledger (I books it); refused when the squad would drop below 16 or below 2 GK. The player becomes a free agent.
- `expireContracts` (above) for the season end.

## 5. Finances (F) — `finance.js`

State in the career:

```js
c.fin = {
  bal,                                    // balance (may go negative)
  budget: { wage, transfer },             // board's budget for the season (wage = monthly wage bill cap; transfer for M4)
  season: { gate, tv, prize, comm, wages, other, in, out },  // running totals this season
  log: [ { md, k: 'gate'|'tv'|'prize'|'comm'|'wages'|'release'|..., amt } ],   // last 60 entries
  hist: [ { season, in, out, bal } ],
}
```

- `stadium(club)` → `{ cap }` from reputation and tier (no capacity in the data; documented curve; rep 10 ≈ 80–95K, rep 5 ≈ 30K, generated second division 8–20K). Seeded per club, stable.
- `attendance(c, world, fixture, ctx)` → crowd for a home match: base fill by reputation and tier, × form (last 5 results), × table position vs expectation, × opponent's reputation (big visitors fill), × late-season title / relegation tension, clamped 15–100 % of capacity.
- `ticketPrice(league, club)` → by country/tier and reputation (fixed in M3; a price setting is M6).
- `matchdayLedger(c, world, fixture, result)` → entries for the user's matchday: gate (home only), TV instalment, commercial instalment, wages instalment. Applied by `book(c, entries)`.
- `seasonEndLedger(c, world, summary)` → prize money by final position (champion most; first division ≫ second), promotion bonus, relegation parachute.
- TV per season and commercial income by country/tier/reputation. Calibration target: a mid-table club with its data squad roughly breaks even (± 15 % of turnover); big clubs make a profit; second-division clubs run close; the data wage bills must look affordable (a season of the user's data wages < 75 % of its income for most clubs).
- Starting balance by reputation (a big club a few million, a small one a few hundred K).
- `fmtMoney(x)` → `'850K'`, `'1.25M'`, `'-40K'`.

## 6. Board (F) — `board.js`

```js
c.board = { conf: 0..100, goal, warn: 0|1|2, sacked?: { md, season, reason }, msgs?: [...] }
```

- Start: `conf` 60 for a new manager; next seasons 50 + 0.5·(conf − 50) + 10 if last season's goal was met.
- `boardAfterMatch(c, world, ctx)`: confidence moves by the result against the expectation (expected points from both clubs' strengths and venue, via quicksim `expected`), by the table position against the goal's line (after 1/4 of the season), and a small penalty while the balance is negative or the wage bill is over budget. Clamp 0..100.
- Warnings: news at < 40 ("THE BOARD IS CONCERNED"), < 25 ("FINAL WARNING"). Sacking: after at least 1/3 of the user's league rounds, `conf < 15` → sacked; at season end, goal missed by a lot (e.g. relegated when the goal was mid-table or better, or > 6 places under the goal line) and `conf < 35` → sacked. Never sacked in the first 6 matches of a career.
- `boardSeasonEnd(c, world, summary)` → `{ verdict: 'delighted'|'pleased'|'satisfied'|'disappointed'|'sacked', conf }`.
- `newSeasonBoard(c, world, fin)` → next goal (season.js `boardGoal` logic moves here or is reused) and budgets: wage budget ≈ expected income × share by reputation; transfer budget ≈ part of a positive balance (M4 will use it).
- Sacked = the career is over (I shows a GAME OVER / SACKED screen with the history; NEW CAREER). Job offers from other clubs: M6.

## 7. Integration (I)

- Career `v: 2`; `loadCareer` migrates v1 saves (people `{p:{},add:[]}`, fin and board initialised from the current state).
- The world for a career is `careerWorld(data, c)`; the UI rebuilds it when a career is loaded and after NEXT SEASON (the overlay changes only then, plus releases — see below).
- After each user fixture: finance matchday ledger, board update, news. Season end: prizes, board verdict (sack?), summary screen with finances + board + the player pass report (after NEXT SEASON).
- Mid-season releases change the squad: shirt numbers come from the data order, so the condition records (`c.cond`, keyed by shirt number) are remapped by player id when the squad changes. Saved tactics keyed by club code keep working (they hold shirt numbers; a released number drops out of the lineup — the existing SQUAD code must cope, check).
- Screens (320×256): **CONTRACTS** (squad list: name, age, OVR, wage, until, value; a player → RENEW (wage ◀▶, years ◀▶, OFFER) / RELEASE (cost, confirm)); **FINANCES** (balance, season income/expense breakdown, budgets, last entries); **BOARD** (goal, confidence bar, verdict line); hub rows for them, hub shows balance + confidence; season summary + NEXT SEASON report (retired, left, youth, biggest risers/fallers); SACKED screen.
