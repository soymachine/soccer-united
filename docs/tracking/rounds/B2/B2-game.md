# B2 — game half (b2-game) final verification

_B2g-verify, 2026-12-06. Verification only: no `src/` change. All numbers below were
re-measured on the working tree after B2-fix-game / B2-fix-net._

## Summary

The game half of B2 delivered the 110 m / 580 px pitch (D-ORC-4 → D-S6-1), the S6 sim
(`src/game/{sim,actions,control,rules,state,events}.js`) with AI (`src/game/ai/*`), and the
S8a net core (`src/net/{codec,loopback,sync}.js`). Every S6 and S8a acceptance item in
SYNTHESIS §8 passes at the contract difficulty (`normal`). The 110 m pitch gives grass and
lines 100% in the pitch-only scene. Four `todo` tests stay open: sim per-tick allocation,
non-monotonic run retention, jog foot slide, and renderer per-frame allocation. They carry over to B3.

## Commands run

| Command | Result |
|---|---|
| `node --test` | 228 tests: 224 pass, **0 fail**, 4 todo (67.5 s) |
| `node tools/qa/fun.mjs --matches 20` | **PASS** (all six §3.6 checks) |
| `node tools/qa/fun.mjs --matches 100` / `--seed0 101` / `--difficulty easy` / `--difficulty hard` | robustness sweep (table below) |
| `node --test tests/net.test.mjs tests/critic-b2-net.test.mjs tests/browser-net.test.mjs tests/determinism.test.mjs tests/browser-determinism.test.mjs` | all pass except the known sim-alloc todo |
| `node tools/qa/refscene.mjs --score` (run twice) | identical scores, so the scorer is stable |
| `node --test tests/browser-pitch.test.mjs` | pitch-only 110 m: grass 74673/74673, lines 941/941, D arc 87/87 |

## S6 Gameplay + AI: metrics vs acceptance

§3.6 fun acceptance: 20 seeded AI-vs-AI matches, 5 minutes each, `normal`, seeds 1–20.

| Check | Target | Measured | Pass |
|---|---|---|---|
| Goals per match | 2–8 | 2.65 (home 26 / away 27) | yes (close to the lower bound) |
| Stuck states (> 8 s, ball not moving) | 0 | 0 (longest still 1.5 s) | yes |
| Median restart dead time | ≤ 3 s | 1.02 s (max 1.5 s) | yes |
| Shot rate | ≥ 1 per 25 s | 1 per 23.38 s (12.45 shots/match) | yes |
| Keeper save rate | 45–70% | 51% | yes |
| AI cost (22 players) | ≤ 0.3 ms p99 | 0.04 ms p99; step 0.013 ms/tick | yes |
| Aftertouch bend over 25 m (scripted) | 5 ± 1 m | 5.17 m (mirror −5.17) | yes |
| 14 m/s pass roll | 23 ± 1.2 m | roll table within ±5% (physics test) | yes |
| Every set piece resolves | all | AI restarts resolve < 3 s; full matches finish; auto-take works | yes |
| Golden hash stable | stable | AI-vs-AI golden, clone mid-way equal, Node = Chromium over 3600 ticks | yes |
| Human-vs-CPU smoke (scripted bot) scores and concedes | both | yes, over 3 `normal` matches | yes |
| Fun check (not §3.6): each team ≥ 2 shots | every match | 18/20 (2 zero-shot matches) | no (report only) |

Robustness sweep (not part of the contract):

| Run | Goals/match | s/shot | Save rate | Home/away | Each team ≥ 2 shots | §3.6 |
|---|---|---|---|---|---|---|
| 100 matches, normal | 2.76 | 23.19 | 0.52 | 117/159 | 79/100 | pass |
| 20 matches, seeds 101–120 | 2.85 | 22.6 | 0.50 | 24/33 | 17/20 | pass |
| 20 matches, easy | **1.65** | **29.6** | 0.56 | 15/18 | 13/20 | **fail** |
| 20 matches, hard | 2.80 | 18.97 | 0.59 | 22/34 | 15/20 | pass |

## S8a Net core: metrics vs acceptance

