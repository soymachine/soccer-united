# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U39 --out docs/tracking/rounds/U39/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.102 | 0.09–0.13 | yes |
| onTargetPerShot | 0.41 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.782 | 0.65–0.75 | **no** |
| passCompletion | 0.758 | 0.78–0.86 | **no** |
| longBallShare | 0.058 | 0.08–0.16 | **no** |
| foulsPerYellow | 7.157 | 4.5–7.5 | yes |
| setPieceGoalShare | 0.331 | 0.15–0.3 | **no** |
| lateGoals | 43 in 60-90' vs 44 in 0-30' | more in the last third | **no** |

Gate: 2/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.1 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 30.025 | 25-30 (shots of every kind) |
| attemptsInBox | 24.9 |  |
| attemptsOnTarget | 12.3 |  |
| shots | 45.325 | sim count: within 2 m of the mouth |
| onTarget | 14.225 | 8-10 |
| saves | 11.125 |  |
| passes | 981.7 | 850-945 |
| fouls | 20.575 | 21-30 |
| yellows | 2.875 | 3-5 |
| reds | 0 |  |
| offsides | 12.125 | 3-4 |
| throwIns | 45.95 | 35-45 |
| corners | 6.8 | 9.5-10.6 |
| goalKicks | 20.925 |  |
| freeKicks | 32.15 |  |
| penalties | 0.55 |  |
| ballInPlay_min | 63.58 | 55-59 |

## Per real minute

```
{"shots":0.333,"simShots":0.503,"passes":10.892,"throwIns":0.51,"fouls":0.228,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.975 | 0.425 | 0.436 | 0.022 |
| box | 18.325 | 2.45 | 0.134 | 0.404 |
| out | 26.025 | 0.2 | 0.008 | 0.574 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 13895,
   "comp": 0.777
  },
  "10-20": {
   "n": 13708,
   "comp": 0.852
  },
  "20-32": {
   "n": 9374,
   "comp": 0.694
  },
  ">=32": {
   "n": 2291,
   "comp": 0.337
  }
 },
 "pressed": {
  "n": 32412,
  "comp": 0.73
 },
 "free": {
  "n": 6856,
  "comp": 0.887
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 21 / 23 / 17 / 20 / 17 / 26

## Results

```
{"draws":0.275,"nilNil":0.1,"homeWins":0.325,"awayWins":0.4,"homeGoals":1.475,"awayGoals":1.625}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":195.003,"sprintsPerRealMin":9.915,"walkShare":0.248,"over25kmhShare":0.161,"topKmhMean":34.881,"topKmhMax":41.921}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
