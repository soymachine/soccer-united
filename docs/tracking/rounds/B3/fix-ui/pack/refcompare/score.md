# Refcompare — B3/fix-ui/pack

Render `docs/tracking/rounds/B3/fix-ui/pack/refcompare/render.png` vs `ref/soccer_ref.png` (fixture `data/refscene.json`).

| metric | value | target | status |
|---|---|---|---|
| palette conformity | 100.00% (=) | 100% | PASS |
| overall exact | 99.62% (+0.09 pp) | — |  |
| grass exact | 99.99% (+0.01 pp) | 100% | FAIL |
| lines exact (recall) | 100.00% (=) | 100% | PASS |
| lines precision | 100.00% (=) | 100% |  |
| lines F1 | 100.00% (=) | 100% | PASS |
| D arc box exact | 100.00% (=) | 100% | PASS |
| penalty spot exact | 100.00% (=) | 100% | PASS |
| goal rows 218–255 (block) exact | 98.87% (=) | ≥ 90% (final 95%) | PASS |
| shadow IoU | 0.8410 (+0.016) | ≥ 0.75 | PASS |
| sprite exact (mean) | 87.30% (+4.13 pp) | ≥ 70% (final 85%) |  |
| sprite silhouette IoU (mean) | 0.8878 (+0.010) | ≥ 0.80 (final 0.90) |  |
| sprite shadow IoU (mean) | 0.7928 (+0.057) | ≥ 0.75 |  |
| histogram L1 | 0.0028 (-0.001) | → 0 |  |
| sprites passing (exact ≥ 70% and IoU ≥ 0.80) | 11 / 11 | 11 / 11 | |

Details: lines 974/974 (render line px 974, 0 where the ref has none), grass 74872/74878, D-arc pixel recall 100.00%, goal full rows 99.65%, shadow px ref 699 / render 783.

## Sprites

| figure | bbox | exact | silhouette IoU | shadow IoU | body px ref/render | note |
|---|---|---|---|---|---|---|
| obj00_white | [173, 4, 184, 17] | 94.64% | 0.9538 | 0.7500 | 63/64 |  |
| obj01_red | [30, 26, 41, 39] | 90.48% | 0.9091 | 0.9375 | 63/63 |  |
| obj02_red | [277, 40, 286, 54] | 84.00% | 0.8154 | 0.6316 | 55/63 |  |
| obj03_white | [206, 57, 217, 70] | 89.29% | 0.8507 | 0.8333 | 61/63 |  |
| obj04_red | [175, 82, 183, 96] | 79.26% | 0.8947 | 0.6667 | 54/54 |  |
| obj05_red | [140, 90, 152, 100] | 79.72% | 0.8393 | 0.8571 | 53/50 |  |
| obj06_red | [66, 112, 73, 126] | 89.17% | 0.9643 | 0.8571 | 55/55 |  |
| obj08_white | [4, 159, 15, 172] | 89.88% | 0.9062 | 0.9412 | 61/61 |  |
| obj09_white | [170, 160, 180, 173] | 86.36% | 0.9062 | 0.6667 | 61/61 |  |
| obj10_white | [116, 179, 126, 192] | 89.61% | 0.8657 | 0.7222 | 61/64 |  |
| obj13_keeper | [165, 195, 177, 208] | 87.91% | 0.8608 | 0.8571 | 73/74 |  |
| ball | [164, 188, 167, 191] | 100.00% | 1.0000 | n/a | 12/12 |  |

## Images

Diff heatmap (match = dimmed ref, red = mismatch, cyan = off-palette): `diff_x4.png`

![diff](diff_x4.png)

Ref | render | diff: ![side](side_by_side_x2.png)

Crops (ref | render | diff): `crops/obj00_white_x8.png`, `crops/obj01_red_x8.png`, `crops/obj02_red_x8.png`, `crops/obj03_white_x8.png`, `crops/obj04_red_x8.png`, `crops/obj05_red_x8.png`, `crops/obj06_red_x8.png`, `crops/obj08_white_x8.png`, `crops/obj09_white_x8.png`, `crops/obj10_white_x8.png`, `crops/obj13_keeper_x8.png`, `crops/ball_x8.png`, `crops/goal_x4.png`, `crops/dArc_x4.png`, `crops/spot_x8.png`
