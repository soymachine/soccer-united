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
