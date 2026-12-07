# B3 — front half (match integration, S7 camera/HUD/menus/audio/replay, S2/S3/S4b final gates): final verification

_2026-12-07, B3f-verify. Review only, no `src/` or test changes. Headless Chromium on SwiftShader (software GL),
so fps/GPU numbers are not representative of real hardware. The 4-core host was shared with the concurrent b3-net
workflow (load 0.8–3.3). All new artefacts are in `docs/tracking/rounds/B3/front-verify/` unless noted._

## Summary

The front half of B3 is playable end to end by keyboard and by pad: title → menu → options → teams → VS CPU match →
goal → banner → rewind → replay → kick-off → pause → half time → full time → main menu → play again. There are no
dead ends and no page errors. Hops take 51–102 ms. Every S7 criterion passes.

S3 meets its final gates and S4b passes its criteria. The drawn jog foot drift, a B2 todo, is now ≤ 0.40 px.

S2 passes at round 1 but only partly meets the final gate. Sprite exact is 87.30 %, which passes the ≥ 85 % gate.
Silhouette IoU is 0.888, which fails the ≥ 0.90 gate.

On the match scene, render prep p95 went from 2.72–3.2 ms (B2) to 0.41 ms. The performance budget still fails only on
allocation. That is 758 B/frame on the dev match scene and 1821 B/frame on the real game. Most of it comes from the
sim, plus a render residual of about 50 B.

`node --test` ends with 1 failure, in `match-view.test.mjs`. It is a seed fixture that broke because b3-net changed the
sim balance; the render side did not regress (see open issue 1).

## Commands run

| command | result |
|---|---|
| `node --test` (1st, b3-net mid-edit) | 303 tests: 296 pass, 5 fail, 2 todo. The failures were AI golden hash, pseudo-sim tape, `createMatch` pure, the scripted-tape golden hash and match-view throw-in |
| `node --test` (final re-run) | **304 tests: 301 pass, 1 fail, 2 todo**, 325.7 s. The fail is match-view "no throw-in seen". The todos are sim+AI alloc (b3-net) and the alloc TODO |
| `node tools/qa/critic-pack.mjs --round B3 --prev-round B2` | 42.1 s (S9 < 2 min). This regenerated `rounds/B3/critic-pack.{md,json}`, `refcompare/`, `shots/` and `perf.json`. The earlier B3 pack is in git HEAD |
| `node tools/qa/perf.mjs --scene game --param go=match --param cpu=1 --seconds 30` | `front-verify/perf-game.json` (vs `fix-ui/perf-game.json`) |
| `node tools/qa/ux-play.mjs --only flow,pad` ×1, `--only flow` ×1 | `front-verify/ux-play/`, `front-verify/ux-play2/`: real-time keyboard play-through, videos in `video/` |
| scratch pad probe (stick in live play) | P1 moved +7.03 m in 1 s with the stick right |
| `node tools/qa/motion-metrics.mjs` | `front-verify/motion-metrics.json` (compared with B2 `motion/motion-metrics-verify.json`) |
| `node tools/qa/facings.mjs --round B3/front-verify` | `front-verify/style/facings.json` |
| `node tools/qa/replay-shots.mjs --video 0` | `front-verify/replay/` (real CPU-vs-CPU goal, seed 11) |
| `node tools/qa/audio-render.mjs` | `front-verify/audio/` (19 WAVs + `audio.json`) |
| `node tools/qa/front-shots.mjs` | `front-verify/front/` (14 screens, `front.json`, 0 errors) |

## Metrics vs acceptance (SYNTHESIS §8)

### S2 Characters (final gates)

| criterion | target (round 1 / final) | B2 | B3 | status |
|---|---|---|---|---|
| sprites passing | 11 / 11 | 11 / 11 | 11 / 11 | PASS |
| sprite exact (mean) | ≥ 70 % / ≥ 85 % | 83.17 % | **87.30 %** (min obj04 79.3 %, max obj00 94.6 %) | **PASS final** |
| silhouette IoU (mean) | ≥ 0.80 / ≥ 0.90 | 0.878 | **0.888** (min obj02 0.815; obj03 0.851, obj05 0.839, obj13 0.861, obj10 0.866) | PASS r1 / **FAIL final** |
| heights 12–13 px | 12–13 rows | idle W/NW 14; run 10/64 at 14 | idle 13 in all 8 facings; run 2/64 at 14 (N, keys 3 and 7); width ≤ 9 | PARTIAL (much improved) |
| no flicker across 8 facings | ≤ 1 px per yaw step | 1 mask per step | 1 mask per step (8/8) | PASS |
| palette | 100 % | 100 % | 100 % | PASS |

