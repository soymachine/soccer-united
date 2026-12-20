# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U42 --out docs/tracking/rounds/U42/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.094 | 0.09–0.13 | yes |
| onTargetPerShot | 0.388 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.776 | 0.65–0.75 | **no** |
| passCompletion | 0.808 | 0.78–0.86 | yes |
| longBallShare | 0.048 | 0.08–0.16 | **no** |
| foulsPerYellow | 8.811 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.311 | 0.15–0.3 | **no** |
| lateGoals | 36 in 60-90' vs 36 in 0-30' | more in the last third | **no** |

Gate: 3/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.975 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 30.625 | 25-30 (shots of every kind) |
| attemptsInBox | 26.025 |  |
| attemptsOnTarget | 11.875 |  |
| shots | 43.15 | sim count: within 2 m of the mouth |
| onTarget | 12.95 | 8-10 |
| saves | 10.05 |  |
| passes | 866.35 | 850-945 |
| fouls | 24.45 | 21-30 |
| yellows | 2.775 | 3-5 |
| reds | 0.025 |  |
| offsides | 9.15 | 3-4 |
| throwIns | 38.825 | 35-45 |
| corners | 5.85 | 9.5-10.6 |
| goalKicks | 19.675 |  |
| freeKicks | 33.2 |  |
| penalties | 0.4 |  |
| ballInPlay_min | 63.987 | 55-59 |

## Per real minute

```
{"shots":0.34,"simShots":0.479,"passes":9.616,"throwIns":0.431,"fouls":0.271,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.05 | 0.475 | 0.452 | 0.024 |
| box | 17.875 | 2.175 | 0.122 | 0.414 |
| out | 24.225 | 0.15 | 0.006 | 0.561 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 12218,
   "comp": 0.816
  },
  "10-20": {
   "n": 12612,
   "comp": 0.895
  },
  "20-32": {
   "n": 8167,
   "comp": 0.754
  },
  ">=32": {
   "n": 1657,
   "comp": 0.355
  }
 },
 "pressed": {
  "n": 28476,
  "comp": 0.789
 },
 "free": {
  "n": 6178,
  "comp": 0.896
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 15 / 21 / 25 / 22 / 16 / 20

## Results

```
{"draws":0.15,"nilNil":0.025,"homeWins":0.45,"awayWins":0.4,"homeGoals":1.525,"awayGoals":1.45}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":193.197,"sprintsPerRealMin":9.75,"walkShare":0.241,"over25kmhShare":0.152,"topKmhMean":35.102,"topKmhMax":41.731}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
