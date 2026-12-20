# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 80 --half 2700 --jobs 4 --round U47 --out docs/tracking/rounds/U47/realism-sim.md --quiet` — 80 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.126 | 0.09–0.13 | yes |
| onTargetPerShot | 0.407 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.728 | 0.65–0.75 | yes |
| passCompletion | 0.786 | 0.78–0.86 | yes |
| longBallShare | 0.085 | 0.08–0.16 | yes |
| foulsPerYellow | 8.211 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.305 | 0.15–0.3 | **no** |
| lateGoals | 103 in 60-90' vs 90 in 0-30' | more in the last third | yes |

Gate: 5/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.363 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 25.575 | 25-30 (shots of every kind) |
| attemptsInBox | 21.5 |  |
| attemptsOnTarget | 10.413 |  |
| shots | 38.288 | sim count: within 2 m of the mouth |
| onTarget | 11.688 | 8-10 |
| saves | 8.513 |  |
| passes | 888.613 | 850-945 |
| fouls | 23.3 | 21-30 |
| yellows | 2.838 | 3-5 |
| reds | 0.05 |  |
| offsides | 9.613 | 3-4 |
| throwIns | 38.613 | 35-45 |
| corners | 9.238 | 9.5-10.6 |
| goalKicks | 19.813 |  |
| freeKicks | 32.325 |  |
| penalties | 0.588 |  |
| ballInPlay_min | 63.448 | 55-59 |

## Per real minute

```
{"shots":0.284,"simShots":0.425,"passes":9.863,"throwIns":0.429,"fouls":0.259,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.825 | 0.375 | 0.455 | 0.022 |
| box | 15.913 | 2.588 | 0.163 | 0.416 |
| out | 21.55 | 0.15 | 0.007 | 0.563 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 23754,
   "comp": 0.787
  },
  "10-20": {
   "n": 24130,
   "comp": 0.892
  },
  "20-32": {
   "n": 17183,
   "comp": 0.726
  },
  ">=32": {
   "n": 6022,
   "comp": 0.525
  }
 },
 "pressed": {
  "n": 56835,
  "comp": 0.771
 },
 "free": {
  "n": 14254,
  "comp": 0.845
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 40 / 50 / 43 / 33 / 46 / 57

## Results

```
{"draws":0.175,"nilNil":0.038,"homeWins":0.413,"awayWins":0.413,"homeGoals":1.65,"awayGoals":1.713}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":195.669,"sprintsPerRealMin":9.869,"walkShare":0.232,"over25kmhShare":0.157,"topKmhMean":35.096,"topKmhMax":42.625}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
