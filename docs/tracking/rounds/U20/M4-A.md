## U20/M4-A — 2026-12-17
- New `src/game/manager/market.js` (MANAGER-M4 §2, the user's market). Exports:
  - `searchPlayers(c, world, filters)` → `{ rows, total, page, pages, per }`. Filters `pos`, `ageMin/ageMax`, `ovrMin/ovrMax`, `potMin`, `priceMax` (asking), `league` (id or `'free'` = free agents only), `country` (the club's country), `nat`, `listedOnly`, `foreignOk:false` (hide players foreign to the user's club), `forSaleOnly`, `name` (substring), `sort` (`ovr`/`pot`/`value`/`wage` descending, `age`/`asking` ascending, `desc` reverses; ties by id), `page` (0-based, clamped), `per` (default 12). Rows `{ id, name, pos, age, ovr (1 decimal), pot, value, wage, club, league, nat, foreign, free, listed, loan, asking, forSale, loanable, block }`. It leaves out the user's club, the user's players out on loan and retired players. `block` is why the user cannot buy now: `window`/`budget`/`foreign`/`full`/`nfs`, or null.
  - `bidFee(c, world, id, fee)` → `{ ok, reason?, why?, fee?, counter?, talksLeft }`: phase 1.
  - `offerTerms(c, world, id, { wage, years, bonus })` → `{ ok, reason?, counter?, talksLeft, tx?, fee?, wage?, years?, bonus?, until? }`: phase 2, or a free agent at any time. It executes the deal and books the money.
  - `bidLoan(c, world, id, { fee })` → `{ ok, reason?, why?, asked, talksLeft, tx?, fee? }`.
  - `listPlayer(c, world, id, on)` / `loanOut(c, world, id, on)` → `{ ok, reason?, listed: 0|1|2 }`.
  - `talkState(c, world, id)` gives the PLAYER CARD its data: phase, agreed fee, the club's counter, talks left per phase, stance, loan fee, budgets and wage bill, the player's suggested terms, and `block.{buy,loan,terms}`.
  - `marketHousekeeping(c)` → `{ dropped }`, plus `periodOf(c)`, `loanFeeOf(p)` and `UMKT`.
- `src/game/manager/people.js`:
  - `applyPeople` passes the overlay's `ln` as `rec.loan = { from, y }`.
  - `seasonEndPeople` calls `returnLoans(people, y)` first, on the new overlay. The contract pass runs on a `loanView` of the world (returning players back at their parent club, new `playerById`/`squadOf`, the rest shared). So the parent renews or releases them, and they are never in the user's `left`.
  - A returning loan's development minutes are the ones from the borrower: the user's `minutes` if the user borrowed him, else the CPU rank at the borrower.
  - The orchestrator's `careerWorld`/`refreshWorld` are untouched.
- `src/game/manager/finance.js`:
  - `zeroSeason` gains `trf: 0`; `FIELD` maps `transfer`, `signon` and `loanfee` to `trf`.
  - `book` adds into `season[field] || 0`, so a pre-M4 `c.fin.season` without `trf` keeps working.
- New `tests/manager-m4-market.test.mjs` (13 tests):
  - search: filters, sorts, paging, the free league, retired players, listedOnly, determinism; speed.
  - fee phase: window, budget, low → counter → agreed at the counter, 3 bids, a CPU key player not for sale unless bid ≥ 2 × value, own player.
  - foreign limit: the user at 3 foreigners cannot add one, a Scot is fine, a foreign free agent is refused.
  - terms + deal: `wages` refused before using an offer, below the wage floor refused even with a big sign-on fee, counter accepted. Checked after `refreshWorld`: the player is in the user's squad and match team; bal / `season.trf` / `budget.transfer` fall by fee + sign-on; ledger identity holds; the seller's kitty is credited; `contract` set; the next matchday's wage instalment includes the new wage; Liverpool cannot sell him back (`new`).
  - free agent outside the window: terms only.
  - 3 offers per phase; talks dropped at the window's close; a free agent's count resets; a stale talk is dropped when the player moved.
  - loans: `nfs`/`noloan`/`window`/`wages`/`low`; the fee is booked; `loan` on the world record; the parent's contract is kept; the borrower's wage bill grows; the player is back home after `seasonEndPeople`; the career is not mutated.
  - expiring loans: renewed or released by the parent, not reported as the user's.
  - listing and loan list; `trf` booking and an old season without `trf`; `applyPeople` loan pass-through; the season-end pass is identical without loans.
  - end to end: a real `advanceSeason`, a free agent found with `league:'free'`, then signed with no transfer budget (wage instead of sign-on fee), deterministic.
- Why: M4 stream A, the user's side of the transfer market. season.js and the screens (stream I) call these functions.
- Verified: `node --test tests/lint.test.mjs tests/manager-*.test.mjs` → 102/102 pass, twice (the cpu / pack test files did not exist yet). Search timings in node over the full 1990 world (4,802 rows), mean of 5 warm runs:
  - no filter: 4–6 ms;
  - position + age + sort by potential: 1.6–3 ms;
  - `priceMax` 500K sorted by asking: 9–15 ms;
  - `priceMax` with every row priced: 8–11 ms;
  - freshly refreshed world (role cache empty, median of 5): 17–20 ms.
  - The very first call of the process (JIT cold) is ~30 ms.
- Open issues:
  - transfer.js `sellerStance` reads `listed = !!c.mkt.listed[id]`, so a loan-listed player (`listed = 2`) also gets the ×0.85 transfer-list price. If only the transfer list should discount, it should read `=== 1` (orchestrator / stream B).
  - `years` means different things in two places. transfer.js `executeTransfer`: `until = c.year + years`, so 1 = this season only. contracts.js `offerRenewal`: `until = c.year + 1 + years`. The UI should show the resulting `until` year (offerTerms returns it), not "N YEARS".
  - The user cannot renew a player he has loaned out (contracts.js `offerRenewal` needs `p.club === user.club`). If that contract expires, the player leaves at the season end (`expireContracts` on the loan view: the user's player, not renewed). It is reported in `report.left`. Either allow renewing a loaned-out player (`p.loan?.from === user`) or refuse to loan out players in their last year (stream B / I).
  - A user's player loaned out keeps the `listed` flag 2 after the loan. The integration or stream B should clear it when a CPU club borrows him.
  - The M3 season test checks `season.in − season.out = gate + tv + prize + comm + wages + other`. Once a career makes deals, `trf` must be added there and on the FINANCES screen (stream I).
  - The window's close (I) should call `marketHousekeeping(c)` on each week change. Stale talks are dropped lazily anyway: `negOf` checks the period and the player's club.
  - `canRegister`'s 'gk' reason in the transfer.js header is not implemented (not needed by market.js).

### D-U20-A-1: talks belong to a market period
- `c.mkt.neg[id] = { per, free, club, phase, fee?, counter?, talks, tt, lt, w }`, where `per` = `periodOf(c)`: `summer`, `winter`, or `gap:<next window>` between windows.
- Each phase (fee bids `talks`, terms offers `tt`, loan bids `lt`) has MAX_TALKS = 3 per player per period.
- When the window closes, every talk but a free agent's is dropped, the agreed fee too: you must redo the deal in the next window.
- A free agent's talks also start again with the new period. Otherwise 3 offers would block him for the whole season.
- A talk is also dropped when the player's club has changed since it started (signed by a CPU club, loaned).
- A refusal on a precondition uses no talk: window, budget, wages, foreign, full, not for sale.

### D-U20-A-2: the club's counter is binding, a bid at it is accepted
- In `sellerStance`, `min ≤ bid < asking` → counter = max(bid, midpoint of bid and asking rounded to 5K). The counter is kept in the talk, and a later bid ≥ that counter is accepted even though it is below `asking`.
- `≥ asking` → agreed; below `min` → `low`, with no counter (the UI shows the asking price from `talkState().stance`).
- A CPU key player is `nfs` (`why: 'key'`) unless the bid is ≥ 2 × value (transfer.js).

### D-U20-A-3: the signing-on fee comes out of the transfer budget; a wage floor
- The transfer budget must cover fee + signing-on fee, and `c.fin.budget.transfer` decreases by both, not only by the fee as §2 says. Loan fees come out of it too.
- A wage below 80 % of the player's need is refused (`low`) whatever the signing-on fee (`UMKT.wageFloor`).
- Why: transfer.js values a signing-on unit at 1.25 wage units (`bonusK`). Without both rules, a large one-off sign-on fee taken from the bank balance would get round both of the board's budgets, wages and transfers.
- With no transfer budget a free agent can still be signed with no signing-on fee, on a higher wage (wage + bonusK·ask/(12·years)), within the wage budget (tested).

### D-U20-A-4: wage budget check, loans
- Terms are refused (`wages`) when `wageBill + wage > c.fin.budget.wage` (monthly). A loan is refused when `wageBill + the player's contract wage > budget`, since the borrower pays the whole wage (transfer.js). The check uses the current world's squad, so the caller must refresh the world after every deal.
- Loan fee asked = 5 % of value rounded to 1K (`loanFeeOf`). A bid below it is `low`; it is credited to the lender's kitty (`creditSale`) and booked as `loanfee`.
- A loan needs `sellerStance.loanable` (bench ≤ 23 or surplus). Otherwise `noloan`, or `nfs` for squad bounds / already on loan / new signing.

### D-U20-A-5: search computes prices lazily
- Rows are filtered on cheap fields first. `sellerStance` (asking, forSale, loanable) and `block` are computed only for the returned page, unless `priceMax`, `sort:'asking'` or `forSaleOnly` needs them for every match.
- With `priceMax`, players whose lowest possible asking price (value × 0.8 surplus × 0.75 last year × 0.85 listed − 2.5K) is above the limit are skipped before the stance.
- `foreign` is relative to the user's club country (`isForeign`, British / Irish players exempt in England). `country` is the club's country and `nat` the player's nationality.
- The user's own players, and the user's players out on loan, never appear. Buying them back is `own`.

### D-U20-A-6: loans at the season end
- `seasonEndPeople` returns this season's loans before the contract pass and uses a world view with those players at their parent club for `expireContracts` and the user report. The parent renews by the CPU rule or lets the player go, with `lc` = parent.
- A user-borrowed player never counts as the user's player leaving.
- For development minutes, the player keeps the minutes he played at the borrower: the user's league minutes if the user borrowed him, else the CPU rank at the borrower.
