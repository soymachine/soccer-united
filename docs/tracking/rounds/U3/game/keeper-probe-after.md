# Keeper probe (U3-game, owner item 7)

`node tools/qa/u3-keeper-probe.mjs --out docs/tracking/rounds/U3/game/keeper-probe-after --quiet` — 244 cases, 40 with a dive, **0 weird**. On-target save rate (shots + rollers) 0.799.

| group | cases | on target | dived | goals | weird |
|---|---|---|---|---|---|
| shot | 120 | 120 | 37 | 22 | 0 |
| wide | 54 | 0 | 0 | 0 | 0 |
| over | 4 | 0 | 0 | 0 | 0 |
| roller | 27 | 24 | 3 | 8 | 0 |
| backpass | 27 | 7 | 0 | 0 | 0 |
| cross | 6 | 0 | 0 | 0 | 0 |
| square | 6 | 0 | 0 | 0 | 0 |

| flag | cases |
|---|---|
| wide | 0 |
| slow | 0 |
| reachable | 0 |
| wrongdir | 0 |
| passed | 0 |
| early | 0 |
| repeat | 0 |
| own | 0 |

## Weird cases

| id | from | to | v | on target | dive (ballV, ballD, off, tArr, dirErr) | outcome | flags |
|---|---|---|---|---|---|---|---|
