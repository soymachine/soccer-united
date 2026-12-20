# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U41 --out docs/tracking/rounds/U41/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.084 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.371 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.793 | 0.65–0.75 | **no** |
| passCompletion | 0.807 | 0.78–0.86 | yes |
| longBallShare | 0.048 | 0.08–0.16 | **no** |
| foulsPerYellow | 7.941 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.282 | 0.15–0.3 | yes |
| lateGoals | 31 in 60-90' vs 38 in 0-30' | more in the last third | **no** |

Gate: 3/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.575 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 28 | 25-30 (shots of every kind) |
| attemptsInBox | 23.575 |  |
| attemptsOnTarget | 10.4 |  |
| shots | 40.4 | sim count: within 2 m of the mouth |
| onTarget | 12.05 | 8-10 |
| saves | 9.55 |  |
| passes | 860 | 850-945 |
| fouls | 23.425 | 21-30 |
| yellows | 2.95 | 3-5 |
| reds | 0.025 |  |
| offsides | 8.25 | 3-4 |
| throwIns | 51.375 | 35-45 |
| corners | 5.975 | 9.5-10.6 |
| goalKicks | 19.7 |  |
| freeKicks | 31.2 |  |
| penalties | 0.475 |  |
| ballInPlay_min | 63.005 | 55-59 |

## Per real minute

```
{"shots":0.311,"simShots":0.448,"passes":9.547,"throwIns":0.57,"fouls":0.26,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.125 | 0.45 | 0.4 | 0.028 |
| box | 16.075 | 1.675 | 0.104 | 0.398 |
| out | 23.2 | 0.175 | 0.008 | 0.574 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 12418,
   "comp": 0.823
  },
  "10-20": {
   "n": 12316,
   "comp": 0.899
  },
  "20-32": {
   "n": 8005,
   "comp": 0.732
  },
  ">=32": {
   "n": 1661,
   "comp": 0.371
  }
 },
 "pressed": {
  "n": 27845,
  "comp": 0.785
 },
 "free": {
  "n": 6555,
  "comp": 0.9
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 17 / 21 / 17 / 17 / 17 / 14

## Results

```
{"draws":0.3,"nilNil":0.025,"homeWins":0.4,"awayWins":0.3,"homeGoals":1.375,"awayGoals":1.2}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":192.55,"sprintsPerRealMin":9.665,"walkShare":0.242,"over25kmhShare":0.151,"topKmhMean":35.17,"topKmhMax":41.962}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
