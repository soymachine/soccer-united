# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 120 --half 2700 --jobs 4 --round U51 --out docs/tracking/rounds/U51/realism-sim.md --quiet` — 120 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.11 | 0.09–0.13 | yes |
| onTargetPerShot | 0.36 | 0.3–0.4 | yes |
| savesPerOnTarget | 0.736 | 0.65–0.75 | yes |
| passCompletion | 0.787 | 0.78–0.86 | yes |
| longBallShare | 0.085 | 0.08–0.16 | yes |
| foulsPerYellow | 8.944 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.284 | 0.15–0.3 | yes |
| lateGoals | 127 in 60-90' vs 125 in 0-30' | more in the last third | yes |

Gate: 7/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 3.108 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 27.158 | 25-30 (shots of every kind) |
| attemptsInBox | 22.342 |  |
| attemptsOnTarget | 9.767 |  |
| shots | 39.15 | sim count: within 2 m of the mouth |
| onTarget | 11.358 | 8-10 |
| saves | 8.358 |  |
| passes | 884.85 | 850-945 |
| fouls | 23.775 | 21-30 |
| yellows | 2.658 | 3-5 |
| reds | 0.025 |  |
| offsides | 9.333 | 3-4 |
| throwIns | 39.075 | 35-45 |
| corners | 9.55 | 9.5-10.6 |
| goalKicks | 21.308 |  |
| freeKicks | 32.708 |  |
| penalties | 0.4 |  |
| ballInPlay_min | 62.829 | 55-59 |

## Per real minute

```
{"shots":0.301,"simShots":0.434,"passes":9.819,"throwIns":0.434,"fouls":0.264,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.908 | 0.392 | 0.431 | 0.023 |
| box | 15.825 | 2.325 | 0.147 | 0.404 |
| out | 22.417 | 0.2 | 0.009 | 0.573 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 35312,
   "comp": 0.786
  },
  "10-20": {
   "n": 36580,
   "comp": 0.891
  },
  "20-32": {
   "n": 25270,
   "comp": 0.731
  },
  ">=32": {
   "n": 9020,
   "comp": 0.521
  }
 },
 "pressed": {
  "n": 84899,
  "comp": 0.773
 },
 "free": {
  "n": 21283,
  "comp": 0.842
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 54 / 71 / 55 / 66 / 58 / 69

## Results

```
{"draws":0.292,"nilNil":0.067,"homeWins":0.308,"awayWins":0.4,"homeGoals":1.375,"awayGoals":1.733}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":195.761,"sprintsPerRealMin":9.884,"walkShare":0.231,"over25kmhShare":0.157,"topKmhMean":35.176,"topKmhMax":44.888}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
