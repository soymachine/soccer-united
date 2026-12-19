# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U29 --out docs/tracking/rounds/U29/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.148 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.532 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.75 | 0.65–0.75 | yes |
| passCompletion | 0.751 | 0.78–0.86 | **no** |
| longBallShare | 0.064 | 0.08–0.16 | **no** |
| foulsPerYellow | 5.451 | 4.5–7.5 | yes |
| setPieceGoalShare | 0.415 | 0.15–0.3 | **no** |
| lateGoals | 135 in 60-90' vs 121 in 0-30' | more in the last third | yes |

Gate: 3/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 8.975 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 57.75 | 25-30 (shots of every kind) |
| attemptsInBox | 38.875 |  |
| attemptsOnTarget | 30.725 |  |
| shots | 80.1 | sim count: within 2 m of the mouth |
| onTarget | 33.75 | 8-10 |
| saves | 25.3 |  |
| passes | 1396.85 | 850-945 |
| fouls | 28.075 | 21-30 |
| yellows | 5.15 | 3-5 |
| reds | 0.575 |  |
| offsides | 12.35 | 3-4 |
| throwIns | 63.075 | 35-45 |
| corners | 17.525 | 9.5-10.6 |
| goalKicks | 31 |  |
| freeKicks | 38.4 |  |
| penalties | 2.025 |  |
| ballInPlay_min | 67.631 | 55-59 |

## Per real minute

```
{"shots":0.641,"simShots":0.889,"passes":15.509,"throwIns":0.7,"fouls":0.312,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.325 | 0.675 | 0.509 | 0.017 |
| box | 33 | 6.15 | 0.186 | 0.412 |
| out | 45.775 | 1.4 | 0.031 | 0.571 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 18740,
   "comp": 0.746
  },
  "10-20": {
   "n": 19957,
   "comp": 0.835
  },
  "20-32": {
   "n": 13612,
   "comp": 0.689
  },
  ">=32": {
   "n": 3565,
   "comp": 0.542
  }
 },
 "pressed": {
  "n": 30322,
  "comp": 0.668
 },
 "free": {
  "n": 25552,
  "comp": 0.849
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 65 / 56 / 51 / 52 / 58 / 77

## Results

```
{"draws":0.25,"nilNil":0.025,"homeWins":0.4,"awayWins":0.35,"homeGoals":4.575,"awayGoals":4.4}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":184.829,"sprintsPerRealMin":9.102,"walkShare":0.246,"over25kmhShare":0.132,"topKmhMean":34.572,"topKmhMax":41.56}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
