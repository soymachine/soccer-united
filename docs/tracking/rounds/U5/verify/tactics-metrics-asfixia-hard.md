# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 40 --preset asfixia --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 78 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 41.4 (+0) | 49.4 (+0) | 5.21 (+0) | 3.3 (+0) | 37.8 (+0) | 50.7 (+0) | 92 (+0) | 12.9 (+0) | 5.5 (+0) | 87.5 (+0) | 6.71 (+0) | 6.73 (+0) | 8.05 (+0) | 0.33 (+0) | 2.17 (+0) | 0.651 (+0) | 45 | 2.43 | 26.3 (+0) | 34.7 (+0) |
| base hard (equilibrado) | 42.9 (+0) | 49.4 (+0) | 7.14 (+0) | 3.2 (+0) | 43.4 (+0) | 51.1 (+0) | 99.7 (+0) | 12 (+0) | 3.9 (+0) | 88.7 (+0) | 6.59 (+0) | 7.33 (+0) | 7.75 (+0) | 0.63 (+0) | 2.17 (+0) | 0.636 (+0) | 55.8 | 2.2 | 26.2 (+0) | 34.9 (+0) |
| asfixia (hard) | 67.2 (+24.3) | 45 (-4.4) | 4.57 (-2.57) | 8.2 (+5) | 16 (-27.4) | 46.1 (-5) | 78.5 (-21.2) | 13.1 (+1.1) | 5.1 (+1.2) | 104.8 (+16.1) | 6.92 (+0.33) | 11.1 (+3.77) | 2.65 (-5.1) | 0.4 (-0.23) | 2.05 (-0.12) | 0.436 (-0.2) | 76.7 | 1.58 | 12 (-14.2) | 24.5 (-10.4) |

## Checks (§10.4)

- **asfixia** FAIL: ✓ PPDA ≤ 0.65× · ✓ high rec ≥ 1.6× · ✓ fouls ≤ 1.6× & ≤ 3.25/side · ✓ stamina ≤ −0.10 · ✗ offsides provoked ≥ 1.5× · ✗ goals/match 1.6–3.6 · ✗ points 30–70 %

Presets below 50 % of the points vs equilibrado: 0 (need ≥ 2).
