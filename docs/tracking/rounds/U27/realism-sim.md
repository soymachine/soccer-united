# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U27 --out docs/tracking/rounds/U27/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.172 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.419 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.589 | 0.65–0.75 | **no** |
| passCompletion | 0.751 | 0.78–0.86 | **no** |
| longBallShare | 0.064 | 0.08–0.16 | **no** |
| foulsPerYellow | 12.006 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.432 | 0.15–0.3 | **no** |
| lateGoals | 221 in 60-90' vs 236 in 0-30' | more in the last third | **no** |

Gate: 0/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 17.55 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| shots | 97.9 | 25-30 |
| onTarget | 41.05 | 8-10 |
| saves | 24.175 |  |
| passes | 1253.575 | 850-945 |
| fouls | 48.325 | 21-30 |
| yellows | 4.025 | 3-5 |
| reds | 1.275 |  |
| offsides | 11.35 | 3-4 |
| throwIns | 54.775 | 35-45 |
| corners | 14 | 9.5-10.6 |
| goalKicks | 19.075 |  |
| freeKicks | 56.775 |  |
| penalties | 2.9 |  |
| ballInPlay_min | 61.764 | 55-59 |

## Per real minute

```
{"shots":1.087,"passes":13.918,"throwIns":0.608,"fouls":0.537,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.2 | 0.7 | 0.583 | 0.012 |
| box | 36.15 | 10.9 | 0.302 | 0.369 |
| out | 60.55 | 4.95 | 0.082 | 0.618 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 16461,
   "comp": 0.737
  },
  "10-20": {
   "n": 17526,
   "comp": 0.837
  },
  "20-32": {
   "n": 12941,
   "comp": 0.695
  },
  ">=32": {
   "n": 3215,
   "comp": 0.574
  }
 },
 "pressed": {
  "n": 26523,
  "comp": 0.656
 },
 "free": {
  "n": 23620,
  "comp": 0.856
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 123 / 113 / 138 / 107 / 113 / 108

## Results

```
{"draws":0.125,"nilNil":0,"homeWins":0.4,"awayWins":0.475,"homeGoals":8.4,"awayGoals":9.15}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":181.215,"sprintsPerRealMin":8.816,"walkShare":0.254,"over25kmhShare":0.127,"topKmhMean":34.224,"topKmhMax":44.532}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
