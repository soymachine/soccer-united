# U5 tactics metrics

`node tools/qa/tactics-metrics.mjs --n 80 --preset contragolpe --vs equilibrado --offside on --difficulty normal` · halves 150 s · LARGE pitch · 100 s

Numbers are per match for the tested side; in brackets the difference from the same side in the base (equilibrado mirror, same seeds and teams).

| preset | line m | length m | PPDA | high rec | own-third rec % | poss % | passes | pass len m | long % | FW depth m | behind ball | shots | shots vs | offs provoked | fouls | stamina 90' | pts % | goals/match | DF–MF gap m (mid third) | block no FW m |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| base (equilibrado) | 42.7 (+0) | 50.1 (+0) | 5.44 (+0) | 3.2 (+0) | 37.3 (+0) | 50.3 (+0) | 92.2 (+0) | 12.7 (+0) | 5.1 (+0) | 89.5 (+0) | 6.62 (+0) | 6.68 (+0) | 6.88 (+0) | 0.29 (+0) | 2.15 (+0) | 0.638 (+0) | 43.8 | 2.92 | 26.4 (+0) | 35.1 (+0) |
| contragolpe | 37.2 (-5.5) | 73.7 (+23.6) | 9.14 (+3.7) | 3 (-0.2) | 39.5 (+2.2) | 38.6 (-11.7) | 57.6 (-34.6) | 17.2 (+4.5) | 18 (+12.9) | 108.1 (+18.6) | 7.3 (+0.68) | 6.36 (-0.32) | 5.46 (-1.42) | 0.1 (-0.19) | 1.33 (-0.82) | 0.678 (+0.04) | 55.4 | 2.34 | 31.4 (+5) | 39.2 (+4.1) |

## Checks (§10.4)

- **contragolpe** PASS: ✓ FW depth ≥ +8 m · ✓ line ≤ −5 m · ✓ rec→shot ≤ 0.8× · ✓ possession ≤ 48 % · ✓ goals/match 1.6–3.6 · ✓ points 30–70 %

Presets below 50 % of the points vs equilibrado: 0 (need ≥ 2).
