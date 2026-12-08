# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 20 --preset all --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 108 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 40 (+0) | 49.3 (+0) | 5.04 (+0) | 3.4 (+0) | 35.6 (+0) | 49.5 (+0) | 92.6 (+0) | 12.6 (+0) | 4.9 (+0) | 86 (+0) | 6.72 (+0) | 5.5 (+0) | 6.25 (+0) | 0.4 (+0) | 1.9 (+0) | 0.647 (+0) | 35 | 2.6 |
| presion-alta | 62.5 (+22.5) | 48.5 (-0.8) | 3.57 (-1.47) | 8.2 (+4.8) | 12.2 (-23.4) | 52.3 (+2.8) | 97.3 (+4.7) | 12.6 (+0) | 3.4 (-1.5) | 107 (+21) | 6.35 (-0.37) | 10.85 (+5.35) | 2.5 (-3.75) | 0.5 (+0.1) | 2.9 (+1) | 0.565 (-0.082) | 93.3 | 2.4 |
| asfixia | 67.9 (+27.9) | 46.1 (-3.2) | 2.94 (-2.1) | 9.5 (+6.1) | 11.8 (-23.8) | 49.7 (+0.2) | 87.6 (-5) | 13.5 (+0.9) | 4.8 (-0.1) | 107.4 (+21.4) | 6.58 (-0.14) | 12.1 (+6.6) | 1.9 (-4.35) | 1.2 (+0.8) | 2.85 (+0.95) | 0.388 (-0.259) | 90 | 2.6 |
| bloque-medio | 41.2 (+1.2) | 50.5 (+1.2) | 6.89 (+1.85) | 3.2 (-0.2) | 35.5 (-0.1) | 47.3 (-2.2) | 88.6 (-4) | 12 (-0.6) | 3.9 (-1) | 88.9 (+2.9) | 6.92 (+0.2) | 6.05 (+0.55) | 6.85 (+0.6) | 0.2 (-0.2) | 2.55 (+0.65) | 0.687 (+0.04) | 35 | 2.65 |
| bloque-bajo | 35.2 (-4.8) | 54.3 (+5) | 8.64 (+3.6) | 2.8 (-0.6) | 37.5 (+1.9) | 40.4 (-9.1) | 64.6 (-28) | 14.6 (+2) | 11.5 (+6.6) | 87.3 (+1.3) | 7.58 (+0.86) | 3.95 (-1.55) | 5.15 (-1.1) | 0.25 (-0.15) | 1.75 (-0.15) | 0.691 (+0.044) | 21.7 | 1.8 |
| cerrojo | 32 (-8) | 58.6 (+9.3) | 7.84 (+2.8) | 2 (-1.4) | 39.4 (+3.8) | 44.1 (-5.4) | 69.9 (-22.7) | 13.8 (+1.2) | 8.7 (+3.8) | 85.8 (-0.2) | 7.87 (+1.15) | 4.65 (-0.85) | 6.65 (+0.4) | 0.05 (-0.35) | 1.3 (-0.6) | 0.685 (+0.038) | 48.3 | 1.8 |
| posesion | 42.6 (+2.6) | 46.6 (-2.7) | 4.47 (-0.57) | 3.3 (-0.1) | 41.7 (+6.1) | 56 (+6.5) | 128.9 (+36.3) | 11.1 (-1.5) | 2.9 (-2) | 85.7 (-0.3) | 5.57 (-1.15) | 2.55 (-2.95) | 7.3 (+1.05) | 0.4 (+0) | 2.6 (+0.7) | 0.72 (+0.073) | 41.7 | 1.05 |
| juego-directo | 40.2 (+0.2) | 49.1 (-0.2) | 5.16 (+0.12) | 3.6 (+0.2) | 40.9 (+5.3) | 48.3 (-1.2) | 81.9 (-10.7) | 14 (+1.4) | 8.4 (+3.5) | 86.1 (+0.1) | 7.14 (+0.42) | 5.5 (+0) | 7 (+0.75) | 0.25 (-0.15) | 2 (+0.1) | 0.615 (-0.032) | 25 | 1.95 |
| contragolpe | 40.4 (+0.4) | 56.1 (+6.8) | 6.68 (+1.64) | 3.8 (+0.4) | 32.6 (-3) | 41.3 (-8.2) | 65.7 (-26.9) | 14.4 (+1.8) | 10.2 (+5.3) | 93.6 (+7.6) | 7.57 (+0.85) | 5.3 (-0.2) | 5.6 (-0.65) | 0.1 (-0.3) | 1.8 (-0.1) | 0.683 (+0.036) | 40 | 2 |
| ataque-total | 53.6 (+13.6) | 46.1 (-3.2) | 3.45 (-1.59) | 7.9 (+4.5) | 23.9 (-11.7) | 50.4 (+0.9) | 80.5 (-12.1) | 14.4 (+1.8) | 8.5 (+3.6) | 96.4 (+10.4) | 6.68 (-0.04) | 7.5 (+2) | 6.15 (-0.1) | 1.05 (+0.65) | 2.7 (+0.8) | 0.477 (-0.17) | 75 | 1.6 |

