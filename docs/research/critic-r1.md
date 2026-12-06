# R1 research critic: verification and gaps (R1/research-critic)

_2026-12-06. Covers SYNTHESIS.md, ref-analysis.md, games-look.md, mechanics.md, webgl.md, netcode.md, teams.md and data/teams.json.
Every pixel number below was re-measured with numpy on `ref/soccer_ref.png`._

## 1. Re-measured against the ref (pass/fail)

| Claim | Re-measured | Verdict |
|---|---|---|
| 11 colours, channels n·16, pixel counts | identical (29373/19738/29278/285/1508/85/84/731/727/89/22) | PASS |
| 16×64 grass tile, `TILE64[sy&63][sx&15]` | 78389/78389 grass px = 100% | PASS |
| World anchor (73,315): box x 25/310→98/383, goal line 239→554, box top 152→467, 6-yd 105/230/210→178/303/525, spot (168,181)→(241,496), posts 132/203→205/276 | all consistent | PASS |
| 1-px lines, rows 152/210/239, cols 25/105/230/310 fully white | yes | PASS |
| Crossbar row 221 (18 px above line → 2.5 m at SZ 7.2) | yes | PASS |
| Net roof lattice (rows 223–235) | goal-local formula matches **897/897** px | PASS (formula added to SYNTHESIS §2.4) |
| Net back panel 75% (rows 236–248) | odd rows have a **constant** odd-x phase, not alternating; formula matches **923/923** px | FIXED (SYNTHESIS §2.4 was silent on phase) |
| Ball 4×4, 12 px pattern at (164..167,188..191) | identical | PASS |
| Player shadow: 3 rows 5/7/4 px, tip ≈ (+7,+2) px from head | obj 1: feet row 37, shadow rows 37–39, x tip 41 vs head centre 34 → (+7,+2) | PASS |
| "Standing height 13 px" | obj 0/1 (front/back run, both legs under body) are **12** rows; obj 2,3,4,6,8,9,10,13 are 13 | FIXED (SYNTHESIS §2.6) |
| Slide tackle "13×11" (games-look) | body 12×9; 13×11 only with shadow | FIXED |
| Goal shadow vs sun | ref goal-shadow left edge moves 2.6 px/row; sun (−0.55,−0.21,1) gives 3.5 px/row and only ~+10 px right reach vs ref +18 | OPEN [?] (see 3.1) |

## 2. Fixes applied (factual)
1. netcode.md / SYNTHESIS §5, §4.3, S8a: INPUT packet listed 2 bytes per tick but totalled "3N"/33 B. Now 9 + 2·8 = **25 B**, uplink ≈ 5.1 KB/s, InputFrame = 2-byte form.
2. mechanics.md: *Extra Time* is a **1989 data disk for Kick Off 1**, not a Kick Off 2 disk (Wikipedia "Kick Off (series)" release list; MobyGames game 13006). The 15-frame aftertouch window is from a secondary source and is now marked [?].
3. SYNTHESIS §2.6 height and row budget (12 vs 13 rows by frame); §2.4 net patterns (goal-local formulas, verified 100%).
4. games-look.md slide-tackle size.

## 3. Open gaps for builders (not fixed: they are design decisions)
1. **Sun vs goal shadow (major for S3).** No single sun fits both. A compromise L ≈ (−0.55, −0.26, 1) keeps player shadows at (+7, +2) px after rounding and moves the goal-edge slope to about 2.8 px/row. The reach is still short of +18 px. The decision belongs to the style critic, with `goalShadowScale` as the escape hatch.
2. **Controlled-player marker (major, gameplay).** Nothing specifies how the human-controlled player is shown, nor the P1/P2 distinction or an off-screen hint. `HIGHLIGHT` is only a flag. The genre's usual answer is a small marker or number above the head. It needs an original design in the I8 HUD sheet, plus a pixel spec of colours from the palette, size and blink.
3. **Rig rest pose vs 12/13 rows (minor).** Head centre 10.8 rp + r 2.4 puts the top at 13.2 rp, which gives 13–14 rows. The passing pose must give 12 rows. The fitter must treat this as [TUNE].
4. **Snapshot omits `half`/attack direction and restart taker (minor).** The guest has to infer ends after half-time. Add `half` (spare bits in `phase`) or send it on the reliable `event` channel.
5. **Touch / mobile input (minor).** `input.js` lists touch, but there is no layout spec (virtual stick and fire zones).
6. **Stamina (minor).** It is in the state and sent at 2 Hz, but no gameplay effect is specified. Either define one (for example top speed × (0.9 + 0.1·stamina)) or drop it.
7. **Top goal look (known).** The ref shows only the bottom goal, so the top-goal net and shadow rest on geometry alone (I2 is planned). The calculated roof spans only about 3 rows (−18..−21 px).
8. **Audio (minor).** "Synthesised SFX + crowd" has no parameters (envelopes, filter cut-offs, roar triggers).

## 4. Originality / IP spot-check
- Engine and UI: no game names, fonts or logos are prescribed. Kit colours only. OK.
- Names: all 384 are unique and were already filtered by exact en.wikipedia titles (teams.md §). I re-ran the API check and was rate-limited (HTTP 429), so I spot-checked by web search:
  - "Conor Lynch", "Raúl Herrera", "Kevin Tapia" and "Hugo Antunes": no notable footballer found.
  - **"Thomas Peeters" (BEL)** is one nickname away from **Tom Peeters**, a Belgian footballer born 1978 with an en.wikipedia article (https://en.wikipedia.org/wiki/Tom_Peeters). Low risk; renaming it is suggested.
  - "Omar Delgado" matches a Colombian 1974 World Cup referee (secondary source). Very low risk.
  - Recommendation: the name generator should also reject common diminutive/full-form variants (Tom/Thomas, Alex/Alexander and so on).
- The short name MARULANDA appears in both ESP and COL. That is allowed, but the HUD shows short names only.

## 5. Feasibility notes (engine / net)
- WebGL2 choices are sound:
  - R8/RGBA8 render targets and MAX blend are core.
  - RGBA32F is used only as a sampled data texture with NEAREST, so no float extension is needed.
  - `gl_FragDepth` costs early-Z, which is negligible at 320×256.
  - Integer (RGBA8UI) targets cannot be blended. The G-buffer is RGBA8, so this is fine; keep it that way.
- A 2×2 Bayer shadow threshold reproduces the 75% back-net shadow (solid row plus 50% row). It cannot make the roof's diamond, but the roof is a prop pattern and not a shadow, so this is fine.
- PeerJS raw-WebSocket protocol, ids `sutd1-<CODE>-h` (valid by PeerJS's id regex), EXPIRE on a missing peer, and the public TURN `peerjs/peerjsp` all match peerjs 1.5.x. The risk is availability: the free broker and TURN carry no SLA, and the sandbox has no UDP, so a real cross-network test is manual (already risk #5).
- Determinism with +−×÷ and sqrt in float64 is IEEE-exact across JS engines, so the golden-hash goal is achievable.

## Sources
- https://en.wikipedia.org/wiki/Kick_Off_(series) (raw wikitext fetched 2026-12-06: release list, 24 referees)
- https://www.mobygames.com/game/13006 (Kick Off: Extra Time, 1989)
- https://en.wikipedia.org/wiki/Tom_Peeters
- Web-search spot checks of player names (2026-12-06)
