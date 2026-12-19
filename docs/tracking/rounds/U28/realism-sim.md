# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U28` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.222 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.607 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.693 | 0.65–0.75 | yes |
| passCompletion | 0.76 | 0.78–0.86 | **no** |
| longBallShare | 0.063 | 0.08–0.16 | **no** |
| foulsPerYellow | 11.659 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.445 | 0.15–0.3 | **no** |
| lateGoals | 142 in 60-90' vs 155 in 0-30' | more in the last third | **no** |

Gate: 1/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 11.675 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 51.075 | 25-30 (shots of every kind) |
| attemptsInBox | 32.2 |  |
| attemptsOnTarget | 31 |  |
| shots | 76.25 | sim count: within 2 m of the mouth |
| onTarget | 36.7 | 8-10 |
| saves | 25.45 |  |
| passes | 1266.25 | 850-945 |
| fouls | 52.175 | 21-30 |
| yellows | 4.475 | 3-5 |
| reds | 1.45 |  |
| offsides | 10.3 | 3-4 |
| throwIns | 58.7 | 35-45 |
| corners | 15.225 | 9.5-10.6 |
| goalKicks | 25.125 |  |
| freeKicks | 59.525 |  |
| penalties | 2.95 |  |
| ballInPlay_min | 61.698 | 55-59 |

## Per real minute

```
{"shots":0.567,"simShots":0.847,"passes":14.061,"throwIns":0.652,"fouls":0.579,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.4 | 0.8 | 0.571 | 0.018 |
| box | 30.4 | 7.525 | 0.248 | 0.399 |
| out | 44.45 | 2.75 | 0.062 | 0.583 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 16906,
   "comp": 0.742
  },
  "10-20": {
   "n": 17956,
   "comp": 0.837
  },
  "20-32": {
   "n": 12592,
   "comp": 0.718
  },
  ">=32": {
   "n": 3196,
   "comp": 0.586
  }
 },
 "pressed": {
  "n": 26646,
  "comp": 0.668
 },
 "free": {
  "n": 24004,
  "comp": 0.861
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 85 / 70 / 80 / 90 / 72 / 70

## Results

```
{"draws":0.175,"nilNil":0,"homeWins":0.375,"awayWins":0.45,"homeGoals":5.775,"awayGoals":5.9}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":183.366,"sprintsPerRealMin":8.957,"walkShare":0.248,"over25kmhShare":0.129,"topKmhMean":34.351,"topKmhMax":41.459}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
