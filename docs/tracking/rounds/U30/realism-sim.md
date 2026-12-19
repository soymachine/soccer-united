# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U30 --out docs/tracking/rounds/U30/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.108 | 0.09–0.13 | yes |
| onTargetPerShot | 0.518 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.812 | 0.65–0.75 | **no** |
| passCompletion | 0.746 | 0.78–0.86 | **no** |
| longBallShare | 0.064 | 0.08–0.16 | **no** |
| foulsPerYellow | 6.744 | 4.5–7.5 | yes |
| setPieceGoalShare | 0.391 | 0.15–0.3 | **no** |
| lateGoals | 101 in 60-90' vs 70 in 0-30' | more in the last third | yes |

Gate: 3/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 6.525 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 57.5 | 25-30 (shots of every kind) |
| attemptsInBox | 37.775 |  |
| attemptsOnTarget | 29.775 |  |
| shots | 77.1 | sim count: within 2 m of the mouth |
| onTarget | 32.175 | 8-10 |
| saves | 26.125 |  |
| passes | 1406.85 | 850-945 |
| fouls | 30.35 | 21-30 |
| yellows | 4.5 | 3-5 |
| reds | 0.075 |  |
| offsides | 10.875 | 3-4 |
| throwIns | 62.8 | 35-45 |
| corners | 19.85 | 9.5-10.6 |
| goalKicks | 33.025 |  |
| freeKicks | 39.725 |  |
| penalties | 1.5 |  |
| ballInPlay_min | 67.558 | 55-59 |

## Per real minute

```
{"shots":0.638,"simShots":0.856,"passes":15.621,"throwIns":0.697,"fouls":0.337,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.025 | 0.425 | 0.415 | 0.013 |
| box | 32.825 | 4.625 | 0.141 | 0.426 |
| out | 43.25 | 0.95 | 0.022 | 0.561 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 19614,
   "comp": 0.751
  },
  "10-20": {
   "n": 19488,
   "comp": 0.825
  },
  "20-32": {
   "n": 13555,
   "comp": 0.689
  },
  ">=32": {
   "n": 3617,
   "comp": 0.508
  }
 },
 "pressed": {
  "n": 30198,
  "comp": 0.662
 },
 "free": {
  "n": 26076,
  "comp": 0.843
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 34 / 36 / 46 / 44 / 52 / 49

## Results

```
{"draws":0.2,"nilNil":0,"homeWins":0.375,"awayWins":0.425,"homeGoals":3.225,"awayGoals":3.3}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":199.055,"sprintsPerRealMin":10.527,"walkShare":0.242,"over25kmhShare":0.169,"topKmhMean":34.746,"topKmhMax":44.418}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
