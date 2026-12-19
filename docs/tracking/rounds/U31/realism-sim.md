# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U31 --out docs/tracking/rounds/U31/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.112 | 0.09–0.13 | yes |
| onTargetPerShot | 0.483 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.798 | 0.65–0.75 | **no** |
| passCompletion | 0.706 | 0.78–0.86 | **no** |
| longBallShare | 0.071 | 0.08–0.16 | **no** |
| foulsPerYellow | 8.036 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.435 | 0.15–0.3 | **no** |
| lateGoals | 82 in 60-90' vs 77 in 0-30' | more in the last third | yes |

Gate: 2/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 5.4 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 43.65 | 25-30 (shots of every kind) |
| attemptsInBox | 27.825 |  |
| attemptsOnTarget | 21.075 |  |
| shots | 64.35 | sim count: within 2 m of the mouth |
| onTarget | 23.4 | 8-10 |
| saves | 18.675 |  |
| passes | 968.7 | 850-945 |
| fouls | 33.35 | 21-30 |
| yellows | 4.15 | 3-5 |
| reds | 0.05 |  |
| offsides | 7.425 | 3-4 |
| throwIns | 98.35 | 35-45 |
| corners | 14.75 | 9.5-10.6 |
| goalKicks | 32.375 |  |
| freeKicks | 39.925 |  |
| penalties | 0.85 |  |
| ballInPlay_min | 66.463 | 55-59 |

## Per real minute

```
{"shots":0.485,"simShots":0.715,"passes":10.759,"throwIns":1.092,"fouls":0.37,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.975 | 0.525 | 0.538 | 0.015 |
| box | 23.525 | 3.45 | 0.147 | 0.366 |
| out | 39.85 | 0.7 | 0.018 | 0.619 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 13078,
   "comp": 0.699
  },
  "10-20": {
   "n": 12294,
   "comp": 0.779
  },
  "20-32": {
   "n": 10609,
   "comp": 0.656
  },
  ">=32": {
   "n": 2767,
   "comp": 0.611
  }
 },
 "pressed": {
  "n": 27775,
  "comp": 0.656
 },
 "free": {
  "n": 10973,
  "comp": 0.833
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 34 / 43 / 30 / 27 / 42 / 40

## Results

```
{"draws":0.15,"nilNil":0,"homeWins":0.55,"awayWins":0.3,"homeGoals":2.9,"awayGoals":2.5}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":196.658,"sprintsPerRealMin":10.936,"walkShare":0.234,"over25kmhShare":0.157,"topKmhMean":35.119,"topKmhMax":41.448}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
