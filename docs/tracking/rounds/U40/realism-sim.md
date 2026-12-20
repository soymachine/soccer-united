# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U40 --out docs/tracking/rounds/U40/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.09 | 0.09–0.13 | yes |
| onTargetPerShot | 0.364 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.776 | 0.65–0.75 | **no** |
| passCompletion | 0.76 | 0.78–0.86 | **no** |
| longBallShare | 0.061 | 0.08–0.16 | **no** |
| foulsPerYellow | 9.485 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.339 | 0.15–0.3 | **no** |
| lateGoals | 43 in 60-90' vs 34 in 0-30' | more in the last third | yes |

Gate: 3/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.8 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 29.425 | 25-30 (shots of every kind) |
| attemptsInBox | 24.4 |  |
| attemptsOnTarget | 10.725 |  |
| shots | 43.75 | sim count: within 2 m of the mouth |
| onTarget | 12.275 | 8-10 |
| saves | 9.525 |  |
| passes | 889.325 | 850-945 |
| fouls | 23 | 21-30 |
| yellows | 2.425 | 3-5 |
| reds | 0.025 |  |
| offsides | 10.1 | 3-4 |
| throwIns | 45.775 | 35-45 |
| corners | 5.825 | 9.5-10.6 |
| goalKicks | 21.45 |  |
| freeKicks | 32.575 |  |
| penalties | 0.525 |  |
| ballInPlay_min | 63.226 | 55-59 |

## Per real minute

```
{"shots":0.327,"simShots":0.486,"passes":9.87,"throwIns":0.508,"fouls":0.255,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.775 | 0.375 | 0.484 | 0.018 |
| box | 17.05 | 2.225 | 0.13 | 0.39 |
| out | 25.925 | 0.05 | 0.002 | 0.593 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 12251,
   "comp": 0.774
  },
  "10-20": {
   "n": 12163,
   "comp": 0.872
  },
  "20-32": {
   "n": 9004,
   "comp": 0.69
  },
  ">=32": {
   "n": 2155,
   "comp": 0.332
  }
 },
 "pressed": {
  "n": 29261,
  "comp": 0.731
 },
 "free": {
  "n": 6312,
  "comp": 0.892
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 13 / 21 / 17 / 18 / 19 / 24

## Results

```
{"draws":0.15,"nilNil":0.025,"homeWins":0.425,"awayWins":0.425,"homeGoals":1.45,"awayGoals":1.35}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":197.384,"sprintsPerRealMin":10.116,"walkShare":0.234,"over25kmhShare":0.161,"topKmhMean":35.06,"topKmhMax":41.652}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
