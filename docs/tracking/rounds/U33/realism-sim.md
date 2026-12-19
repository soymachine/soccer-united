# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U33 --out docs/tracking/rounds/U33/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.102 | 0.09–0.13 | yes |
| onTargetPerShot | 0.46 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.816 | 0.65–0.75 | **no** |
| passCompletion | 0.698 | 0.78–0.86 | **no** |
| longBallShare | 0.08 | 0.08–0.16 | yes |
| foulsPerYellow | 8.816 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.585 | 0.15–0.3 | **no** |
| lateGoals | 48 in 60-90' vs 38 in 0-30' | more in the last third | yes |

Gate: 3/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.075 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 27.425 | 25-30 (shots of every kind) |
| attemptsInBox | 19.775 |  |
| attemptsOnTarget | 12.625 |  |
| shots | 53.25 | sim count: within 2 m of the mouth |
| onTarget | 15.325 | 8-10 |
| saves | 12.5 |  |
| passes | 1401.65 | 850-945 |
| fouls | 31.075 | 21-30 |
| yellows | 3.525 | 3-5 |
| reds | 0.25 |  |
| offsides | 15.35 | 3-4 |
| throwIns | 86.15 | 35-45 |
| corners | 9.975 | 9.5-10.6 |
| goalKicks | 27.325 |  |
| freeKicks | 45.175 |  |
| penalties | 1.25 |  |
| ballInPlay_min | 68.444 | 55-59 |

## Per real minute

```
{"shots":0.305,"simShots":0.591,"passes":15.568,"throwIns":0.957,"fouls":0.345,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.7 | 0.325 | 0.464 | 0.013 |
| box | 14.8 | 1.775 | 0.12 | 0.278 |
| out | 37.75 | 0.65 | 0.017 | 0.709 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 19073,
   "comp": 0.685
  },
  "10-20": {
   "n": 18177,
   "comp": 0.79
  },
  "20-32": {
   "n": 14313,
   "comp": 0.648
  },
  ">=32": {
   "n": 4503,
   "comp": 0.548
  }
 },
 "pressed": {
  "n": 45645,
  "comp": 0.662
 },
 "free": {
  "n": 10421,
  "comp": 0.857
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 24 / 14 / 24 / 13 / 19 / 29

## Results

```
{"draws":0.175,"nilNil":0.025,"homeWins":0.4,"awayWins":0.425,"homeGoals":1.55,"awayGoals":1.525}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":204.29,"sprintsPerRealMin":10.66,"walkShare":0.221,"over25kmhShare":0.178,"topKmhMean":34.101,"topKmhMax":41.575}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
