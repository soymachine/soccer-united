# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 80 --preset ataque-total --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 90 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 42.7 (+0) | 50.1 (+0) | 5.44 (+0) | 3.2 (+0) | 37.3 (+0) | 50.3 (+0) | 92.2 (+0) | 12.7 (+0) | 5.1 (+0) | 89.5 (+0) | 6.62 (+0) | 6.68 (+0) | 6.88 (+0) | 0.29 (+0) | 2.15 (+0) | 0.638 (+0) | 43.8 | 2.92 | 26.4 (+0) | 35.1 (+0) |
| ataque-total | 45.5 (+2.8) | 45.7 (-4.4) | 4.63 (-0.81) | 3.8 (+0.6) | 45.7 (+8.4) | 51.4 (+1.1) | 82.3 (-9.9) | 14.8 (+2.1) | 11.7 (+6.6) | 88 (-1.5) | 6.19 (-0.43) | 6.36 (-0.32) | 10.94 (+4.06) | 1.16 (+0.87) | 2.35 (+0.2) | 0.45 (-0.188) | 47.1 | 1.83 | 20.4 (-6) | 28.6 (-6.5) |

## Checks (§10.4)

- **ataque-total** FAIL: ✗ shots ≥ 1.2× · ✓ shots against ≥ 1.1× · ✗ line ≥ +8 m · ✓ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 1 (need ≥ 2).
