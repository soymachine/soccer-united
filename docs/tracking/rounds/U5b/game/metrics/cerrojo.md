# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 80 --preset cerrojo --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 102 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 42.7 (+0) | 50.1 (+0) | 5.44 (+0) | 3.2 (+0) | 37.3 (+0) | 50.3 (+0) | 92.2 (+0) | 12.7 (+0) | 5.1 (+0) | 89.5 (+0) | 6.62 (+0) | 6.68 (+0) | 6.88 (+0) | 0.29 (+0) | 2.15 (+0) | 0.638 (+0) | 43.8 | 2.92 | 26.4 (+0) | 35.1 (+0) |
| cerrojo | 28 (-14.7) | 79 (+28.9) | 15.48 (+10.04) | 1.5 (-1.7) | 55.4 (+18.1) | 41.1 (-9.2) | 72.5 (-19.7) | 15.1 (+2.4) | 11.7 (+6.6) | 102.6 (+13.1) | 7.23 (+0.61) | 3.53 (-3.15) | 6.01 (-0.87) | 0.01 (-0.28) | 0.8 (-1.35) | 0.725 (+0.087) | 40 | 1.38 | 28.9 (+2.5) | 37 (+1.9) |

## Checks (§10.4)

- **cerrojo** FAIL: ✓ line ≤ −14 m · ✗ block (no FW) ≤ −8 m · ✗ shots against from > 18 m ≥ +10 pp · ✗ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 1 (need ≥ 2).
