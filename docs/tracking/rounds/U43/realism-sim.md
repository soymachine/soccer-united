# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U43 --out docs/tracking/rounds/U43/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.097 | 0.09–0.13 | yes |
| onTargetPerShot | 0.439 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.796 | 0.65–0.75 | **no** |
| passCompletion | 0.802 | 0.78–0.86 | yes |
| longBallShare | 0.067 | 0.08–0.16 | **no** |
| foulsPerYellow | 7.131 | 4.5–7.5 | yes |
| setPieceGoalShare | 0.35 | 0.15–0.3 | **no** |
| lateGoals | 27 in 60-90' vs 40 in 0-30' | more in the last third | **no** |

Gate: 3/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 29.575 | 25-30 (shots of every kind) |
| attemptsInBox | 25.85 |  |
| attemptsOnTarget | 12.975 |  |
| shots | 42.875 | sim count: within 2 m of the mouth |
| onTarget | 14.6 | 8-10 |
| saves | 11.625 |  |
| passes | 884.325 | 850-945 |
| fouls | 23.175 | 21-30 |
| yellows | 3.25 | 3-5 |
| reds | 0.05 |  |
| offsides | 9.875 | 3-4 |
| throwIns | 36.975 | 35-45 |
| corners | 9.525 | 9.5-10.6 |
| goalKicks | 18.925 |  |
| freeKicks | 32.5 |  |
| penalties | 0.55 |  |
| ballInPlay_min | 63.821 | 55-59 |

## Per real minute

```
{"shots":0.328,"simShots":0.476,"passes":9.818,"throwIns":0.41,"fouls":0.257,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.25 | 0.55 | 0.44 | 0.029 |
| box | 19.05 | 2.225 | 0.117 | 0.444 |
| out | 22.575 | 0.1 | 0.004 | 0.527 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 12026,
   "comp": 0.816
  },
  "10-20": {
   "n": 12654,
   "comp": 0.901
  },
  "20-32": {
   "n": 8316,
   "comp": 0.733
  },
  ">=32": {
   "n": 2377,
   "comp": 0.444
  }
 },
 "pressed": {
  "n": 28367,
  "comp": 0.793
 },
 "free": {
  "n": 7006,
  "comp": 0.839
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 18 / 22 / 29 / 24 / 14 / 13

## Results

```
{"draws":0.225,"nilNil":0.1,"homeWins":0.525,"awayWins":0.25,"homeGoals":1.725,"awayGoals":1.275}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":193.004,"sprintsPerRealMin":9.701,"walkShare":0.242,"over25kmhShare":0.152,"topKmhMean":35.099,"topKmhMax":42.773}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
