## U20/M4-B — 2026-12-17

- **What changed**
  - New `src/game/manager/cpu-market.js` (MANAGER-M4 §3): the CPU clubs' market.
    - `cpuMarketWeek(c, world, { week })` → `{ moves, released, news }`: one transfer-window week. The clubs act in a seeded order. 30 % of them act in a summer week and 20 % in a winter week. Each tries its two most urgent needs. Squads over 26 list their surplus (`c.mkt.listed[id] = 1`). In the window's last week, squads over 30 release their worst surplus; the release cost comes from the kitty. The function returns nothing when the window is shut, and it sets `c.mkt.last = week`.
    - `cpuSummerOpening(c, world)` → the same shape. It runs once a season, while `c.mkt.last < 0`, and counts as week 0. It makes a free-agent pass, then 3 passes of all business (70 % of the clubs active), then a second free-agent pass, then lists and releases.
    - `cpuBidsForUser(c, world)` → `{ bids, news }`, which adds `{ id, from, fee, w, until, loan? }` to `c.mkt.inbox`. `answerBid(c, world, i, 'accept'|'reject'|'counter')` answers a bid. `pruneInbox(c)` drops bids that have run out.
    - Exported helpers: `xiLines`, `startBill`, `wageCapOf` and `refBill`. The tuning lives in `CPU`.
  - New `tools/qa/u20-cpu-measure.mjs`. It measures the §3 targets over N seasons with the user's club simulated: `node tools/qa/u20-cpu-measure.mjs [seasons] [club] [seed]`. The tests use its `measure()`.
  - New `tests/manager-m4-cpu.test.mjs`: 7 tests, about 6 s.
  - `transfer.js` `MKT.kitty` is not changed. The measured fees and moves were already on target with the orchestrator's values.
- **Why:** this is the M4 stream B contract. The CPU clubs now sign the free agents left by the M3 season-end pass (before this, nobody signed them and they retired). They buy, sell and loan within windows, respect the foreign limit and their own squad bounds, and bid for the user's players.
- **How verified:** `node --test tests/manager-m4-cpu.test.mjs` passes 7/7. `node --test tests/manager-*.test.mjs` passes 107/107. The run is Luton with seed 7 over 5 seasons from 1990. Before each user match, `cpuMarketWeek` runs for every window week since `c.mkt.last`, followed by `refreshWorld` and `cpuBidsForUser`. Each later season starts with `advanceSeason` and then `cpuSummerOpening`. To stay in the job, the measuring manager's board confidence is floored at 50.
  - **Squads:** no violation at season start, after the summer, or at season end. Every club stays at 19–30 players, with ≥ 2 GK and lines of at least 5 DF / 5 MF / 3 FW. The mean squad is 23.4–24.2 players.
  - **Free agents:** the pre-summer pool goes from 174 to 23, 239 to 43, 297 to 69 and 360 to 101. Across those summers, 22 % of the pre-summer pool is still unsigned after the summer (target < 40 %). Of the free agents aged ≤ 30 with ovr ≥ 5, 355 of 356 sign within the summer (target ≥ 60 %). Over 9 seasons the pool levels out at 300–360 before the summer and 64–101 after it.
  - **Moves:** per season, (buy / free / loan) were 1990: 117/0/44, 1991: 189/152/31, 1992: 183/196/34, 1993: 174/228/50 and 1994: 200/259/54. Incoming fee + free moves per CPU club per season were 0.59 / 1.71 / 1.90 / 2.02 / 2.31, a mean of 1.71 (target 1–6). The data year has no free-agent pool, so 1990 is low.
  - **Fees:** the mean fee / value is 0.93–1.05 per season, 1.00 overall (target 0.6–1.5). The largest fee is 1.1–1.7M, and the total is 40–55M a season.
  - **League XI drift** from one summer to the next stays under ±0.3 everywhere. The largest is +0.18 (ita2 1991). Most are ±0.1.
  - **Foreign limit:** no club that received a foreign signing ends a batch above its limit.
  - **Wage bills:** the max ratio of a CPU club's bill to its 1990 bill is 1.19 / 1.19 / 1.20 / 1.26 / 1.32, with p95 ≤ 1.19 and a mean of 0.99–1.02. The M3 baseline without the market has a max of 1.13. The cap is 1.2 × the starting bill, and the rest comes from M3 renewals.
  - **Time** (node, with the A/C streams running at the same time): a window week has a median of 21 ms. The max is 37–62 ms, and it is the first call while V8 is still cold. The summer opening takes 97–112 ms, and up to 169 ms when the machine is busy. `cpuBidsForUser` takes about 10 ms. The test checks the median week (≤ 40) and the fastest opening (≤ 150).
  - Also checked: the same 5-season run for ita-milano/3, ger-munchen/21 and fra-marseille/99, and a 9-season run for Luton. None of them had a violation.
- **Open issues**
  - `tests/lint.test.mjs` fails on stream C's `src/game/manager/pack.js:223-225`, which uses the `**` operator. This is not my file.
  - For integration (I): `cpuSummerOpening` must run after `advanceSeason` on the new world and before the first window week. After it and after each `cpuMarketWeek`, call `refreshWorld(world, c.people, c.year)`, then `cpuBidsForUser` (it reads the refreshed world). After `answerBid` accepts a bid, call `refreshWorld` and remap `c.cond` and the lineup.
  - `answerBid` books `{ k: 'transfer' }` for a sale and `{ k: 'loanfee' }` for a paid loan. Without stream A's `FIELD` entries they land in `other`. CPU bids for loans have fee 0.
  - The tx kind for a user sale is `'sell'` (`executeTransfer` with `kind: 'sell'`). CPU purchases are `'buy'`, free agents `'free'` and loans `'loan'`. CPU releases are not tx entries; they are returned in `released`.
  - Inbox items may carry `r: 1`, which means the bidder has already raised once. `until` is the first week the window is shut, so a bid is valid while `c.week < until`.
  - The CPU lists its own surplus in the shared `c.mkt.listed`, so the user's search sees those players at the listed price (× 0.85).
  - When a club's wage bill is over its cap, it signs only for a line below TARGET (up to 1.15 × cap). In long careers a club whose renewals push its bill up then makes fewer signings, and youth fill covers the gap.

