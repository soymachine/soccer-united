# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 80 --half 2700 --jobs 4 --round U45 --out docs/tracking/rounds/U45/realism-sim.md --quiet` — 80 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.08 | 0.09–0.13 | **no** |
| onTargetPerShot | 0.41 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.817 | 0.65–0.75 | **no** |
| passCompletion | 0.783 | 0.78–0.86 | yes |
| longBallShare | 0.086 | 0.08–0.16 | yes |
| foulsPerYellow | 7.745 | 4.5–7.5 | **no** |
| setPieceGoalShare | 0.258 | 0.15–0.3 | yes |
| lateGoals | 72 in 60-90' vs 71 in 0-30' | more in the last third | yes |

Gate: 4/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.763 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 32.125 | 25-30 (shots of every kind) |
| attemptsInBox | 27.5 |  |
| attemptsOnTarget | 13.163 |  |
| shots | 43.05 | sim count: within 2 m of the mouth |
| onTarget | 14.45 | 8-10 |
| saves | 11.813 |  |
| passes | 882.713 | 850-945 |
| fouls | 22.75 | 21-30 |
| yellows | 2.938 | 3-5 |
| reds | 0.038 |  |
| offsides | 8.95 | 3-4 |
| throwIns | 37.713 | 35-45 |
| corners | 10.688 | 9.5-10.6 |
| goalKicks | 19.013 |  |
| freeKicks | 31.163 |  |
| penalties | 0.538 |  |
| ballInPlay_min | 63.89 | 55-59 |

## Per real minute

```
{"shots":0.357,"simShots":0.478,"passes":9.797,"throwIns":0.419,"fouls":0.252,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 1.25 | 0.513 | 0.41 | 0.029 |
| box | 19.763 | 1.8 | 0.091 | 0.459 |
| out | 22.038 | 0.163 | 0.007 | 0.512 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 23430,
   "comp": 0.787
  },
  "10-20": {
   "n": 23933,
   "comp": 0.887
  },
  "20-32": {
   "n": 17148,
   "comp": 0.723
  },
  ">=32": {
   "n": 6106,
   "comp": 0.528
  }
 },
 "pressed": {
  "n": 56234,
  "comp": 0.769
 },
 "free": {
  "n": 14383,
  "comp": 0.84
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 31 / 40 / 34 / 44 / 33 / 39

## Results

```
{"draws":0.238,"nilNil":0.075,"homeWins":0.338,"awayWins":0.425,"homeGoals":1.238,"awayGoals":1.525}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":195.236,"sprintsPerRealMin":9.836,"walkShare":0.234,"over25kmhShare":0.156,"topKmhMean":35.08,"topKmhMax":44.916}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
