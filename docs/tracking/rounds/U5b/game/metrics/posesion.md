# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 80 --preset posesion --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 99 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 42.7 (+0) | 50.1 (+0) | 5.44 (+0) | 3.2 (+0) | 37.3 (+0) | 50.3 (+0) | 92.2 (+0) | 12.7 (+0) | 5.1 (+0) | 89.5 (+0) | 6.62 (+0) | 6.68 (+0) | 6.88 (+0) | 0.29 (+0) | 2.15 (+0) | 0.638 (+0) | 43.8 | 2.92 | 26.4 (+0) | 35.1 (+0) |
| posesion | 44.1 (+1.4) | 47 (-3.1) | 5.26 (-0.18) | 3.2 (+0) | 41.1 (+3.8) | 56.5 (+6.2) | 127.7 (+35.5) | 11.8 (-0.9) | 3.6 (-1.5) | 87.7 (-1.8) | 5.42 (-1.2) | 4.33 (-2.35) | 8.54 (+1.66) | 0.38 (+0.09) | 1.7 (-0.45) | 0.685 (+0.047) | 35.8 | 1.48 | 18.7 (-7.7) | 26 (-9.1) |

## Checks (§10.4)

- **posesion** FAIL: ✓ possession ≥ 54 % · ✗ pass length ≤ 0.9× · ✗ long % ≤ 0.6× · ✓ passes ≥ 1.2× · ✗ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 1 (need ≥ 2).
