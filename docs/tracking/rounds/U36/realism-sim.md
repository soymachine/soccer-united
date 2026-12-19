# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U36 --out docs/tracking/rounds/U36/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.111 | 0.09–0.13 | yes |
| onTargetPerShot | 0.443 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.79 | 0.65–0.75 | **no** |
| passCompletion | 0.758 | 0.78–0.86 | **no** |
| longBallShare | 0.055 | 0.08–0.16 | **no** |
| foulsPerYellow | 7.975 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.398 | 0.15–0.3 | **no** |
| lateGoals | 49 in 60-90' vs 46 in 0-30' | more in the last third | yes |

Gate: 2/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.325 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 28.925 | 25-30 (shots of every kind) |
| attemptsInBox | 23.35 |  |
| attemptsOnTarget | 12.825 |  |
| shots | 45.45 | sim count: within 2 m of the mouth |
| onTarget | 15 | 8-10 |
| saves | 11.85 |  |
| passes | 1126.75 | 850-945 |
| fouls | 24.325 | 21-30 |
| yellows | 3.05 | 3-5 |
| reds | 0.075 |  |
| offsides | 14.675 | 3-4 |
| throwIns | 55.125 | 35-45 |
| corners | 6.55 | 9.5-10.6 |
| goalKicks | 27.825 |  |
| freeKicks | 38.25 |  |
| penalties | 0.75 |  |
| ballInPlay_min | 73.112 | 55-59 |

## Per real minute

```
{"shots":0.321,"simShots":0.505,"passes":12.515,"throwIns":0.612,"fouls":0.27,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.9 | 0.35 | 0.389 | 0.02 |
| box | 15.9 | 2.3 | 0.145 | 0.35 |
| out | 28.65 | 0.425 | 0.015 | 0.63 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 15698,
   "comp": 0.764
  },
  "10-20": {
   "n": 16093,
   "comp": 0.851
  },
  "20-32": {
   "n": 10798,
   "comp": 0.706
  },
  ">=32": {
   "n": 2481,
   "comp": 0.348
  }
 },
 "pressed": {
  "n": 37332,
  "comp": 0.733
 },
 "free": {
  "n": 7738,
  "comp": 0.88
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 19 / 27 / 23 / 15 / 30 / 19

## Results

```
{"draws":0.325,"nilNil":0.075,"homeWins":0.35,"awayWins":0.325,"homeGoals":1.725,"awayGoals":1.6}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":196.285,"sprintsPerRealMin":10.029,"walkShare":0.243,"over25kmhShare":0.163,"topKmhMean":35.262,"topKmhMax":42.465}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
