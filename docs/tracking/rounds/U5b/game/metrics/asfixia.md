# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 80 --preset asfixia --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 151 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 42.7 (+0) | 50.1 (+0) | 5.44 (+0) | 3.2 (+0) | 37.3 (+0) | 50.3 (+0) | 92.2 (+0) | 12.7 (+0) | 5.1 (+0) | 89.5 (+0) | 6.62 (+0) | 6.68 (+0) | 6.88 (+0) | 0.29 (+0) | 2.15 (+0) | 0.638 (+0) | 43.8 | 2.92 | 26.4 (+0) | 35.1 (+0) |
| base hard (equilibrado) | 44.2 (+0) | 49.8 (+0) | 7.03 (+0) | 2.9 (+0) | 41.5 (+0) | 50.4 (+0) | 96.4 (+0) | 12.2 (+0) | 4.3 (+0) | 90.6 (+0) | 6.58 (+0) | 7.28 (+0) | 8.4 (+0) | 0.4 (+0) | 1.79 (+0) | 0.635 (+0) | 45.4 | 2.57 | 26.3 (+0) | 35.3 (+0) |
| asfixia (hard) | 58.1 (+13.9) | 46.5 (-3.3) | 4.98 (-2.05) | 5.6 (+2.7) | 35.2 (-6.3) | 48.4 (-2) | 82.9 (-13.5) | 13.7 (+1.5) | 7.5 (+3.2) | 97.3 (+6.7) | 6.19 (-0.39) | 10.26 (+2.98) | 7.14 (-1.26) | 0.71 (+0.31) | 2.19 (+0.4) | 0.371 (-0.264) | 60.8 | 1.26 | 17.6 (-8.7) | 31.5 (-3.8) |

## Checks (§10.4)

- **asfixia** FAIL: ✗ PPDA ≤ 0.65× · ✓ high rec ≥ 1.6× · ✓ fouls ≤ 1.6× & ≤ 3.25/side · ✓ stamina ≤ −0.10 · ✓ offsides provoked ≥ 1.5× · ✗ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 0 (need ≥ 2).
