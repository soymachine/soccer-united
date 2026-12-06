# B2 — render half (S2 characters, S3 props/shadows/ball, S4b anim runtime): final verification

_2026-12-06, B2r-verify. Review only, no `src/` changes. Headless Chromium on SwiftShader (software GL), so fps/GPU
numbers are not representative of real hardware. The host was shared with the concurrent b2-game workflow._

## Summary

The render half of B2 meets every S2, S3 and S4b round-1 gate that has a hard number, with three exceptions:

1. Per-sprite shadow IoU is 0.735. The target is 0.75.
2. Figure height is 14 rows in a few facings and keys. The target is 12–13.
3. The drawn N/S jog foot drift is 1.0 px. World space meets the target, and a todo is open for the drawn value.

Since B1:

- The ref scene went from pitch only to the full scene: 11/11 sprites pass, the goal is drawn, shadows and the ball
  are drawn. Overall exact went from 96.85 % to 99.53 %.
- No B1 metric went down. Palette, lines, D arc and spot are still 100 %. Grass went from 99.91 % to 99.98 %.
- On the same pitch scene, the frame budget still passes. The steady-state allocation from the render passes is 0.

The match scene still draws no players. The `view/match` hook is B3 work, so match-scene perf numbers include the sim
and the debug overlay but no characters. The 22-figure render load was measured with `tools/qa/perf-chars.mjs`.

## Commands run

| command | result |
|---|---|
| `node --test` | **228 tests: 224 pass, 0 fail, 4 todo**, 38.1 s |
| `node tools/qa/critic-pack.mjs --round B2 --prev-round B1` | 44.2 s (S9 < 2 min). Wrote `critic-pack.{md,json}`, `refcompare/`, `shots/` and `perf.json` |
| `node tools/qa/refscene.mjs` re-render vs pack render | 0 px differ (deterministic) |
| `node tools/qa/perf-chars.mjs --seconds 20` | `perf-chars-verify.json` |
| `node tools/qa/perf.mjs --scene pitch --seconds 15` | same-scene comparison with B1 |
| `node tools/qa/motion-metrics.mjs` | `motion/motion-metrics-verify.json` |
| `node tools/qa/facings.mjs --round B2` | `style/facings.json` (unchanged vs the style critic) |

The 4 todos:

- AI dribble difficulty order (b2-game).
- Sim + AI zero allocation per tick (b2-game).
- Jog drawn N/S foot slide ≤ 0.5 px (render, see S4b).
- `perf-critic-b2` renderer.frame ≤ 8 B. **This todo is stale.** The per-pass probe now shows 0 net for every pass.
  The todo can be flipped once the frame-only warm-up is excluded (see carry-over).

## Metrics vs acceptance (SYNTHESIS §8, round-1 gates)

### S2 Characters

| criterion | target (round 1 / final) | B2 value | status |
|---|---|---|---|
| sprites passing | 11 / 11 | 11 / 11 | PASS |
| sprite exact (mean) | ≥ 70 % / ≥ 85 % | 83.17 % (min obj05 slide 76.2 %, max obj00 92.9 %) | PASS (final: FAIL) |
| silhouette IoU (mean) | ≥ 0.80 / ≥ 0.90 | 0.878 (min obj02 0.818) | PASS (final: FAIL) |
| heights 12–13 px | 12–13 rows | idle: 13 rows except W and NW, which are 14. Run: 12–14 rows, with 10 of 64 key/facing combinations at 14 rows (N, NW and NE at keys 2, 3, 6, 7) | PARTIAL |
| no flicker across 8 facings | ≤ 1 px per yaw step | 1 distinct mask over ±20° at each of the 8 steps | PASS |
| palette | 100 % | 100 % | PASS |

### S3 Props, light, shadows, ball

| criterion | target | B2 value | status |
|---|---|---|---|
| goal rows 218–255 exact | ≥ 90 % / final ≥ 95 % | 98.87 % (42 of 3724 px off: side-net shadow mesh) | PASS (final too) |
| player shadow IoU | ≥ 0.75 | whole frame 0.825 (shadow px ref 699 / render 790); per-sprite mean 0.735 (6 of 11 below 0.75, min 0.632) | PASS (whole frame) / FAIL (per sprite) |
| ball 4×4 at rest | exact | 12 / 12 px, 100 % | PASS |
| net shadow 2×2 pattern | present | `s3-props` test passes | PASS |
| airborne ball shadow offset | `round(0.55·z·SX)` px | GPU test passes | PASS |

### S4b Anim runtime

