# Refcompare — scratch-s3

Render `docs/tracking/rounds/scratch-s3/refcompare/render.png` vs `ref/soccer_ref.png` (fixture `data/refscene.json`).

| metric | value | target | status |
|---|---|---|---|
| palette conformity | 100.00% | 100% | PASS |
| overall exact | 99.44% | — |  |
| grass exact | 99.97% | 100% | FAIL |
| lines exact (recall) | 100.00% | 100% | PASS |
| lines precision | 100.00% | 100% |  |
| lines F1 | 100.00% | 100% | PASS |
| D arc box exact | 100.00% | 100% | PASS |
| penalty spot exact | 100.00% | 100% | PASS |
| goal rows 218–255 (block) exact | 98.87% | ≥ 90% (final 95%) | PASS |
| shadow IoU | 0.7595 | ≥ 0.75 | PASS |
| sprite exact (mean) | 81.64% | ≥ 70% (final 85%) |  |
| sprite silhouette IoU (mean) | 0.8780 | ≥ 0.80 (final 0.90) |  |
| sprite shadow IoU (mean) | 0.6233 | ≥ 0.75 |  |
| histogram L1 | 0.0052 | → 0 |  |
| sprites passing (exact ≥ 70% and IoU ≥ 0.80) | 11 / 11 | 11 / 11 | |

Details: lines 974/974 (render line px 974, 0 where the ref has none), grass 74855/74878, D-arc pixel recall 100.00%, goal full rows 99.65%, shadow px ref 699 / render 823.

## Sprites

| figure | bbox | exact | silhouette IoU | shadow IoU | body px ref/render | note |
|---|---|---|---|---|---|---|
| obj00_white | [173, 4, 184, 17] | 91.67% | 0.9538 | 0.6667 | 63/64 |  |
| obj01_red | [30, 26, 41, 39] | 83.33% | 0.9077 | 0.6667 | 63/61 |  |
| obj02_red | [277, 40, 286, 54] | 84.00% | 0.8182 | 0.6316 | 55/65 |  |
| obj03_white | [206, 57, 217, 70] | 84.52% | 0.8551 | 0.5789 | 61/67 |  |
| obj04_red | [175, 82, 183, 96] | 81.48% | 0.8966 | 0.7000 | 54/56 |  |
| obj05_red | [140, 90, 152, 100] | 76.22% | 0.8545 | 0.7200 | 53/49 |  |
| obj06_red | [66, 112, 73, 126] | 83.33% | 0.9643 | 0.8000 | 55/55 |  |
| obj08_white | [4, 159, 15, 172] | 81.55% | 0.8551 | 0.5789 | 61/67 |  |
| obj09_white | [170, 160, 180, 173] | 75.97% | 0.8676 | 0.4444 | 61/66 |  |
| obj10_white | [116, 179, 126, 192] | 77.92% | 0.8676 | 0.4444 | 61/66 |  |
| obj13_keeper | [165, 195, 177, 208] | 78.02% | 0.8171 | 0.6250 | 73/76 |  |
| ball | [164, 188, 167, 191] | 100.00% | 1.0000 | n/a | 12/12 |  |

## Images

Diff heatmap (match = dimmed ref, red = mismatch, cyan = off-palette): `diff_x4.png`

![diff](diff_x4.png)

Ref | render | diff: ![side](side_by_side_x2.png)

Crops (ref | render | diff): `crops/obj00_white_x8.png`, `crops/obj01_red_x8.png`, `crops/obj02_red_x8.png`, `crops/obj03_white_x8.png`, `crops/obj04_red_x8.png`, `crops/obj05_red_x8.png`, `crops/obj06_red_x8.png`, `crops/obj08_white_x8.png`, `crops/obj09_white_x8.png`, `crops/obj10_white_x8.png`, `crops/obj13_keeper_x8.png`, `crops/ball_x8.png`, `crops/goal_x4.png`, `crops/dArc_x4.png`, `crops/spot_x8.png`
