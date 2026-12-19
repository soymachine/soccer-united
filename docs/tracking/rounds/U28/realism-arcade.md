# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --matches 40 --jobs 4 --round U28 --out docs/tracking/rounds/U28/realism-arcade.md --quiet` — 40 matches, half 150 s (clock ×18), pitch 101.976 × 165.018 m (×1.5).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.14 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.55 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.691 | 0.65–0.75 | yes |
| passCompletion | 0.828 | 0.78–0.86 | yes |
| longBallShare | 0.136 | 0.08–0.16 | yes |
| foulsPerYellow | 3.406 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.235 | 0.15–0.3 | yes |
| lateGoals | 16 in 60-90' vs 18 in 0-30' | more in the last third | **no** |

Gate: 4/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 1.275 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 8.95 | 25-30 (shots of every kind) |
| attemptsInBox | 2.925 |  |
| attemptsOnTarget | 4.925 |  |
| shots | 11.675 | sim count: within 2 m of the mouth |
| onTarget | 4.05 | 8-10 |
| saves | 2.8 |  |
| passes | 184.05 | 850-945 |
| fouls | 5.875 | 21-30 |
| yellows | 1.725 | 3-5 |
| reds | 0.15 |  |
| offsides | 1.175 | 3-4 |
| throwIns | 1.075 | 35-45 |
| corners | 1 | 9.5-10.6 |
| goalKicks | 1.3 |  |
| freeKicks | 6.975 |  |
| penalties | 0.075 |  |
| ballInPlay_min | 76.151 | 55-59 |

## Per real minute

```
{"shots":1.567,"simShots":2.044,"passes":32.221,"throwIns":0.188,"fouls":1.029,"compression":18}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.125 | 0.05 | 0.4 | 0.011 |
| box | 2.8 | 0.725 | 0.259 | 0.24 |
| out | 8.75 | 0.475 | 0.054 | 0.749 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 2653,
   "comp": 0.911
  },
  "10-20": {
   "n": 2032,
   "comp": 0.892
  },
  "20-32": {
   "n": 1675,
   "comp": 0.684
  },
  ">=32": {
   "n": 1002,
   "comp": 0.723
  }
 },
 "pressed": {
  "n": 1101,
  "comp": 0.733
 },
 "free": {
  "n": 6261,
  "comp": 0.845
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 6 / 12 / 11 / 6 / 7 / 9

## Results

```
{"draws":0.425,"nilNil":0.3,"homeWins":0.3,"awayWins":0.275,"homeGoals":0.65,"awayGoals":0.625}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":469.008,"sprintsPerRealMin":25.902,"walkShare":0.061,"over25kmhShare":0.74,"topKmhMean":44.313,"topKmhMax":56.85}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
