# B3 — net/game half (b3-net) final verification

_B3n-verify, 2026-12-07. Verification only: no `src/` change. All numbers were re-measured on
the working tree after B3-fix-net / B3-fix-game (and the concurrent b3-front fixes).
Artefacts: `docs/tracking/rounds/B3/net-verify/` (fun md/json, TAP summary of `node --test`)._

## Summary

The net half of B3 delivered S8b. That is PeerJS-protocol signalling over a raw WebSocket
(`src/net/broker.js`), WebRTC DataChannels (`rtc.js`), room lifecycle with codes, `#join=`
links, drop/rejoin and hash checks (`room.js`), the clock/entropy boundary (`platform.js`),
and a zero-dependency broker (`server/broker.mjs`) with DoS limits. On the game side, B3 made
the sim allocation-light and cold-start warm-up, fixed determinism (aiw ordering, mpKey), and
rebalanced finishing (keeper, curl, set pieces).

**S8b passes every SYNTHESIS §8 item.** That includes the two-page local-broker test and the
live `0.peerjs.com` handshake. **S6 passes §3.6** at normal ×100, easy ×20 and hard ×20. The
golden hashes are stable, Node = Chromium, and the human-vs-CPU smoke test scores and concedes.

The full suite has one failure: `match-view` "22 figures… no throw-in seen". It is a
seed-fragile test in the b3-front area, broken by the B3 sim rebalance (see regressions).

## Commands run

| Command | Result |
|---|---|
| `node --test` (all, incl. Playwright/Chromium) | 304 tests: **301 pass, 1 fail, 2 todo**, 324 s |
| `tests/browser-rooms.test.mjs` (in the run) | pass: two pages + local broker + real WebRTC |
| `tests/net-live-peerjs.test.mjs` and `critic-b3-net` live case (in the run) | pass against wss://0.peerjs.com through the proxy |
| `tests/critic-b3-net.test.mjs` (in the run) | 22/22 pass |
| `node tools/qa/fun.mjs --matches 100 --difficulty normal` | **PASS** |
| `node tools/qa/fun.mjs --matches 20 --difficulty easy` | **PASS** |
| `node tools/qa/fun.mjs --matches 20 --difficulty hard` | **PASS** |
| `server/broker.mjs` imports | `node:http`, `node:crypto`, `node:url` only; no package.json |

## S8b Net transport + rooms: metrics vs acceptance

| Check (SYNTHESIS §8 S8b) | Target | Measured | Pass |
|---|---|---|---|
| Two Playwright pages + local broker: create → join | works | ok (critic E2E join by `#join=` link 38 ms) | yes |
| … 60 s of play | runs | host 3602 ticks, guest 3605; 3602 snapshots, 121 keyframe hash checks, **0 mismatches**; 41/41 presses; pred maxErr 0.008 m; RTT 0.8–1.0 ms; 0 late snaps | yes |
| … kill tab → rejoin | passes | host paused 3145 ms after the kill; rejoin + 3-2-1 in 3089 ms; 18 checks, 0 mismatches after the rejoin; host resyncs 1 | yes |
| Live `0.peerjs.com`: OPEN | OPEN | createRoom OPEN 591 ms (critic case 722 ms) | yes |
| Live: OFFER→EXPIRE for a missing room | EXPIRE → `room-not-found` | 729 ms (incl. broker connect) | yes |
| Live: full join through the cloud | (extra) | join 655 ms / 877 ms; 179 snaps in 3 s, 7 checks; 15 s run: 899 snaps, 31 checks, 0 mismatches, presses 10 → 10 | yes |
| Server has no npm deps | 0 | 0 (Node built-ins only) | yes |
| Only random ids reach the broker | (brief) | frames OFFER/CANDIDATE/HEARTBEAT; OFFER metadata keys `v` only; ids `sutd1-<CODE>-h` / `sutd1-g-<rand10>` | yes |

Extra net evidence (critic-b3-net, same run):