| criterion | target | B2 value | status |
|---|---|---|---|
| foot slide at a jog | ≤ 0.5 px per stance | world ≤ 0.01 px in all 8 facings at 1–2.3 m/s (test passes). Drawn: E/W 0, diagonals 0.5–1.03, N/S 1.0 px (was 1.0–1.9) | PASS world / todo drawn |
| kick contact | ≤ 1 px from the ball at the kick tick | 3-D boot–ball gap 0.00 px for shot and pass in all 8 facings. Drawn boot vs drawn ball centre: 0.19–2.59 px; worst is pass S 2.59 and SE 2.43 | PASS (3-D) / note (drawn) |
| crossfades without pops | ≤ 30° joint delta per frame | test passes for every locomotion speed into every clip and back | PASS |
| front/back run poses vs ref | S2 thresholds | the run figures obj 1, 3, 8, 9, 10 pass at 77.9–88.7 % exact and IoU 0.855–0.908 | PASS |
| animator allocation | 0 B (+8 B slack) | anim update 0 net, pose 0 net. 22 animators + `cv.pose` together: 33 B/frame net | PASS (marginal) |

Other motion numbers (motion-metrics):

- Throw-in hands are 1.2–2.0 rows above the head.
- Lean head shift is ≤ 0.37 px.
- Run skate at 4.5 m/s is 0.45–1.98 px drawn and ≤ 0.26 px world.
- Dive pelvis reaches 1.05 m (rest 0.70).

### Performance (render side)

| measure | budget | B1 (pitch) | B2 pitch, same scene | B2 22 figures (perf-chars) |
|---|---|---|---|---|
| fps | 60 | 59.9 | 60.0 | 59.1 |
| render prep p95 | 1 ms | 0.115 | 0.14 | tight-loop prep total p95 0.57. In-page p95 1.6 ms under host load (the critic-pack match run gave 3.2 ms, sim + debug overlay included) |
| draw calls | 20 | 3 | 3 | 7. The characters pass is 1 instanced draw for 22 figures |
| allocation per pass (net of the 16 B floor) | 0 + 8 B | 2.4 B (floor 0) | 0 | 0 for each of the 7 passes. `frame()` alone 414 B median (JIT warm-up, per B2-fix-render). Sim step 2.0 kB (b2-game) |
| context loss ×3 | no leak | — | — | 21 → 21 resources, same image hash |

## Pass/fail

- **S2: PASS at round 1.** Open: heights at 14 rows in some facings, and the final 0.90 / 85 % gate.
- **S3: PASS**, except per-sprite shadow IoU at 0.735 against 0.75.
- **S4b: PASS** on its own criteria. Open: drawn N/S drift and the drawn kick gap.
- **Regressions vs B1: none.** The refscene went up on every shared metric. The pitch-scene perf is the same, and the
  allocation went from 2.4 B to 0 net.
- **Match-scene budget verdict: fail.** The causes are the sim allocation of about 2.5 kB/frame (b2-game) and the prep
  p95 of 3.2 ms with the debug overlay under host load. This is not a render regression.

## Carry-over to B3

1. **Front-view row budget refit** (`charfit pose` with a row-budget term) for `src/scenes/ref-poses.js`: a sock row,
   1-row boots and a 3-row shirt. This is the main lever for the final 85 % / 0.90 gate.
2. **Sprite fixes:**
   - obj05 slide raised leg (76.2 %).
   - Keeper legs.
   - obj02 arm bar.
   - obj06 is 1 px to the left.
   - Missing hands on the front run.
   - Hair cap on the shaded cheek.
3. **Per-sprite shadow IoU** is 0.735. Player shadows are about 13 % too many px (790 vs 699) and extend about 1 row
   too far.
4. **Goal side-net shadow** needs a 4-periodic mesh pattern, because bayer2 cannot express the ref. This is the last
   42 px of the goal block.
5. **Heights and widths:**
   - Idle W/NW is 14 rows.
   - N/NW/NE run keys are 14 rows.
   - Run width is up to 11 px (spec 8–9).
   - The idle profile torso is 3 px wide.
6. **Drawn foot drift (N/S jog, 1.0 px) and drawn kick gap (S/SE pass, up to 2.6 px):** both need a height-blended
   `figureDepthScale` for animated figures.
7. **`view/match`:** draw the 22 animated figures in the match scene and use `animator.heldBall` for throw-ins and
   keeper holds. After that, re-measure prep p95 and allocation on the real match scene.
8. **Tests:** turn the stale `tests/perf-critic-b2.test.mjs` todo into a pass. Measure the per-pass probe, or measure
   `frame()` after warm-up.
9. **Open from earlier critics:**
   - GPU ms is unmeasured on SwiftShader; it needs a `--gpu` run on real hardware.
   - Contract drift from §4.3/§4.4 still needs a DECISIONS entry: the ball has its own pass, and the RenderView
     `goals` shape changed.
