# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 80 --preset bloque-bajo --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 100 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 42.7 (+0) | 50.1 (+0) | 5.44 (+0) | 3.2 (+0) | 37.3 (+0) | 50.3 (+0) | 92.2 (+0) | 12.7 (+0) | 5.1 (+0) | 89.5 (+0) | 6.62 (+0) | 6.68 (+0) | 6.88 (+0) | 0.29 (+0) | 2.15 (+0) | 0.638 (+0) | 43.8 | 2.92 | 26.4 (+0) | 35.1 (+0) |
| bloque-bajo | 29.9 (-12.8) | 75.4 (+25.3) | 14.68 (+9.24) | 1.7 (-1.5) | 54.6 (+17.3) | 40.5 (-9.8) | 72.1 (-20.1) | 15.3 (+2.6) | 10.8 (+5.7) | 103.3 (+13.8) | 6.85 (+0.23) | 4.29 (-2.39) | 6.54 (-0.34) | 0.1 (-0.19) | 1.01 (-1.14) | 0.704 (+0.066) | 35.8 | 2.12 | 29 (+2.6) | 37.3 (+2.2) |

## Checks (§10.4)

- **bloque-bajo** PASS: ✓ line ≤ −10 m · ✓ PPDA ≥ 1.5× · ✓ own-third rec ≥ +10 pp · ✓ possession ≤ 47 % · ✓ DF–MF gap ≤ base + 4 m · ✓ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 1 (need ≥ 2).
