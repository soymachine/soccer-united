# Academies (U25 / R0)

`node tools/qa/academy.mjs --seeds 12` — CPU on both sides, team 0 attacks; window 6–10 s from the hand-over or the restart. Rates over 12 seeds (after the throwIn.toMate fix; before it throw_own was out untouched 0.30, kept 0.60 over 30 seeds).

```
three_v_one  n 12 | restarted 1 | shot 0.58 | goal 0.42 | lost 0.08 | out 0.17 (untouched 0) | kept null | box 0.83
counter      n 12 | restarted 1 | shot 0.25 | goal 0.17 | lost 0.58 | out 0 (untouched 0) | kept null | box 0.25
corner       n 12 | restarted 1 | shot 0.92 | goal 0.08 | lost 0.08 | out 0.17 (untouched 0) | kept 0.08 | box 1
throw_own    n 12 | restarted 1 | shot 0 | goal 0 | lost 0.33 | out 0.17 (untouched 0.08) | kept 0.92 | box 0
```
