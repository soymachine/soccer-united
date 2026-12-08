# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 80 --preset bloque-medio --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 99 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 42.7 (+0) | 50.1 (+0) | 5.44 (+0) | 3.2 (+0) | 37.3 (+0) | 50.3 (+0) | 92.2 (+0) | 12.7 (+0) | 5.1 (+0) | 89.5 (+0) | 6.62 (+0) | 6.68 (+0) | 6.88 (+0) | 0.29 (+0) | 2.15 (+0) | 0.638 (+0) | 43.8 | 2.92 | 26.4 (+0) | 35.1 (+0) |
| bloque-medio | 46.9 (+4.2) | 50.6 (+0.5) | 6.04 (+0.6) | 3.8 (+0.6) | 30.7 (-6.6) | 43.9 (-6.4) | 76.5 (-15.7) | 12.5 (-0.2) | 4.5 (-0.6) | 94.7 (+5.2) | 7.02 (+0.4) | 5.33 (-1.35) | 4.58 (-2.3) | 0.11 (-0.18) | 2.85 (+0.7) | 0.675 (+0.037) | 52.5 | 1.64 | 27.1 (+0.7) | 36.6 (+1.5) |

## Checks (§10.4)

- **bloque-medio** FAIL: ✗ PPDA ≥ 1.2× · ✗ line −2..−8 m · ✗ block (no FW) ≤ −4 m · ✓ DF–MF gap ≤ base + 4 m · ✓ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 0 (need ≥ 2).