## Checks (§10.4)

- **presion-alta** FAIL: ✓ line ≥ +6 m · ✓ PPDA ≤ 0.8× · ✓ high rec ≥ 1.3× · ✓ stamina ≤ −0.05 · ✗ offsides provoked ≥ 1.5× · ✓ goals/match 1.6–3.6 (×90/5 min scaled) · ✗ points 30–70 %
- **asfixia** FAIL: ✓ PPDA ≤ 0.65× · ✓ high rec ≥ 1.6× · ✓ fouls ≤ 1.6× & ≤ 3.25/side · ✓ stamina ≤ −0.10 · ✓ offsides provoked ≥ 1.5× · ✓ goals/match 1.6–3.6 (×90/5 min scaled) · ✗ points 30–70 %
- **bloque-medio** FAIL: ✓ PPDA ≥ 1.2× · ✗ line −2..−8 m · ✗ length ≤ −4 m · ✓ goals/match 1.6–3.6 (×90/5 min scaled) · ✓ points 30–70 %
- **bloque-bajo** FAIL: ✗ line ≤ −10 m · ✓ PPDA ≥ 1.5× · ✗ own-third rec ≥ +10 pp · ✓ possession ≤ 47 % · ✓ goals/match 1.6–3.6 (×90/5 min scaled) · ✗ points 30–70 %
- **cerrojo** FAIL: ✗ line ≤ −14 m · ✗ length ≤ −8 m · ✗ shots against from > 18 m ≥ +10 pp · ✓ goals/match 1.6–3.6 (×90/5 min scaled) · ✓ points 30–70 %
- **posesion** PASS: ✓ possession ≥ 54 % · ✓ pass length ≤ 0.9× · ✓ long % ≤ 0.6× · ✓ passes ≥ 1.2× · ✓ goals/match 1.6–3.6 (×90/5 min scaled) · ✓ points 30–70 %
- **juego-directo** FAIL: ✗ pass length ≥ 1.15× · ✓ long % ≥ 1.5× · ✗ possession ≤ 48 % · ✓ goals/match 1.6–3.6 (×90/5 min scaled) · ✗ points 30–70 %
- **contragolpe** FAIL: ✗ FW depth ≥ +8 m · ✗ line ≤ −5 m · ✗ rec→shot ≤ 0.8× · ✓ possession ≤ 48 % · ✓ goals/match 1.6–3.6 (×90/5 min scaled) · ✓ points 30–70 %
- **ataque-total** FAIL: ✓ shots ≥ 1.2× · ✗ shots against ≥ 1.1× · ✓ line ≥ +8 m · ✓ goals/match 1.6–3.6 (×90/5 min scaled) · ✗ points 30–70 %

Presets below 50 % of the points vs equilibrado: 6 (need ≥ 2).
