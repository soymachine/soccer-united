# Critic pack — round B3

Generated 2026-12-06T22:02:33.602Z in 151.5 s by `node tools/qa/critic-pack.mjs --round B3`. Previous round for deltas: `B2`.

## 1. Refcompare (style critic)

Scene `ref`. Renderer: ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver).
Features rendered: pitch yes, characters yes, props yes, shadow yes, ball yes.

| metric | value (Δ vs prev) | target | status |
|---|---|---|---|
| palette conformity | 100.00% (=) | 100% | PASS |
| overall exact | 99.62% (+0.09 pp) | — |  |
| grass | 99.99% (+0.01 pp) | 100% | FAIL |
| lines | 100.00% (=) | 100% | PASS |
| D arc box | 100.00% (=) | 100% | PASS |
| penalty spot | 100.00% (=) | 100% | PASS |
| goal rows 218–255 | 98.87% (=) | ≥ 90% (final 95%) | PASS |
| shadow IoU | 0.841 (+0.016) | ≥ 0.75 | PASS |
| sprite exact (mean) | 87.30% (+4.13 pp) | ≥ 70% (final 85%) |  |
| sprite silhouette IoU (mean) | 0.888 (+0.010) | ≥ 0.80 (final 0.90) |  |
| sprite shadow IoU (mean) | 0.793 (+0.057) | ≥ 0.75 |  |
| histogram L1 | 0.003 (-0.001) | → 0 |  |
| sprites passing | 11 / 11 | 11 / 11 | |

Full table: [refcompare/score.md](refcompare/score.md).

![ref | render | diff](refcompare/side_by_side_x2.png)

Diff heatmap ×4: ![diff](refcompare/diff_x4.png)

Crops (ref | render | diff): [ball](refcompare/crops/ball_x8.png), [dArc](refcompare/crops/dArc_x4.png), [goal](refcompare/crops/goal_x4.png), [obj00_white](refcompare/crops/obj00_white_x8.png), [obj01_red](refcompare/crops/obj01_red_x8.png), [obj02_red](refcompare/crops/obj02_red_x8.png), [obj03_white](refcompare/crops/obj03_white_x8.png), [obj04_red](refcompare/crops/obj04_red_x8.png), [obj05_red](refcompare/crops/obj05_red_x8.png), [obj06_red](refcompare/crops/obj06_red_x8.png), [obj08_white](refcompare/crops/obj08_white_x8.png), [obj09_white](refcompare/crops/obj09_white_x8.png), [obj10_white](refcompare/crops/obj10_white_x8.png), [obj13_keeper](refcompare/crops/obj13_keeper_x8.png), [spot](refcompare/crops/spot_x8.png)

## 2. Shots (motion / design critics)

- **pitch_refcam** (`pitch`): ticks [0](shots/pitch_refcam_t0_x3.png)
- **pitch_pan** (`pitch`): ticks [0](shots/pitch_pan_t0_x3.png), [30](shots/pitch_pan_t30_x3.png), [60](shots/pitch_pan_t60_x3.png), [120](shots/pitch_pan_t120_x3.png); video [pitch_pan.mp4](shots/pitch_pan.mp4) (121 frames); deterministic re-capture: identical
- **pitch_centre** (`pitch`): ticks [0](shots/pitch_centre_t0_x3.png)
- **match** (`match`): ticks [0](shots/match_t0_x3.png), [300](shots/match_t300_x3.png), [900](shots/match_t900_x3.png); video [match.mp4](shots/match.mp4) (301 frames)

![pitch_refcam](shots/pitch_refcam_t0_x3.png)

## 3. Performance (perf critic)

`perf: match 1190 frames 59.2 fps | frame p95 21.01 ms | sim p95 0.26 ms [ok] | prep p95 2.72 ms [OVER] | gpu p95 n/a [unmeasured] | draws max 7 [ok] | alloc ~1292.5 B/frame (floor 16), 21 GCs [OVER] | long tasks 0 | heap Δ 2.56 MB`

| budget (§4.1) | limit | value | status |
|---|---|---|---|
| drawCalls | 20 | 7 | PASS |
| simMs (p95 per frame) | 1.5 | 0.26 | PASS |
| renderPrepMs (p95) | 1 | 2.72 | FAIL |
| gpuMs (p95 sum of passes) | 2 | n/a | UNMEASURED — no EXT_disjoint_timer_query (headless/software) |
| allocs | 0 (+8 B slack; noise floor 16 B) | 1276.5 bytes/frame (sync probe: median of 7 GC-free windows of gc() + 60 × step+render) | FAIL |

Budget verdict: **fail** (unmeasured: gpuMs)

Δ vs previous round: fps -0.5, frameMsP95 -0.135, simMsP95 +0.005, renderPrepMsP95 -0.505, gpuMsP95 n/a, drawCallsMax +1, allocBytesPerFrame -1236.4
- warning: software renderer (SwiftShader): frame rate and GPU time are not representative of real hardware

Raw numbers: [perf.json](perf.json).

## Tests

node --test: 273/276 pass, 1 fail (exit 1)

## Step timings

refscene 1.2 s · score 0.3 s · shots 14.4 s · perf 24.9 s · tests 110.8 s
