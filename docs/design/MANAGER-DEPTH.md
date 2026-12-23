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

### 3b. The training week (U82, `src/game/manager/training.js`, STAFF → TRAINING, hub)

One theme a week: BALANCED (default), ATTACKING, PASSING GAME, DEFENDING, CROSSES, FITNESS, RECOVERY.

| Part | Rule |
|---|---|
| Next match | the theme's attributes +0.2 / +0.3 / +0.4 (2 / 3 / 4 on the 1-100 scale) in the 1st / 2nd / 3rd week running; on the pitch and simulated alike |
| Learning | 70 % of the growth a season is worth arrives week by week (minutes, staff, ground, intensity as before), the theme's attributes at 2.2 × the usual share; the rest in the summer. A point is shown when it is won |
| No double growth | the summer works from the attributes before the season (`people.n0`) and adds only what is missing (`settle`) |
| Individual plan | its points also come along the season |
| FITNESS / RECOVERY | 12 % more tiredness / the tiredness before the match × 0.55, and 35 % of the learning |
| Over 29, or at his potential | nothing new; what is trained at least every other week falls up to 35 % more slowly |
| Injured | do not train; a man who did not play learns less, reserves count as 40 % of the minutes |
| Shirt numbers | from the attributes at the start of the season, so nobody changes number for improving |

CPU clubs are unchanged (they grow in the summer). Check: 9 seasons, same seeds, BALANCED against the code of before.

## 4. Cups, jobs, press (`cups.js`, `jobs.js`, `press.js`; screens CUPS, JOB OFFERS)

**Cups** (`c.cups`, made before the first match of a season; a career saved in mid-season gets them the next one).

| Cup | Clubs | Rounds due after (share of the league) | Who |
|---|---|---|---|
| National (SPANISH CUP...) | 32 | .12 .3 .5 .7 .9 | first division + best of the second; the user's club always |
| CONTINENTAL CUP | 16 | spread from .1 to .94 | places 1–3 of the five first divisions + 1 |
| MERIDIAN CUP | 16 | spread from .1 to .94 | places 4–6 + the national cup winner |

- First season: by reputation. Only one European cup is kept: the user's, else the Continental to follow.
- **Europe over two legs (U65)**, away goals count double, then extra time and penalties in the second leg (`legs.js`, one rule for the engine and the manager). The final is one match (Meridian Cup: two legs).
- Continental Cup by year (`events.js`, field `euro`; `FORMATS`): 1990 knockout; **1991 two groups of four after the round of 16, winners to the final**; 1993 the first two of each to the semi-finals; 1994 four groups first, then quarter-finals. A win is worth 2 points, 3 from 1995.
- A career saved with a single-match European cup finishes it that way.
- National cup: one match per tie; a lower division plays at home. Level: extra time and penalties, on the pitch the match rules of WORLD FINALS (`knockout`).
- A tie is the user's next fixture when it is due (`nextUserFixture`, field `cup`) and is not a matchday: `c.md`, the market and the works stand still. Fatigue, injuries and form do count.
- Money: half the gate (more in later rounds) and a prize per round won. Board: +1.5 / +2 a round, +8 the cup, −4 out against a lower division. Reputation: +0.1 / +0.2 / +0.4.
- Honours (`c.cups.honours`): cups and league titles, kept for the whole career.

**Jobs** (`c.mgr.rep`, 1–10): starts at the club's reputation; goal met +0.4, missed −0.5, title or promotion +0.8, cup +0.4,
relegation −0.8, sacked −1. At the season end up to three clubs up to 0.8 above his name may call; sacked, two or three up to
0.5 below it, so the career goes on. `advanceSeason(c, w, data, { job })` opens the new club with its own money, board, contracts, staff and
cups; the scouts and the honours go with the manager.

**Press** (`c.press`): one question after three wins or defeats in a row, a heavy defeat or going out of a cup, at most one
every five matchdays. Two answers trade the squad's mood against the board's confidence; no answer = NO COMMENT.

Checks: `tools/qa/u64-cups.mjs` (seasons), `tools/qa/u64-match.mjs` (a tie played on the pitch to penalties), `tools/qa/u62-shots.mjs`.

**Leftovers**: contract demand × (1 + 0.15 at mood 0 … 0.94 at mood 100), neutral at 60; crowd: ±0.1 of level at most for the user's simulated home league matches, by how full the ground is.

Boards and the European partner: `PITCH-BOARDS.md` (U67). The tactic in simulated matches: `tactics-zones.md` §7.
