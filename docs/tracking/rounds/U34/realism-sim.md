# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U34 --out docs/tracking/rounds/U34/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.106 | 0.09–0.13 | yes |
| onTargetPerShot | 0.411 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.777 | 0.65–0.75 | **no** |
| passCompletion | 0.771 | 0.78–0.86 | **no** |
| longBallShare | 0.052 | 0.08–0.16 | **no** |
| foulsPerYellow | 11.955 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.552 | 0.15–0.3 | **no** |
| lateGoals | 48 in 60-90' vs 39 in 0-30' | more in the last third | yes |

Gate: 2/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.35 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 29.275 | 25-30 (shots of every kind) |
| attemptsInBox | 21.575 |  |
| attemptsOnTarget | 12.025 |  |
| shots | 45.075 | sim count: within 2 m of the mouth |
| onTarget | 13.9 | 8-10 |
| saves | 10.8 |  |
| passes | 1076.225 | 850-945 |
| fouls | 39.75 | 21-30 |
| yellows | 3.325 | 3-5 |
| reds | 0.15 |  |
| offsides | 11.7 | 3-4 |
| throwIns | 82.25 | 35-45 |
| corners | 8.55 | 9.5-10.6 |
| goalKicks | 25.975 |  |
| freeKicks | 50.5 |  |
| penalties | 0.95 |  |
| ballInPlay_min | 67.376 | 55-59 |

## Per real minute

```
{"shots":0.325,"simShots":0.5,"passes":11.95,"throwIns":0.913,"fouls":0.441,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.8 | 0.375 | 0.469 | 0.018 |
| box | 14.95 | 2.125 | 0.142 | 0.332 |
| out | 29.325 | 0.5 | 0.017 | 0.651 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 15350,
   "comp": 0.777
  },
  "10-20": {
   "n": 15392,
   "comp": 0.857
  },
  "20-32": {
   "n": 10067,
   "comp": 0.717
  },
  ">=32": {
   "n": 2240,
   "comp": 0.382
  }
 },
 "pressed": {
  "n": 34389,
  "comp": 0.749
 },
 "free": {
  "n": 8660,
  "comp": 0.858
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 26 / 13 / 27 / 20 / 21 / 27

## Results

```
{"draws":0.25,"nilNil":0.025,"homeWins":0.275,"awayWins":0.475,"homeGoals":1.55,"awayGoals":1.8}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":197.253,"sprintsPerRealMin":10.143,"walkShare":0.231,"over25kmhShare":0.161,"topKmhMean":34.911,"topKmhMax":45.734}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