| Check | Target | Measured | Pass |
|---|---|---|---|
| SNAPSHOT size | 215 B | 215 B | yes |
| INPUT size | 25 B | 25 B (8× redundancy) | yes |
| Codec round trip | exact | exact; 3000-state fuzz; FULL keyframe bit-exact (2896–2916 B, < 16 KB); decoded FULL continues bit-identically for 1200 ticks | yes |
| p95 prediction error at RTT 150 ±15, 5% loss | < 0.3 m | 0.006 m (p50 0.002, p99 0.164, n 3120) | yes |
| Lost kick presses | 0 | 0 (34/34, 0 forced) | yes |
| Dribble ball–foot offset | ≤ 1.5 m | max 1.06 m over 610 frames | yes |
| Same at RTT 300 ±15, 5% loss | (extra) | p95 0.115 m; presses 18/18; dribble 1.06 m | yes |
| Stress: RTT 250, 10% loss, 5% dup, reordering | (extra, critic) | p95 0.074–0.185 m; all presses delivered; host = replay | yes |
| 10-minute net match | (extra) | 36060 ticks; 1270 keyframes exact; presses 166/166; p95 0.163 m | yes |
| Disconnect mid-kick / reconnect | (extra) | host pauses and resumes; no phantom full-power shot; lead returns to 6.1 ticks | yes |
| Browser `?net=loopback` | (extra) | host 1833 / guest 1840 ticks, 1738 snapshots, RTT 136 ms | yes |
| Lint (no transcendental `Math.*`, `Math.random` or wall clock in src/game and src/net) | 0 hits | 23 files, 0 hits (3 lint-allow in camera.js) | yes |

## 110 m pitch: ref scores (`tools/qa/refscene.mjs --score`)

| Metric | Value | Target | Status |
|---|---|---|---|
| Palette | 100.00% | 100% | pass |
| Grass, full ref scene | 99.98% (74866/74878) | 100% | 12 px short (see carry-over) |
| Grass, pitch-only scene (browser-pitch test) | 100% (74673/74673) | 100% | pass (B1 was 99.905%) |
| Lines recall / precision / F1 | 100 / 100 / 100% | 100% | pass (B1 precision was 93.21%) |
| D arc / penalty spot | 100% / 100% | 100% | pass |
| Goal rows 218–255 | 98.87% | ≥ 90% (final 95%) | pass |
| Shadow IoU | 0.8248 | ≥ 0.75 | pass |
| Sprites exact / IoU | 83.17% / 0.878 (11/11) | ≥ 70% / 0.80 | pass (render half) |
| Overall / histogram L1 | 99.53% / 0.0039 | — | — |

## Verdict

- **S6: PASS.** All §3.6 checks pass at `normal` over 20 and 100 matches and on a second seed block. Goals per match (2.65–2.85) sit near the lower bound of 2.
- **S8a: PASS.** Every contract number passes with wide margin (p95 0.006 m vs 0.3 m).
- **110 m pitch: PASS.** Grass and lines are 100% in the pitch scene. The 12 grass px still off in the full ref scene come from render-side overlays (characters, shadows, goal), which belong to b2-render.

## Carry-over to B3

1. **Sim per-tick allocation:** median 4.6 KB/tick in the critic run (2–4 KB elsewhere; keeperThink about 1.1 KB, collideGoal about 0.9 KB). This breaks the §4.1 "0 alloc" rule, and the test is still a todo.
2. **Easy AI vs AI fails §3.6:** 1.65 goals and 29.6 s per shot. Decide whether §3.6 applies only at `normal`, or tune `easy`.
3. **Zero-shot matches:** 2/20 and 10/100. Each team has ≥ 2 shots in only 79/100 matches. The longest spell without a shot is 146 s.
4. **Home/away asymmetry:** 117/159 over 100 matches and 22/34 on hard. This looks pre-existing, so investigate side bias (sun, attack direction, kick-off order).
5. **Run retention is not monotonic by difficulty:** easy 173, normal 86, hard 130 ticks (todo test).
6. **CPU passes stay slow:** the AI pass utility is not retuned for the fast pass table. Penalties occur 0 times per match and corners 0.6 per match, so set-piece variety is low.
7. **Render side (b2-render):** the 12 grass px in the full ref scene, renderer alloc 25.4 kB/frame (todo), jog foot slide ≤ 1.9 px vs 0.5 px (todo), sprite shadow IoU 0.735 < 0.75.
8. **fun-critic.mjs** should settle the keeper before the near-post probe (tools area).
9. **S8b (broker, RTC, rooms)** is not started. The S8a host/guest API is ready for it.
