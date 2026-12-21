# Manager M4 — transfer market (U20 contract)

_U20 orchestrator, 2026-12-17. Build contract for M4 (PLAN-U16 §3 "Mercado"). Builds on M3 (`docs/design/MANAGER-M3.md`, D-U19-*). Owner request: search with filters (free agents included), two-phase negotiation (fee with the club, then the player's contract: wage, years, signing-on fee), loans, CPU clubs buying / selling / signing free agents, summer and winter windows, the foreign-player limit (`leagues.json foreignLimit`), the board's transfer budget (`c.fin.budget.transfer`), save compaction; plus the M3 leftovers (5 impossible birth dates, expiring-contract warning)._

All game modules stay pure and deterministic (seeded `rand`/`seedFrom` on string keys, dmath only, no `Math.random`, no clock, no DOM), like M3.

## 0. Streams and file ownership

| Stream | Files it owns (only these) | Tests |
|---|---|---|
| **O** (orchestrator, done before the others) | this doc; `src/game/manager/transfer.js` (shared rules); `people.js`: `careerWorld` keeps `world.data`, new `refreshWorld` | `tests/manager-m4-transfer.test.mjs` |
| **A — user market** | `src/game/manager/market.js` (new); `people.js` loan pass-through + loan return; `finance.js` transfer field | `tests/manager-m4-market.test.mjs` |
| **B — CPU market** | `src/game/manager/cpu-market.js` (new); may tune only the `MKT.kitty` block of `transfer.js` | `tests/manager-m4-cpu.test.mjs` |
| **C — save + data** | `src/game/manager/pack.js` (new); `tools/data/manager/*` + `data/manager/1990/players.json` (birth fix) | `tests/manager-m4-pack.test.mjs` |
| **I — integration** (after A, B, C) | `season.js`, `store.js`, `src/game/view/manager-screens.js`, menus hooks if needed, `tools/qa/u20-manager-shots.mjs` | `tests/manager-m4-season.test.mjs` |

A, B and C run in parallel. Each writes `docs/tracking/rounds/U20/M4-<X>.md` (changelog entry in the CHANGELOG format + decisions `D-U20-<X>-n`), never CHANGELOG / DECISIONS / STATUS. No `git commit`. If you need a change in a file you do not own, write it under "open issues".

## 1. Shared rules — `transfer.js` (O)

- **Calendar / windows** `windowAt(c)` → `{ open, kind: 'summer'|'winter'|null, weeksLeft, next: { kind, week } | null }` from `c.week` (the next week to play; `c.G` weeks a season):
  - summer: weeks `[0, MKT.summerWeeks)` (pre-season up to ≈ the end of August); closed once `c.finished` (the next summer opens at NEXT SEASON);
  - winter: weeks `[floor(MKT.winterAt·G), +MKT.winterWeeks)` (≈ January).
  - Free agents can be signed at any time (`kind: 'free'` deals ignore the window); fee transfers and loans only in a window.
- **Foreign players**: `isForeign(p, country)` = nat ≠ the club's country, except `MKT.exempt` (England: SCO, WAL, NIR, IRL — British / Irish players were not "foreign" in 1990). `foreignLimitOf(c, world, clubId)` = `leagues.json foreignLimit` of the league the club plays in this season (3 everywhere). Rule = **registration**: a club may not sign (buy, free, loan in) a foreign player while it already has `≥ limit` foreign players (squad, loans in counted). Clubs above the limit in the 1990 data keep their players (grandfathered) but cannot add more. `canRegister(c, world, clubId, p)` → `{ ok, reason?: 'foreign'|'full'|'gk' }` (`full` = 35 players).
- **Squad bounds**: a club never goes below `MIN_SQUAD` 16 / `MIN_GK` 2 by a sale or loan out (contracts.js constants), never above `MAX_SQUAD` (26 since U61, see §7; it was 35, then 40).
- **Seller stance** `sellerStance(c, world, id, { buyer })` → `{ forSale, asking, min, loanable, role: 'key'|'xi'|'bench'|'surplus', reason? }`:
  - role from the club's best XI (squad.js `bestXI`): the top 3 of the XI by ovr = `key`, the rest of the XI = `xi`, the next 7 = `bench`, others = `surplus`;
  - asking = `value` × role (`key` 1.6, `xi` 1.25, `bench` 1.0, `surplus` 0.8) × contract years left after this season (0 → 0.75, 1 → 0.9, ≥ 2 → 1) × listed 0.85 (`c.mkt.listed[id]`, the user's list or the CPU's) , rounded to 5K, ≥ 5K; `min` = 0.85 × asking (between `min` and `asking` the club counters);
  - not for sale when the move would break the squad bounds, when the player joined the club this season (`c.mkt.tx`), or (`key`, CPU seller) unless the bid ≥ 2 × value; `loanable` = role `bench`/`surplus` and age ≤ 23 or role `surplus`;
  - free agents: `{ forSale: true, asking: 0, min: 0 }`.
- **Personal terms** `termsNeed(c, world, id, toClub, years)` → monthly wage the player wants to join `toClub` for `years` (1..5): contracts.js `wageDemand` at the buyer's reputation × `yearsFactor` × move factor (`1 + 0.06·max(0, repFrom − repTo)` + 0.12 if the buyer plays in a lower tier than his club; free agents × 0.95). `signOnAsk(need, years)` = the signing-on fee a player expects (`MKT.bonusMonths` × need, × 1.5 for free agents) — part of the offer; `termsValue({ wage, years, bonus })` = wage + `MKT.bonusK`·bonus / (12·years). Accepted when `termsValue ≥ need + signOnAsk/(12·years)·MKT.bonusK`. Counter between 90 % and 100 %, refused below.
- **Execution** (mutates `c.people` + `c.mkt`, books nothing, does not rebuild the world):
  - `executeTransfer(c, world, { id, to, fee, wage, years, kind: 'buy'|'free' })`: overlay `club = to`, `k = { until: c.year + years, wage }` (years 1 = this season only), `fa` removed, `lc` = old club (none for a free agent's `lc` kept); a running loan is cancelled first; `c.mkt.tx.push({ w: c.week, id, from, to, fee, t })`.
  - `executeLoan(c, world, { id, to, fee })`: overlay `club = to`, `ln = { from, y: c.year }`; the contract (`k`) stays the parent club's, **the borrower pays the whole wage** (wageBill counts the squad); `c.mkt.tx` `t: 'loan'`.
  - `returnLoans(people, year)`: every `ln` with `y ≤ year` goes back (`club = ln.from`, `ln` deleted); `tx` not needed. Called by people.js `seasonEndPeople` before the contract pass (stream A wires it).
- **Market state** `marketState(c)` → `c.mkt` (created on first use):
  ```js
  c.mkt = {
    y,            // season year this state is for (a new season starts a fresh state, see I)
    tx: [],       // this season's moves, all clubs: { w, id, from, to, fee, t: 'buy'|'free'|'loan'|'ret'|'sell' }
    listed: {},   // { playerId: 1 } transfer-listed (user's and CPU's)
    neg: {},      // the user's open talks (stream A): { [playerId]: { phase, fee?, agreed?, talks, w } }
    inbox: [],    // CPU bids for the user's players (stream B): { id, from, fee, w, until }
    cpu: {},      // CPU transfer kitties { clubId: amount } (stream B; lazy, MKT.kitty)
    last: -1,     // last week the CPU market ran (stream B / I)
  }
  ```
- **Values**: `p.value` (people.js `valueOf`, recomputed every season). CPU kitties: `kittyOf(c, world, clubId)` (lazy init from reputation / tier, `MKT.kitty`).

## 2. Stream A — the user's market (`market.js`)

- `searchPlayers(c, world, filters)` → rows `{ id, name, pos, age, ovr, pot, value, wage, club, league, nat, foreign, free, listed, asking }`, filters `{ pos?: 'GK'|'DF'|'MF'|'FW', ageMin?, ageMax?, ovrMin?, ovrMax?, priceMax? (asking), league?: leagueId | 'free', country?, listedOnly?, foreignOk? , sort: 'ovr'|'value'|'age'|'pot', page?, per? }` → `{ rows, total }`. Excludes the user's club and retired players; free agents included (`league: 'free'` = only them). Fast: < 30 ms on the full world (4,800+ players) in node.
- **Phase 1 (fee)**: `bidFee(c, world, id, fee)` → `{ ok, reason?, counter?, talksLeft }`: needs an open window (not for free agents), the transfer budget (`fee ≤ c.fin.budget.transfer`), `canRegister`; seller answer from `sellerStance` (≥ asking → agreed; ≥ min → counter = midpoint rounded to 5K; below → 'low'; not for sale → 'nfs'). At most 3 bids per player per window (`neg.talks`). An agreed fee is kept in `neg[id] = { phase: 'terms', fee }` until the window closes.
- **Phase 2 (terms)**: `offerTerms(c, world, id, { wage, years, bonus })` → `{ ok, reason?, counter?: { wage, years, bonus }, talksLeft }`: needs an agreed fee (or a free agent); `termsNeed` / `signOnAsk`; refuses when the new wage bill would pass the board's wage budget (`reason: 'wages'`, monthly `c.fin.budget.wage`); 3 talks per player per window. On ok: `executeTransfer`, book `{ k: 'transfer', amt: -fee }` and `{ k: 'signon', amt: -bonus }`, `c.fin.budget.transfer -= fee`, the seller's kitty += fee; returns `{ ok, tx }` (the caller rebuilds the world).
- **Loans in**: `bidLoan(c, world, id, { fee })` → in a window, `loanable`, the borrower's wage bill within budget; loan fee asked = 5 % of value (≥ 0); ok → `executeLoan`, fee booked.
- **Selling / listing / loans out**: `listPlayer(c, world, id, on)` (the user's player on the transfer list: CPU clubs see him with ×0.85 and bid more often, stream B); `loanOut` is a flag too (`c.mkt.listed[id] = 2` = available for loan). Selling happens through CPU bids (stream B `answerBid`).
- `finance.js`: `c.fin.season.trf` (fees in/out, sign-on fees, loan fees; `FIELD` map `transfer`, `signon`, `loanfee` → `trf`); `zeroSeason` gains `trf: 0`; an old `c.fin.season` without it reads 0. Sales: `c.fin.budget.transfer += MKT.saleShare × fee` (stream B's `answerBid` does it, using a `transfer.js` helper `creditSale`).
- `people.js`: `applyPeople` passes `ln` (`rec.loan = { from, y }`); `seasonEndPeople` calls `returnLoans(people, y)` first (a loaned player ages / renews with his parent club).

## 3. Stream B — CPU market (`cpu-market.js`)

- `cpuMarketWeek(c, world, { week })` → `{ moves: [tx], news: [] }`: one window week of CPU activity (all 200 clubs; the user's club never changes here). Mutates `c.people` / `c.mkt`; the caller (I) rebuilds the world once after it.
- `cpuSummerOpening(c, world)` → the same for the opening of a summer window (NEXT SEASON, before the first match): the bulk of the summer business (free agents first).
- AI per club: needs by line (`TARGET` counts and the line's quality against the club's XI mean), age profile (old starters → replace), squad size (> 30 → sell / release surplus), money (`kittyOf`; buys ≤ kitty, wage within `wageDemand` scale; sells add the fee). Targets: free agents first (no fee), then players from clubs of lower or equal reputation (or listed / surplus anywhere), seller answers from `sellerStance`, terms at `termsNeed` (CPU pays the need, no haggling). Respect `canRegister`, squad bounds, windows. Deterministic: clubs in a seeded order per week, candidates by score.
- Bids for the user's players: `cpuBidsForUser(c, world)` (called on window weeks) → new `c.mkt.inbox` items (more likely for listed players and good players of the user's club; fee ≈ asking × 0.8..1.1; bidder must afford it and want the player); `answerBid(c, world, bidIndex, 'accept'|'reject'|'counter')` → accept = sale (executeTransfer to the bidder, fee booked `{k:'transfer', amt:+fee}`, `creditSale`, squad bounds checked); counter = the bidder raises once (≤ its max) or walks away. Inbox items expire at the window's end.
- Loans: CPU big clubs may loan out young surplus players to lower clubs (optional, small).
- **Targets (tests)**, over 5 seasons from the data year with the user's club simulated: every club stays 18–26 players (U61; it was 18–35), ≥ 2 GK, lines ≥ 5 DF / 5 MF / 3 FW; ≥ 60 % of free agents aged ≤ 30 with ovr ≥ 5 find a club within the next summer; free agents pool after the summer < 40 % of the pre-summer one; 1–6 incoming fee / free moves per club per season on average, mean fee within 0.6–1.5 × value; league XI mean drift still < ±0.3 a season; foreign limit never broken by a new signing; a window week of the whole CPU market ≤ 40 ms in node (summer opening ≤ 150 ms).

## 4. Stream C — save compaction and data fix

- `pack.js`: `packCareer(c)` → a compact JSON-able object; `unpackCareer(o)` → the runtime career (identical shape to what `createCareer` / play produce: deep-equal after a round trip, except entries dropped by the prune rule). season.js `serializeCareer` / `loadCareer` will call them (I wires it; `v: 3` packed, v1/v2 still load).
  - Fixtures: `rounds` / `weeks` regenerated from the seed and the club lists (createCareer consumes one PRNG stream over the leagues in order) — verify on pack and keep them verbatim if the regeneration differs.
  - Results: a compact encoding of `res` (`{ s, g, u? }`, scorers by player id) — e.g. per league one string; player ids via a table.
  - Overlay: attributes `a` (10 tenths 10..100) packed (e.g. 20 hex chars or similar); generated youth (`people.add`) packed compactly (their look / name / attrs are needed as is — or regenerated from `genPlayer` with the stored seed key + params, if exact); unknown fields (e.g. `ln`, future ones) kept verbatim.
  - **Prune**: a retired generated player (`add` record whose overlay entry has `ret`) is dropped when no id reference remains in the career outside `people` (results, `report`, `mkt`, news never hold ids); a retired data player keeps a minimal `ret` marker (packed as an id list).
  - Targets: Luton seed 7 simulated 5 seasons with M3 rules: packed size after season 1 ≤ 150 kB, growth ≤ 60 kB a season, ≤ 450 kB after season 5 (today 306 / 561 / 758 / 952 / 1189 kB); pack + unpack ≤ 100 ms; `careerWorld` from the unpacked career deep-equals the original world's player records (pruned retired youth aside).
- **Birth dates**: the 5 impossible ones (p1990-0264 1997, -0492 1926, -1203 1938, -3232 1976, -3239 1910). Find the right player (Wikipedia, `tools/data/manager` fetch tools, polite) or, if unsure, a plausible date; put them in a new override table read by the build (e.g. `tools/data/manager/birth-overrides.json` keyed by qid or club+name), patch `players.json` the same way the build would (only `birth`, `src.birth`, and anything derived from the age: contract / value — recompute with the build's formulas); add a build/validation check that every age in the data year is 15..42. No other player record may change (test it with a diff of ids/fields).

## 5. Integration (I, after A, B, C)

- **World refresh**: `careerWorld` attaches `world.data`; `refreshWorld(world, people, year)` (people.js, O) rebuilds the world **in place** (same object, new maps / squads / cache), so the UI and season.js keep their reference. After user deals, accepted bids, the CPU week and releases / renewals → `refreshWorld`. `c.cond` and the saved lineup are remapped by id when the user's squad changes (M3 helpers).
- season.js: `createCareer` / `advanceSeason` start a fresh `c.mkt` (`y`); `advanceSeason` runs `cpuSummerOpening` on the new world (not for the first season — the 1990 data squads are already the 1990–91 squads); `finishUserFixture` runs `cpuMarketWeek` for each window week passed since `c.mkt.last` and `cpuBidsForUser` (only with `world.data`), then refreshes the world; news for notable moves (the user's league, fees ≥ 1M, the user's own deals). At a window's close: open talks dropped, inbox expired, a news line "THE TRANSFER WINDOW IS CLOSED".
- Expiring contracts (owner question, M3 leftover): hub warning row (red) "N CONTRACTS EXPIRE" from 2/3 of the season, and NEXT SEASON asks for confirmation when unrenewed players would leave (list + RENEW / LET THEM GO). Pre-Bosman retention is an owner decision (not in M4).
- Screens (320×256, existing style): **TRANSFER MARKET** (filters row: POS, AGE, OVR, PRICE, LEAGUE/FREE; sortable paged list; a player → PLAYER CARD with BID (fee ◀▶), LOAN, and after the fee the TERMS panel: WAGE ◀▶, YEARS ◀▶, SIGN-ON FEE ◀▶, OFFER; answers: agreed / counter / refused / won't talk), **OFFERS** (inbox: ACCEPT / REJECT / ASK FOR MORE), **TRANSFERS** (this season's moves: the user's league first), LIST / LOAN OUT from the CONTRACTS player panel; hub: window strip (OPEN / CLOSED, weeks left, transfer budget), rows MARKET / OFFERS (count) / TRANSFERS.
- QA script `tools/qa/u20-manager-shots.mjs` → `docs/tracking/rounds/U20/M4/`.

## 6. Pre-Bosman retention (owner-approved follow-up, stream R)

- Before the 1995–96 season (`BOSMAN_YEAR` 1995), a contract that ends unrenewed (user or CPU club; not a release) leaves the player a free agent **retained** by his last club for his first free season: any other club pays a fixed compensation (value × 1.0 ≤ 23, 0.8 ≤ 27, 0.55 ≤ 30, else 0.3; rounded to 5K, ≥ 5K) to the last club, only in a window. His old club re-signs him for nothing. After that season, or from 1995, free agents are free.
- The user receives the compensation when a CPU club signs one of his out-of-contract players (news "<CLUB> PAY <fee> FOR <PLAYER>", always shown); CONTRACTS ENDING says "OUT OF CONTRACT - CLUBS MUST PAY YOU A FEE".

## 7. First team of 26, reserves, data revisions (U61)

- **Cap**: `MAX_SQUAD` 26, first team only. Hard for the user's signings, loans in and promotions (`reason: 'full'`). Soft when loans come back in the summer: the squad may be over, SQUAD shows `n/26` in red with a badge, NEWS says so, and nothing can be signed until there is room.
- **Reserves**: a player with `res: 1` (data record, `people.add` record or overlay `res` 1/0) is in `world.playerById` and `world.reservesOf(club)`, never in `world.squadOf(club)`. Not in the cap, the wage bill, the foreign limit or the market.
  - Age ≤ 21 (`RESERVES.age`), at most 12 a club. The user's are filled to 8 once per career (`people.rsv`), with up to 3 boys of 16–18 each summer.
  - Season end: they develop with 0.4 of the minutes. A gap in the first team is filled from the reserves of that line before a youth is generated. At 22 they join the first team (CPU clubs, if good enough and there is room) or leave as free agents.
  - `reserves.js`: `promotePlayer` (three-year contract at his wage demand) and `sendDown` (≤ 21, not on loan, first team above its minimums). `season.js` `promoteUserPlayer` / `demoteUserPlayer` rebuild the squad and write the news.
- **CPU clubs** (`cpu-market.js`): buy up to 24, list above 24, release above 26. In the summer opening `loanOutPass` loans out players of 22 or under outside the XI and the next 7 men, from squads above 20 (at most 2 a club) to clubs with room.
- **Roles** (`squadRoles`): STARTER = half of the league games or more (the real 1990–91 ones in the first season, last season's minutes, `c.prevMin`, later; without a record, a place in the best XI), YOUTH = 20 or under, else SUB.
- **Data revisions**: `leagues.json` `rev` → `world.rev` → `c.dv` of a career. Player ids are sequential, so a rebuild renumbers them: a save opens with the files of its own revision (`data/manager/1990-r1/` for saves without `dv`). When ids change again, raise `REV` in build.mjs and archive the old files the same way.
