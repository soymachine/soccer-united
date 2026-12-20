# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 80 --half 2700 --jobs 4 --round U46 --out docs/tracking/rounds/U46/realism-sim.md --quiet` — 80 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.099 | 0.09–0.13 | yes |
| onTargetPerShot | 0.453 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.801 | 0.65–0.75 | **no** |
| passCompletion | 0.785 | 0.78–0.86 | yes |
| longBallShare | 0.085 | 0.08–0.16 | yes |
| foulsPerYellow | 8.79 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.31 | 0.15–0.3 | **no** |
| lateGoals | 84 in 60-90' vs 79 in 0-30' | more in the last third | yes |

Gate: 4/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.025 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 29.088 | 25-30 (shots of every kind) |
| attemptsInBox | 24.3 |  |
| attemptsOnTarget | 13.175 |  |
| shots | 43.438 | sim count: within 2 m of the mouth |
| onTarget | 14.6 | 8-10 |
| saves | 11.7 |  |
| passes | 878.963 | 850-945 |
| fouls | 23.075 | 21-30 |
| yellows | 2.625 | 3-5 |
| reds | 0.05 |  |
| offsides | 9.075 | 3-4 |
| throwIns | 38.275 | 35-45 |
| corners | 10.813 | 9.5-10.6 |
| goalKicks | 19.875 |  |
| freeKicks | 31.588 |  |
| penalties | 0.563 |  |
| ballInPlay_min | 63.3 | 55-59 |

## Per real minute

```
{"shots":0.323,"simShots":0.482,"passes":9.755,"throwIns":0.425,"fouls":0.256,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.088 | 0.388 | 0.356 | 0.025 |
| box | 18.463 | 2.313 | 0.125 | 0.425 |
| out | 23.888 | 0.1 | 0.004 | 0.55 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 23712,
   "comp": 0.791
  },
  "10-20": {
   "n": 23535,
   "comp": 0.888
  },
  "20-32": {
   "n": 17059,
   "comp": 0.723
  },
  ">=32": {
   "n": 6011,
   "comp": 0.527
  }
 },
 "pressed": {
  "n": 56158,
  "comp": 0.771
 },
 "free": {
  "n": 14159,
  "comp": 0.839
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 39 / 40 / 43 / 36 / 44 / 40

## Results

```
{"draws":0.25,"nilNil":0.063,"homeWins":0.4,"awayWins":0.35,"homeGoals":1.513,"awayGoals":1.513}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":194.12,"sprintsPerRealMin":9.779,"walkShare":0.238,"over25kmhShare":0.155,"topKmhMean":35.039,"topKmhMax":42.375}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
