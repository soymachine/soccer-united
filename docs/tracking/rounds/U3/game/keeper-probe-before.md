# Keeper probe (U3-game, owner item 7)

`node tools/qa/u3-keeper-probe.mjs --out docs/tracking/rounds/U3/game/keeper-probe-before --set ai.keeper.wideMargin_m=1.5 --set ai.keeper.overMargin_m=9 --set ai.keeper.standReachMul=0 --set ai.keeper.stepFrac=0 --set ai.keeper.oneDivePerKick=false --set gameplay.keeper.edgeMiss=0.45 --set gameplay.keeper.diveErrMul=0.5 --quiet` — 244 cases, 73 with a dive, **23 weird**. On-target save rate (shots + rollers) 0.806.

| group | cases | on target | dived | goals | weird |
|---|---|---|---|---|---|
| shot | 120 | 120 | 58 | 22 | 13 |
| wide | 54 | 0 | 10 | 0 | 10 |
| over | 4 | 0 | 0 | 0 | 0 |
| roller | 27 | 24 | 5 | 7 | 0 |
| backpass | 27 | 7 | 0 | 0 | 0 |
| cross | 6 | 0 | 0 | 0 | 0 |
| square | 6 | 0 | 0 | 0 | 0 |

| flag | cases |
|---|---|
| wide | 10 |
| slow | 0 |
| reachable | 13 |
| wrongdir | 0 |
| passed | 0 |
| early | 0 |
| repeat | 0 |
| own | 0 |

## Weird cases

| id | from | to | v | on target | dive (ballV, ballD, off, tArr, dirErr) | outcome | flags |
|---|---|---|---|---|---|---|---|
| shot-3 | 45.3,9 | 43.8,0,0.2 | 19 | true | 18.6, 3.8, 0.83, 0.2, 0 | goal | reachable |
| shot-4 | 45.3,9 | 43.8,0,1 | 26 | true | 25.2, 3.1, 0.83, 0.12, 0 | parry | reachable |
| shot-5 | 45.3,9 | 43.8,0,1.9 | 31 | true | 29.9, 2.5, 0.83, 0.08, 0 | parry | reachable |
| shot-18 | 31.3,14 | 45.9,0,0.2 | 19 | true | 37, 5.1, 0.93, 0.14, 0 | corner | reachable |
| shot-28 | 45.3,14 | 43.8,0,1 | 26 | true | 25.2, 6.3, 0.83, 0.25, 0 | catch | reachable |
| shot-29 | 45.3,14 | 43.8,0,1.9 | 31 | true | 29.9, 5.7, 0.83, 0.19, 0 | loose | reachable |
| shot-40 | 57.3,14 | 43.8,0,1 | 26 | true | 24.7, 7, 0.79, 0.28, 0 | out | reachable |
| shot-65 | 45.3,20 | 43.8,0,1.9 | 31 | true | 29.3, 8.1, 0.79, 0.27, 0 | corner | reachable |
| shot-83 | 57.3,20 | 49.9,0,1.9 | 31 | true | 28.1, 8, 0.72, 0.28, 0 | goal | reachable |
| shot-95 | 31.3,27 | 49.9,0,1.9 | 31 | true | 25.5, 7.3, 0.77, 0.28, 0 | goal | reachable |
| shot-98 | 45.3,27 | 40.7,0,1.9 | 31 | true | 26.7, 7.7, 0.79, 0.29, 0 | corner | reachable |
| shot-107 | 45.3,27 | 49.9,0,1.9 | 31 | true | 26.7, 7.7, 0.79, 0.29, 0 | goal | reachable |
| shot-110 | 57.3,27 | 40.7,0,1.9 | 31 | true | 25.7, 7.3, 0.86, 0.28, 0 | catch | reachable |
| wide-120 | 35.3,12 | 39.5,0,0.6 | 24 | false | 23.3, 6.9, 2.45, 0.28, 0 | loose | wide |
| wide-121 | 35.3,12 | 51.1,0,0.6 | 24 | false | 23.3, 7.2, 2.76, 0.28, 0 | out | wide |
| wide-126 | 45.3,12 | 39.5,0,0.6 | 24 | false | 23.3, 5.5, 3.26, 0.19, 0 | out | wide |
| wide-127 | 45.3,12 | 51.1,0,0.6 | 24 | false | 23.3, 5.5, 3.26, 0.19, 0 | out | wide |
| wide-132 | 55.3,12 | 39.5,0,0.6 | 24 | false | 23.3, 7.2, 2.76, 0.28, 0 | loose | wide |
| wide-133 | 55.3,12 | 51.1,0,0.6 | 24 | false | 23.3, 6.9, 2.45, 0.28, 0 | out | wide |
| wide-139 | 35.3,20 | 51.1,0,0.6 | 24 | false | 21.6, 6.4, 1.97, 0.28, 0 | out | wide |
| wide-144 | 45.3,20 | 39.5,0,0.6 | 24 | false | 22.3, 6.7, 2.54, 0.28, 0 | loose | wide |
| wide-145 | 45.3,20 | 51.1,0,0.6 | 24 | false | 22.3, 6.7, 2.54, 0.28, 0 | out | wide |
| wide-150 | 55.3,20 | 39.5,0,0.6 | 24 | false | 21.6, 6.4, 1.97, 0.28, 0 | loose | wide |
