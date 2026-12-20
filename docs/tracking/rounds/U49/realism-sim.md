# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 120 --half 2700 --jobs 4 --round U49 --out docs/tracking/rounds/U49/realism-sim.md --quiet` — 120 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.102 | 0.09–0.13 | yes |
| onTargetPerShot | 0.378 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.767 | 0.65–0.75 | **no** |
| passCompletion | 0.788 | 0.78–0.86 | yes |
| longBallShare | 0.084 | 0.08–0.16 | yes |
| foulsPerYellow | 8.703 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.34 | 0.15–0.3 | **no** |
| lateGoals | 104 in 60-90' vs 120 in 0-30' | more in the last third | **no** |

Gate: 4/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.792 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 25.983 | 25-30 (shots of every kind) |
| attemptsInBox | 21.175 |  |
| attemptsOnTarget | 9.833 |  |
| shots | 38.9 | sim count: within 2 m of the mouth |
| onTarget | 11.467 | 8-10 |
| saves | 8.792 |  |
| passes | 888.817 | 850-945 |
| fouls | 23.717 | 21-30 |
| yellows | 2.725 | 3-5 |
| reds | 0.075 |  |
| offsides | 9.258 | 3-4 |
| throwIns | 39.408 | 35-45 |
| corners | 8.858 | 9.5-10.6 |
| goalKicks | 21.233 |  |
| freeKicks | 32.308 |  |
| penalties | 0.667 |  |
| ballInPlay_min | 63.181 | 55-59 |

## Per real minute

```
{"shots":0.288,"simShots":0.432,"passes":9.864,"throwIns":0.437,"fouls":0.263,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.7 | 0.375 | 0.536 | 0.018 |
| box | 15.05 | 2.042 | 0.136 | 0.387 |
| out | 23.15 | 0.183 | 0.008 | 0.595 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 35642,
   "comp": 0.791
  },
  "10-20": {
   "n": 36773,
   "comp": 0.892
  },
  "20-32": {
   "n": 25283,
   "comp": 0.726
  },
  ">=32": {
   "n": 8960,
   "comp": 0.518
  }
 },
 "pressed": {
  "n": 85503,
  "comp": 0.774
 },
 "free": {
  "n": 21155,
  "comp": 0.842
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 54 / 66 / 47 / 64 / 50 / 54

## Results

```
{"draws":0.275,"nilNil":0.075,"homeWins":0.325,"awayWins":0.4,"homeGoals":1.258,"awayGoals":1.533}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":195.64,"sprintsPerRealMin":9.874,"walkShare":0.232,"over25kmhShare":0.157,"topKmhMean":35.149,"topKmhMax":44.888}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