### S3 Props, light, shadows, ball (final gates)

| criterion | target | B2 | B3 | status |
|---|---|---|---|---|
| goal rows 218–255 exact | ≥ 95 % final | 98.87 % | 98.87 % | PASS |
| player shadow IoU (whole frame) | ≥ 0.75 | 0.825 | **0.841** (ref 699 / render 783 px) | PASS |
| per-sprite shadow IoU (mean) | ≥ 0.75 | 0.735 | **0.793** (4 of 11 below 0.75; min obj02 0.632) | PASS (mean) |
| ball 4×4 at rest | exact | 100 % | 100 % (12/12) | PASS |
| net shadow 2×2, airborne ball shadow offset | tests | pass | pass (`s3-props`) | PASS |
| overall exact / grass / lines / D / spot | — / 100 % | 99.53 / 99.98 / 100 / 100 / 100 | 99.62 / 99.99 / 100 / 100 / 100 | PASS (grass 6 px short of 100 %, as in B2) |

### S4b Anim runtime

| criterion | target | B2 | B3 | status |
|---|---|---|---|---|
| foot slide at a jog | ≤ 0.5 px per stance | world ≤ 0.01; drawn N/S 1.0 px | world ≤ 0.01; **drawn ≤ 0.40 px** in all 8 facings at 1–2.3 m/s | **PASS (drawn too)** |
| run/sprint drawn slide (info) | — | 1.91–2.31 px max | 0.53–1.26 px max | better |
| kick contact | ≤ 1 px at the kick tick | 3-D 0 px; drawn ≤ 2.59 | 3-D 0 px in all 8 facings; drawn centre max shot 1.77 / pass 2.42 px | PASS (3-D) / note (drawn) |
| crossfades without pops | ≤ 30° per frame | test pass | test pass (`anim.test` #26) | PASS |
| front/back run poses vs ref | S2 thresholds | pass | run figures pass (11/11) | PASS |
| in-match kick key on the kick tick | errMs < 1 | — | kicks pass; this test now fails on the throw-in fixture only (see open issue 1) | PASS* |

Transition jumps in drawn px per frame went up slightly vs B2. These are information only; the gate is in degrees.
shot→slide went 2.30 → 3.14, slide→fall 5.69 → 6.83, and dive→stop 3.88 → 4.01. The throw-in hands are 1.19–2.06
rows above the head (unchanged).

### S7 Camera, HUD, menus, audio, replay

| criterion | evidence | status |
|---|---|---|
| camera never beyond the clamp | test #55: 60 s at 60/144/50 Hz; #54 integer clamp box | PASS |
| no 1-px ping-pong in 60 s | test #55; real-time play: 1.2–1.8 reversals per 100 camera moves; 0 jumps > 6 px in natural play (play1 in both runs, play3 run 2) | PASS |
| menu flow by keyboard | ux-play flow ×2: 10/10 hops ok, 51–102 ms each; 0 errors; options Esc returns to the pause card; full-time MAIN MENU → title → play again | PASS |
| menu flow by pad | A on the title, d-pad select, teams, match, START pauses, B resumes: all true. The stick moved P1 by +7.03 m in 1 s of live play (scratch probe) | PASS |
| goal replay from the ring buffer | ux-play2: banner 0 → rewind 1.94 s → replay 2.43 s → return 8.93 s → kick-off 9.65 s → play 10.45 s. replay-shots seed 11: banner 119, rewind 30, replay 390, return 12 ticks. Replayed vs live frames equal 59/60 (see open issue 3). Tests #50 and #232–235 pass | PASS |
| audio after a user gesture | before the first key `locked`, after it `running`. Pad only: `locked`, and the title shows the hint. Test #51 passes. audio-render: 19 voices with peaks 0.07–0.97 and no clipping | PASS |
| HUD (hud.md §5.2/5.3) | front-shots: marker rows −17..−14 / −19..−16 vs ground, cols −3..3 vs head; arrow latency 1 tick; GOAL banner and full-time stats card in the 5×7 font, inside the 320×256 frame | PASS |
| input latency | key-up → kick 0 ticks; key-up → first frame showing it 5–10 ms; press → shot (hold) 18 ticks; switch 1 tick | PASS |
| real-time frame pacing | rAF p50 16.7 ms, p95 17.1–20.0 ms (one run 24.7 ms during the second half under host load); 1–9 frames > 33 ms per segment | PASS (software GL) |

### Performance (§4.1 budgets)

| measure | budget | B2 (match, no figures) | B3 before fixes (HEAD pack) | B3 match scene (pack) | B3 real game (`go=match cpu=1`, 30 s) |
|---|---|---|---|---|---|
| fps | 60 | 59.7 | 59.2 | 59.8 | 59.8 |
| frame p95 | — | — | 21.0 ms | 16.94 ms | 17.10 ms |
| sim p95 | 1.5 ms | 0.255 | 0.26 | 0.355 | 0.265 |
| render prep p50 / p95 | 1 ms | — / 3.225 | — / 2.72 | **0.245 / 0.41** | **0.255 / 0.425** |
| draw calls | 20 | 6 | 7 | 7 | 8 |
| alloc (net of 16 B floor) | 0 + 8 B | 2513 B/frame | 1276 B/frame | **758 B/frame** (18 GCs in 20 s) | 1821 B/frame (12 GCs in 30 s; fix-ui 1696) |
| long tasks | 0 | — | 0 | 0 | 0 |
| GPU ms | 2 ms | n/a | n/a | n/a (no timer query on SwiftShader) | n/a |

The host load during the runs was 1.24→0.95 for the pack and 0.88→0.82 for the game run. Budget verdict: **fail on
allocation only.** GPU time is unmeasured.

## Pass / fail

- **S2: PASS at round 1. Final: exact PASS (87.3 %), IoU FAIL (0.888 < 0.90).** Heights: 2/64 run keys at 14 rows.
- **S3: PASS on all final gates.** The mean per-sprite shadow IoU is now above 0.75. 4 figures are still below it
  individually.
- **S4b: PASS.** The drawn jog-slide todo from B2 is met (≤ 0.40 px). The drawn kick centre gap is still up to 2.4 px
  (3-D gap 0).
- **S7: PASS** on all five criteria, by keyboard, pad, tests and real-time play.
- **Budgets: FAIL on allocation** (sim-dominated). Prep p95 went from over budget to within it.
- **`node --test`: 301/304 pass, 1 fail, 2 todo.**

## Regressions vs B2

- **No locked metric went down.** Every refscene metric is the same or better: overall +0.09 pp, sprite exact
  +4.13 pp, IoU +0.010, shadow IoU +0.016, per-sprite shadow +0.057.
- Motion: crossfade drawn-px jumps went up by 0.1–1.1 px per frame (still within the 30° test). Everything else is
  the same or better.
- Allocation on the match scene went down from 2513 to 758 B/frame. The real game went from 1696 (fix-ui) to
  1821 B/frame, which is within run-to-run noise and the b3-net sim changes.
- Test: `match view: 22 figures …` passed after B3-fix-render and fails now, because seed 5 no longer produces a
  throw-in in 5400 ticks.

## Carry-over / open issues

1. **match-view test fixture (front, tests):** seed 5 now gives 0 throw-in ticks with the rebalanced sim. A probe over
   seeds 1–8 found throw-ins on seeds 1, 4, 6, 7 and 8 (84–180 held ticks each). Use a seed scan like the windup test,
   or pick seed 6. It is a test brittleness, not a view bug.
2. **S2 final IoU 0.888 → 0.90:** refit obj02 (0.815, arm bar), obj05 (slide leg), obj03, and obj13 (keeper legs).
   The tools are `charfit pose` with a row budget, then `ref-poses.js` / fixture yaws.
3. **Replay frame equality 59/60** in `replay-shots` (goal at tick 7039 on the new sim; it was 60/60 at tick 1908).
   The unit test #50 still passes. Find the differing tick: likely the window edge or the goal tick.
4. **Allocation:** 758–1821 B/frame. Most of it is the sim (b3-net todo: 64–80 B/tick on good seeds, more after
   deopts), plus a render residual of about 50 B (fix-render). Render-side target is 0 + 8 B.
5. **Kit clash:** `teams.pickKits` is still at ΔE 0.12 (b3-net file), and the drawn `resolveKits` uses 0.20. Align them
   so the hud-critic numbers match what is drawn.
6. **ux-play tool:** the pad `stickMovedX_m` probe fires during the 3.7 s kick-off hold and reads 0. Wait for phase
   `play`, as the scratch probe did. In run 1, `play3` showed 14 ball-offscreen frames (max 42 px) after the second-half
   kick-off. Run 2 did not reproduce it (0 frames); keep watching.
7. **Drawn kick gap** (pass S/SE up to 2.4 px), support-foot slide on running kicks, and the fall-clip first-key pop
   are unchanged from fix-render.
8. **GPU ms** is still unmeasured; it needs a `--gpu` run on real hardware.
