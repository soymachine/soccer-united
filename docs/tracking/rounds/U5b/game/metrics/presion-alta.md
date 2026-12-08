# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 80 --preset presion-alta --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 104 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 42.7 (+0) | 50.1 (+0) | 5.44 (+0) | 3.2 (+0) | 37.3 (+0) | 50.3 (+0) | 92.2 (+0) | 12.7 (+0) | 5.1 (+0) | 89.5 (+0) | 6.62 (+0) | 6.68 (+0) | 6.88 (+0) | 0.29 (+0) | 2.15 (+0) | 0.638 (+0) | 43.8 | 2.92 | 26.4 (+0) | 35.1 (+0) |
| presion-alta | 53.6 (+10.9) | 44.7 (-5.4) | 4.83 (-0.61) | 4.8 (+1.6) | 37.2 (-0.1) | 51 (+0.7) | 95.6 (+3.4) | 13.2 (+0.5) | 5.4 (+0.3) | 94.7 (+5.2) | 6.03 (-0.59) | 7.78 (+1.1) | 7.34 (+0.46) | 0.75 (+0.46) | 2 (-0.15) | 0.547 (-0.091) | 52.5 | 1.44 | 15.4 (-11) | 25.2 (-9.9) |

## Checks (§10.4)

- **presion-alta** FAIL: ✓ line ≥ +6 m · ✗ PPDA ≤ 0.8× · ✓ high rec ≥ 1.3× · ✓ stamina ≤ −0.05 · ✓ offsides provoked ≥ 1.5× · ✗ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 0 (need ≥ 2).