### D-U20-B-1: a batch view instead of rebuilding the world
- `refreshWorld` takes about 40 ms (people.js `applyPeople` + `indexWorld`), which is as much as the whole window-week budget. A batch therefore works on a light view: the world's maps, with a per-batch map of the players who moved (new records) and a copy of each changed squad.
- `transfer.js` helpers (`sellerStance`, `canRegister`, `canLeave`, `termsNeed`, `executeTransfer`, kitties) take the view as their `world`, so every decision in the batch sees the earlier moves. The view has its own role cache, written by `evalClub` with exactly `roleOf`'s rule.
- `xiLines` reproduces `bestXI`'s greedy takes with one sort of the squad instead of up to 13. A test checks that its XI membership matches `bestXI` for all 200 clubs.
- The caller rebuilds the real world once per batch.

### D-U20-B-2: what a CPU club wants
- Needs are read per line of the best 4-4-2 XI:
  - **depth:** the line is below the names.js `TARGET` count (GK 2, DF 7, MF 7, FW 4). Priority 5+. Accepts a player at most 1.2 below the line's weakest starter.
  - **up:** an upgrade of at least 0.35 over the line's weakest starter. Priority 1 + (XI mean − weakest). Considered with 55 % chance per line per pass, so that not every club rebuilds every summer.
  - **old:** a starter aged 31 or more is replaced by a player aged 28 or less of at least his level − 0.2.
  - **fill** (free-agent passes only): squads under 26 take a free agent at least as good as their 20th player, in lines under TARGET + 1.
- A club looks no higher than its XI mean + 1.5, scans at most 40 scored candidates out of 160, and takes the best one that passes the checks.
- Scoring:
  - level over the need's minimum;
  - youth, at 0.08 per year under 29;
  - +0.3 for the club's own country, +0.15 for its own league, +0.4 for a free agent;
  - −0.6 × value / kitty;
  - a seeded noise term worth up to 0.25.

### D-U20-B-3: who sells and at what price
- **Who can be bought:** free agents (any time, but the CPU only acts in windows and the summer opening), players of clubs of lower or equal reputation, and listed or surplus players anywhere.
- **Bigger clubs:** a young (≤ 21) bench player of a club with reputation ≥ 6 can only be loaned, and then only with 25 % chance per candidate. A key player sells only to a club at least 3 reputation points bigger, for `MKT.keyNfsK` (2) × value.
- **Sellers:** a seller keeps at least 19 players and the line minimums (GK 2, DF 5, MF 5, FW 3). These are stricter than `canLeave` (16 players / 2 GK), so the season targets (18 players, 5/5/3) hold.
- **Price:** fee = a seeded point between `sellerStance` min and asking (CPU-to-CPU business has no haggling rounds). It must be ≤ 65 % of the buyer's kitty and ≤ 1.5 × value.
- **Wages:** the buyer pays `termsNeed`. Years are 1 at 32+, 2 at 30–31, 4 at ≤ 23 and 3 otherwise.
- **Players already moved:** no player moves twice in a season. Every player in `c.mkt.tx` is out of the pool, and `transfer.js` already forbids reselling a new signing.

### D-U20-B-4: wage cap from the club's own starting bill
- The cap is 1.2 × the club's wage bill in the data year (`startBill`, from `world.data`, cached per data object). A line below TARGET may go up to 1.15 × the cap.
- The first version used a reference bill by tier and reputation (`refBill`, now only the fallback when there is no `world.data`). It let low-wage clubs reach 1.5 × their own bill: for Brighton, the tier average was 1.54 × its 1990 bill.
- With the club's own bill the measured max is 1.32 and p95 1.19. Part of that comes from M3 renewals, which reach 1.13 without any market.

### D-U20-B-5: bids for the user's players
- **Who gets bids:** chance per window week of 35 % for a listed player (`listed = 1`) and 30 % for a loan-listed one (`listed = 2`). Players who are not listed: key 6 %, xi 5 %, bench 3 %, surplus 2 %. At most 2 new bids a week and 8 in the inbox, with one bid per player at a time.
- **Who bids:** the bidder must want the player and be able to afford him.
  - He must improve the bidder's weakest starter in his line by +0.2 (−0.3 for a loan), or fill a line below TARGET.
  - His ovr may be at most the bidder's XI mean + 2.
  - The bidder must be able to register him.
  - The fee is `asking` × U(0.8, 1.1), at most 65 % of the bidder's kitty.
  - The wage (`termsNeed`) must fit the bidder's cap.
  - Loan bidders are clubs less than 2 reputation points above the user's club.
- **Counter:** the bidder raises once to fee × (1.08…1.25, seeded per bid), capped by 65 % of his kitty and 2 × value. A second counter, or a raise that comes to less than 5K, makes him walk away.
- **Accept:** the sale or loan goes through `executeTransfer` / `executeLoan`, with `book` (+fee), `creditSale` (75 % to the board's transfer budget) and `debitKitty`. All other bids for the player are dropped and the player is taken off the list.
- **Refusals:** squad bounds (`canLeave`), the bidder can no longer register him, or the bidder's kitty is now too small.
