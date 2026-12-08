# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 40 --preset presion-alta,posesion,juego-directo,bloque-medio --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 135 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 41.4 (+0) | 49.4 (+0) | 5.21 (+0) | 3.3 (+0) | 37.8 (+0) | 50.7 (+0) | 92 (+0) | 12.9 (+0) | 5.5 (+0) | 87.5 (+0) | 6.71 (+0) | 6.73 (+0) | 8.05 (+0) | 0.33 (+0) | 2.17 (+0) | 0.651 (+0) | 45 | 2.43 | 26.3 (+0) | 34.7 (+0) |
| presion-alta | 57.3 (+15.9) | 44.9 (-4.5) | 4.47 (-0.74) | 6.5 (+3.2) | 23.2 (-14.6) | 50.7 (+0) | 97.7 (+5.7) | 12.9 (+0) | 3.6 (-1.9) | 98.8 (+11.3) | 6.37 (-0.34) | 8.18 (+1.45) | 3.98 (-4.07) | 0.18 (-0.15) | 1.98 (-0.19) | 0.637 (-0.014) | 68.3 | 1.3 | 14.6 (-11.7) | 23.4 (-11.3) |
| posesion | 46.8 (+5.4) | 47 (-2.4) | 5.44 (+0.23) | 4.1 (+0.8) | 31.2 (-6.6) | 49.4 (-1.3) | 96.9 (+4.9) | 12.7 (-0.2) | 4.8 (-0.7) | 90.4 (+2.9) | 6.2 (-0.51) | 5.88 (-0.85) | 5.93 (-2.12) | 0.53 (+0.2) | 1.78 (-0.39) | 0.687 (+0.036) | 46.7 | 1.33 | 17.8 (-8.5) | 24.7 (-10) |
| juego-directo | 39.5 (-1.9) | 48.7 (-0.7) | 4.91 (-0.3) | 3.2 (-0.1) | 36.9 (-0.9) | 46.9 (-3.8) | 78.6 (-13.4) | 13.6 (+0.7) | 7.9 (+2.4) | 85 (-2.5) | 7.06 (+0.35) | 6.23 (-0.5) | 8.82 (+0.77) | 0.48 (+0.15) | 2.13 (-0.04) | 0.614 (-0.037) | 31.7 | 2.28 | 26.4 (+0.1) | 34.5 (-0.2) |
| bloque-medio | 39.5 (-1.9) | 50.1 (+0.7) | 5.97 (+0.76) | 2.2 (-1.1) | 38.4 (+0.6) | 45.5 (-5.2) | 84.6 (-7.4) | 12.2 (-0.7) | 4.9 (-0.6) | 87.3 (-0.2) | 7.13 (+0.42) | 4.18 (-2.55) | 6.48 (-1.57) | 0.15 (-0.18) | 2.7 (+0.53) | 0.664 (+0.013) | 39.2 | 1.88 | 23.5 (-2.8) | 30.4 (-4.3) |

## Checks (§10.4)

- **presion-alta** FAIL: ✓ line ≥ +6 m · ✗ PPDA ≤ 0.8× · ✓ high rec ≥ 1.3× · ✗ stamina ≤ −0.05 · ✗ offsides provoked ≥ 1.5× · ✗ goals/match 1.6–3.6 · ✓ points 30–70 %
- **posesion** FAIL: ✗ possession ≥ 54 % · ✗ pass length ≤ 0.9× · ✗ long % ≤ 0.6× · ✗ passes ≥ 1.2× · ✗ goals/match 1.6–3.6 · ✓ points 30–70 %
- **juego-directo** FAIL: ✗ pass length ≥ 1.15× · ✗ long % ≥ 1.5× · ✓ possession ≤ 48 % · ✓ goals/match 1.6–3.6 · ✓ points 30–70 %
- **bloque-medio** FAIL: ✗ PPDA ≥ 1.2× · ✗ line −2..−8 m · ✓ block (no FW) ≤ −4 m · ✗ DF–MF gap ≤ 14 m · ✓ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 3 (need ≥ 2).
