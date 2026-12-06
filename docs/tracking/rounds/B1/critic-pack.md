# Critic pack — round B1

Generated 2026-12-06T17:59:00.192Z in 53.8 s by `node tools/qa/critic-pack.mjs --round B1`. Previous round for deltas: none.

## 1. Refcompare (style critic)

Scene `ref`. Renderer: ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver).
Features rendered: pitch yes, characters no, props no, shadow no, ball no.

| metric | value (Δ vs prev) | target | status |
|---|---|---|---|
| palette conformity | 100.00% | 100% | PASS |
| overall exact | 96.85% | — |  |
| grass | 99.91% | 100% | FAIL |
| lines | 100.00% | 100% | PASS |
| D arc box | 100.00% | 100% | PASS |
| penalty spot | 100.00% | 100% | PASS |
| goal rows 218–255 | n/a | ≥ 90% (final 95%) | n/a |
| shadow IoU | n/a | ≥ 0.75 | n/a |
| sprite exact (mean) | n/a | ≥ 70% (final 85%) |  |
| sprite silhouette IoU (mean) | n/a | ≥ 0.80 (final 0.90) |  |
| sprite shadow IoU (mean) | n/a | ≥ 0.75 |  |
| histogram L1 | 0.058 | → 0 |  |
| sprites passing | 0 / 11 | 11 / 11 | |

Full table: [refcompare/score.md](refcompare/score.md).

![ref | render | diff](refcompare/side_by_side_x2.png)

Diff heatmap ×4: ![diff](refcompare/diff_x4.png)

Crops (ref | render | diff): [ball](refcompare/crops/ball_x8.png), [dArc](refcompare/crops/dArc_x4.png), [goal](refcompare/crops/goal_x4.png), [obj00_white](refcompare/crops/obj00_white_x8.png), [obj01_red](refcompare/crops/obj01_red_x8.png), [obj02_red](refcompare/crops/obj02_red_x8.png), [obj03_white](refcompare/crops/obj03_white_x8.png), [obj04_red](refcompare/crops/obj04_red_x8.png), [obj05_red](refcompare/crops/obj05_red_x8.png), [obj06_red](refcompare/crops/obj06_red_x8.png), [obj08_white](refcompare/crops/obj08_white_x8.png), [obj09_white](refcompare/crops/obj09_white_x8.png), [obj10_white](refcompare/crops/obj10_white_x8.png), [obj13_keeper](refcompare/crops/obj13_keeper_x8.png), [spot](refcompare/crops/spot_x8.png)

## 2. Shots (motion / design critics)

- **pitch_refcam** (`pitch`): ticks [0](shots/pitch_refcam_t0_x3.png)
- **pitch_pan** (`pitch`): ticks [0](shots/pitch_pan_t0_x3.png), [30](shots/pitch_pan_t30_x3.png), [60](shots/pitch_pan_t60_x3.png), [120](shots/pitch_pan_t120_x3.png); video [pitch_pan.mp4](shots/pitch_pan.mp4) (121 frames); deterministic re-capture: identical
- **pitch_centre** (`pitch`): ticks [0](shots/pitch_centre_t0_x3.png)
- **match** (`match`): n/a — scene 'match' failed to boot: unknown scene 'match'

![pitch_refcam](shots/pitch_refcam_t0_x3.png)

## 3. Performance (perf critic)

`perf: pitch (fallback pitch-pan) 1201 frames 59.9 fps | frame p95 16.78 ms | sim p95 0.005 ms [ok] | prep p95 0.115 ms [ok] | gpu p95 n/a [unmeasured] | draws max 3 [ok] | alloc ~2.4 B/frame (floor 0), 2 GCs [OVER] | long tasks 0 | heap Δ 1.07 MB`

| budget (§4.1) | limit | value | status |
|---|---|---|---|
| drawCalls | 20 | 3 | PASS |
| simMs (p95 per frame) | 1.5 | 0.005 | PASS |
| renderPrepMs (p95) | 1 | 0.115 | PASS |
| gpuMs (p95 sum of passes) | 2 | n/a | UNMEASURED — no EXT_disjoint_timer_query (headless/software) |
| allocs | 0 (+0 B slack; noise floor 0 B) | 2.4 bytes/frame (sync probe: median of 7 windows of gc() + 600 × step+render) | FAIL |

Budget verdict: **fail** (unmeasured: gpuMs)
- warning: scene=match unavailable (unknown scene 'match'); falling back to scene=pitch with a scripted camera pan (no sim/AI load)
- warning: software renderer (SwiftShader): frame rate and GPU time are not representative of real hardware

Raw numbers: [perf.json](perf.json).

## Tests

node --test: 90/90 pass, 0 fail (exit 0)

## Step timings

refscene 0.7 s · score 0.2 s · shots 4.4 s · perf 25.2 s · tests 23.3 s
