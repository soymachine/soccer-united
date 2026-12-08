# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 40 --preset asfixia,bloque-medio --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 114 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 41.4 (+0) | 49.4 (+0) | 5.21 (+0) | 3.3 (+0) | 37.8 (+0) | 50.7 (+0) | 92 (+0) | 12.9 (+0) | 5.5 (+0) | 87.5 (+0) | 6.71 (+0) | 6.73 (+0) | 8.05 (+0) | 0.33 (+0) | 2.17 (+0) | 0.651 (+0) | 45 | 2.43 | 26.3 (+0) | 34.7 (+0) |
| base hard (equilibrado) | 41.4 (+0) | 49.4 (+0) | 5.21 (+0) | 3.3 (+0) | 37.8 (+0) | 50.7 (+0) | 92 (+0) | 12.9 (+0) | 5.5 (+0) | 87.5 (+0) | 6.71 (+0) | 6.73 (+0) | 8.05 (+0) | 0.33 (+0) | 2.17 (+0) | 0.651 (+0) | 45 | 2.43 | 26.3 (+0) | 34.7 (+0) |
| asfixia (hard) | 65.2 (+23.8) | 45.1 (-4.3) | 3.78 (-1.43) | 8.5 (+5.2) | 17 (-20.8) | 46.3 (-4.4) | 80.1 (-11.9) | 13 (+0.1) | 5 (-0.5) | 103 (+15.5) | 6.84 (+0.13) | 10.07 (+3.34) | 2.35 (-5.7) | 0.35 (+0.02) | 2.25 (+0.08) | 0.428 (-0.223) | 84.2 | 1.78 | 12.2 (-14.1) | 24.2 (-10.5) |
| bloque-medio | 39.5 (-1.9) | 50.1 (+0.7) | 5.97 (+0.76) | 2.2 (-1.1) | 38.4 (+0.6) | 45.5 (-5.2) | 84.6 (-7.4) | 12.2 (-0.7) | 4.9 (-0.6) | 87.3 (-0.2) | 7.13 (+0.42) | 4.18 (-2.55) | 6.48 (-1.57) | 0.15 (-0.18) | 2.7 (+0.53) | 0.664 (+0.013) | 39.2 | 1.88 | 23.5 (-2.8) | 30.4 (-4.3) |

## Checks (§10.4)

- **asfixia** FAIL: ✗ PPDA ≤ 0.65× · ✓ high rec ≥ 1.6× · ✓ fouls ≤ 1.6× & ≤ 3.25/side · ✓ stamina ≤ −0.10 · ✗ offsides provoked ≥ 1.5× · ✓ goals/match 1.6–3.6 · ✗ points 30–70 %
- **bloque-medio** FAIL: ✗ PPDA ≥ 1.2× · ✗ line −2..−8 m · ✓ block (no FW) ≤ −4 m · ✗ DF–MF gap ≤ 14 m · ✓ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 1 (need ≥ 2).
