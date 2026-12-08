# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 40 --preset bloque-bajo,cerrojo --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 89 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 41.4 (+0) | 49.4 (+0) | 5.21 (+0) | 3.3 (+0) | 37.8 (+0) | 50.7 (+0) | 92 (+0) | 12.9 (+0) | 5.5 (+0) | 87.5 (+0) | 6.71 (+0) | 6.73 (+0) | 8.05 (+0) | 0.33 (+0) | 2.17 (+0) | 0.651 (+0) | 45 | 2.43 | 26.3 (+0) | 34.7 (+0) |
| bloque-bajo | 28 (-13.4) | 56.6 (+7.2) | 10.39 (+5.18) | 1.6 (-1.7) | 56.6 (+18.8) | 39.3 (-11.4) | 59 (-33) | 15.4 (+2.5) | 14.7 (+9.2) | 82.5 (-5) | 7.43 (+0.72) | 2.48 (-4.25) | 10.63 (+2.58) | 0.08 (-0.25) | 1.1 (-1.07) | 0.689 (+0.038) | 23.3 | 1.51 | 22.5 (-3.8) | 29.9 (-4.8) |
| cerrojo | 29.7 (-11.7) | 59.6 (+10.2) | 9.44 (+4.23) | 2 (-1.3) | 45.9 (+8.1) | 40.5 (-10.2) | 62 (-30) | 14.1 (+1.2) | 11.9 (+6.4) | 84.9 (-2.6) | 7.99 (+1.28) | 3.75 (-2.98) | 7.98 (-0.07) | 0.03 (-0.3) | 1.13 (-1.04) | 0.696 (+0.045) | 26.7 | 1.55 | 22.2 (-4.1) | 30.6 (-4.1) |

## Checks (§10.4)

- **bloque-bajo** FAIL: ✓ line ≤ −10 m · ✓ PPDA ≥ 1.5× · ✓ own-third rec ≥ +10 pp · ✓ possession ≤ 47 % · ✗ DF–MF gap ≤ 14 m · ✗ goals/match 1.6–3.6 · ✗ points 30–70 %
- **cerrojo** FAIL: ✗ line ≤ −14 m · ✗ block (no FW) ≤ −8 m · ✗ shots against from > 18 m ≥ +10 pp · ✗ goals/match 1.6–3.6 · ✗ points 30–70 %

Presets below 50 % of the points vs equilibrado: 2 (need ≥ 2).
