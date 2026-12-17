## U20/M4-I — 2026-12-17
- `src/game/manager/season.js` (MANAGER-M4 §5, the market in the season loop):
  - `CAREER_VERSION = 3`. `createCareer` opens a fresh `c.mkt` (`marketState`) every season. With world data it adds the news `TRANSFER WINDOW OPEN - BUDGET X`.
  - `advanceSeason(c, world, data, { market = true })`: after `createCareer`, runs `cpuSummerOpening` (CPU buys, sales, free-agent signings at week 0) on the new world. It refreshes the world in place if anything moved, asks `cpuBidsForUser` and writes news. The first season has no opening; its window opens at matchday 1.
  - `finishUserFixture(…, market = true)` → `marketTick(c, world)` after every user fixture:
    - it runs `cpuMarketWeek` for each open-window week in `(mkt.last, c.week]`, with a `refreshWorld` after each week that moved someone;
    - then `marketHousekeeping`, `pruneInbox`, and `cpuBidsForUser` while the window is open;
    - news: window opened / closed, the winter window, up to 3 CPU moves per matchday (your league first), and the bids for your players.
    - It returns `{ weeks, moves, bids, news }`.
  - `hasMarket(c, world)`: world data and not sacked. A sacked manager's career gets no market ticks.
  - User wrappers call A's / B's functions, then refresh the world in place and remap `c.cond` / the lineup by shirt number:
    - `bidUserFee`, `signUserTerms`, `loanUserIn`, `answerUserBid`, `listUserPlayer(c, w, id, 0|1|2)`;
    - news lines `X SIGNS FROM CLUB FOR FEE`, `… ON A FREE TRANSFER`, `X JOINS ON LOAN FROM CLUB`, `X SOLD TO CLUB FOR FEE`, `X GOES ON LOAN TO CLUB`;
    - refusals `over` (sacked) and `nodata`.
  - `refreshUserSquad(c, world, oldTeam)`: release and renew also refresh in place now (the screens keep their `world` reference).
  - `userLoanedOut(c, world)`. `expiringPlayers(c, world)`: the squad minus borrowed players, plus your players out on loan, with `contract.until ≤ year + 1`. `expiryReminder` and the season-end count use it.
  - `recordUserResult` / `simulateUserMatch` / `advanceSeason` accept `{ market: false }`. Old tests and B's measuring tool use it to keep pre-M4 outcomes.
  - Saves: `serializeCareer` writes `packCareer(c)` (C's pack.js) with `v: 3`. `loadCareer` unpacks packed saves and reads v1/v2/v3. A v1/v2 save gets `c.mkt = marketState(c)` with `last = week - 1`: this season's CPU weeks are not replayed, and the market starts from the next fixture.
- `src/game/manager/contracts.js` (small fix, A's open issues):
  - `offerRenewal` accepts your players out on loan (`loan.from === user club`) and refuses borrowed ones (`loan`). The demand uses your club's reputation.
  - `releasePlayer` refuses a player with `loan` set.
  - `contractStatus` uses the parent club for loan players.
- `src/game/manager/store.js`: header comment with v3 sizes (no code change; it already goes through `serializeCareer` / `loadCareer`).
- `src/game/view/manager-screens.js`:
  - Hub:
    - a strip panel with `WINDOW SUMMER - N WEEKS LEFT` / `CLOSED - OPENS MD 20` / `CLOSED UNTIL SUMMER`, and `TRANSFERS <budget>` under wages and target;
    - a two-column menu (10 rows per column) with TRANSFER MARKET, OFFERS (n) and TRANSFERS (greyed without data);
    - a red `N CONTRACTS EXPIRE` item from 2/3 of the season until NEXT SEASON. It opens CONTRACTS with the cursor on the first expiring player.
  - NEXT SEASON goes first to a CONTRACTS ENDING screen when anyone would leave. It lists them, then RENEW CONTRACTS / LET THEM GO - NEXT SEASON / BACK.
  - TRANSFER MARKET:
    - filter rows POS / AGE (ANY, 21-, 23-, 24-29, 30+) / LEAGUE (ALL, each league, FREE AGENTS) / OVR / PRICE (ANY, 100K … 2M, BUDGET) / SORT (OVR, POT, VALUE, AGE, PRICE);
    - 15 rows a page: NAME POS AGE OVR CLUB PRICE VALUE and a flag (red `NFS` / `BUDG` / `FRGN` / `FULL` / `SHUT` when you cannot buy now, else `LIST` or `LOAN`);
    - the footer gives the selected row's reason. The search is memoised per filter set and world.
  - PLAYER CARD:
    - facts: club, contract, asking or why not for sale, loan, budgets, talks left;
    - phase 1: bid fee ◀▶, MAKE THE BID, loan fee, ASK FOR A LOAN;
    - phase 2: wage / years / sign-on ◀▶, OFFER TERMS;
    - a free agent gets terms only;
    - the answer panel shows what he asks (or your refused offer), the counter range, and the wage bill after the deal.
  - OFFERS: the CPU bids for your players. ACCEPT / REJECT / ASK FOR MORE (the club raises once; its bid is then FINAL).
  - TRANSFERS: this season's moves, with ▲▼ scope ALL CLUBS / YOUR LEAGUE / YOUR CLUB. Your club's moves are yellow, your league white, the rest grey. Columns: fee, BUY/SALE/LOAN/FREE/BACK, and the matchday (PRE = summer opening).
  - CONTRACTS:
    - tags T (transfer listed), L (loan list), > (lent out), < (borrowed; UNTIL shows LOAN);
    - the player panel adds TRANSFER LIST and LOAN LIST toggles;
    - lent-out players are listed and can be renewed.
  - FINANCES: a TRANSFERS row (`season.trf`). The rows are signed and add up to NET; then `IN x OUT y`. Ledger kinds: transfer fee, sign-on fee, loan fee.
  - QA hooks on `__su.mgr`: openMarket, openCard, openOffers, openContracts, cardBid, cardTerms, cardLoan, doBid, mkSearch, expiryWarning.
- Tests:
  - New `tests/manager-m4-season.test.mjs` (7 tests):
    - a full season with the market: >80 moves, none involving the user's club; winter moves; window news; bid news; the inbox is empty at the end; ledger + trf sum; under 2 s;
    - the NEXT SEASON opening (>100 week-0 moves including free agents; `market:false` → none);
    - user deals through the wrappers: purchase with cond/lineup remap, loan in, a borrowed player cannot be renewed or released, listing + accepted bid, a free agent outside the window, the loan returns home;
    - lent-out renew and the expiring list; the expiring list = the leavers after `advanceSeason`;
    - determinism; v3 save round trips (mid-season and after NEXT SEASON); a v2 save loads with `mkt.last = week - 1`;
    - a sacked manager gets no market.
  - Adapted existing tests. These are legitimate changes: season.js now runs the market and writes v3.
    - `manager-m3-season`: `c.v` is compared to `CAREER_VERSION`; the ledger identity includes `trf`; the v1 test builds its v1 save from plain JSON without `mkt`.
    - `manager-m4-cpu` (summer-opening test) and `manager-m4-market` (end-to-end free agents) call `advanceSeason(…, { market: false })`, because they run the opening themselves.
    - `manager-m4-pack`:
      - the Luton 5-season loop floors `board.conf` at 50 (with the market on, that seed got sacked in season 3);
      - the "growth < 60 kB/season" check is made without `c.mkt`, because the market log is stored verbatim and replaced each season.
  - `tools/qa/u20-cpu-measure.mjs` (B's tool) passes `{ market: false }`, so it keeps measuring its own explicit CPU calls without the built-in tick doubling them.
- New `tools/qa/u20-manager-shots.mjs` → 30 screenshots + `u20_m4_report.json` in `docs/tracking/rounds/U20/M4/`. The flow:
  - career as Leeds; hub with the window open; market and filters; loan in; bid → counter → terms refused → deal; list a player; offers → counter → sold; transfers;
  - finances; window closed; free agents; a NFS card in a closed window; the expiry warning; contracts; season over; the CONTRACTS ENDING confirmation; pre-season report; season-2 hub and transfers; save reload.
  - I looked at every PNG and fixed overlaps and overflow (market header columns, card TALKS line, contracts and market footers, transfers page line, hub strip).
- Why: M4 stream I, integration of A (user market), B (CPU market) and C (pack) into the season loop, saves and screens.
- Verified:
  - `node --test tests/lint.test.mjs tests/manager-*.test.mjs` → 125/125 pass.
  - Browser: `browser-boot`, `u3-front`, `u4-front`, `u5-front`, `u6-front`, `u8-front`, `browser-hud` → 52/52 pass.
  - `u18-manager-shots` and `u19-manager-shots` run with `errors: []` (output to a scratch dir); `u20-manager-shots`: fails 0, errors [].
  - Timings in node (Luton, seed 7, board floored): a season with the market 0.56–0.64 s; `advanceSeason` with the opening 0.24–0.29 s.
  - Packed save sizes at season end: 104 / 173 / 207 / 235 / 269 kB for seasons 1–5. Without the market they are 79 / 131 / 165 / 195 / 230 kB. `c.mkt` is 20–48 kB (161–513 moves a season).
- Open issues:
  - pack.js stores `c.mkt` verbatim. Packing `c.mkt.tx` as columns would save ~30–40 kB a save (stream C's area).
  - Some 1990 clubs start at 35 players (eng-manchester, eng-nottingham). Their managers cannot sign anyone until they sell (`YOUR SQUAD IS FULL`). The QA script uses Leeds for that reason.
  - The market UI has no NATIVE-only or name filter (A's `searchPlayers` supports `foreignOk:false`, `nat`, `name`).
  - Small figures from the menu background scene show at the screen edges behind some manager screens. This was already the case on the U19 screens.
  - The terms "refused" line shows only his demand; counter-offers for terms are not modelled beyond A's `counter`.

### D-U20-I-1: the market ticks after every user fixture, by weeks
- `c.mkt.last` is the last week the CPU market ran. After each user fixture, every open-window week in `(last, c.week]` runs once.
- So simulating, playing or skipping fixtures gives the same CPU market for the same seed, and a reload never replays a week.
- The world is refreshed in place after each week that moved someone, because `cpuMarketWeek` reads squads from the world.

### D-U20-I-2: `{ market: false }` opt-out
- `recordUserResult`, `simulateUserMatch` and `advanceSeason` take `market` (default true).
- Tests and tools that drive B's functions themselves, or that must keep pre-M4 outcomes, turn it off. The game never does.

### D-U20-I-3: in-place world refresh for every user deal
- Purchases, sales, loans, release and renewal call `refreshWorld` on the same world object, then remap `c.cond` and the lineup by shirt number.
- The screens hold one `world` reference and never see a stale squad.

### D-U20-I-4: v1/v2 saves get an empty market from the next fixture
- `mkt.last = week - 1`: a save loaded mid-season does not replay this season's CPU weeks in one go.
- The current week's window, if open, still ticks at the next fixture.

### D-U20-I-5: what counts as an expiring contract
- Contracts ending this June (`until ≤ year + 1`): your players and your players lent out, not players you borrowed (their parent club decides).
- The hub warning starts at 2/3 of the season. NEXT SEASON asks before letting them go.
- I did not add rights retention (pre-Bosman fees). That is a design call for the owner.

### D-U20-I-6: borrowed players cannot be renewed or released
- `offerRenewal` / `releasePlayer` refuse a player with `loan` set unless he is yours and only lent out (renewal is allowed then). This avoids the user paying off another club's contract.

### D-U20-I-7: FINANCES rows are signed and add up to NET
- GATE, TV, COMMERCIAL, PRIZES, WAGES, COSTS, TRANSFERS are signed (+ income, − cost), followed by NET and total IN / OUT. So a transfer sale shows as income.

### D-U20-I-8: hub layout 2 × 10
- The hub has up to 19 entries plus the warning. Two columns of 10 rows keep everything on one screen at 320×256 without scrolling.
- The window/budget strip sits above the menu.
