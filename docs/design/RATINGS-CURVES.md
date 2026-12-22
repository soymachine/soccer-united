# Match ratings and career curves (U65)

Pure modules, seeded, no DOM. Data, engine and saves keep attributes 1..10 with one decimal; every screen shows them × 10 (`src/game/r100.js`).

## 1. Match ratings (`src/game/ratings.js`)
Everybody starts at 6.0; the result is 1.0–10.0. Weights in `RATE`.

| Up | Down |
|---|---|
| goal (FW 1.0, MF 1.15, DF 1.3, GK 1.6), penalty 0.6 | own goal −1.1, penalty missed −0.8 |
| assist 0.7, pass before a shot 0.12 (≤ 0.5) | shot off target −0.07 |
| shot on target 0.12 | pass given away −0.03, ball lost −0.06 |
| completed pass 0.018 (≤ 0.5) | foul −0.08, penalty given away −0.7 |
| tackle won 0.13, pass cut out 0.075 (≤ 1.2) | yellow −0.35, red −1.6 |
| save 0.26 (≤ 2.2), penalty saved 0.9 | goal conceded GK −0.4, DF −0.2, MF −0.07 |
| clean sheet GK 0.6, DF 0.4, MF 0.1; win 0.3 + 0.08 a goal | defeat, the same the other way |

- The team part counts in full from 60 minutes; a late substitute gets a share.
- Played match: a tracker fed by the match events in `hud.js`; it reads the state and never writes it (no effect on the simulation or the netcode). Page RATINGS at full time, in every mode.
- Simulated match: `simRatings` gives the same scale from the score, scorers, level and seed.
- Manager: `c.last` (the user's last match, 22 rows, man of the match), `c.rat[id]` = [games, sum in tenths, goals, assists, man of the match]. ≥ 8 lifts his morale 1.5, < 5 costs 1.5. Colours: ≥ 8 yellow, ≥ 7 green, ≥ 5.5 white, below red.

## 2. Career curve (`src/game/manager/curve.js`)
- One per player, from the career's first seed: early (25 %, peak 24), normal (55 %, 27) or late developer (20 %, 30); keepers + 2 years.
- It goes through the level he had when the career began, climbs to his potential at the peak, holds, and falls as the real yearly decline does (per position, measured).
- **It never changes.** The real level is developed season by season (`people.js developSeason`): what is left to climb this year × minutes × luck × staff × (1 + 0.6 × season).
- How the season went (`perfOf`, −1..1): 0.55 a point of average rating over 6.5, titles 0.25 each, morale, injuries −0.05 a match missed. The average and the titles need 5 games.
- A good season adds level **and** potential (over the curve); growth missed takes 45 % of itself off the potential for good (under it). In the decline a good season slows the fall up to 40 %.
- CPU players: the season is drawn from the seed.

**What the user sees** (screen CAREER, from squad, reserves, contracts and the market card): own players and reported ones, the exact curve; watched ones, a band; others, nothing and SEND A SCOUT. White = the real points, kept in `c.log[id]` every season.

## 3. Checks
`tests/manager-u65-curves.test.mjs`; `tools/qa/u65-shots.mjs`. Ten seasons, 4400 players: mean 5.49 → 5.67, top 20 9.3–9.6, best XI 8.7–9.1.
