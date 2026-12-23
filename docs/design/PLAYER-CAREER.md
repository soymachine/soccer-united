# Player career (U81)

PLAY → PLAYER CAREER. You are one footballer, from 17 to the last day (retire from 32, at 40 you must).

## The week
1. **Selection.** Rank in his position = level + the coach's trust (up to ±1.1 levels) − tired legs. The first
   `PRO.spots` start, the next `PRO.bench` sit on the bench (he comes on in the second half with the score as it is), the rest watch.
2. **Match.** PLAY (PLAYER MODE with this man), SIMULATE, or NEXT 4 (stops when something has to be decided or he is hurt).
3. **Report.** Rating (`ratings.js`, the same as every match), goals, assists; the coach's trust, the fans, tiredness, money.
4. **Training.** One of six plans a week; it raises its attributes towards his potential. Playing also raises him.
   Personal trainer, physiotherapist and agent can be paid for a season.
5. **Off the pitch.** Now and then a question with two or three answers (newspaper, sponsor, night out, …).

The coach also sets a target for every five matches (average, goals, assists, minutes); it moves his trust.

## The season
- Winter window: transfer or loan offers. Summer: stay, renew, move or go on loan; each offer says the role, the years and the wage.
- His country calls him when he is among its best; international weeks and summer tournaments give caps and medals.
- Honours: cups, leagues, golden boot, best player, best young player, team of the season.
- The club is run by the computer: market, contracts, finances and the board are not his business (`c.pro` in `season.js`).

## Files
- `src/game/manager/pro.js` — the rules (pure, seeded); numbers in `PRO`, `KEYS`, `TRAIN`, `HELP`, `EVENTS`.
- `src/game/view/pro-ui.js` — the screens (v2 UI only) and the match launch / result.
- `src/game/manager/store.js` — `createStore(backend, 'pro')`: a drawer of its own, next to the manager's career.
- `src/game/feats.js` `proFeats` — eight achievements.
- `tests/u81.test.mjs`.

## Measured (whole careers simulated, one per position)
Level at 17 → 25: goalkeeper 66 at 17-18 → 93 at his best, defender 57 → 88, midfielder 57 → 88, forward 59 → 85.
Season average of the ratings about 6.4-7.4. Save 230-514 KB after up to 24 seasons.