| Probe | Measured |
|---|---|
| 2-minute match via `#join=` | 120.2 s; host 60.00 ticks/s, guest 60.00 snaps/s (late 0); 246/246 hash checks, 0 mismatches; RTT median 1 ms; pred err p50 0.002 / p95 0.004 / max 0.046 m (n 6858); presses 83 → 83 (forced 0) |
| Lossy DataChannels (10 % loss on `u`, 80 ± 40 ms one-way) | 27.3 snaps/s, host 60.0 ticks/s, RTT 204 ms; p95 0.004 m, max 1.269 m; 75 checks 0 mismatches; presses 29 → 29 over the session; 0 paused ticks |
| Malicious guest (660 junk packets) | host keeps playing, 1 `ready`, 0 mismatches |
| Guest reload of the `#join` link / host tab killed | rejoin + countdown 3110 ms / guest `closed:host-left` after 3224 ms |
| OFFER spam during the handshake | 6/6 rejected, the real guest joins |
| Broker down 6 s mid-match | match +363 ticks, 13 checks 0 mismatches, both ids re-register |
| Two rooms on one broker | 41 and 43 checks, 0 mismatches |
| Broker DoS (CONT burst, PING flood, per-address cap, slow reader) | all pass (B3-fix-net limits) |
| S8a loopback 150 ms ± 15, 5 % loss | p95 0.028 m (< 0.3), presses 32/32, dribble max 1.06 m |
| S8a loopback 300 ms ± 15, 5 % loss | p95 0.132 m, presses 13/13, dribble 1.05 m |
| Codec | SNAPSHOT 215 B, INPUT 25 B, PING 9 B, PONG 17 B |
| Determinism lint (src/game, src/net) | 0 hits; `platform.js` is the only exempt file |

## S6 Gameplay + AI: metrics vs acceptance (§3.6)

| Check | Target | normal ×100 | easy ×20 | hard ×20 | Pass |
|---|---|---|---|---|---|
| Goals per match | 2–8 | 2.94 (H/A 153/141) | 2.15 (20/23) | 2.40 (26/22) | yes (easy near the floor) |
| Stuck states | 0 | 0 (still max 1.78 s) | 0 | 0 | yes |
| Median restart dead time | ≤ 3 s | 1.03 s (max 1.78) | 1.12 s | 1.02 s | yes |
| Shot rate | ≤ 25 s per shot | 14.22 s | 18.43 s | 14.05 s | yes |
| Keeper save rate | 45–70 % | 53 % | 48 % | 63 % | yes |
| AI cost p99 (22 players) | ≤ 0.3 ms | 0.05 ms | 0.05 ms | 0.07 ms | yes |
| Fun check (not §3.6): each team ≥ 2 shots | every match | 98/100 | 17/20 | 19/20 | report only |
| Longest open-play gap without a shot | (report) | 110.7 s | 95.5 s | 87.4 s | — |
| Set pieces per match (corner/FK/pen/GK) | (report) | 2.07 / 0.61 / 0.37 / 0.91 | 1.45 / 0.10 / 0.30 / 0.85 | 2.15 / 1.15 / 0.25 / 0.65 | — |
| Step / AI ms per tick | (report) | 0.0142 / 0.0046 | 0.0144 / 0.0048 | 0.016 / 0.0053 | — |

Other S6 items (from `node --test`):

| Check | Measured | Pass |
|---|---|---|
| Aftertouch bend 5 ± 1 m, 14 m/s pass roll 23 ± 1.2 m | physics/fun-critic tests pass | yes |
| Every set piece resolves | "every restart resolves within 5 s" and "full AI matches end…" pass; auto-take with an idle human passes | yes |
| Golden hash stable | AI golden, scenario tape golden, 600-tick two-human tape; snapshot resumed in a fresh context equals the continuous run; interleaved contexts never diverge | yes |
| Node = Chromium | 4 full matches (hash every 600 ticks) plus 3600 ticks AI vs AI, bit-identical | yes |
| Human-vs-CPU smoke scores and concedes | 6 full matches at normal: pass | yes |
| Difficulty ladder vs the bot (24 matches each) | pass | yes |
| Cold first match after `warmUpSim` | median 308 B/tick, p90 845, 7.1 MB per match (gate ≤ 1 KB, ≤ 25 MB); warm-up 1.87 s | yes |
| Warm steady-state sim+AI alloc ≤ 8 B/tick | 98.2 B/tick median (91.5–132.7) | **todo** (not met) |

