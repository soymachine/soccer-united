# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U37 --out docs/tracking/rounds/U37/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.107 | 0.09–0.13 | yes |
| onTargetPerShot | 0.419 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.762 | 0.65–0.75 | **no** |
| passCompletion | 0.764 | 0.78–0.86 | **no** |
| longBallShare | 0.054 | 0.08–0.16 | **no** |
| foulsPerYellow | 7.375 | 4.5–7.5 | yes |
| setPieceGoalShare | 0.388 | 0.15–0.3 | **no** |
| lateGoals | 44 in 60-90' vs 45 in 0-30' | more in the last third | **no** |

Gate: 2/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.025 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 26.7 | 25-30 (shots of every kind) |
| attemptsInBox | 22.4 |  |
| attemptsOnTarget | 11.175 |  |
| shots | 39.225 | sim count: within 2 m of the mouth |
| onTarget | 12.1 | 8-10 |
| saves | 9.225 |  |
| passes | 993.275 | 850-945 |
| fouls | 22.125 | 21-30 |
| yellows | 3 | 3-5 |
| reds | 0.1 |  |
| offsides | 12.025 | 3-4 |
| throwIns | 45.375 | 35-45 |
| corners | 5.225 | 9.5-10.6 |
| goalKicks | 22.175 |  |
| freeKicks | 33.7 |  |
| penalties | 0.45 |  |
| ballInPlay_min | 63.087 | 55-59 |

## Per real minute

```
{"shots":0.296,"simShots":0.435,"passes":11.024,"throwIns":0.504,"fouls":0.246,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.825 | 0.3 | 0.364 | 0.021 |
| box | 15.55 | 2.3 | 0.148 | 0.396 |
| out | 22.85 | 0.175 | 0.008 | 0.583 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 14491,
   "comp": 0.772
  },
  "10-20": {
   "n": 13744,
   "comp": 0.851
  },
  "20-32": {
   "n": 9336,
   "comp": 0.72
  },
  ">=32": {
   "n": 2160,
   "comp": 0.351
  }
 },
 "pressed": {
  "n": 33058,
  "comp": 0.738
 },
 "free": {
  "n": 6673,
  "comp": 0.897
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 17 / 28 / 21 / 11 / 26 / 18

## Results

```
{"draws":0.2,"nilNil":0.025,"homeWins":0.4,"awayWins":0.4,"homeGoals":1.5,"awayGoals":1.525}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":199.781,"sprintsPerRealMin":10.311,"walkShare":0.234,"over25kmhShare":0.168,"topKmhMean":35.076,"topKmhMax":41.966}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
