# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 120 --half 2700 --jobs 4 --round U53 --out docs/tracking/rounds/U53/realism-sim.md --quiet` — 120 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.11 | 0.09–0.13 | yes |
| onTargetPerShot | 0.372 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.742 | 0.65–0.75 | yes |
| passCompletion | 0.786 | 0.78–0.86 | yes |
| longBallShare | 0.086 | 0.08–0.16 | yes |
| foulsPerYellow | 5.907 | 4.5–7.5 | yes |
| setPieceGoalShare | 0.268 | 0.15–0.3 | yes |
| lateGoals | 114 in 60-90' vs 105 in 0-30' | more in the last third | yes |

Gate: 8/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.958 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 25.208 | 25-30 (shots of every kind) |
| attemptsInBox | 20.867 |  |
| attemptsOnTarget | 9.367 |  |
| shots | 37.167 | sim count: within 2 m of the mouth |
| onTarget | 11.033 | 8-10 |
| saves | 8.192 |  |
| passes | 888.117 | 850-945 |
| fouls | 23.283 | 21-30 |
| yellows | 3.942 | 3-5 |
| reds | 0.025 |  |
| offsides | 9.258 | 3-4 |
| throwIns | 39.45 | 35-45 |
| corners | 9.458 | 9.5-10.6 |
| goalKicks | 21.475 |  |
| freeKicks | 32.167 |  |
| penalties | 0.375 |  |
| ballInPlay_min | 63.012 | 55-59 |

## Per real minute

```
{"shots":0.28,"simShots":0.413,"passes":9.858,"throwIns":0.438,"fouls":0.258,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.825 | 0.383 | 0.465 | 0.022 |
| box | 14.692 | 2.158 | 0.147 | 0.395 |
| out | 21.65 | 0.175 | 0.008 | 0.583 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 35786,
   "comp": 0.791
  },
  "10-20": {
   "n": 35924,
   "comp": 0.894
  },
  "20-32": {
   "n": 25684,
   "comp": 0.724
  },
  ">=32": {
   "n": 9180,
   "comp": 0.516
  }
 },
 "pressed": {
  "n": 85342,
  "comp": 0.772
 },
 "free": {
  "n": 21232,
  "comp": 0.841
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 50 / 55 / 59 / 77 / 55 / 59

## Results

```
{"draws":0.25,"nilNil":0.067,"homeWins":0.408,"awayWins":0.342,"homeGoals":1.525,"awayGoals":1.433}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":195.419,"sprintsPerRealMin":9.889,"walkShare":0.234,"over25kmhShare":0.157,"topKmhMean":35.126,"topKmhMax":42.837}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
