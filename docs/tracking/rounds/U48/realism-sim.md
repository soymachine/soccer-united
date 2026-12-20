# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 80 --half 2700 --jobs 4 --round U48 --out docs/tracking/rounds/U48/realism-sim.md --quiet` — 80 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.111 | 0.09–0.13 | yes |
| onTargetPerShot | 0.407 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.771 | 0.65–0.75 | **no** |
| passCompletion | 0.784 | 0.78–0.86 | yes |
| longBallShare | 0.086 | 0.08–0.16 | yes |
| foulsPerYellow | 8.773 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.305 | 0.15–0.3 | **no** |
| lateGoals | 79 in 60-90' vs 80 in 0-30' | more in the last third | **no** |

Gate: 3/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.95 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 25.675 | 25-30 (shots of every kind) |
| attemptsInBox | 21.113 |  |
| attemptsOnTarget | 10.438 |  |
| shots | 38.375 | sim count: within 2 m of the mouth |
| onTarget | 12.013 | 8-10 |
| saves | 9.263 |  |
| passes | 878.338 | 850-945 |
| fouls | 23.688 | 21-30 |
| yellows | 2.7 | 3-5 |
| reds | 0.038 |  |
| offsides | 9.288 | 3-4 |
| throwIns | 38.363 | 35-45 |
| corners | 9.463 | 9.5-10.6 |
| goalKicks | 20.613 |  |
| freeKicks | 32.35 |  |
| penalties | 0.625 |  |
| ballInPlay_min | 63.193 | 55-59 |

## Per real minute

```
{"shots":0.285,"simShots":0.426,"passes":9.748,"throwIns":0.426,"fouls":0.263,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.775 | 0.4 | 0.516 | 0.02 |
| box | 15.325 | 2.163 | 0.141 | 0.399 |
| out | 22.275 | 0.15 | 0.007 | 0.58 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 23307,
   "comp": 0.789
  },
  "10-20": {
   "n": 23915,
   "comp": 0.888
  },
  "20-32": {
   "n": 17035,
   "comp": 0.722
  },
  ">=32": {
   "n": 6010,
   "comp": 0.525
  }
 },
 "pressed": {
  "n": 55984,
  "comp": 0.769
 },
 "free": {
  "n": 14283,
  "comp": 0.841
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 37 / 43 / 39 / 38 / 43 / 36

## Results

```
{"draws":0.175,"nilNil":0.063,"homeWins":0.4,"awayWins":0.425,"homeGoals":1.438,"awayGoals":1.513}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":195.506,"sprintsPerRealMin":9.838,"walkShare":0.233,"over25kmhShare":0.157,"topKmhMean":35.022,"topKmhMax":41.991}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
