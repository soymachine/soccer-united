# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --matches 40 --jobs 4 --round U55 --out docs/tracking/rounds/U55/realism-arcade.md --quiet` — 40 matches, half 150 s (clock ×18), pitch 101.976 × 165.018 m (×1.5).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.061 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.388 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.863 | 0.65–0.75 | **no** |
| passCompletion | 0.78 | 0.78–0.86 | yes |
| longBallShare | 0.142 | 0.08–0.16 | yes |
| foulsPerYellow | 3.861 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.059 | 0.15–0.3 | **no** |
| lateGoals | 9 in 60-90' vs 4 in 0-30' | more in the last third | yes |

Gate: 4/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 0.425 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 6.95 | 25-30 (shots of every kind) |
| attemptsInBox | 1.475 |  |
| attemptsOnTarget | 2.7 |  |
| shots | 10.175 | sim count: within 2 m of the mouth |
| onTarget | 3.1 | 8-10 |
| saves | 2.675 |  |
| passes | 182.65 | 850-945 |
| fouls | 7.625 | 21-30 |
| yellows | 1.975 | 3-5 |
| reds | 0.25 |  |
| offsides | 3 | 3-4 |
| throwIns | 1.125 | 35-45 |
| corners | 0.475 | 9.5-10.6 |
| goalKicks | 1.375 |  |
| freeKicks | 10.525 |  |
| penalties | 0.1 |  |
| ballInPlay_min | 74.304 | 55-59 |

## Per real minute

```
{"shots":1.199,"simShots":1.755,"passes":31.505,"throwIns":0.194,"fouls":1.315,"compression":18}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.125 | 0.05 | 0.4 | 0.012 |
| box | 1.4 | 0.125 | 0.089 | 0.138 |
| out | 8.65 | 0.25 | 0.029 | 0.85 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 2586,
   "comp": 0.872
  },
  "10-20": {
   "n": 1826,
   "comp": 0.854
  },
  "20-32": {
   "n": 1853,
   "comp": 0.635
  },
  ">=32": {
   "n": 1041,
   "comp": 0.682
  }
 },
 "pressed": {
  "n": 1473,
  "comp": 0.682
 },
 "free": {
  "n": 5833,
  "comp": 0.805
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 2 / 2 / 0 / 4 / 4 / 5

## Results

```
{"draws":0.7,"nilNil":0.675,"homeWins":0.1,"awayWins":0.2,"homeGoals":0.15,"awayGoals":0.275}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":496.644,"sprintsPerRealMin":25.941,"walkShare":0.059,"over25kmhShare":0.756,"topKmhMean":50.485,"topKmhMax":56.896}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
