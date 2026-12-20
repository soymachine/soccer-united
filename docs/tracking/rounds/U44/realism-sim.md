# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 80 --half 2700 --jobs 4 --round U44 --out docs/tracking/rounds/U44/realism-sim.md --quiet` — 80 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.081 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.398 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.813 | 0.65–0.75 | **no** |
| passCompletion | 0.785 | 0.78–0.86 | yes |
| longBallShare | 0.085 | 0.08–0.16 | yes |
| foulsPerYellow | 8.45 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.345 | 0.15–0.3 | **no** |
| lateGoals | 75 in 60-90' vs 71 in 0-30' | more in the last third | yes |

Gate: 4/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.825 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 32.263 | 25-30 (shots of every kind) |
| attemptsInBox | 27.7 |  |
| attemptsOnTarget | 12.838 |  |
| shots | 44.625 | sim count: within 2 m of the mouth |
| onTarget | 14.35 | 8-10 |
| saves | 11.663 |  |
| passes | 885.763 | 850-945 |
| fouls | 23.238 | 21-30 |
| yellows | 2.75 | 3-5 |
| reds | 0.038 |  |
| offsides | 9.65 | 3-4 |
| throwIns | 37.725 | 35-45 |
| corners | 10.725 | 9.5-10.6 |
| goalKicks | 18.938 |  |
| freeKicks | 32.375 |  |
| penalties | 0.513 |  |
| ballInPlay_min | 63.444 | 55-59 |

## Per real minute

```
{"shots":0.358,"simShots":0.495,"passes":9.833,"throwIns":0.419,"fouls":0.258,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.05 | 0.488 | 0.464 | 0.024 |
| box | 20.088 | 1.938 | 0.096 | 0.45 |
| out | 23.488 | 0.125 | 0.005 | 0.526 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 23434,
   "comp": 0.786
  },
  "10-20": {
   "n": 24220,
   "comp": 0.891
  },
  "20-32": {
   "n": 17214,
   "comp": 0.724
  },
  ">=32": {
   "n": 5993,
   "comp": 0.529
  }
 },
 "pressed": {
  "n": 56542,
  "comp": 0.771
 },
 "free": {
  "n": 14319,
  "comp": 0.842
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 41 / 30 / 34 / 46 / 41 / 34

## Results

```
{"draws":0.225,"nilNil":0.063,"homeWins":0.413,"awayWins":0.363,"homeGoals":1.475,"awayGoals":1.35}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":195.667,"sprintsPerRealMin":9.87,"walkShare":0.233,"over25kmhShare":0.157,"topKmhMean":35.043,"topKmhMax":42.724}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