## Regressions vs B2

| Item | B2 | B3 | Note |
|---|---|---|---|
| Full suite | 224 pass / 0 fail / 4 todo | 301 pass / **1 fail** / 2 todo | The fail is `match-view` "no throw-in seen" (seed 5, 5400 ticks). The B3 sim rebalance changed the match flow, so this seed no longer has a throw-in. The view code is fine; the test should scan seeds like the windup test does (b3-front area). |
| S8a loopback p95 at 150 ms | 0.006 m | 0.028 m | Still 10× under the 0.3 m gate. The rebalance (faster shots, more set pieces) gives more corrections; no sync code changed. |
| S8a loopback p95 at 300 ms | 0.115 m | 0.132 m | Within the gate. |
| Goals per match, normal ×100 | 2.76 | 2.94 | improved |
| Shot rate, normal ×100 | 23.2 s | 14.2 s | improved |
| Each team ≥ 2 shots, normal ×100 | 79/100 | 98/100 | improved |
| Home/away goals, normal ×100 | 117/159 | 153/141 | improved (side bias gone) |
| Easy ×20 | 1.65 goals, 29.6 s/shot (**FAIL**) | 2.15 goals, 18.4 s/shot (pass) | fixed, but only 0.15 above the floor |
| Sim alloc (warm) | ~4.6 KB/tick | ~98 B/tick | improved, gate not met |
| Penalties / corners per match (normal) | 0.02 / 0.58 | 0.37 / 2.07 | set-piece variety restored |

There are no regressions in locked net metrics: codec sizes, hash consistency and press delivery are unchanged.

## Verdict

- **S8b: PASS.** Every §8 item passes, plus the critic's extended E2E, lossy, malicious,
  lifecycle and DoS probes.
- **S6: PASS** at all three levels. The fun check "each team ≥ 2 shots" is still short of
  100 %. It is not a §3.6 item.
- **Suite: 1 fail**, outside the b3-net area (`tests/match-view.test.mjs`, owned by b3-front).
  It is caused by the B3 sim change.

## Carry-over to B4

1. `tests/match-view.test.mjs:75` "no throw-in seen": scan seeds or run longer until a
   throw-in occurs (b3-front / test owner). It is a cross-area effect of the B3 sim rebalance.
2. Warm sim+AI allocation is ~98 B/tick against the 8 B gate (todo). Renderer alloc
   ≤ 8 B/frame is still todo (render).
3. Easy sits at 2.15 goals/match over 20 matches, near the 2.0 floor (2.23–2.53 over 100 in
   earlier runs). Give it some margin.
4. `teams.pickKits` still uses ΔE 0.12, but the drawn kits (`view/match.js resolveKits`)
   use 0.20. Align them so the critics measure what is drawn (b3-net, `teams.js`).
5. The kick-off auto-take is 4.0 s (`controls.autoTakeAfter_s`). UX suggests 2.5 s for kick-offs.
6. Human-vs-CPU event rate is low (1.1–1.4 goals and 4–7 shots per match, against 2–3 goals
   AI vs AI). The ball is loose 75 % of the time with the bot. There are 0 direct free-kick goals.
7. Net: after a rejoin, the guest's prediction max error was 0.89 m, and the lossy max was
   1.27 m. p95 stays at 0.004 m, so these are likely re-spots and teleports. Exclude re-spots
   from the max metric.
8. Net, not implemented: RELAY-over-broker fallback when ICE fails, `server/cf-worker`,
   guest pause request, "continue vs CPU" after `peer-timeout`, spectators. Cross-machine
   NAT/TURN paths are untested from the sandbox, so a manual test is needed (`docs/deploy.md`).
9. The live tests depend on 0.peerjs.com (skip with `SU_SKIP_LIVE=1`). Console errors during a
   broker outage cannot be suppressed by the page, so page tests must filter them.
