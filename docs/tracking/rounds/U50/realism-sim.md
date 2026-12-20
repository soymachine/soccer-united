# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 120 --half 2700 --jobs 4 --round U50 --out docs/tracking/rounds/U50/realism-sim.md --quiet` — 120 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.097 | 0.09–0.13 | yes |
| onTargetPerShot | 0.366 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.772 | 0.65–0.75 | **no** |
| passCompletion | 0.786 | 0.78–0.86 | yes |
| longBallShare | 0.084 | 0.08–0.16 | yes |
| foulsPerYellow | 8.94 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.279 | 0.15–0.3 | yes |
| lateGoals | 105 in 60-90' vs 111 in 0-30' | more in the last third | **no** |

Gate: 5/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.658 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 26.042 | 25-30 (shots of every kind) |
| attemptsInBox | 21.217 |  |
| attemptsOnTarget | 9.533 |  |
| shots | 38.725 | sim count: within 2 m of the mouth |
| onTarget | 11.208 | 8-10 |
| saves | 8.658 |  |
| passes | 889.4 | 850-945 |
| fouls | 23.692 | 21-30 |
| yellows | 2.65 | 3-5 |
| reds | 0.058 |  |
| offsides | 9.233 | 3-4 |
| throwIns | 39.283 | 35-45 |
| corners | 8.65 | 9.5-10.6 |
| goalKicks | 21.342 |  |
| freeKicks | 32.517 |  |
| penalties | 0.408 |  |
| ballInPlay_min | 63.274 | 55-59 |

## Per real minute

```
{"shots":0.289,"simShots":0.43,"passes":9.869,"throwIns":0.436,"fouls":0.263,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.717 | 0.35 | 0.488 | 0.019 |
| box | 14.883 | 1.942 | 0.13 | 0.384 |
| out | 23.125 | 0.192 | 0.008 | 0.597 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 35664,
   "comp": 0.79
  },
  "10-20": {
   "n": 36859,
   "comp": 0.89
  },
  "20-32": {
   "n": 25190,
   "comp": 0.727
  },
  ">=32": {
   "n": 9015,
   "comp": 0.513
  }
 },
 "pressed": {
  "n": 85556,
  "comp": 0.773
 },
 "free": {
  "n": 21172,
  "comp": 0.839
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 49 / 62 / 46 / 57 / 48 / 57

## Results

```
{"draws":0.308,"nilNil":0.075,"homeWins":0.292,"awayWins":0.4,"homeGoals":1.142,"awayGoals":1.517}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":195.789,"sprintsPerRealMin":9.893,"walkShare":0.232,"over25kmhShare":0.157,"topKmhMean":35.146,"topKmhMax":44.888}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
