# MANAGER DEPTH — money, scouts, staff (U62 onwards)

Plan and owner approval: `docs/research/manager-ideas-profundidad.md`. Rules for every part:
at most 1–2 decisions a matchday; everything has an automatic default; pure deterministic modules
(no DOM, no clock, no Math.random); invented brands and names only; older saves get the new state
in `prepareCareer`. CPU clubs play by the simple rules (no loans, no fog).

## 1. Money with decisions (`src/game/manager/business.js`, screen BUSINESS)

State `c.biz`. A career without it (never prepared) keeps the flat income of `finance.js`.
`seasonIncome` stays the club's NEUTRAL income: the board's budgets and the running costs use it, so
the user's choices change the real cash and never the rules.

| Part | Rule |
|---|---|
| Shirt sponsor | three offers: safe / with a goal bonus / three years with money up front. The board signs at matchday 3 |
| Kit maker | two offers: 2 or 4 years (4 = less a year, more at signing) |
| Boards | three places; the price moves with the table position; the board sells at matchday 8 |
| TV | SHARED (fixed) or PER MATCH (35 % fixed + a fee when on TV; the gate loses 10 % that day). Total grows with the year (`events.js` TV_DEALS) |
| Tickets | LOW / NORMAL / HIGH: price ×0.8 / 1 / 1.25, crowd ×1.12 / 1 / 0.86, and the fans' mood drifts |
| Stadium | +5 / 10 / 20 % seats, 8 / 14 / 22 matchdays, part of the ground closed during the works |
| Bank | up to 3 loans, 1 / 3 / 5 years, limit and rate by reputation; 70 % of a loan goes to the transfer budget |
| In the red | overdraft 14 % a year; 5 matchdays: transfers frozen; 10: the board lists two players; 20: warning; 30 and a debt over 0.6 × the season income: sacked |
| Season end | sponsor bonus; the owners keep 30 % of a balance above half a season's income |
| Reputation | moves with the final place, at most ±1 a season, pulled back towards the starting value; `people.rep` in tenths |

Check: `node tools/qa/u62-economy.mjs --plan auto|goal|long|tv|high|low|build`.

## 2. Scouts (`src/game/manager/scouts.js`, screen SCOUTS)

State `c.scout`. What the user sees of a player depends on how well he is known (`knowOf`):

| Level | Who | Shown |
|---|---|---|
| 3 | own players, reported players | exact |
| 2 | own league, players of 8.0 or more | overall exact, potential `8?` |
| 1 | own country, free agents, seen on a trip | overall `7?` (card: a range), potential `7?` |
| 0 | everybody else | overall `7?` (wider range), potential `?` |

- The error is fixed per player and level (seeded), and the true value is always inside the card's range.
- The market sorts and filters by what is SEEN, so a search never leaks the truth. Price and value stay real.
- Up to 3 scouts, quality 1–5, paid by the month (ledger kind `staff`). Jobs: a league (position, age), the
  boys, or one player (button SCOUT on the card), after which the scout goes back to the old job.
- A league report names up to 3 players for sale, best for the money (better scouts rank better).
- Boys: at most 3 waiting; signing one costs a fee and needs a place in the reserves.
- Next rival: danger man, strongest and weakest line, expected tactic. Needs at least one scout.
- A new season lowers every knowledge level by one. New careers start with one scout of quality 2.

## 3. Staff, training, morale (`src/game/manager/staff.js`, screen STAFF)

State `c.club`. An empty post, normal training and level 1 facilities are exactly the rules of before.

| Part | Rule |
|---|---|
| Assistant | +12 % chance of better form and +3 % progress per quality point over 1 |
| Fitness coach / doctor | −5 % fatigue / −8 % injuries per point; the doctor may cut a long injury by a match |
| Keeper coach | +12 % progress of the keepers per point |
| Training ground / academy | levels 1–5, 7 % × level of a season's income, 12 matchdays; +5 % progress a level / better boys in the summer intake |
| Training | LIGHT / NORMAL / HARD: fatigue ×0.8 / 1 / 1.2, injuries ×0.8 / 1 / 1.3, form ×0.8 / 1 / 1.3, progress ×0.92 / 1 / 1.1 |
| Individual plans | up to 3 players, one attribute each, +0.3 at the season end up to 23 years, half up to 29 |
| Morale | 0–100, starts at 60: results, games played against the role (`roleOf`), slow return to 60. It moves the chance of good or bad form |
| Talks | a starter under 20 asks to play (one new a matchday, three at most). PROMISE: 4 of the next 6 games, broken = he is listed. SELL: listed. NO, or no answer in 4 matchdays: he stays unhappy |

Check: `node tools/qa/u63-staff.mjs` (3 seasons, 2 seeds, Barcelona): normal 55.5 points a season, everything at
the best 58.3; injured per match 0.43 normal, 0.25 light, 0.64 hard.
