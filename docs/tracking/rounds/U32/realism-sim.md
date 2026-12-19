# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U32 --out docs/tracking/rounds/U32/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.134 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.464 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.759 | 0.65–0.75 | **no** |
| passCompletion | 0.698 | 0.78–0.86 | **no** |
| longBallShare | 0.08 | 0.08–0.16 | yes |
| foulsPerYellow | 8.823 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.671 | 0.15–0.3 | **no** |
| lateGoals | 61 in 60-90' vs 55 in 0-30' | more in the last third | yes |

Gate: 2/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.95 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 27.4 | 25-30 (shots of every kind) |
| attemptsInBox | 19.625 |  |
| attemptsOnTarget | 12.7 |  |
| shots | 54.65 | sim count: within 2 m of the mouth |
| onTarget | 15.475 | 8-10 |
| saves | 11.75 |  |
| passes | 1392.575 | 850-945 |
| fouls | 31.1 | 21-30 |
| yellows | 3.525 | 3-5 |
| reds | 0.325 |  |
| offsides | 15.075 | 3-4 |
| throwIns | 85.075 | 35-45 |
| corners | 9.5 | 9.5-10.6 |
| goalKicks | 28.25 |  |
| freeKicks | 44.15 |  |
| penalties | 2.025 |  |
| ballInPlay_min | 68.07 | 55-59 |

## Per real minute

```
{"shots":0.304,"simShots":0.607,"passes":15.466,"throwIns":0.945,"fouls":0.345,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.85 | 0.45 | 0.529 | 0.016 |
| box | 14.85 | 2.575 | 0.173 | 0.272 |
| out | 38.95 | 0.575 | 0.015 | 0.713 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 19039,
   "comp": 0.68
  },
  "10-20": {
   "n": 17939,
   "comp": 0.792
  },
  "20-32": {
   "n": 14261,
   "comp": 0.648
  },
  ">=32": {
   "n": 4464,
   "comp": 0.554
  }
 },
 "pressed": {
  "n": 45469,
  "comp": 0.66
 },
 "free": {
  "n": 10234,
  "comp": 0.864
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 31 / 24 / 27 / 15 / 31 / 30

## Results

```
{"draws":0.25,"nilNil":0.025,"homeWins":0.375,"awayWins":0.375,"homeGoals":2.075,"awayGoals":1.875}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":204.088,"sprintsPerRealMin":10.668,"walkShare":0.222,"over25kmhShare":0.178,"topKmhMean":34.118,"topKmhMax":41.575}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
