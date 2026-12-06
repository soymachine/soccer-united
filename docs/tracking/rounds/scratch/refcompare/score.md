# Refcompare — scratch

Render `docs/tracking/rounds/scratch/refcompare/render.png` vs `ref/soccer_ref.png` (fixture `data/refscene.json`).

| metric | value | target | status |
|---|---|---|---|
| palette conformity | 100.00% | 100% | PASS |
| overall exact | 96.85% | — |  |
| grass exact | 99.91% | 100% | FAIL |
| lines exact (recall) | 100.00% | 100% | PASS |
| lines precision | 93.21% | 100% |  |
| lines F1 | 96.48% | 100% | FAIL |
| D arc box exact | 100.00% | 100% | PASS |
| penalty spot exact | 100.00% | 100% | PASS |
| goal rows 218–255 (block) exact | n/a | ≥ 90% (final 95%) | n/a |
| shadow IoU | n/a | ≥ 0.75 | n/a |
| sprite exact (mean) | n/a | ≥ 70% (final 85%) |  |
| sprite silhouette IoU (mean) | n/a | ≥ 0.80 (final 0.90) |  |
| sprite shadow IoU (mean) | n/a | ≥ 0.75 |  |
| histogram L1 | 0.0580 | → 0 |  |
| sprites passing (exact ≥ 70% and IoU ≥ 0.80) | 0 / 11 | 11 / 11 | |

Details: lines 974/974 (render line px 1045, 71 where the ref has none), grass 74807/74878, D-arc pixel recall 100.00%, goal full rows n/a, shadow px ref 699 / render 0.

## Sprites

| figure | bbox | exact | silhouette IoU | shadow IoU | body px ref/render | note |
|---|---|---|---|---|---|---|
| obj00_white | [173, 4, 184, 17] | n/a | n/a | n/a | 63/12 | characters pass missing (figure not rendered) |
| obj01_red | [30, 26, 41, 39] | n/a | n/a | n/a | 63/0 | characters pass missing (figure not rendered) |
| obj02_red | [277, 40, 286, 54] | n/a | n/a | n/a | 55/0 | characters pass missing (figure not rendered) |
| obj03_white | [206, 57, 217, 70] | n/a | n/a | n/a | 61/0 | characters pass missing (figure not rendered) |
| obj04_red | [175, 82, 183, 96] | n/a | n/a | n/a | 54/0 | characters pass missing (figure not rendered) |
| obj05_red | [140, 90, 152, 100] | n/a | n/a | n/a | 53/0 | characters pass missing (figure not rendered) |
| obj06_red | [66, 112, 73, 126] | n/a | n/a | n/a | 55/0 | characters pass missing (figure not rendered) |
| obj08_white | [4, 159, 15, 172] | n/a | n/a | n/a | 61/0 | characters pass missing (figure not rendered) |
| obj09_white | [170, 160, 180, 173] | n/a | n/a | n/a | 61/0 | characters pass missing (figure not rendered) |
| obj10_white | [116, 179, 126, 192] | n/a | n/a | n/a | 61/0 | characters pass missing (figure not rendered) |
| obj13_keeper | [165, 195, 177, 208] | n/a | n/a | n/a | 73/0 | characters pass missing (figure not rendered) |
| ball | [164, 188, 167, 191] | n/a | n/a | n/a | 12/0 | ball not rendered |

## Images

Diff heatmap (match = dimmed ref, red = mismatch, cyan = off-palette): `diff_x4.png`

![diff](diff_x4.png)

Ref | render | diff: ![side](side_by_side_x2.png)

Crops (ref | render | diff): `crops/obj00_white_x8.png`, `crops/obj01_red_x8.png`, `crops/obj02_red_x8.png`, `crops/obj03_white_x8.png`, `crops/obj04_red_x8.png`, `crops/obj05_red_x8.png`, `crops/obj06_red_x8.png`, `crops/obj08_white_x8.png`, `crops/obj09_white_x8.png`, `crops/obj10_white_x8.png`, `crops/obj13_keeper_x8.png`, `crops/ball_x8.png`, `crops/goal_x4.png`, `crops/dArc_x4.png`, `crops/spot_x8.png`
