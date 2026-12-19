# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 40 --half 2700 --jobs 4 --round U38 --out docs/tracking/rounds/U38/realism-sim.md --quiet` — 40 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.104 | 0.09–0.13 | yes |
| onTargetPerShot | 0.39 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.755 | 0.65–0.75 | **no** |
| passCompletion | 0.753 | 0.78–0.86 | **no** |
| longBallShare | 0.056 | 0.08–0.16 | **no** |
| foulsPerYellow | 8.135 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.292 | 0.15–0.3 | yes |
| lateGoals | 54 in 60-90' vs 35 in 0-30' | more in the last third | yes |

Gate: 4/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.425 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 31.9 | 25-30 (shots of every kind) |
| attemptsInBox | 26.4 |  |
| attemptsOnTarget | 12.45 |  |
| shots | 49.05 | sim count: within 2 m of the mouth |
| onTarget | 13.875 | 8-10 |
| saves | 10.475 |  |
| passes | 987.175 | 850-945 |
| fouls | 21.15 | 21-30 |
| yellows | 2.6 | 3-5 |
| reds | 0.025 |  |
| offsides | 13.025 | 3-4 |
| throwIns | 45.025 | 35-45 |
| corners | 7.15 | 9.5-10.6 |
| goalKicks | 20.25 |  |
| freeKicks | 33.85 |  |
| penalties | 0.325 |  |
| ballInPlay_min | 63.111 | 55-59 |

## Per real minute

```
{"shots":0.354,"simShots":0.545,"passes":10.961,"throwIns":0.5,"fouls":0.235,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.025 | 0.45 | 0.439 | 0.021 |
| box | 19 | 2.625 | 0.138 | 0.387 |
| out | 29.025 | 0.225 | 0.008 | 0.592 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 14111,
   "comp": 0.767
  },
  "10-20": {
   "n": 13775,
   "comp": 0.85
  },
  "20-32": {
   "n": 9386,
   "comp": 0.688
  },
  ">=32": {
   "n": 2215,
   "comp": 0.344
  }
 },
 "pressed": {
  "n": 32861,
  "comp": 0.726
 },
 "free": {
  "n": 6626,
  "comp": 0.888
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 13 / 22 / 19 / 29 / 28 / 26

## Results

```
{"draws":0.325,"nilNil":0.05,"homeWins":0.3,"awayWins":0.375,"homeGoals":1.725,"awayGoals":1.7}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":197.297,"sprintsPerRealMin":10.046,"walkShare":0.236,"over25kmhShare":0.162,"topKmhMean":35.042,"topKmhMax":43.048}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
