# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 80 --preset juego-directo --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 88 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 42.7 (+0) | 50.1 (+0) | 5.44 (+0) | 3.2 (+0) | 37.3 (+0) | 50.3 (+0) | 92.2 (+0) | 12.7 (+0) | 5.1 (+0) | 89.5 (+0) | 6.62 (+0) | 6.68 (+0) | 6.88 (+0) | 0.29 (+0) | 2.15 (+0) | 0.638 (+0) | 43.8 | 2.92 | 26.4 (+0) | 35.1 (+0) |
| juego-directo | 41 (-1.7) | 49.1 (-1) | 5.27 (-0.17) | 3.5 (+0.3) | 38.6 (+1.3) | 47.4 (-2.9) | 77.2 (-15) | 13.7 (+1) | 9 (+3.9) | 86.8 (-2.7) | 6.9 (+0.28) | 5.81 (-0.87) | 9.55 (+2.67) | 0.39 (+0.1) | 2.08 (-0.07) | 0.602 (-0.036) | 37.5 | 2.53 | 26.5 (+0.1) | 34.9 (-0.2) |

## Checks (§10.4)

- **juego-directo** FAIL: ✗ pass length ≥ 1.15× · ✓ long % ≥ 1.5× · ✓ possession ≤ 48 % · ✓ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 1 (need ≥ 2).
