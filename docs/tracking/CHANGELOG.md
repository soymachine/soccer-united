# Changelog (all agents, append-only)

## R0/orchestrator — 2026-12-06
- Created layout (src/, server/, tools/, data/, assets/gen, docs/*), CLAUDE.md rules, STATUS.md.
- Added `tools/fal/fal.mjs` (zero-dep queue client, ledger + budget cap); smoke-tested with fal-ai/flux/schnell.
- Network: personal env `soccer-united` allows fal, fal.media, wikipedia, mobygames, 0.peerjs.com.

## R1/games-look — 2026-12-06
- Added `docs/research/games-look.md`: a survey of the visual style and camera of Sensi/SWOS, KO/KO2, Goal!, MicroProse Soccer, Tehkan WC, Nintendo World Cup, Super Sidekicks and Empire Soccer (view, orientation, sprites, HUD, radar, replay, kits, crowd, "fast & fun" checklist). Includes a pixel-exact measurement of `ref/soccer_ref.png`: projection scale x≈7.0 / y≈5.4 / z≈7 px/m, goal drawn 1.4× wide, 32-px mow bands with a 16-px dither texture, flat (0,48,0) shadows cast down-right, 2-px net checker, ~11-px players. Also proposes a camera algorithm.
- Verified with: Wikipedia raw pages via curl, web-search summaries, and a PIL analysis of the reference (scratch script, not committed).
- Open issues: frame counts per action, SWOS HUD corner layout and Tehkan pitch direction are marked [mem]/[?] and need video verification. WebFetch to Wikipedia fails DNS (curl works). Fan sites and MAME source are unreachable.

## R1/mechanics — 2026-12-06
- Added `docs/research/mechanics.md`: gameplay mechanics of Tehkan World Cup, MicroProse Soccer, Kick Off 1/2, Goal!, Sensible Soccer/SWOS, ISS, Sociable Soccer, AfterTouch Soccer, Kick Off Revival. Covers controls, ball model, passing cone, shot power, aftertouch rules, headers, tackles/fouls/cards, switching, keepers, AI zones, set pieces, match flow and difficulty, plus a full tuning table (sections 4.1–4.7).
- Measured the reference scale from `ref/soccer_ref.png` line pixels: 7.09 px/m (X), 5.27 px/m (Y, squash 0.743). The goal mouth is drawn at 72 px (≈10 m, ×1.39 real). The visible window is ≈45×48.6 m.
- Verified the ball roll and flight tables with a small numeric sim (scratch Python, not committed).
- Open issues: no SWOS internal constants (the RE repos are on GitHub, which is not an allowed host), so the speeds are estimates. The goal-size choice (10 m to match the ref vs 7.32 m real) needs a design decision in DECISIONS.md. The WebFetch tool cannot resolve en.wikipedia.org, but `curl ...?action=raw` works. MobyGames is blocked by a Cloudflare challenge.

## R1/ref-analysis — 2026-12-06
- Added `tools/ref/analyze.py`, which needs only PIL and numpy and is deterministic. It extracts the palette, the grass tile and band phase, the pitch lines, and labelled objects (players, ball, spot), and classifies each object. It writes nearest-neighbour crops plus `analysis.json` and `sprites.txt` (exact pixel dumps) to `docs/research/ref-crops/`.
- Added `docs/research/ref-analysis.md`, the strict style spec:
  - the 11-colour palette with roles;
  - grass as a 16×16 noise tile in 3 colours, with bands 32 px tall that swap colours 0↔2 (phase y≡30 mod 64);
  - lines 1 px wide;
  - an oblique orthographic projection with x 7.07, y 5.27 and z ≈7.2 px/m;
  - a goal 72 px wide, drawn with 2-px alpha meshes and a projected shadow that carries the mesh pattern;
  - players 12–13 px tall with a 5×5 head, no outline, 3-tone skin, flat kits, and shared templates with palette swaps;
  - a 4×4 ball;
  - a flat (0,48,0) silhouette shadow cast down-right, with the sun from the upper-left (elevation ≈60°);
  - counts: 5 white, 5 red and 1 green keeper.
- Verified by viewing the crops directly. The grass tile model reproduces 97.7 % of the 16×64 tile and 100 % of the x-periodicity. The arc ellipse fit and the box ratios agree on a y squash of about 0.745.
- Open issues: which team the keeper belongs to and the roof/back-net geometry of the goal are inferences. No airborne-ball shadow appears in the ref. The goal's shadow length is not consistent with the player-derived sun, because the net depth is unknown.

## R1/webgl — 2026-12-06
- Added `docs/research/webgl.md`, an implementation-ready WebGL2 renderer plan. It covers the pass graph, the 322×258 low-res RT with integer present, and an oblique (sheared) ortho matrix. A tilted ortho camera can't reproduce the ref's z/y ratio. It also covers root/camera pixel snapping with pose stepping, an index-first palette pipeline (material ramps plus Bayer, with an OKLab 3D LUT as a secondary path), and SDF capsule-impostor characters driven by a 3D skeleton. Shadows are planar projections into a screen-space R8 mask with MAX blend; the net writes 0.5 so it becomes a checker. The doc also covers the analytic pitch (grass tile and lines), the draw budget (~10), the fixed 60 Hz loop, determinism rules, the WebGL1 fallback, mobile, and GPU timer queries.
- New pixel-exact ref measurements:
  - Grass is a single 16×16 index tile (base/alt/dark; 57/17/26%) that swaps base and alt in 32-px bands. Light bands are on rows 30–61, 94–125, …. The tile is printed in §10.
  - The ref has no player outlines.
  - Shadows run about +7 px right and +2 px down for an 11-px figure, so sunDir ≈ (−0.55, 0.21, 1).
  - The net shadow is a 50% (0,48,0) checker.
  - The goal frame has white lit faces and black right/under faces.
  - The arcs are 8-connected 1-px lines.
- Verified with: a PIL scan of `ref/soccer_ref.png` (scratch, not committed), web search (MDN, Khronos, caniuse, web3dsurvey, Fiedler, Math.sin divergence reports), and Wikipedia raw (Ordered dithering, Oklab).
- Open issues: the goal-net roof/back layering needs exact matching; the sun direction is ±0.1; limb radius and coverage bias need a per-sprite diff tool (`tools/ref/`); integer vs sub-pixel scroll is undecided; SX/SY/SZ and goal width must be locked in DECISIONS.md.

## R1/netcode — 2026-12-06
- Added `docs/research/netcode.md`. It covers the signalling options (PeerJS cloud broker raw protocol, own zero-dep broker on Node/Cloudflare DO, Firebase RTDB REST+SSE, Supabase Realtime), STUN/TURN options and limits, the DataChannel config, and the full netcode design: host-authoritative 60 Hz, 215 B snapshots / 33 B redundant inputs, time sync, interpolation buffer, guest prediction + reconciliation, disconnect/rejoin, room-code format, module layout, and test plan.
- Why: the R1 research phase needs an implementation-ready plan for room-code multiplayer on a free backend.
- How verified: read the peerjs 1.5.5 client and peer 1.0.2 server sources (npm tarballs → sourcemaps, scratch only). Probed `0.peerjs.com` live with raw WebSockets: OPEN, ID-TAKEN, immediate EXPIRE, relay of OFFER/ANSWER/CANDIDATE, payload validation (invalid OFFER, unknown type, or client LEAVE closes the socket), 16 KB OK / ≥24 KB → 1009, same id+token reconnect works. Vendor limits come from web search (cited in the doc).
- Open issues: could not test WebRTC/UDP or the TURN servers from the sandbox. The Supabase wire protocol, the Cloudflare TURN credential endpoint path, and the Chromium mDNS flag are marked [uncertain]. The recommendation (PeerJS cloud primary + own PeerJS-compatible broker fallback; host-authoritative + guest prediction) should be recorded in DECISIONS.md by the orchestrator.

## R1/teams — 2026-12-06
- Added `data/teams.json` (v1): 24 national teams × 16 invented players.
  - Each team has a 3-letter code, home and away kits (pattern, shirt, shirt2, shorts, socks), the 12-bit (`n·16`) quantized `q12`, the nearest `kit16` palette name, a GK colour plus alt, a tier, and a 4-4-2 XI with 5 subs.
  - Each player has speed, shooting, passing, tackling and keeping (1–10), and look traits: skin 0–4, hair colour, hair style, height class and facial hair.
  - The file also holds the shared 16-colour KIT16 palette and a `gkCandidates` list.
- Added `docs/research/teams.md` with the schema, the full kit table (hex, source, 12-bit, KIT16), pattern rendering hints for the 12–13 px figures, clash rules, skin and hair pixel ramps (ramp 1 is the ref's skin), quantization caveats, and sources.
- Kit colours:
  - `wiki-2026` values come from the Wikipedia infobox kit params in raw wikitext.
  - `approx` values are traditional or 90s colours (flag colours, Wikipedia "Kit" sections, web search). They are used where the 2026 kits break the classic look. GK colours are a game choice.
  - South Korea was swapped for Peru to get a sash pattern.
- Verified:
  - The home/away clash rule (OKLab dE < 0.12, or a shirt+shorts combination) leaves 0 clashes after switching to away, across all 552 ordered pairs.
  - The GK candidate search leaves 0 unresolvable fixtures.
  - All 384 full names are unique. None is an existing English Wikipedia title (exact match with redirects). 75 names were rejected and re-rolled, and famous surnames were removed by hand beforehand.
- Open issues:
  - The generator script is in the scratchpad, not the repo. Port it to `tools/data/` if regeneration is wanted.
  - MEX, CMR, NGA and IRL greens may sit close to the grass and need a readability check in the first render.
  - BRA shorts map to "sky" and may want `royal`.
  - The attribute→gameplay formulas in teams.md §5 are proposals.

## R1/synthesis — 2026-12-06
- Added `docs/research/SYNTHESIS.md`. It contains the vision; the locked style spec (world↔pixel projection, world-pixel table of the pitch markings, grass tile anchoring, goal/net geometry, sun and shadows, player row budget and colour slots, ball, camera, HUD); the gameplay spec with tuning table, aftertouch, AI, set pieces and fun acceptance metrics; the engine architecture (module list, interfaces, pass order, SDF-impostor characters, rig, animation/IK, physics, determinism); the netcode plan; the tools list; the fal generation plan (I1–I9 images, V1–V13 videos, frames→angles pipeline); build streams S0–S10 with acceptance criteria; and risks.
- Appended decisions D4–D27 to `docs/tracking/DECISIONS.md`. Where the research docs disagreed, this entry resolved it:
  - Scales: SX = 481/68, SY = 554/105, SZ = 7.2 (instead of 7.0/5.3/7.0 or 7.09/5.27). The pitch is 481×554 px so the line pixels land exactly on the ref.
  - Goal: 10.0 m wide, 2.5 m high.
  - Sun: (−0.55, −0.21, 1) with y pointing down-screen.
  - Grass: the exact 16×64 tile instead of the band-swap model.
  - Animation: locomotion is phase-driven with 8 keys, and one-shot clips are stepped at 12 fps.
- Verification:
  - Re-checked against `ref/soccer_ref.png` with numpy. The 16×64 tile matches 100% of grass pixels at phase (0,0). Lines are at row 239 (goal line), row 152 x 25..310 (box top edge) and column 25 y 152..239 (box side).
  - Derived the world anchoring (73,315) from those lines.
  - Read live fal prices and schemas for nano-banana/edit, kontext, flux/schnell, hailuo-02, kling 2.1, dwpose, birefnet and sam-3.
- Open issues:
  - `fal-ai/dwpose` returns only a rendered skeleton image, with no keypoint JSON. The pose pipeline therefore has to parse OpenPose limb colours, with a manual annotator as fallback. Verify the colour table on the first frame.
  - The exact rx of the centre circle and D arc must be tuned to reproduce the ref's arc pixel runs.
  - The phase of the net lattice and the height of the back bar (1.65 m) are calibrated against the ref but marked [?]. They are to be confirmed by refcompare.
  - The goal shadow is longer in the ref than the player-calibrated sun gives (the `goalShadowScale` knob).
  - The design phase must produce I4 (the locked character design) before any of the videos.
  - STATUS.md should point to SYNTHESIS.md as the build contract (orchestrator).

## R1/research-critic — 2026-12-06
- Added `docs/research/critic-r1.md`: a re-measurement table, the fixes, gaps, an IP spot-check and feasibility notes.
- Re-measured on `ref/soccer_ref.png` (numpy):
  - palette and counts: exact
  - grass tile: 100%
  - world anchor and line pixels: consistent
  - ball: exact
  - player shadow (+7,+2): consistent
  - net roof and back patterns: new goal-local formulas match 897/897 and 923/923 px
- Fixes in the research docs:
  - netcode.md and SYNTHESIS §4.3/§5/S8a: INPUT packet is 25 B (2 B per tick), not 33 B; uplink 5.1 KB/s.
  - mechanics.md: *Extra Time* is a 1989 Kick Off 1 data disk, not a KO2 disk; the 15-frame window is marked [?].
  - SYNTHESIS §2.6: heights are 12 rows (obj 0/1) and 13 rows (the other frames); row-budget note added.
  - SYNTHESIS §2.4: back-net odd-row phase is constant; goal-local lattice formulas added.
  - games-look.md: slide tackle is a 12×9 body, 13×11 with its shadow.
- Open issues:
  - The sun does not fit both the player shadows and the goal shadow (suggest L ≈ (−0.55,−0.26,1) plus `goalShadowScale`).
  - There is no spec for the controlled-player marker.
  - Rig rest height gives 13–14 rows.
  - The snapshot lacks `half`.
  - No touch-input or audio parameters.
  - Stamina has no effect defined.
  - "Thomas Peeters" (BEL) is close to the real Tom Peeters; rename suggested in `data/teams.json` (not edited here).

## D/character-design — 2026-12-06
- Generated with fal `nano-banana-pro/edit` (9 jobs, est. $1.50 of the $3 budget) into `assets/gen/character-design/`. Every output was viewed and judged.
- Locked 5 images into `ref/locked/` with lines in `ref/locked/LOCKED.md`:
  - `I4_character_sheet.png` (T-pose, front, side, back)
  - `I4v_firstframe_34side.png`
  - `I4f_firstframe_front.png`
  - `I6_keeper_sheet.png`
  - `I6v_firstframe_keeper_ready.png`
- Rejected:
  - `I4_sheet_a_1`: toy joints.
  - `I4_sheet_b`: a "bigger head" edit that returned the image unchanged.
  - `I5_turn_a` and `I5_turn_b`: direct 13-px pixel art failed (wrong scale, blur, broken figures).
- I5 was derived instead: `I5_run8_hires.png` → `I5_run8_q13{.png,_x8.png,.txt}`, plus `_q12` and `I5_vs_ref_x8.png`. It is not locked. Its deviations are documented: head 3–4 wide vs 5, hair only 1 row, profiles too wide, legs ragged from motion blur.
- New tools:
  - `tools/ref/quantize.py`: `nearest` mode maps an image to the 11 ref colours; `figures` mode does a class-majority downsample of hi-res figures to N rows, with mirroring and re-lighting.
  - `tools/ref/measure_sheet.py`: proportions of a design sheet.
- `docs/design/character.md` covers:
  - I4 measured ratios vs the ref and the §4.6 rig
  - proposed rig rest sizes: 13 rows, 5-row head, bias-robust; fixes the critic's 13.2-rp gap
  - per-facing silhouette notes
  - hair styles and skin/hair ramps
  - keeper differences
  - spend table
- Decisions D-CD1..5 are in DECISIONS.md.
- Open issues:
  - The I4 head is 30%, not 38% (accepted; the rig enforces it).
  - The I5 hi-res render ignored the requested facing order, so 3 of the 8 slots are mirrors.
  - The rig numbers are fitter start points and need S-stream / 6.1 fitter confirmation.
  - The proposed rig change should be applied in SYNTHESIS §4.6 / src by their owners; not done here.

## D/scene-refs — 2026-12-06
- **Generated** SYNTHESIS §7.1 I1, I2, I3, I7, I8 (4 screens) and I9 with fal. Every run used `ref/soccer_ref.png` ×4 as the edit input, with a prompt locking the style, palette, scale and projection.
  - Models: `fal-ai/nano-banana/edit` (17 images) and `fal-ai/nano-banana-2/edit` 1K (8 UI images, for clean text). Each schema and price was confirmed with `info`.
  - Raw outputs (with prompt/request JSON): `assets/gen/scene-refs/raw/`. Input: `assets/gen/scene-refs/_input/ref_x4.png`.
  - There were 2–5 variants per image (retries `I2r`, `I7r`, `I9r`). Every image was viewed, and the best was picked; the reasons are in `docs/design/references.md`.
- **New tool** `tools/ref/quantize_grid.py`. It does auto pixel-pitch and phase detection (a Fourier comb on palette-index edges), OKLab mapping to the ref palette plus extra colours, majority-vote cell downscale, and a conformity report.
  - Self-test: the ref ×4 round-trips with a 100 % pixel match; a bicubic 1152×896 resample of the ref gives a 92.5 % match.
  - Quantized outputs (`_q.png`, `_q_x4.png`, `_q.json`) are in `assets/gen/scene-refs/quant/`.
- **Locked** I1, I7 and I8a–d (raw + quantized), plus `hud_mock.png`, into `ref/locked/`, with a line each in `LOCKED.md`. I2, I3 and I9 are not locked: the top-goal geometry is wrong in all 5 variants, the corner flag and arc are out of scale, and the night images are a gradient spotlight with no 4-shadow cross.
- **Docs:**
  - `docs/design/references.md`: per-image facts, measurements, reliability, and an analytic top-goal geometry.
  - `docs/design/hud.md`: the original HUD, P1/P2 marker, all screens, touch layout and acceptance checks.
  - `docs/design/font5x7.txt`: an original 59-glyph 5×7 font, with preview `font5x7_preview_x5.png`.
  - `docs/design/hud_mock.png` and `hud_mock_x3.png`: a palette-exact mock built in code.
- **Verified** by looking at every raw image and every chosen quantized image (×4), and by measuring blob heights and the circle bbox on the quantized images. U1/U2 grass contrast was checked numerically (dE ≥ 0.26).
- **Spend:** $1.32 in actual estimates (17 × $0.04 + 8 × $0.08). The ledger counts $2.64 (see below).
- **Open issues:**
  - `tools/fal/fal.mjs` `spent()` sums both the "submitted" and the "completed" ledger entries of every run, so the ledger total is 2× the true estimate. This affects everyone's budget check. Fix: count only `submitted` (or dedupe by request_id). The fix belongs to the tools/fal owner.
  - Name clash: D/character-design wrote its own `tools/ref/quantize.py` at the same time and overwrote mine. My tool is now `tools/ref/quantize_grid.py` and theirs is untouched; the two do different jobs (figures vs full frames).
  - The 1×1 vs 2×2 checks choice (D-SR3) and the corner-flag size (11 px pole) need confirmation by the S-stream owners.
  - Snapshot `half`, stamina and audio parameters are still open (they are not in my area).

## B1/S0-contracts — 2026-12-06
- **What:** stream S0 (SYNTHESIS §8), the contracts other streams build on.
  - `data/tuning/{render,gameplay,ai,camera,anim}.json`: every number from SYNTHESIS §2–§3 and §4.6–§4.7, with units in key suffixes and `_doc` fields. 467 numeric leaves.
  - `src/engine/math/`:
    - `dmath.js`: deterministic sin/cos/tan/sincos/atan/atan2/asin/acos/exp/log/pow/cbrt/hypot plus angle helpers. Uses fdlibm kernels and no transcendental `Math.*` calls.
    - `prng.js`: mulberry32, both stateless over `holder.rngState` and as an object.
    - `hash.js`: FNV-1a with an incremental hasher.
    - `vec.js`, `mat4.js`: helpers that write to `out`.
    - `oklab.js`: OKLab conversion, dE and q12, built on dmath.
  - `src/engine/core/loop.js`: fixed 60 Hz loop with interpolation alpha, a 0.25 s clamp, pause/hidden handling, `speed`, and `advance()` for tests.
  - `src/engine/core/scene.js`: render registry that iterates in stable id order.
  - `src/game/state.js`: the §4.3 MatchState/InputFrame/Event shapes, plus `createMatch`, `placeForKickoff`, `clone`, `copyInto`, `quantize` (snapshot grid), `hashState`, and the 2-byte input codec.
  - `src/game/pitch.js`: locked projection, the pitch/goal/net in metres and world px, area tests, and ends per half.
  - `src/game/tuning.js`: loader with difficulty, pitch-type and aftertouch resolution, deepMerge/get/set, and `numericLeaves` for the overlay.
  - `index.html`, `src/main.js`: boot with query params, WebGL2 check, data load, a scene registry, an integer-scaled letterboxed blank present, a `?debug` overlay, and the `window.__SU` QA hook.
  - `src/README.md`: the API contract for builders.
  - `tests/`:
    - Node tests: dmath, determinism goldens, lint, state, pitch, tuning, core.
    - Playwright tests: `browser-determinism`, `browser-boot`.
    - Helpers: `helpers/det-vectors.mjs` (shared workload) and `helpers/browser.mjs` (static server and Chromium launcher).
  - Appended D-S0-1..4 to DECISIONS.
- **Why:** S0 is the root of the stream graph. S1, S5, S6, S8a and S9 import these shapes and modules.
- **Verified:** `node --test`: 36/36 pass in about 3 s.
  - dmath max |error| vs host Math:
    - sin/cos ≈ 1.1e-16 over ±1000 rad (contract < 1e-6)
    - atan/atan2/exp/log: 0 to 1 ulp
    - pow relative error ≈ 2e-15
  - Chromium 158 vs Node 22: **24 240 float64 bit patterns**, 64 PRNG words and 10 state hashes from a 600-tick pseudo-sim tape are identical.
  - The lint finds 0 banned calls in `src/game`, `src/engine/physics` and `src/engine/math`.
  - All metric pitch constants round to the locked pixel table (98/383/467, 178/303/525, spot 496, posts 205/276, bar 18 px).
  - Boot test at 320×256, 800×600, 1280×720, 1920×1080 and 500×1000: scale 1/2/2/4/1, exact centred rect, frame/letterbox edge pixels exact, no console errors. Also checked at DPR 1.5 (1500×1050 device px → ×4); the screenshot was viewed.
- **Open issues:**
  - The kick-off layout in `state.js` is a placeholder 4-4-2 until S6 adds `data/formations.json`.
  - The snapshot still lacks `half` (critic gap 4); `state.half` exists, so S8a should encode it.
  - `PX.centreCircle.rx` (64) is [?] for S1 to tune.
  - `render.json` `light.ambient/kd/skinThresholds` are initial guesses for S3. Per D-SR3, checks should be 2×2 in the pattern code (S2).
  - In headless Chromium with an emulated DPR, ResizeObserver `devicePixelContentBoxSize` reports CSS px. `main.js` falls back to CSS size × DPR when they disagree.
  - The goldens in `tests/determinism.test.mjs` must be re-recorded (with a DECISIONS note) if hashState's field list or dmath changes on purpose.

## B1/S1-gl-pitch — 2026-12-06
- **What:** stream S1 (SYNTHESIS §8), the GL core and the pitch.
  - `src/engine/gl/`:
    - `context.js`: WebGL2 creation, caps probe, and a resource registry that re-creates every GL object on context restore. It also provides `debugLose/RestoreContext`.
    - `program.js`: `#include`/`#define`, readable compile errors, a uniform-location map, and a per-context cache.
    - `target.js`: RGBA8/R8/RGBA8UI targets with depth texture or renderbuffer, data textures that re-upload after loss, and an empty VAO.
    - `timer.js`: pooled `EXT_disjoint_timer_query_webgl2`; a no-op when absent.
  - `src/engine/render/`:
    - `projection.js`: oblique world→px, depthKey/depth01, shadowGround, and the world→clip `matrix(camPx)`.
    - `palette.js`: PaletteBuilder (q12 check, cap 48) and the ramp table → texels.
    - `renderer.js`: §4.4 pass graph with `addPass`, per-pass GPU timing, draw counting, `readLowRes()` and `readGBuffer()`.
  - `src/engine/render/passes/`:
    - `pitch.js`: TILE64 grass, analytic lines, box, goal area, spots with grey corners, D arc, centre circle, corner arcs, and the shadow-mask input. `setGeometry()` handles pitch-size variants.
    - `resolve.js`: ramp → palette; Bayer dither for flagged ramps; debug views ramp/level/mask/depth/ids/grid.
    - `present.js`: texelFetch integer upscale, letterbox, and an optional sub-pixel shift.
  - `src/scenes/pitch.js`: `?scene=pitch&cam=x,y&view=…`; arrows scroll (Shift is fast), the camera is clamped per camera.json and rounded to integer px; V and M keys.
  - `src/main.js`: uses `createGLContext` and creates the renderer (`ctx.renderer`, `ctx.glc`, `__SU.renderer`, `__SU.glc`); registers the `pitch` scene; the debug overlay shows draws, CPU ms, GPU ms and cam.
  - `src/game/pitch.js`: `PX.centreCircle.rx` and `PX.dArc.rx` changed 64 → 63.5 (the [?] S0 delegated to S1).
  - `src/README.md`: S1 API section.
  - Tests: `tests/render.test.mjs` (Node) and `tests/browser-pitch.test.mjs` (Playwright).
  - Decisions D-S1-1..3 added; **D-S1-2 is a proposal**.
- **Why:** every later render stream (S2 characters, S3 props/shadows, S7 HUD) adds passes to this graph and writes (ramp, level) into the G-buffer.
- **Verified:** `node --test` 60/60 pass, about 28 s (the new browser test is about 20 s).
  - Ref camera (world px 73,315), `readLowRes()` vs `ref/soccer_ref.png`, with sprite bboxes (+1 px) and the goal block (rows 218–255, x 128–225) masked; 75 614 px compared. Python check and the JS test agree.
    - Palette conformity 100%.
    - **Lines 941/941 = 100%**, including the D arc 87/87 and the spot 9/9.
    - **Grass 74 602/74 673 = 99.905%.** All 71 misses are the bottom arc of the locked centre circle on rows 0–12 (see D-S1-2).
    - With the 110 m geometry variant, grass 74 673/74 673 and lines 941/941 (100%/100%).
  - Present equals readLowRes upscaled exactly at ×1–×6 (320×256 to 1920×1600), with 0 mismatched device px and a black letterbox.
  - Camera +1,+3 shifts the image by exactly −1,−3; the arrow keys scroll in whole px.
  - Lose → restore context gives a byte-identical frame.
  - **3 draw calls/frame.**
  - 60.6 fps at 1280×720 and 58.5 fps at 1920×1080 (×4) in headless SwiftShader (software); CPU render prep 0.14–0.16 ms/frame.
  - Screenshots reviewed: ref window, centre circle, corner, top box, and the ramp/grid/depth debug views.
- **Open issues:**
  - D-S1-2: the locked 105 m pitch cannot give 100% grass on the ref frame; the orchestrator should choose between 110 m (580 px) and accepting 99.905%.
  - The `shadow` pass (P0) is only a cleared R8 mask hook; S3 adds it with `renderer.addPass(pass, { before: 'pitch' })`.
  - The GPU timer is unavailable in headless Chromium (SwiftShader), so per-pass GPU ms comes only from real GPUs.
  - The `grass:wet|muddy|hard` ramps are not defined yet; `view.pitch.type` falls back to `normal`. Pitch types should call `palette.defineRamp('grass:<type>', …)`.
  - Sub-pixel scroll is implemented in present (`view.subpixel`) but no scene sets it (the camera is S7's).
  - `readLowRes()` triggers a Chromium "GPU stall due to ReadPixels" console warning (QA only).

## B1/S5-physics — 2026-12-06
- **What changed (files):**
  - `src/engine/physics/ball.js`: `makeBallParams(T)` (flattens ball, aftertouch, pitch-type and option tuning), `kickBall`, `applyAftertouch` (§3.3 curl, lift and dip with w = 1 − t/0.3, the option multiplier and per-kick multiplier), and `stepBall` (gravity, quadratic drag, curl ∝ spin·|v|/25, spin decay τ 1.4/0.8 s, bounce e 0.55 / xy 0.8 / spin 0.6 with a stop-bounce at 1.5 m/s, rolling −(0.4v + 1)). Also a preallocated contact list (`CONTACT` kinds).
  - `src/engine/physics/collide.js`: `createGoals`, plus swept collisions against post and bar capsules (r 0.06, e 0.6 ± 5°), net panels (back, sides, sloped roof, and the mouth once `IN_NET`) and player body capsules (e 0.3 ± 15°, relative to the player's velocity). `stepBallTick` runs 2 × 120 Hz substeps of integration plus collisions.
  - `src/engine/physics/kinematic.js`: `makeMoverParams`, `stepMover` (accel/decel/turn-rate limits, reverse-turn penalty) and `separateMovers` (soft push plus a hard floor).
  - `tests/physics.test.mjs` (17 tests) and `tests/helpers/physics-scenario.mjs` (a shared deterministic workload for Node and Chromium).
  - `tools/qa/physics.html`: a 2D-canvas plotter with a full-pitch top-down view, a goal zoom and a side view, plus a numbers table. Presets: flights, rolls, aftertouch, posts, net, players and custom sliders. It exposes `window.__PHYS`.
  - `data/tuning/gameplay.json`: `ball.curlAccel_mps2` 11 → 18 (D-S5-2); added `ball.playerBodyRadius_m` 0.3 and `ball.playerBodyHeight_m` 1.85.
  - `src/README.md`: new "engine/physics" API section.
  - `docs/tracking/DECISIONS.md`: D-S5-1..3.
- **Why:** stream S5 (SYNTHESIS §4.8, §8). S6 builds kicks, dribbling, possession and rules on these APIs.
- **Verified:** `node --test` passes 60/60, including the 17 new tests.
  - Roll table: 7.31 / 14.87 / 23.11 / 31.72 / 40.58 / 49.60 / 63.36 m vs 7.3 … 63.4 (≤ 0.4% off); stop times within 2%.
  - Flight table: carry, time and apex for all 7 kicks within ±5% (for example 22/10: 31.49 m, 1.695 s, apex 3.97 m vs 31.7 / 1.70 / 4.0).
  - Aftertouch:
    - A full shot bends **5.17 m** at 25 m; the mirror input gives −5.17 m and no input gives 0. The window lasts exactly 18 ticks.
    - Options: low 3.05, high 6.60, penalty 2.48 m. Early input gives spin 0.70 against 0.25 for late input.
    - Lift raises the apex from 1.02 to 4.43 m; dip lowers it to 0.34 m.
  - No tunnelling:
    - 1 808 shots at 32 m/s across both posts and the bar (1 045 frame contacts) and 3 000 random fuzz shots never brought the ball centre closer than R = 0.170 m to a post or bar axis (minimum 0.17000 m).
    - No entry through the netting, and 0 of 23 outside shots got into the goal volume.
  - Stays in the net: 411 of 500 random shots (14–32 m/s, lobs, random aftertouch) went in and **0 escaped**. A ball dropped on the roof slides off the back.
  - Movers:
    - 0 → 8.5 m/s in 0.317 s; stop in 0.217 s (within one tick of 0.30 / 0.20 s; accel 28 gives 8.4 m/s at 0.30 s).
    - A 90° turn takes 6 ticks; a reverse keeps 0.6 of the speed.
    - 24 bodies crowding one point never got closer than 0.43 m (floor 0.45 m).
  - Determinism: the scenario tape (22 movers plus 20 kicks with aftertouch and collisions, 1 200 ticks) is repeatable and pinned (golden 616551446), and it is bit-identical in Chromium and Node (20 hashes).
  - Budget: about 8–19 µs per tick for the ball plus 22 movers plus separation (target ≤ 300 µs).
  - Allocation: the step code allocates no objects or arrays. With `--trace-gc`, a ball-only run gives 22 scavenges in 220k ticks; the rest is V8 double/u32 boxing (for example the u32 `rngState` writes).
  - Physics page: all 7 presets were screenshotted in Playwright with no console errors, and the flight, aftertouch, posts, net and players PNGs were viewed.
- **Open issues:**
  - S6 owns the ownership, dribble spring, trap/deflect choice, kicker no-touch time (pass it as `ignoreB`) and turning contacts into events. `EVENT_KINDS` has no 'net' or 'player' kind; map NET → bounce/goal sound in the director, or append kinds.
  - `accel_mps2` 28 and `accelTime_s` 0.30 disagree slightly (8.5/0.3 = 28.3); decide which one is authoritative.
  - Optional topspin and wind are not implemented; `P.windX/windY` hooks exist.
  - A ball resting exactly on the net roof seam or the back-top corner relies on r-margins between panels. It is fuzz-tested, but there is no analytic edge or corner collision.
  - `state.rngState` (u32 > 2³¹) is boxed by V8 on every write. It is harmless, but it is the main source of the remaining minor GCs.

## D/anim-pipeline — 2026-12-06
- **Changed:**
  - `tools/anim/` (new), the video→pose→clip pipeline. The README covers usage, the per-step options, what failed and the clip convention.
    - `gen.mjs`: fal video from a locked first frame. It wraps `fal.mjs`, has a price table, appends the framing suffix, refuses reused take labels and logs to `takes.jsonl`.
    - `frames.sh`: 12 fps, crop and masks.
    - `silcycle.py`: free silhouette period, used to choose frames before paying for pose.
    - `pose.mjs`: `fal-ai/sam-3/3d-body` with our own mask, giving 70 named 2D/3D keypoints at $0.02 per frame; a `dwpose` option is kept.
    - `parse_pose.py`: DWPose colour-skeleton decoder.
    - `lift.py`.
    - `rig.py`: FK convention.
    - `validate.mjs`: schema and FK/bone/hinge/ground checks.
    - `sheet.py`: contact sheet and GIF.
    - `annotate.html`: manual fallback, no libraries.
    - `clips.sh`: re-runs the free part of the pipeline for every clip.
  - Clips: `data/anim/run.json`, `jog.json` and `idle.json`, plus `data/anim/README.md`.
  - `ref/locked/I4s_firstframe_side.png`: a pure-profile first frame cropped from the locked I4 sheet, with a line in `LOCKED.md`.
  - Raw data: `assets/gen/anim/{V2_run,V1_idle,_probe,_firstframes}/`.
- **Why:** SYNTHESIS §6.5–6.6 and §7.2–7.3. These are the first locomotion and idle clips for the animator (S-stream), and other agents can use the pipeline for V3–V13.
- **Videos:**
  - V2 `h1` (Hailuo-02 512p, $0.104): a clean run from frame 9, camera tracking, full body in frame. After about 3 s the body turns toward the camera, so only frames 9–27 are used.
  - V2 `s1` (Seedance 1 pro fast 480p, $0.054): stays in strict profile, with a slower jog cadence.
  - V1 `h1` (Hailuo, 3/4) was **rejected**: the stance drifted wide and the arms reached forward.
  - V1 `s2` (Seedance, front, "feet stay planted… ends in the same pose") was accepted.
  - All videos were viewed as frame strips.
- **Verified:**
  - **Contact sheets** (`assets/gen/anim/V2_run/h1/sheet_run.png`, `V2_run/s1/sheet_jog.png`, `V1_idle/s2/sheet_idle.png`):
    - I viewed every revision. In the final run and jog sheets every key matches its source frame: the same leg and arm are forward, and the contacts fall on the landing frames.
    - Idle shows the head turns and a small sway with straight legs.
  - **Cycles:** run 7.9 frames (2 cycles averaged), jog 10.7 frames, idle a 28-frame loop.
  - **Contacts:** run footDownL keys 0–2 and R keys 4–6; jog L 0–3 and R 5–7.
  - **Validator:** `validate.mjs --all` reports 0 errors.
    - Warnings: 8-key cycles exceed the 30° per-key step (the run hip swings 103° in one key, which is real at 8 keys); one jog push-off foot is flagged planted while its boot is 0.88 rp up.
    - JS and Python FK agree to 1e-4 rp.
  - **2D-only path:** lifting h1 from 2D keypoints alone differs from the SAM clip by 1.8° mean.
  - **annotate.html:** smoke-tested in Playwright (load, prefill, click, interpolate, export) with no console errors, and the screenshot was viewed.
- **Problems found and fixed:**
  1. DWPose is unusable on the toy. On the front frame it put the hips at the socks and lost both knees, and it collapsed the side view; the colour table itself was verified correct.
  2. SAM-3D-Body detects no human without a mask; pose.mjs now always sends one.
  3. SAM's single-view depth turns the toy's short legs into a 60° squat on the front idle and splays the legs ±40° in profile. The fix is `--depth planar` for limbs plus `--calib` on the standing frame 1.
  4. In profile the hip line lies along the depth axis, so the facing came out wrong. The fix is `--heading camL`.
  5. Near-straight knees and elbows got ±60° hinge-noise twists. The fix is hinge blending and clamping, with 1-DOF knees and elbows.
  6. Position smoothing shrank fast limbs. Cycles are now phase-averaged instead.
  7. The far foot sits higher in the image, so the ground is now estimated per foot.
- **Spend:**
  - 2 DWPose probes ($0.006), 76 SAM calls ($1.52, including 1 probe), 1 rejected SAM probe (422 no human, $0.02 est, probably not billed) and 4 videos ($0.316).
  - Total est **$1.86** of my $4 budget, but the ledger counts it as $3.72 (see open issues).
  - `fal.mjs ledger`: $9.36 at the end.
- **Open issues:**
  - **`tools/fal/fal.mjs` double-counts spend.** `spent()` sums the 'submitted' and 'completed' rows of the same job, so the ledger shows 2× the real estimate ($9.36 ≈ $4.7 real). The fal owner should count only 'completed' rows plus 'submitted' rows without a completion.
  - The animator (src/, S-stream) must implement the clip convention in `tools/anim/README.md` (XYZ local Euler, G = G_parent·R).
    - `idle.json` uses a `cycle_s` extension field: a phase clip advanced by time.
    - `jog.json` proposes `cycleLength_m` 3.2; `data/tuning/anim.json` has no jog cycle.
  - The run trunk leans about 24° in SAM's fit; it may read as too much at 13 px. The animator's lean layer can scale pelvis rx.
  - The 6-key idle steps about 2.6 keys per second (spec: idle 6 keys); the animator may want to interpolate idle keys.
  - The sheet's 13-px silhouette shows 12–14 rows with the current §4.6 rig. Fitting the rig is 6.1's job (see D-CD3).
  - The remaining clips (V3–V13) are not done.

## B1/S9-qa-tools — 2026-12-06
- **What changed (files):**
  - `data/refscene.json`: the ref-scene fixture. Camera [73,315], grass offset [7,5], bottom goal, and the 11 figures (team, kit as base-palette indices, hair/skin ramps, pose clip + phase [interp], `face_rad` / `yawStep`, root point in screen px / world px / metres, ref bboxes). Also the ball (ground point 166,190; 4×4 pattern) and the scorer's region boxes. Generated from `docs/research/ref-crops/analysis.json` and `ref-analysis.md` §5.
  - `tools/qa/lib/harness.mjs`: shared plumbing.
    - Args parsing; spawns `serve.mjs` on a free port.
    - Headless Chromium, opened with `window.__SU` / `window.__su`, a feature report and console capture.
    - **Hold mode**: rAF is queued, the sim starts at tick 0, and `stepTo()` drives it with `loop.stepN` plus an input tape.
    - `readLowRes`.
  - `tools/qa/lib/png.mjs`: zero-dependency PNG encode/decode plus nearest-neighbour upscale.
  - `tools/qa/refscene.mjs`: renders `?scene=ref` to `render.png`, `render_x4.png` and `meta.json` (`--score` also runs the scorer). It falls back to the pitch scene at the fixture camera when the ref scene is missing.
  - `tools/ref/score.py` reports:
    - palette conformity; exact match overall and per region (grass, lines, D arc box + recall, spot, goal block and full rows, shadow);
    - per figure: bbox exact, silhouette IoU and shadow IoU; histogram L1.
    - It writes `score.json` (byte-stable), `score.md`, `diff_x4.png`, `side_by_side_x2.png` and 15 crops (ref | render | diff), with deltas via `--prev`. Features missing per `meta.json` are reported as n/a.
  - `tools/qa/shot.mjs`: deterministic captures at given ticks (low-res + x3 PNGs plus SHA-1s). Accepts an input tape (key events, plus `setInputs` frames) and `--check` (re-captures in a second page). `--video` pipes rawvideo to ffmpeg for mp4 or gif.
  - `tools/qa/perf.mjs`: the §6.3 bench against the `render.json` budgets. It measures sim, prep and GPU ms per frame, draws, frame time, long tasks and heap, plus a synchronous allocation probe (`gc()`, then 600 × step+render). Output is JSON with pass/fail per budget and deltas vs `--prev`. It falls back to the pitch scene with a scripted pan until the `match` scene exists.
  - `tools/qa/critic-pack.mjs`: runs refscene → score → shots (4 specs, including a pan video) → perf (→ net and `node --test` when asked). It writes `rounds/<round>/critic-pack.md` and `.json` with deltas vs the previous round. A failing step is reported and the rest still run.
  - `tools/qa/serve.mjs`: opt-in `SU_ISOLATE=1` COOP/COEP headers, which give 5 µs timers for perf.
  - `tools/qa/README.md`: usage, the hook and ref-scene contract, and the metric definitions.
  - `tests/qa-tools.test.mjs`: 4 tests covering PNG round-trip, fixture consistency, and the scorer on the ref itself and on a perturbed copy.
- **Why:** stream S9 (SYNTHESIS §6.1–6.3, 6.10). It gives the style, perf and motion critics numbers and images every round.
- **Verified:**
  - **`node --test`:** 64/64 pass (25 s).
  - **Scorer:**
    - On the ref vs itself every metric is 1.0, histogram L1 is 0, 11/11 sprites pass, and two runs give byte-identical `score.json`.
    - The perturbed copy (obj 3 shifted 1 px, 1 off-palette px, 10 goal-line px erased) gives:
      - palette 81 919/81 920, and the palette check FAILs;
      - lines −10, grass −1;
      - obj 3 exact 0.42 and IoU 0.58; the other 10 sprites stay at 1.0.
  - **S1 render via `refscene.mjs`** (fallback to pitch, ref scene absent):
    - palette 100%; lines 974/974 and D arc box 100%;
    - spot 100%; grass 74 807/74 878 = 99.91%. The 71 misses are the centre circle, the same as S1's D-S1-2 figure;
    - goal, shadow and sprites are reported n/a.
    - Two separate renders are byte-identical and give identical scores.
  - **`shot.mjs`:** a 4-tick pan tape with `--check` gives identical SHA-1s. The pan lands on the expected clamp (cam x −20, halfway line at screen y 202; screenshot viewed). The mp4 is 960×768, 121 frames; a gif was also written.
  - **`perf.mjs`** (pitch pan, SwiftShader):
    - 59.8 fps; frame p95 16.9 ms; prep p95 0.12–0.18 ms; sim p95 0.005 ms;
    - 3 draws; GPU n/a (no timer query).
  - **`critic-pack.mjs`:** 28 s end to end with 20 s of perf (target < 2 min). The deltas vs `--prev-round` are rendered.
- **Open issues:**
  - **No `?scene=ref` yet.** S2/S3 (or S1) should add `src/scenes/ref.js` and a `SCENES.ref` entry per the contract in `tools/qa/README.md` (load `data/refscene.json`, draw goal/figures/ball, `report()` n/a list). Until then all figure/ball/goal metrics are n/a.
  - **Allocation budget fails.**
    - The sync probe measures **≈ 540–800 B/frame** for the pitch scene's step+render, against ≈ 87 B/frame for the blank scene.
    - So `renderer.frame` (S1) allocates in the steady state; the budget is 0. This is for the perf critic and S1.
  - The fixture's pose clips and phases (`run` 0/0.25/0.75, `slide`, `gk_ready`), the root points (body-bbox centre column, boot row) and the yaws of obj 4 and 6 are [interp] starting points for S2's fitter. The per-sprite fitter from §6.1 is not built; it needs S2's primitive parameters.
  - The `match` scene does not exist, so perf measures only the render path (no sim/AI load) and the critic pack's match shots are n/a.
  - GPU per-pass timing is unavailable headless; run `perf.mjs --gpu` on real hardware.
  - `tools/qa/net.mjs` (§6.9) is not built; `--net` reports n/a.

## B1/style-critic — 2026-12-06
- Files (review only, no engine code touched): new `tools/qa/style-check.mjs` (integer-scaling + 1-px scroll shimmer + sub-pixel + world-anchoring checks; writes `docs/tracking/rounds/B1/style/`), new `tests/browser-scroll-shimmer.test.mjs` (fast regression of the shimmer check). Ran `node tools/qa/critic-pack.mjs --round B1` (17.8 s).
- Why: S1 §8 style acceptance (grass/lines/palette exact, crisp 1×–6× scaling, no shimmer when scrolling).
- Verification (ref window, pitch-only fallback; no `?scene=ref` yet):
  - palette 81,920/81,920 = 100%; lines 974/974 = 100%; D-arc box 2,163/2,163 (recall 1.0); spot 9/9; **grass 74,807/74,878 = 99.905% → FAIL vs 100%**.
  - Independent check: all 71 misses are *extra* white pixels of the centre-circle bottom arc on rows 0–12 (render line px 1,045 vs ref 974). Grass texture itself: 0 misses outside those rows.
  - Scaling: 10 viewports (320×256…1920×1080, DPR 1/1.25/1.5/2; scales ×1–×4, letterboxed and not) → 0 mismatched device px vs nearest upscale of `readLowRes`, 0 non-uniform s×s blocks, 0 letterbox mismatches. Screenshots ×1–×4 viewed.
  - Shimmer: 1-px steps ±x, ±y, both diagonals (48 pairs each), full-length y pan (343 pairs) and full-width x pan (202 pairs): 0 px changed beyond the expected shift. 0.25-px sweep: 0 spurious changes, 8 rounded changes all rigid. Off-camera anchor (+5,−7): 0/78,435 bad.
  - Palette 100% in 7 other camera positions (corners, centre, pan); corner arcs, D arcs, spots symmetric top/bottom (box edges x 98 / 383 on a 0–481 px pitch).
  - `node --test`: 64/64 pass before the new test; new test passes (all 7 counters 0).
- Open issues:
  - Grass 100% is not met until D-S1-2 is decided (110 m pitch) — the only S1 style blocker.
  - `score.py` "lines" is recall-only: extra line pixels (here the 71 circle px) are counted only under grass. Suggest adding line precision / false-positive count (S9).
  - Perf in this run: render prep p95 2.125 ms (budget 1 ms, FAIL; S1/S9 reported 0.12–0.18 ms — noisy under SwiftShader) and allocation ~621 B/frame (budget 0, FAIL) — for the perf critic / S1.
  - `?scene=ref` missing: figure, ball, goal, shadow metrics all n/a.

## D/clips-outfield — 2026-12-06
- **Changed:**
  - New clips in `data/anim/`: `sprint.json` (V3), `shot.json` (V4), `pass.json` (V5), `slide.json` (V6), `header.json` (V7) and `fall.json` (V12, fall + get-up). Each has a contact sheet and GIF at `assets/gen/anim/<CLIP>/<take>/sheet_<name>.png` / `anim_<name>.gif`. `data/anim/README.md` was updated.
  - `tools/anim/lift.py`:
    - `--retime src:key,...` piecewise time map for one-shots, so clip length = tuning duration;
    - `--event contact=F:L|R / windup / apex / getup / ground=F0-F1` (source frames mapped to keys);
    - `--ground-body` (the lowest body primitive touches the ground, not just the boots; flight ignored), for slides and falls;
    - `--no-body-flip` (the face-vs-hips flip misfires when the face points at the ground; it rolled the prone fall 180°);
    - **bug fix:** knee/elbow rx are clamped to the validator hinge range (straight arms came out at −14…−18°, which failed `validate.mjs`).
  - `tools/anim/splice.py` (new) plus `tools/anim/specs/{pass,header,fall}.json`: build a one-shot from lifted segments, with slerp in-betweens and hand-keyed `add`/`set` joint offsets. dz is recomputed per key (same lowest-primitive rule). It writes a `lift_<name>.json` so `sheet.py` works.
  - `tools/anim/validate.mjs`:
    - checks the new events (`windup`, `apex`, `headContact`, `getup`, `ground`, `airborne`);
    - **duration check against `data/tuning/gameplay.json`** (slide, fall, header airborne span, ±1 frame), per §4.7;
    - `maxJointDeltaPerFrame` is now a warning for one-shots too. It is a blend limit, and a kick's leg whip legitimately exceeds 30° per 1/12 s.
  - `tools/anim/gen.mjs` **bug fix:** Seedance's `camera_fixed` now follows `--camera fixed` (it was always false).
  - `tools/anim/clips.sh` has lines for all six new clips, and `tools/anim/README.md` has a new section.
- **Tuning mapping (clip ↔ data/tuning):**

  | clip | length | tuning |
  |---|---|---|
  | sprint | 8 keys, phase | `locomotion.cycleSprint_m` 4.6 |
  | shot | 9 keys = 0.75 s, windup k3, contact k5 (L) | no tuning duration: the clip is contact-aligned (§4.7), and `windupHold` holds k3 |
  | pass | 10 keys = 0.83 s, windup k3, contact k5 (R) | same as shot |
  | slide | 11 keys = 0.917 s | slideDuration 0.5 + downTime 0.45 = 0.95 s; ground k2–8, getup k8 |
  | header | 9 keys; airborne k1–5 = 4 frames | `header.jumpTime_s` 0.35 (4.2 frames); apex = headContact k3, lift 3.6 rp = +0.5 m |
  | fall | 11 keys = 0.917 s | `player.fallAfterFoul_s` 0.9; ground k3–6, getup k6 |

- **Videos** (11 made, 6 used; I viewed every one as a frame strip):
  - **V3 sprint:**
    - h1 (Hailuo) was **rejected**. It turned to 3/4 at once and the skin tone drifted; SAM swapped the legs and the clip lost its lean.
    - s2 (Seedance) was used: a strict profile, a long stride and about 25° of lean.
  - **V4 shot:** s1 (Seedance) was used, frames 31–39. A ball rolls in and a duplicate ball appears after the kick, but the body motion is clean: backswing, contact at f36, high follow-through.
  - **V5 pass:**
    - s1 (Seedance) was **rejected**: a dribble tap, no pass.
    - h2 (Hailuo) was used, frames 25–34. Hip external rotation was hand-added, because the profile view cannot show the side-foot.
  - **V6 slide:**
    - s1 (Seedance) was **rejected**: a head-first belly dive.
    - k2 (Kling 2.1, $0.28) was used: a feet-first sitting slide, frames 9–33. Its get-up floats, which `--ground-body` fixes.
  - **V7 header:** both attempts failed.
    - s1: the background turned into a pitch and he catches the ball with his hands.
    - s2: he hops forward with no head contact.
    - So the clip is **manual** (`source.method`): s2's standing-jump body from SAM, plus a hand-keyed crouch, head/trunk snap at the apex and two-footed landing.
  - **V12 fall:**
    - s1 backflips before landing prone.
    - s2 switched to a stadium background with a tiny figure, so no mask was possible.
    - The clip is **manual**: a hand-keyed trip, a slerp into s1's SAM hands-down impact, prone frames and s1's get-up (f48–56).
- **Verified:**
  - I looked at the contact sheet of every clip. Rows 1–3 agree key by key: the same leg is back at the windup, the foot is at the ball at contact, the slide is legs-forward and leaning back, the prone frames are flat and the get-up rises in order.
  - `bash tools/anim/clips.sh` re-lifts all 9 clips. run, jog and idle are unchanged apart from the hinge clamp.
  - `node tools/anim/validate.mjs --all` reports 9 clips and 0 errors.
- **Spend:** about $3.10 of my $4: 11 videos ($0.91: 8 Seedance/Hailuo at $0.05–0.10, 1 Kling at $0.28) and 108 SAM frames ($2.16). Unique request ids were counted; the ledger total double-counts (see D/anim-pipeline).
- **Open issues:**
  - The animator (src/) must handle the new events (`windup`, `apex`, `headContact`, `ground`, `airborne`, `getup`) and must mirror the kick clips for the other foot. The shot kicks with L and the pass with R.
  - The shot's contact foot is about 1 rp from the ball position: IK (§4.7) needs to do the final reach.
  - The header and fall are partly hand-keyed. A previewer pass (6.7) at x1 is needed. The fall's trip key (k0) and the header's crouch are my own guesses.
  - Profile-only lifts carry no out-of-plane motion: the shot's hip swing across the body and the slide's leg splay are missing.
  - `fallAfterFoul_s` 0.9 makes a very quick fall + get-up (the video lies down for about 3 s). The gameplay owner may want 1.2–1.5 s; re-run `splice.py` with more prone keys if so.

## B1/physics-critic — 2026-12-06
- **What:** an adversarial review of S5 physics (`src/engine/physics/*`). Review only; I changed no sim code.
- **Files added:**
  - `tests/critic-b1.test.mjs` (20 tests);
  - `tests/helpers/critic-longrun.mjs` (10k-tick ball workload, FNV hash);
  - `tests/helpers/critic-alloc.mjs` (heap growth per tick in a child with a 256 MB semi-space, so no GC runs while it measures).
- **Convention:** a test that documents a known defect is marked `{ todo }`, so the suite stays green. Remove the flag once the defect is fixed.
- **Verification** (`node --test`: 85 tests, 79 pass, 0 fail, 6 todo, 26 s). Expected values were derived independently, not copied from the code:
  - **Roll:** matches the closed form d = v0/k − c/k²·ln(1 + k·v0/c) within 1% or 5 mm, and t_stop within 2 substeps, for v0 0.5–45 m/s (14 m/s rolls 23.11 m against 23.21 analytic).
  - **Flight:** checked against my own RK4 (h = 1e-4). Semi-implicit Euler lands about 1 substep early on every flight:
    - time error ≤ 1.5 substeps;
    - (30,2.5): carry 12.26 vs 12.52, apex 0.261 vs 0.272;
    - (40,1.5): carry −3.4%.
  - **Bounce:** e 0.55, xy ×0.8, spin ×0.6 and the 1.5 m/s stop-bounce all hold.
  - **Aftertouch:**
    - The window is exactly 18 ticks, and t = 0.30 s is closed. Total spin is Σw·6/60 = 0.95 exactly; total lift Δvz = 40·9.5/60.
    - The ±0.3 thresholds are strict.
    - The dip floor −1 never raises a ball that is already falling faster.
    - Option 1.4 clamps spin at ±1. mult 0 and vertical kicks never open the window.
    - Curl is mirror-exact: ±5.17 m.
  - **Posts:** tangential speed is kept and normal speed is ×0.6, re-derived for 15 oblique hits.
  - **Resting ball:** touching a post or inside the back/corner net, it stays bit-identical for 10k ticks, with 0 contacts and 0 rng draws.
  - **Determinism:** a 10k-tick run gives hash 3903423077 (183 contacts) in two runs, and the same in a `--jitless` child. The hash differs per seed.
  - **Lint:** physics only calls `Math.sqrt`, and the step functions contain no object literals or arrays.
- **Open issues (S5 owner):**
  - **Major — roof seam:**
    - A rising shot just under the bar can leave the goal up through the roof. It happened in 1 of 2,808 adversarial shots; repro: 45 m/s from (36.5,4.3,1.2) aimed at (36,0,2.39).
    - Cause: the r-thick roof contact falls at dep < 0, and the extent check `dep >= 0` (collide.js, roof `inside`) rejects it.
    - Fix: use `dep >= −r`, or re-test at the end point.
  - **Major — allocation is not zero (§4.1):**
    - The ball tick allocates about 410–440 B per tick (≈100 B away from the goals); 22 movers plus separation allocate about 2.3 KB per tick.
    - Cause: doubles are boxed as HeapNumbers when passed to or returned from non-inlined calls: `collideGoal`/`collidePlayers(p0x,p0y,p0z…)`, dmath `atan2`/`sincos`/`wrapAngle` (43–50 B per call) and prng `rand` (16 B).
    - Fix: pass p0 through a module Float64Array, and return dmath results through scratch typed arrays.
  - **Minor:**
    - No NaN/∞ guards. One NaN kick or stick value poisons x/y/z/v (and the hash) for good; a NaN kick also leaves the aftertouch window closed.
    - A ball centre exactly on a post axis with vertical motion climbs the post 0.17 m per substep. The degenerate push uses −motion, which is parallel to the axis.
    - A ball placed exactly on top of the crossbar stays balanced forever.
    - The net pass runs after the frame pass and can leave the centre up to 2.2 cm inside a post/bar capsule (outer post/bar/roof junction).
    - The flight bias of 1 substep could be removed with z += ½(vz0 + vz1)·dt. Tables still pass ±5%.
    - Separation: head-on movers reach 0.45 m between centres (bodies of 0.45 m radius touch at 0.90 m). The "push 20 m/s²" is applied as a dt² displacement with no velocity response, so it is too weak to matter; only the hard floor acts.
    - `applyAftertouch` does not clamp |s| ≤ 1: an unnormalised diagonal gives ×1.41 curl. The input layer must normalise.

## B1/code-perf-critic — 2026-12-06
- **Files:** new `tools/qa/alloc-probe.mjs` (per-frame allocation breakdown: baseline, `renderer.frame`, frame minus each pass, `scene.render`/`step`, raw GL calls; 5 windows of gc()+600 calls, median; plus a CDP sampling-heap-profiler list of allocation sites). No src/ changes (review only).
- **Why:** strict code-quality/perf review of B1 `src/**` and `tools/qa/**` against SYNTHESIS §4.1–4.4.
- **Verification (numbers):**
  - `node --test` 65/65 pass (25.4 s). `perf.mjs --seconds 15` (SwiftShader, pitch-pan fallback): 59.8 fps, frame p95 18.9 ms, prep p95 0.26 ms, 3 draws, alloc "627 B/frame" FAIL.
  - `alloc-probe.mjs` (steady state): baseline 0, `renderer.frame` 45.7 B/frame, without pitch pass 21; sampled sites: `renderer.frame` ~25 B (two `performance.now()` boxed doubles, 36 B measured alone), `pitch.draw` ~25 B (template string `grass:${type}` every frame). Raw `gl.uniform*`/`drawArrays` = 0 B. The first gc()+window after boot reads 320–1,900 B/frame (one-off V8 work), so `perf.mjs`'s single-window probe over-reports ~13×; its 64-B slack would also hide the real ~46 B.
  - Physics (Node 22, 600 ticks × 5): ball tick + 22 `stepMover` + separation + aftertouch = 2.6 KB/tick, 2.9 µs/tick; `stepMover`×22 ≈ 2.4 KB (dmath `atan2`/`sincos`/`exp` box doubles per call). Confirms the physics-critic finding; S5's "allocates no objects" holds only for objects, not HeapNumbers.
  - Boot: `blank`/`pitch` at 320×256@1, 1280×1024@1 (×4), 320×256@DPR4 (×4) and 1000×700@1.5 (×4, letterboxed 110/13): ready, 0 console errors/warnings from the engine, 0 HTTP errors; unknown scene shows the message. Context loss/restore: frame byte-identical, resources 10→10, 0 GL errors; 5 cycles retain ~45 KB. 600-frame retained heap −328 B (no leak). CPU `renderer.frame` p50 0.0 / p95 0.1 ms (100 µs timer).
- **Open issues:** see the code-perf-critic report (renderer/physics allocations, timer per-frame object, perf.mjs probe method, contract signature drift, serve.mjs traversal, loop has no error guard, duplicated G-buffer flag constants).

## D/clips-keeper-setpiece — 2026-12-06
- **What:** 7 new clips in `data/anim/` (all `validate.mjs --all`: 16 clips, 0 errors), each with a contact sheet + GIF that I looked at key by key:
  - `dive.json` (V8, keeper dive to HIS LEFT, R = mirror at load; 13 keys = keeper.diveTime 0.5 + diveGround 0.6 s; takeoff k1, airborne k1–6, apex k4, ground k6–12) — `assets/gen/anim/V8_dive/k1/sheet_dive.png`
  - `gk_catch.json` (V9, 6 keys 0.5 s, catch k2, last key = hold pose; arms hand-keyed → `manual`) and `gk_throw.json` (V9, 10 keys 0.83 s, windup k3, release k5; hand-keyed from frames → `manual`) — `V9_catch_throw/h1/sheet_gk_catch.png`, `sheet_gk_throw.png`
  - `gk_shuffle.json` (V13, phase loop 8 keys, period 14.3 frames, cycleLength_m 0.9 proposed) — `V13_shuffle/s2/sheet_gk_shuffle.png`
  - `throwin.json` (V10, 10 keys 0.83 s, windup k2 = hold key, release k5, both feet planted) — `V10_throwin/h2/sheet_throwin.png`
  - `celeb_run.json` (V11a arms-up run, phase loop on run.json legs) and `celeb_kneeslide.json` (V11b, 30 keys = match.goalFreeze_s 2.5; legs hand-keyed after the drop → `manual`) — `V11_celeb_run/h2/sheet_celeb_run.png`, `V11_kneeslide/h1/sheet_celeb_kneeslide.png`
  - Splice specs `tools/anim/specs/{dive,gk_catch,gk_throw,throwin,celeb_run,celeb_kneeslide}.json` (each has a `note` with the exact hand edits); all registered in `tools/anim/clips.sh` (re-run free).
- **Duration mapping (§3.2/§4.7):** dive 13 keys ↔ diveTime+diveGround 1.1 s (checked by validate.mjs); celeb_kneeslide 30 ↔ goalFreeze 2.5 s (checked); catch 0.5 s, keeper throw release at 0.42 s, throw-in release 0.25 s after the windup hold key have NO tuning value yet → proposed `keeper.catchTime_s 0.5`, `keeper.throwRelease_s 0.42`, `throwIn.releaseAfterHold_s 0.25` (D-KS3); shuffle/celeb_run are phase loops (cycleLength_m 0.9 proposed / 4.0 run).
- **Videos (10, via tools/anim/gen.mjs):** V8 h1 Hailuo (REJECTED: hop + backward fall to his right; kept as fallback), V8 k1 Kling 2.1 (used); V9 h1 Hailuo (used); V13 s1 Seedance (REJECTED: stepping in place), s2 Seedance tracked (used); V10 s1 Seedance (rejected: turns to camera at release), h2 Hailuo (used, spliced); V11 run s1 Seedance (REJECTED: hallucinated stadium, no masks), h2 Hailuo (used); V11 knee slide h1 Hailuo (used).
- **Tool changes (tools/anim):** new `calibframe.py` (design-sheet rest frame f000 for clips whose frame 1 is not the rest pose); `lift.py --calib-from`; `splice.py` `"phase"` spec key (phase-loop output); `validate.mjs` dive/celeb_kneeslide length checks; README section; data/anim/README rows.
- **Spend:** ≈ $3.16 of my $4: 10 videos $1.10, 103 SAM-3D-Body frames $2.06, plus 4 SAM jobs ($0.08) submitted but whose result fetch got HTTP 403 (ambiguous, NOT resubmitted). (The ledger total double-counts submitted+completed rows, see D/anim-pipeline.)
- **Verified:** `bash tools/anim/clips.sh` re-lifts/re-splices/re-draws all 16 clips; `node tools/anim/validate.mjs --all` 0 errors; contact sheets inspected (rows 1–3 agree key by key; side row checked for the hand-keyed parts).
- **Open issues:**
  - **fal account balance is EXHAUSTED** (`HTTP 403 "User is locked. Reason: Exhausted balance"` at 17:38 UTC, ledger estimate then ≈ $10.9 real). Every further fal call fails until the owner tops up at fal.ai/dashboard/billing. The ledger cap ($30) does not reflect the real account balance.
  - 3 clips are `manual` (hand-keyed parts), 3 more spliced with hand edits — notes in each clip's `source.note`. Arms in front views are the weak spot of SAM on this toy.
  - `gk_shuffle` hipL abduction 50–60° in the wide-stance keys (validator warning; real wide stance) — check at 13 px.
  - Animator (src/) must: mirror `dive` (and `gk_shuffle`) for the other side; hold `gk_catch` last key until the throw; hold `throwin` k2 while fire is held; drive `celeb_run` by distance like run; ignore root dx/dy in dive (sim moves the keeper).
  - Proposed tuning values (D-KS3) need adding to `data/tuning/gameplay.json` by its owner.

## D/design-critic — 2026-12-06
- **What:** a strict design review of every image in `ref/locked/` and the scene, character, keeper, kit and UI images in `assets/gen/`, checked against `ref/soccer_ref.png`. Also reviewed `docs/design/{references,character,hud}.md` and `font5x7.txt`. No fal spend.
- **Changed:**
  - Deleted `ref/locked/I7_kits_{raw,q}.png` and `ref/locked/I8c_hud_{raw,q}.png`. `ref/locked/LOCKED.md` has a new "Removed" section that gives the reasons.
  - `docs/design/hud.md` §1.1 and §2: the GOAL! x is now 117, as the centring formula gives. The marker anchor is fixed to gy−18..gy−15; before, it said "apex ty−2" and also "rows ty−6..ty−3", which contradict each other. Acceptance check 2 now matches.
  - `docs/design/references.md`: the I7 and I8c paths and status are updated.
  - DECISIONS D-DC1 and D-DC2 added.
- **How verified:**
  - Looked at every locked PNG and at I5_vs_ref and V2 `sheet_run.png`.
  - Palette scan of all `_q` files and `hud_mock`: everything is on the 12-bit grid. hud_mock uses only the 11 ref colours plus U1/U2.
  - Component scan of figure sizes and shadow offsets: ref 12–13 × 8–9 px, shadow +2..+3 px right. I1 is 11–13 × 7–8. I7 is 18–19 × 11–12.
  - hud_mock pixel diff against the ref: the P2 marker apex is 3 rows above the hair, and the edge arrow reaches x 316.
- **Open issues (for owners):**
  - The V2 run contact sheet shows 14-row silhouettes on 4 of 8 keys. Either the previewer uses the old §4.6 rig or D-CD3 is not applied yet.
  - The font has no glyph for ×, …, ❚❚, ↻ or a tick, but hud.md uses all of them.
  - The radar scale is given in the wrong unit ("0.083 rp/px").
  - The hud_mock edge arrow (x 313–316) is outside hud.md's x ≤ 311 clamp.
  - hud_mock and the I8 docs use "KOVAC", the surname of real footballers. Use a name from `data/teams.json`.
  - The hud_mock generator script is not committed.
  - The refscene keeper needs index-7 shirt, bare skin hands, and the readability guard turned off.
  - 1×1 vs 2×2 checks (D-SR3) is still undecided.

## B1/B1-fix-gl — 2026-12-06
- **Files**: `src/engine/render/renderer.js`, `src/engine/render/passes/pitch.js`, `src/engine/render/passes/resolve.js`, new `src/engine/render/gbuffer.js`, `src/engine/gl/timer.js`, `src/engine/gl/context.js`, `src/engine/core/loop.js`, `src/main.js`, new `src/scenes/ref.js`, `tools/qa/serve.mjs`, `tools/ref/score.py`, `tools/qa/perf.mjs` (sync alloc probe only), new `tests/b1-fix-gl.test.mjs`.
- **Why**: B1 critic issues (3 major render/timer allocation and side-effect issues, plus minors).
  - pitch pass: grass ramp id is cached and recomputed only when `pitch.type` or `palette.version` changes. Default is a frozen `EMPTY_PITCH`. The 9 geometry uniforms and `uTargetH` are uploaded only when dirty (after `setGeometry()` and after `glc.onRestore`).
  - renderer: `performance.now()` only runs when timing is on (`createRenderer({timing})` / `setTiming()`; main.js turns it on for `?debug` / `?bench`). The debugView override goes into `fc.debugView` and `view` is never written. Frames are also skipped when `glc.failed`. `dispose()` also disposes the timer.
  - timer: off by default. A fixed pool of `{label, res}` records built on first enable; each query is a `glc.resource`. Pending queries are an Int16Array FIFO, so there is no per-frame object. `dispose()` deletes pooled and in-flight queries.
  - gbuffer.js: `FLAGS` is the single source. It generates `registerInclude('gbuffer')` (FLAG_* consts, bayer2, bayer4, targetToScreen/targetToWorld), which both passes `#include`. `resolve.js` re-exports FLAGS. The resolve grid default tileOffset is now `PX.grassTileOffset`.
  - context: on restore, each `create()` is wrapped in try/catch. Failures are collected into `glc.restoreErrors`, `glc.failed` is set, restore hooks are skipped and `onError` hooks are called (main.js shows a message and sets `__SU.error`). A later clean restore clears the flag.
  - loop: an exception in the RAF frame is caught. It sets `loop.error`, stops the loop and calls `onError`; main.js sets `__SU.error` and `#msg`. `advance()` still throws, for tests.
  - main.js: `teams.json` failures now throw a clear HTTP error (`!r.ok`). The renderer is created lazily (the blank scene builds none). Debug text is rebuilt 2×/s with the fps, not every frame. `?scene=ref` is registered.
  - scenes/ref.js: the fixture becomes a RenderView (camPx, tileOffset, goals, characters, ball) with `report()` (figures n/a until a characters pass exists), so refscene.mjs no longer falls back to the pitch scene.
  - serve.mjs: `resolveSafe()` refuses any dot-segment (`..`, `.git`, `.env*`), requires `f === ROOT || f.startsWith(ROOT + sep)` and checks the realpath against symlink escape. It binds 127.0.0.1 unless `--host`/`HOST` is set, and allows GET/HEAD only.
  - score.py: lines now also has precision (rendered line px that are exact ref line px, unmasked area), `extraPx` and F1. `linesF1` is a 100% check.
  - perf.mjs sync alloc probe: it now calls the unwrapped scene step/render and turns renderer timing off for its window. Before, it counted its own `performance.now()` wrappers (≈ 54 B/frame) plus bench timing (36 B).
- **Verification**
  - `node tools/qa/alloc-probe.mjs --frames 600`, before → after:
    - renderer.frame 48.2 → **2.4 B/iter** (no engine site in the sampled profile; the pitch.js:197 site at 26.2 B and the renderer.js:117 site at 20.9 B are gone).
    - frame without pitch 22.7 → 0; scene.render 46.9 → **0**.
  - `perf.mjs --seconds 60` (SwiftShader, 3602 frames): prep p95 **0.11 ms** (mean ~0.08), alloc **0.6 B/frame [ok]** (it was 91.1 B before the probe fix with the same engine code), draws 3.
  - `refscene.mjs --score` now runs on scene=ref (no fallback). Palette 100%, lines recall 100% (974/974), **lines precision 93.21% / F1 96.48% (71 extra px) FAIL**, grass 99.905% (74807/74878), dArc 100%, spot 100%. Goal/shadow/sprites are still n/a: there is no characters/props pass yet.
  - Browser check:
    - blank scene: `__SU.renderer === null`.
    - `renderer.debugView='grid'` + frame leaves `view.debugView` at 'none'.
    - a thrown scene.render stops the loop with `__SU.error='test-crash'` and shows "Game stopped".
    - production timing is off.
    - 5 lose/restore cycles: restoreCount 1..5, failed false, resourceCount stays 10. Retained heap after gc is 0.7 KB/cycle (5 cycles) and 0.37 KB/cycle (20 cycles), so it is not growing linearly.
  - ref scene grid view screenshot: grid aligned with the tiles.
  - `node --test tests/*.test.mjs`: 83 pass, 6 todo. 1 fail is the physics golden hash (`physics.test.mjs`), caused by concurrent edits to `src/engine/physics/*` (modified 17:51–17:52 by another agent). It passed in my first full run.
  - New `tests/b1-fix-gl.test.mjs`: 5/5 pass (loop onError, restore failure, timer pool/dispose, gbuffer include, serve guard incl. live 403 for `/.git/config` and the `..%2F<root>-x` sibling exploit).
- **Open issues**
  - **D-S1-2 is still undecided (orchestrator).** Grass stays 99.905% and lines F1 is 96.48% because of the same 71 centre-circle px. Adopting 110 m (580 px) is a LOCK change in `src/game/pitch.js` (LENGTH, PX, tests, physics, refscene world px), so I left it to the orchestrator.
  - GPU timer harvest (`getQueryParameter`) still boxes numbers. It only runs with `?debug` / `?bench` and is unmeasurable headless (no extension).
  - `?scene=ref` draws only the pitch until S2/S3 add characters/props/shadow passes. They should update `report()`.

## B1/B1-fix-other — 2026-12-06
- **Files**: `tools/qa/perf.mjs` (allocation probe and budget verdict), `tools/qa/critic-pack.mjs` (perf table shows UNMEASURED, the verdict and the alloc noise floor).
- **Why**: major critic issue on perf.mjs. The sync allocation probe used one gc()+600-frame window right after the first explicit gc(). One-off V8 work inflated that window, so it reported 627 B/frame. A 64 B default slack also hid real small allocations, and null (unmeasured) budgets counted as a pass.
  - The probe now warms (120 frames), calls gc(), warms again, then runs `--alloc-windows` windows (default 7, minimum 5) of gc() + 600 × (step+render). It reports the median, the same method as `alloc-probe.mjs`, and keeps the raw windows in `allocSync.windows`.
  - The same windows over an empty loop give `noiseFloor`. It is reported separately (`budgets.allocs.noiseFloor`, and "floor" in the summary line).
  - `--alloc-slack` now defaults to **0**.
  - A null budget gets `status: 'unmeasured'`. New `out.verdict` is pass / fail / incomplete, and new `out.unmeasured` lists the unmeasured budgets. `out.pass` is true only for 'pass'. The summary marks a budget `[unmeasured]`, not `n/a`.
- **Verification** (SwiftShader, scene=pitch fallback):
  - `perf.mjs --seconds 20` alloc windows `[280.4, 0.1, 2.4, 1.2, 0, 1, 7.2]`, median **1.2 B/frame**, floor 0.
  - A second run (10 s) gave windows `[457.1, 258.8, 0, 2.4, 1.2, 1, 0]`, median **1.2**. The first one or two windows stay inflated even after the double warm, which confirms the critic's diagnosis. The old single-window method would have reported 280-457.
  - Prep p95 was 0.125 ms and 0.105 ms. Draws max 3. Budget verdict: allocs OVER (1.2 > 0 with slack 0), gpuMs unmeasured, so the verdict is "fail (unmeasured: gpuMs)".
  - `alloc-probe.mjs --frames 600`:
    - renderer.frame 1.4 B/iter.
    - With any one pass disabled, the result is 0. scene.render is 0, scene.step is 0, and the raw GL calls are 0.
    - The sampled sites are all V8 internals (IDLE_EXTERNAL, V8 API, evaluate). There is no `src/` site.
  - The minors listed for this fix (score.py line precision/F1, loop onError, context restore try/catch, gbuffer include, serve traversal, main.js `r.ok`/lazy renderer/debug throttle, `?scene=ref`) were already done by B1/B1-fix-gl. I re-checked them:
    - `refscene.mjs --score`: lines recall 100%, prec 93.21%, F1 96.48% FAIL (71 extra px, D-S1-2).
    - `node --test tests/*.test.mjs`: 83 pass, 1 fail, 6 todo. b1-fix-gl's loop/restore/serve tests pass.
- **Open issues**:
  - The ~1 B/frame median is not from engine code. Because slack is 0, the allocs budget reads OVER. The orchestrator should decide whether to accept a documented noise slack (e.g. `--alloc-slack 4`) or keep it strict.
  - Determinism golden-hash test fails because of concurrent edits to `src/engine/physics` and `dmath.js`, which are not mine.
  - Goal, shadow and sprite metrics stay n/a until S2/S3 passes exist.

## D/motion-critic — 2026-12-06
- **What**: strict motion review of all 16 `data/anim/*.json` clips. No fal spend ($0).
  - Ran `node tools/anim/validate.mjs --all`: 16 ok, 0 errors, warnings only. Viewed every contact sheet in `assets/gen/anim/*/*/sheet_*.png` next to its source frames.
  - Measured FK foot heights, stance foot travel against `cycleLength_m`, loop seams, event keys and hand spacing (scratch scripts, numbers below).
  - New `tools/anim/rast13.py` is a crude point-splat stand-in for the SDF impostor rig at 13 px. It projects through the §2.2 oblique mapping in facings S, N and E and prints rows and bottom-aligned IoU against the ref sprites. It is not the renderer.
  - Output: `assets/gen/motion-critic/loco_13px_vs_ref.png`, with run, jog and sprint vs ref obj 3/9 (S), obj 0 (N) and obj 4 (E).
- **Findings**: full list in the critic's structured return. The main ones:
  1. **Trunk lean breaks the front and back silhouettes.** The run (−24°) and sprint (−27°) pelvis pitch passes through the oblique y-shear. In S the head sinks about 2 rows onto the chest, so the face covers the shirt. In N the figure stretches to 14–17 rows; the ref back run is 12.
  2. **Locomotion feet skate.** The planted foot moves 1.8–2.6 rp per key, but the ground moves 3.57 (run) / 2.86 (jog) / 4.11 (sprint) rp per key. Foot-plant IK is infeasible for the 3–4-key `footDown` ranges. The run L foot also sits 0.6–0.7 rp in the air at k0 and k2, although they are flagged down.
  3. **Shot has no backswing.** hipL stays +59..+70° through k0–k4, and at contact the kick foot is 3.1 rp above ground and 4.3 rp in front. The follow-through leans back 34°.
  4. **Hands cannot hold a ball.** gk_catch hands are 7.7 rp apart and throw-in hands about 7 rp apart; the ball is about 1.6 rp. The rig arm (2.8 rp) cannot raise the hands above head height (max z ≈ 11, head top 13.2), so arms-up poses (celebration, throw-in, catch) cannot read at 13 px.
  5. **SAM "sitting" artefact.** gk_catch and the kneeslide run-in have hips at 67–90° flexion while the source stands upright. The kneeslide right foot stays planted for all 30 keys, including the run-in, and there is a 1-key teleport from stride to kneel at k8→9.
  6. **celeb_run arms are asymmetric.** The left arm is abducted to about shoulder height; the source has both fists up.
  7. **Event off-by-ones and timing.** slide `ground` starts at k2 while the pelvis is still at 3.8; fall is prone at k2 but `ground` starts at k3; pass contact at k5 (0.42 s) is too slow for a tap pass under §4.7 contact alignment.
- **How verified**: FK numbers come from `tools/anim/rig.py`. I viewed the sheets and my 13-px renders myself, for example `python3 tools/anim/rast13.py run,jog,sprint <out.png>`.
- **Open issues** (owners: anim pipeline / S4b anim runtime / rig fitter):
  - cap the rendered trunk pitch for N/S facings, or re-lift with lean ≤ 10°;
  - shorten `footDown` ranges or use a stance-consistent cycleLength (run ≈ 2.5 m, jog ≈ 2.0 m, sprint ≈ 3.0 m);
  - re-key the shot windup, catch/throw-in arms and celeb_run left arm;
  - lengthen the rig arms or add a hand-reach IK for overhead poses;
  - legs at hip x ±1 with r 0.95 leave no 1-px leg gap.

## B1/B1-fix-phys — 2026-12-06
- **Files:**
  - `src/engine/physics/collide.js`: rewritten around a Float64Array register file `W`; `capsuleContact` = sweep + resolve; net and frame re-check written inline.
  - `src/engine/physics/ball.js`: NaN guards, |stick| clamp, trapezoid flight, `stepBallP`, `pushContact(c, kind, id, end, b, buf, i)`, `rotateVelXYAt`.
  - `src/engine/physics/kinematic.js`: `atan2To`/`sincosAt`; separation contact plus a 0.72 m floor.
  - `src/engine/math/dmath.js`: `_red`/`_at` typed-array registers, a single sincos kernel, new `atan2To`/`sincosAt`, literal negated constants. Bits are unchanged (determinism vectors pass).
  - `tests/critic-b1.test.mjs`: 6 todo flags removed, allocation ceiling 1024/8192 → 64 B.
  - `tests/physics.test.mjs`: golden re-recorded.
  - Docs: `src/README.md`, SYNTHESIS §4.2 signatures amended, DECISIONS D-S5-4/D-S5-5.
- **Why:** physics-critic and code-perf-critic findings (2 major, 7 minor).
- **Verification (same measurements as the critics):**
  - Adversarial sweep (2,808 shots): frame penetrations 2 → 0, net crossings 1 → 0, min centre–axis 0.14822 → 0.17000 m (limit 0.17). The roof-seam repro now passes.
  - Allocation (`critic-alloc.mjs`, no GC): ball 411 → 6.3 B/tick; 22 movers + separation 2,309 → 1.2 B/tick (harness floor ≈1.1).
  - Flight vs RK4: (30,2.5) 12.26 → 12.50 m (RK4 12.52); (40,1.5) 9.84 → 10.16 m (10.18), i.e. −3.4% → −0.2%.
  - Ball on a post axis: stays at centre z 0.987, 0.170 m from the axis (previously it climbed to 1.91). Ball on top of the crossbar: falls off after 46 ticks (previously never). NaN/∞ kick or stick: the state stays finite.
  - Head-on movers: closest approach 0.45 → 0.72 m.
  - `node --test`: 90/90 pass, 0 todo. The Chromium/Node physics tape is identical (golden 4179011015). The `--jitless` hash matches.
- **Open issues:**
  - Rarely executed code still allocates while it runs un-optimized (Ignition boxes doubles). Examples are the first post/player hits after load, and `kickBall` (an input event, ≈100 B per kick). Steady state is ≈0.
  - S6 should define the CONTACT → EVENT_KINDS mapping (net/bar/player have no event kind) in one place.
  - The separation `minDistFrac` (0.8) is not in the tuning JSON yet.
  - prng `rngState` above 2^30 is a heap double; it is fine as long as MatchState keeps a Double field representation.

## B1/B1-verify — 2026-12-06
- **Files:** new `docs/tracking/rounds/B1/B1.md` (summary, §8 metrics table for S0/S1/S5/S9, carry-over list). Regenerated `docs/tracking/rounds/B1/{critic-pack.md,critic-pack.json,perf.json,refcompare/*,shots/*,style/*}`. No `src/` changes.
- **Why:** final verification of round B1 against the SYNTHESIS §8 acceptance criteria.
- **Verification:**
  - `node --test`: 90/90 pass, 0 todo (23 s).
  - `critic-pack.mjs --round B1 --tests --perf-seconds 20`: 53.8 s (< 2 min).
  - refscene (scene=ref): palette 100%, lines recall 100% (974/974), precision 93.21%, F1 96.48%, D arc 100%, spot 100%, **grass 99.905% FAIL** (71 px, D-S1-2).
  - Perf (SwiftShader): 59.9 fps, prep p95 0.115 ms, 3 draws, **alloc 2.4 B/frame OVER** (strict 0 slack; floor 0), GPU unmeasured.
  - `style-check`: ×1–×6 scaling 0 mismatched px; shimmer 0 px in all directions and pans.
  - Physics: bend 5.17 m; roll and flight within ±5%; 0 tunnelling or illegal entries over 1,808 + 3,000 + 500 shots; 5.5 µs/tick.
  - dmath: Node and Chromium bit-identical (24,240 patterns).
  - `score.py` re-run is byte-stable.
- **Open issues:**
  - D-S1-2 decision (grass/lines F1).
  - Alloc slack decision.
  - S2/S3 metrics are n/a.
  - No `match` scene for perf (S6).
  - Critic-pack does not show line precision/F1.
  - `style-check --round` with an absolute path writes under `rounds/`.
  - Details in `docs/tracking/rounds/B1/B1.md`.

## D/design-fixer — 2026-12-06
- **No fal spend** ($0). All fixes are data and tooling. The ledger total is unchanged at $21.79.
- Critic items 1–3 were already done: I7/I8c removed from ref/locked, and the hud.md marker anchor fixed. I checked that LOCKED.md "Removed", references.md and hud.md §2 / acceptance check 2 agree. ref/locked has no other changes.
- Rig (D-DF1, D-DF3, D-DF4):
  - New `data/anim/_rig.json` with the D-CD3 rest, armReach 0.8 and figureDepthScale 0.5.
  - `tools/anim/rig.py`, `validate.mjs`, `sheet.py` and `rast13.py` now use it.
  - validate.mjs gets a 13-px row-budget check and armReach-aware bone checks.
  - Every clip was re-lifted with `tools/anim/clips.sh`. Before any change I checked that clips.sh reproduced the existing data byte-for-byte.
- Locomotion (D-DF2): new `tools/anim/locofix.py`, applied to run, jog and sprint, with the run fully symmetrized.
  - **Lean:** −24/−27/−17° → −8.4/−9.2/−5.8°.
  - **Bounce:** the run's pelvis range is now 4.52–5.12 (was 4.39–5.77).
  - **footDown:** landing key only (+1 key).
  - **Jog cycleLength_m:** 3.2 → 1.1 (stance-consistent).
  - **Rows:** 12–13 in S/N/E for run, jog, sprint and celeb_run. rast13 run N IoU vs the ref is 0.62–0.76 (was 0.43–0.65).
  - Images: `assets/gen/design-fixer/loco_13px_vs_ref{,_fullshear}.png`.
- celeb_run: pelvis, legs and root are copied live from run.json (new splice `copy`).
- shot: the legs are hand-keyed (`specs/gen/shot_spec.py`).
  - k3 windup: kick hip −35, knee −110, foot behind and up.
  - k5 contact: kick ankle (y 1.3, z 1.35) beside the plant foot.
  - Follow-through: hip +62/+72, trunk +6/+8.
  - Plant leg solved by IK with the boot flat.
- pass: 10 → 7 keys, windup k0, contact k2 = 0.17 s.
- gk_catch: ready-stance legs (hips 25–30, knees −35..−42, pelvis −10..−12, no yaw). Arms solved so the gloves sit at x ±0.86–1.17, 1.7–2.3 rp apart, in front of the chest.
- throwin: symmetric arms, hands ±1.0–1.25 rp apart, release moved to k4 (hands in front of and above the forehead). The windup hands are at z ≈ 10.6, behind the head.
- celeb_kneeslide:
  - k0–8 run-in from run.json with alternating contacts.
  - k9–10 transition keys replace the cut; the shR jump is gone. The largest step left is 96° on shL at k17→18, which is the video's own arm raise.
  - Drop at k11.
  - Kneel with ankles −75: shins and knees on the ground, toes back.
- Verified: `node tools/anim/validate.mjs --all` passes 16/16 clips with 0 errors. I looked at the contact sheets for run, shot, gk_catch, throwin and kneeslide, and at the rast13 13-px sheet.
- Docs: docs/design/character.md §8, data/anim/README.md, tools/anim/README.md, DECISIONS D-DF1..D-DF6.
- Open issues:
  - (1) `data/tuning/anim.json` must adopt `_rig.json`: rest_rp, armReach, plus `locomotion.cycleJog_m` 1.1 and `keys.jog`. The animator must also apply armReach and figureDepthScale; that is src, outside my area.
  - (2) Foot-plant IK must only run below about 2.4 m/s, because run and sprint skate at the tuned cycle lengths.
  - (3) Rig limit: hands and a held ball cannot clear the 12.8-rp head top, so the throw-in windup ball is hidden behind the head in S. A held-ball draw-priority rule is proposed.
  - (4) Shot contact knee is −68° rather than −30°, a consequence of the boot and ball geometry (D-DF6).
  - (5) jog bounce is 0.62 rp (warning). gk_throw and header have keys at 13.5–13.6 px, inside the tolerance.

## D/design-lead — 2026-12-06
- **New `docs/design/DESIGN.md`:** the locked design document. It covers:
  - the locked-reference index (what each file specifies and what not to use it for)
  - the style amendments
  - the character and rig summary (the `data/anim/_rig.json` rig wins over SYNTHESIS §4.6)
  - the kit rules
  - the 16-clip table with keys, durations, events and an A/B/C quality grade
  - the S4b runtime rules
  - a pointer to the HUD spec
  - 10 open issues with owners
  - the changes vs SYNTHESIS and which wins
  - spend
- **Clip events (D-DL2):**
  - `data/anim/slide.json`: ground [3,8]. Made by re-lifting with `tools/anim/clips.sh` event frame 14.
  - `data/anim/fall.json`: ground [2,6], via `tools/anim/specs/fall.json`.
  - The joint frames are byte-identical; `data/anim/README.md` is updated.
- **HUD (D-DL3):**
  - `docs/design/hud.md`: holder box width and priority, radar scale, arrow clamp box, room-code rule, glyph use.
  - `docs/design/font5x7.txt` gains × … ❚ ✓ (63 glyphs); the preview is regenerated.
  - New generator `docs/design/gen/hud_mock.py`. It reproduces the old mock with 0 differing pixels. It then rebuilt
    `hud_mock.png`/`_x3` and `ref/locked/hud_mock.png` with the invented `9 VIDOVIC` in place of the real surname
    KOVAC. `references.md` is reworded.
- **`ref/locked/LOCKED.md`:**
  - the hud_mock line is updated
  - a precedence section says hud.md overrides I8a/b/d, I1 is for density only, and I6 is shape-only
- **`docs/design/character.md` §6:** the refscene keeper exception (D-DL4).
- **Verified:**
  - `node tools/anim/validate.mjs --all` gives 16/16 ok, 0 errors.
  - `hud_mock.py --check` gives a 0-pixel diff with the old name.
  - I looked at the new mock, the font preview, the ref, the ref object sheet, `loco_13px_vs_ref.png` and I4.
  - fal spend $0; the ledger total is $21.79 of $30.
- **Open issues:**
  - `data/tuning/anim.json` still holds the old rig. It needs rest_rp, armReach, figureDepthScale, cycleJog_m 1.1 and
    the IK speed gate.
  - The front/back legs merge into a 4-px block (rig radii, 6.1 fitter).
  - The held-ball-over-head render rule is not built.
  - Clips not yet fixed: idle head snap, header end snap, dive flight and hands, gk_shuffle re-key, celeb_run arm
    symmetry.
  - Kit checks need a 1× render.
  - The top goal, corner flag and night mode have no pixel mock.
  - The hud_mock generator could move to tools/qa.
