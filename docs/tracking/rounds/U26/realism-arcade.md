# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --matches 40 --jobs 4 --round U26 --out docs/tracking/rounds/U26/realism-arcade.md --quiet` — 40 matches, half 150 s (clock ×18), pitch 101.976 × 165.018 m (×1.5).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.16 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.338 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.511 | 0.65–0.75 | **no** |
| passCompletion | 0.817 | 0.78–0.86 | yes |
| longBallShare | 0.133 | 0.08–0.16 | yes |
| foulsPerYellow | 3.625 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.27 | 0.15–0.3 | yes |
| lateGoals | 26 in 60-90' vs 31 in 0-30' | more in the last third | **no** |

Gate: 4/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.225 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| shots | 13.45 | 25-30 |
| onTarget | 4.55 | 8-10 |
| saves | 2.325 |  |
| passes | 183.625 | 850-945 |
| fouls | 5.8 | 21-30 |
| yellows | 1.6 | 3-5 |
| reds | 0.175 |  |
| offsides | 1.475 | 3-4 |
| throwIns | 1.575 | 35-45 |
| corners | 0.975 | 9.5-10.6 |
| goalKicks | 0.4 |  |
| freeKicks | 7.125 |  |
| penalties | 0.15 |  |
| ballInPlay_min | 75.68 | 55-59 |

## Per real minute

```
{"shots":2.339,"passes":31.926,"throwIns":0.274,"fouls":1.008,"compression":18}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.15 | 0.075 | 0.5 | 0.011 |
| box | 3.35 | 1.475 | 0.44 | 0.249 |
| out | 9.95 | 0.6 | 0.06 | 0.74 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 2664,
   "comp": 0.895
  },
  "10-20": {
   "n": 1958,
   "comp": 0.898
  },
  "20-32": {
   "n": 1746,
   "comp": 0.677
  },
  ">=32": {
   "n": 977,
   "comp": 0.696
  }
 },
 "pressed": {
  "n": 1161,
  "comp": 0.712
 },
 "free": {
  "n": 6184,
  "comp": 0.837
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 11 / 20 / 18 / 14 / 9 / 17

## Results

```
{"draws":0.15,"nilNil":0.1,"homeWins":0.325,"awayWins":0.525,"homeGoals":1.025,"awayGoals":1.2}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":472.885,"sprintsPerRealMin":25.648,"walkShare":0.06,"over25kmhShare":0.747,"topKmhMean":44.384,"topKmhMax":56.85}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
