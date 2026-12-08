# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 40 --preset contragolpe,ataque-total --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 90 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 41.4 (+0) | 49.4 (+0) | 5.21 (+0) | 3.3 (+0) | 37.8 (+0) | 50.7 (+0) | 92 (+0) | 12.9 (+0) | 5.5 (+0) | 87.5 (+0) | 6.71 (+0) | 6.73 (+0) | 8.05 (+0) | 0.33 (+0) | 2.17 (+0) | 0.651 (+0) | 45 | 2.43 | 26.3 (+0) | 34.7 (+0) |
| contragolpe | 34.5 (-6.9) | 56.7 (+7.3) | 6.6 (+1.39) | 2.7 (-0.6) | 43.6 (+5.8) | 39.1 (-11.6) | 60.7 (-31.3) | 14.4 (+1.5) | 12.4 (+6.9) | 89 (+1.5) | 7.69 (+0.98) | 4.22 (-2.51) | 9.78 (+1.73) | 0 (-0.33) | 1.73 (-0.44) | 0.688 (+0.037) | 29.2 | 1.78 | 24 (-2.3) | 30.8 (-3.9) |
| ataque-total | 50.5 (+9.1) | 46.1 (-3.3) | 4.12 (-1.09) | 4.8 (+1.5) | 32.7 (-5.1) | 49.2 (-1.5) | 82.2 (-9.8) | 14.4 (+1.5) | 9.5 (+4) | 93.5 (+6) | 6.7 (-0.01) | 6.5 (-0.23) | 6.05 (-2) | 1.08 (+0.75) | 2.88 (+0.71) | 0.47 (-0.181) | 65 | 1.61 | 19.8 (-6.5) | 28.3 (-6.4) |

## Checks (§10.4)

- **contragolpe** FAIL: ✗ FW depth ≥ +8 m · ✓ line ≤ −5 m · ✗ rec→shot ≤ 0.8× · ✓ possession ≤ 48 % · ✓ goals/match 1.6–3.6 · ✗ points 30–70 %
- **ataque-total** FAIL: ✗ shots ≥ 1.2× · ✗ shots against ≥ 1.1× · ✓ line ≥ +8 m · ✓ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 1 (need ≥ 2).
