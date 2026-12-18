# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --matches 40 --jobs 4 --round U25` — 40 matches, half 150 s (clock ×18), pitch 101.976 × 165.018 m (×1.5).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.162 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.374 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.567 | 0.65–0.75 | **no** |
| passCompletion | 0.817 | 0.78–0.86 | yes |
| longBallShare | 0.107 | 0.08–0.16 | yes |
| foulsPerYellow | 4.421 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.396 | 0.15–0.3 | **no** |
| lateGoals | 24 in 60-90' vs 33 in 0-30' | more in the last third | **no** |

Gate: 3/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.275 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| shots | 14.025 | 25-30 |
| onTarget | 5.25 | 8-10 |
| saves | 2.975 |  |
| passes | 189.15 | 850-945 |
| fouls | 6.3 | 21-30 |
| yellows | 1.425 | 3-5 |
| reds | 0.1 |  |
| offsides | 0.85 | 3-4 |
| throwIns | 0.75 | 35-45 |
| corners | 1.075 | 9.5-10.6 |
| goalKicks | 0.275 |  |
| freeKicks | 6.95 |  |
| penalties | 0.2 |  |
| ballInPlay_min | 75.73 | 55-59 |

## Per real minute

```
{"shots":2.437,"passes":32.866,"throwIns":0.13,"fouls":1.095,"compression":18}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.3 | 0.15 | 0.5 | 0.021 |
| box | 3.65 | 1.6 | 0.438 | 0.26 |
| out | 10.075 | 0.525 | 0.052 | 0.718 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 3168,
   "comp": 0.92
  },
  "10-20": {
   "n": 1864,
   "comp": 0.889
  },
  "20-32": {
   "n": 1726,
   "comp": 0.621
  },
  ">=32": {
   "n": 808,
   "comp": 0.663
  }
 },
 "pressed": {
  "n": 1131,
  "comp": 0.716
 },
 "free": {
  "n": 6435,
  "comp": 0.835
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 14 / 19 / 21 / 13 / 11 / 13

## Results

```
{"draws":0.35,"nilNil":0.1,"homeWins":0.325,"awayWins":0.325,"homeGoals":1.1,"awayGoals":1.175}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":474.77,"sprintsPerRealMin":27.345,"walkShare":0.057,"over25kmhShare":0.748,"topKmhMean":44.362,"topKmhMax":56.85}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
