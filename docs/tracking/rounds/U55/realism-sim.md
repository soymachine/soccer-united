# Realism probe (U25 / R0)

`node tools/qa/realism.mjs --sim --matches 120 --half 2700 --jobs 4 --round U55 --out docs/tracking/rounds/U55/realism-sim.md --quiet` — 120 matches, half 2700 s (clock ×1), pitch 68.047 × 109.928 m (×1).

## Gate (proportions, D-SIM-5)

| Ratio | Value | Real band | Pass |
|---|---|---|---|
| goalsPerShot | 0.128 | 0.09–0.13 | yes |
| onTargetPerShot | 0.415 | 0.3–0.4 | **no** |
| savesPerOnTarget | 0.752 | 0.65–0.75 | **no** |
| passCompletion | 0.774 | 0.78–0.86 | **no** |
| longBallShare | 0.099 | 0.08–0.16 | yes |
| foulsPerYellow | 6.142 | 4.5–7.5 | yes |
| setPieceGoalShare | 0.23 | 0.15–0.3 | yes |
| lateGoals | 115 in 60-90' vs 91 in 0-30' | more in the last third | yes |

Gate: 5/8.

## Totals per match (90 displayed minutes)

| Metric | Value | Real |
|---|---|---|
| goals | 2.642 | 2.6-2.9 (1990: ~2.1-2.5, UNVERIFIED) |
| attempts | 19.867 | 25-30 (shots of every kind) |
| attemptsInBox | 16.85 |  |
| attemptsOnTarget | 8.242 |  |
| shots | 33.775 | sim count: within 2 m of the mouth |
| onTarget | 10.158 | 8-10 |
| saves | 7.642 |  |
| passes | 886.008 | 850-945 |
| fouls | 20.575 | 21-30 |
| yellows | 3.35 | 3-5 |
| reds | 0.133 |  |
| offsides | 12.092 | 3-4 |
| throwIns | 40.2 | 35-45 |
| corners | 10.483 | 9.5-10.6 |
| goalKicks | 28.458 |  |
| freeKicks | 32.4 |  |
| penalties | 0.267 |  |
| ballInPlay_min | 62.009 | 55-59 |

## Per real minute

```
{"shots":0.221,"simShots":0.375,"passes":9.835,"throwIns":0.446,"fouls":0.228,"compression":1}
```

## Shot zones (per match; conversion)

| Zone | Shots | Goals | Conversion | Share |
|---|---|---|---|---|
| six | 0.775 | 0.392 | 0.505 | 0.023 |
| box | 12.833 | 1.9 | 0.148 | 0.38 |
| out | 20.167 | 0.183 | 0.009 | 0.597 |

## Passes

```
{
 "byLength_m": {
  "<10": {
   "n": 35274,
   "comp": 0.795
  },
  "10-20": {
   "n": 36390,
   "comp": 0.893
  },
  "20-32": {
   "n": 24156,
   "comp": 0.698
  },
  ">=32": {
   "n": 10501,
   "comp": 0.47
  }
 },
 "pressed": {
  "n": 83370,
  "comp": 0.76
 },
 "free": {
  "n": 22951,
  "comp": 0.826
 }
}
```

Goal minutes by 15' (0-15 … 75-90): 39 / 52 / 54 / 57 / 53 / 62

## Results

```
{"draws":0.3,"nilNil":0.092,"homeWins":0.358,"awayWins":0.342,"homeGoals":1.292,"awayGoals":1.35}
```

## Physical (outfield, open play)

```
{"metresPerRealMin":196.348,"sprintsPerRealMin":10.048,"walkShare":0.234,"over25kmhShare":0.158,"topKmhMean":35.415,"topKmhMax":43.565}
```

Not modelled: substitutions and injuries are not played in the CPU-vs-CPU match sim (manager layer only).
