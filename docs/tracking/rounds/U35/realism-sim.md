# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U35 --out docs/tracking/rounds/U35/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.1 | 0.09–0.13 | yes |
| onTargetPerShot | 0.409 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.787 | 0.65–0.75 | **no** |
| passCompletion | 0.761 | 0.78–0.86 | **no** |
| longBallShare | 0.052 | 0.08–0.16 | **no** |
| foulsPerYellow | 9.093 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.5 | 0.15–0.3 | **no** |
| lateGoals | 43 in 60-90' vs 40 in 0-30' | more in the last third | yes |

Gate: 2/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.05 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 27.525 | 25-30 (shots of every kind) |
| attemptsInBox | 21.65 |  |
| attemptsOnTarget | 11.25 |  |
| shots | 47.275 | sim count: within 2 m of the mouth |
| onTarget | 13.05 | 8-10 |
| saves | 10.275 |  |
| passes | 1129.175 | 850-945 |
| fouls | 24.55 | 21-30 |
| yellows | 2.7 | 3-5 |
| reds | 0.1 |  |
| offsides | 12.925 | 3-4 |
| throwIns | 87.575 | 35-45 |
| corners | 9.325 | 9.5-10.6 |
| goalKicks | 29.5 |  |
| freeKicks | 37.025 |  |
| penalties | 0.45 |  |
| ballInPlay_min | 70.585 | 55-59 |

## Per real minute

```
{"shots":0.306,"simShots":0.525,"passes":12.539,"throwIns":0.973,"fouls":0.273,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.55 | 0.35 | 0.636 | 0.012 |
| box | 15.7 | 1.85 | 0.118 | 0.332 |
| out | 31.025 | 0.475 | 0.015 | 0.656 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 16653,
   "comp": 0.772
  },
  "10-20": {
   "n": 15904,
   "comp": 0.849
  },
  "20-32": {
   "n": 10277,
   "comp": 0.699
  },
  ">=32": {
   "n": 2333,
   "comp": 0.363
  }
 },
 "pressed": {
  "n": 36465,
  "comp": 0.74
 },
 "free": {
  "n": 8702,
  "comp": 0.85
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 16 / 24 / 22 / 17 / 18 / 25

## Results

```
{"draws":0.425,"nilNil":0.025,"homeWins":0.275,"awayWins":0.3,"homeGoals":1.55,"awayGoals":1.5}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":197.991,"sprintsPerRealMin":10.274,"walkShare":0.232,"over25kmhShare":0.163,"topKmhMean":35.022,"topKmhMax":42.175}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
