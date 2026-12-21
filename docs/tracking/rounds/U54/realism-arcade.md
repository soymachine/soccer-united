# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --matches 40 --jobs 4 --round U54 --out docs/tracking/rounds/U54/realism-arcade.md --quiet` — 40 matches, half 150 s (clock ×18), pitch 101.976 × 165.018 m (×1.5).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.137 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.346 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.637 | 0.65–0.75 | **no** |
| passCompletion | 0.8 | 0.78–0.86 | yes |
| longBallShare | 0.123 | 0.08–0.16 | yes |
| foulsPerYellow | 4.263 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.25 | 0.15–0.3 | yes |
| lateGoals | 19 in 60-90' vs 18 in 0-30' | more in the last third | yes |

Gate: 5/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 1.3 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 9.475 | 25-30 (shots of every kind) |
| attemptsInBox | 3.075 |  |
| attemptsOnTarget | 3.275 |  |
| shots | 11.55 | sim count: within 2 m of the mouth |
| onTarget | 3.375 | 8-10 |
| saves | 2.15 |  |
| passes | 193.525 | 850-945 |
| fouls | 8.1 | 21-30 |
| yellows | 1.9 | 3-5 |
| reds | 0.3 |  |
| offsides | 1.65 | 3-4 |
| throwIns | 1.05 | 35-45 |
| corners | 0.8 | 9.5-10.6 |
| goalKicks | 1.15 |  |
| freeKicks | 9.55 |  |
| penalties | 0.2 |  |
| ballInPlay_min | 73.4 | 55-59 |

## Per real minute

```
{"shots":1.614,"simShots":1.967,"passes":32.96,"throwIns":0.179,"fouls":1.38,"compression":18}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.15 | 0.025 | 0.167 | 0.013 |
| box | 2.825 | 0.975 | 0.345 | 0.245 |
| out | 8.575 | 0.275 | 0.032 | 0.742 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 2867,
   "comp": 0.888
  },
  "10-20": {
   "n": 2042,
   "comp": 0.862
  },
  "20-32": {
   "n": 1878,
   "comp": 0.64
  },
  ">=32": {
   "n": 954,
   "comp": 0.716
  }
 },
 "pressed": {
  "n": 1400,
  "comp": 0.698
 },
 "free": {
  "n": 6341,
  "comp": 0.822
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 8 / 10 / 8 / 7 / 10 / 9

## Results

```
{"draws":0.55,"nilNil":0.325,"homeWins":0.25,"awayWins":0.2,"homeGoals":0.675,"awayGoals":0.625}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":492.408,"sprintsPerRealMin":26.716,"walkShare":0.061,"over25kmhShare":0.752,"topKmhMean":50.412,"topKmhMax":58.666}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
