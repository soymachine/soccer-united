# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U26 --out docs/tracking/rounds/U26/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.112 | 0.09–0.13 | yes |
| onTargetPerShot | 0.475 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.761 | 0.65–0.75 | **no** |
| passCompletion | 0.874 | 0.78–0.86 | **no** |
| longBallShare | 0.056 | 0.08–0.16 | **no** |
| foulsPerYellow | 4.089 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.412 | 0.15–0.3 | **no** |
| lateGoals | 418 in 60-90' vs 629 in 0-30' | more in the last third | **no** |

Gate: 1/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 37.35 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| shots | 324.8 | 25-30 |
| onTarget | 154.425 | 8-10 |
| saves | 117.5 |  |
| passes | 3307.975 | 850-945 |
| fouls | 49.575 | 21-30 |
| yellows | 12.125 | 3-5 |
| reds | 3.35 |  |
| offsides | 19.35 | 3-4 |
| throwIns | 37.025 | 35-45 |
| corners | 43.575 | 9.5-10.6 |
| goalKicks | 25.775 |  |
| freeKicks | 64.3 |  |
| penalties | 4.625 |  |
| ballInPlay_min | 77.959 | 55-59 |

## Per real minute

```
{"shots":3.209,"passes":32.686,"throwIns":0.366,"fouls":0.49,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.35 | 0.725 | 0.537 | 0.004 |
| box | 59.45 | 17.675 | 0.297 | 0.183 |
| out | 264 | 17.675 | 0.067 | 0.813 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 46952,
   "comp": 0.957
  },
  "10-20": {
   "n": 47620,
   "comp": 0.911
  },
  "20-32": {
   "n": 30276,
   "comp": 0.75
  },
  ">=32": {
   "n": 7471,
   "comp": 0.618
  }
 },
 "pressed": {
  "n": 13005,
  "comp": 0.777
 },
 "free": {
  "n": 119314,
  "comp": 0.884
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 321 / 308 / 244 / 203 / 214 / 204

## Results

```
{"draws":0.05,"nilNil":0,"homeWins":0.425,"awayWins":0.525,"homeGoals":17.175,"awayGoals":20.175}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":186.949,"sprintsPerRealMin":9.237,"walkShare":0.218,"over25kmhShare":0.132,"topKmhMean":33.173,"topKmhMax":39.901}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
