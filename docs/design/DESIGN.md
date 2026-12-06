# Soccer United: locked design document (D/design-lead, 2026-12-06)

This is the **single design entry point for builders**. It indexes every locked reference, fixes the character, rig,
kit and animation rules, points to the HUD/menu spec, and lists what changed against `docs/research/SYNTHESIS.md`
and what is still open.

**Precedence, highest first:**
1. `ref/soccer_ref.png`
2. SYNTHESIS §2 [LOCK] rows, **except where §8 below says this document wins**
3. this document and the docs it points to (`character.md`, `hud.md`, `data/anim/_rig.json`)
4. AI references in `ref/locked/`
5. anything in `assets/gen/`, which is never authoritative

Generated images and videos are reference and data only. They are never shipped and never sampled for pixels.

---

## 1. Locked references (`ref/locked/`, provenance in `ref/locked/LOCKED.md`)

| File | Specifies | Trust it for | Never use it for |
|---|---|---|---|
| `ref/soccer_ref.png` (not in locked/, the master) | Everything visual: palette (11 colours), pitch, lines, grass tile, goal and net, ball, 12–13-row players, shadows, light direction | Pixel-exact targets (refscene, D23) | – |
| `I4_character_sheet.png` | Outfield character identity: neutral kit, T-pose/front/side/back, vinyl-toy style | Video first frames, identity, the 4-region kit read for pose models | Proportions (its head is 30%, not 38%) and rig sizes |
| `I4f_firstframe_front.png` | Front-view video first frame | Front clips (idle, pass front, celebrations) | – |
| `I4v_firstframe_34side.png` | 3/4 first frame | Only if a 3/4 clip is wanted (it is not sagittal) | Side clips (use I4s) |
| `I4s_firstframe_side.png` | Exact profile crop of I4 | Side clips (run, jog, sprint, shot, slide, header, throw-in, fall) | – |
| `I6_keeper_sheet.png` | Keeper shape: long sleeves, big glove blob | Keeper silhouette rules (character.md §6) | **Colours.** The refscene keeper is index 7 with bare hands (D-DL4) |
| `I6v_firstframe_keeper_ready.png` | Keeper ready-stance first frame | Keeper video clips (dive, catch/throw, shuffle) | – |
| `I1_midfield_raw/_q.png` | Midfield density: about 10 players of 11–13 rows in a 45-m window, spacing 40–90 px | AI placement and spacing sanity | Lines, the centre spot (5×5 solid, wrong), circle ratio (0.86 vs spec 0.78), grass, figure widths. Not for the refscene |
| `I8a_title_raw/_q.png` | Title hierarchy: two-line logo with red block shadow over a dimmed pitch | Hierarchy only | Sizes, glyphs, colours. **hud.md wins** |
| `I8b_teamselect_raw/_q.png` | Team select: P1 / VS / P2 panels | Hierarchy only | The 3×2 kit grid and plain background. **hud.md §3.3 wins** |
| `I8d_goal_font_raw/_q.png` | GOAL! band layout | Band, word, subline hierarchy | Its glyphs (glitched). The font is `font5x7.txt` |
| `hud_mock.png` | **Pixel-exact HUD target:** holder box, clock, P1/P2 markers, off-screen arrow | Exact rows and columns (hud.md §1–2) | – |

Removed (D-DC1): `I7_kits_*` (drawn at 1.45× scale, wrong kit set) and `I8c_hud_*` (contradicted the mock).
Rejected and never locked: I2 top goal (geometry wrong in all 5 variants), I3 corner (pole 4 m tall), I5 pixel
turnaround (rough guide only, `assets/gen/character-design/I5_run8_q13*`) and I9 night (gradients, blob shadows).

**Reproducible design artefacts:**
- `docs/design/gen/hud_mock.py` rebuilds `hud_mock.png` and `_x3`. With the old holder name it reproduces the
  previous mock with 0 differing pixels.
- `docs/design/font5x7.txt` is the font (63 glyphs; × … ❚ ✓ added in this round). Its preview is
  `font5x7_preview_x5.png`.

## 2. Style spec

SYNTHESIS §2 is the spec, with two amendments:
- **Pitch length is 110 m / 580 world px** (D-ORC-4, orchestrator). SY is unchanged and the halfway line is at py 290.
  Read every "554" in §2.3 as 580 for the bottom goal line; the markings stay relative to the goal lines.
- **Radar scale:** see hud.md §1.

The scene facts that have no visual reference are defined analytically:
- Top goal: references.md §I2.
- Corner flag: 11-px pole, 4×3 pennant, toon frame rule (references.md §I3).
- Night mode: per-light shadow channels (SYNTHESIS §2.5).

Builders implement these from the rules, not from an image (see §7).

## 3. Character design and rig

The full detail is in `docs/design/character.md`. This is the summary builders need.

- **Identity:** I4 (neutral kit), I6 (keeper). Hair, skin and kit come from `data/teams.json` slots. Black hair is
  index 3. Ginger/brown hair reuses skin ramp 1 (5/6/10). Light always comes from the screen-left, whatever the
  facing: mirrored facings re-light and never mirror the shading.
- **Size:** 12–13 rows (13 rows is 1.8 m); height classes ±1 row. Width 8–9 px front/back, 8 at 3/4, 5–6 in profile.
  Row budget as SYNTHESIS §2.6 (head r0–r4 with the chin row shared, shirt r4–r6, shorts r7–r8, legs r9–r10,
  socks r11, boots r12).
- **Rig (WINS over SYNTHESIS §4.6): `data/anim/_rig.json`.** Every clip is authored and validated against it.
  - **Rest pose (D-CD3):** pelvis 5.0, spine 7.2, neck 8.2, head 10.4 with r 2.4 (top 12.8 rp), shoulders (±3.0, 7.9),
    elbows (±3.3, 6.4), hands (±3.4, 5.2), hips (±1.0, 4.4), knees (±1.0, 2.4), ankles (±1.0, 0.9).
  - **Primitives:** shorts box 5×2; torso box 6×2.6 with r_corner 1; arm capsules r 0.5; thigh r 0.95; shin r 0.9;
    boot r 0.6 with the toe +1.2 forward.
  - **Arm reach (D-DF4):** forearm length = `1.2 + 0.8·max(0, dir.z)` after FK. Raised hands reach z 11.4; hanging
    hands stay at rows r6/r7.
  - **figureDepthScale 0.5 (D-DF3):** project each joint's depth offset from the snapped root with SY·0.5. This keeps
    front and back strides at 12–13 rows. Contacts and shadows stay at their true ground positions.
- **Head and face:** 5×5 head. Hair styles short/long/bald/afro/ponytail/curly as in character.md §5. Face features
  are 1-px point features: lit eye white at yaw −25°, shaded eye grey at +25°, nose skin, mouth black.
- **Keeper:** same skeleton, sleeves in the shirt slot down to the wrist, a 2-px glove blob, ready pose with the
  pelvis −0.8 rp. **Refscene exception (D-DL4):** shirt index 7, bare skin hands, readability guard off.
- **Known rig limit:** a held ball can never clear the 12.8-rp head (character.md §8). A renderer rule is proposed:
  draw the held ball above head priority during the throw-in windup (open issue, §7).

## 4. Kit rendering rules

- Slots are hair, skin, shirt, shirt2, shorts, socks and boots (always black). Every kit is **flat**, one colour per
  slot, on the 12-bit grid (q12 from `data/teams.json`). There is no kit shading.
- Patterns are evaluated in **body/limb-local space**, so they stick to the body:
  - **vstripes:** 1-px columns. Confirmed legible.
  - **sash:** one 2-px diagonal band from the left shoulder to the right hip.
  - **sleeves:** the arm capsules use shirt2.
  - **checks: 1×1 stays the default (SYNTHESIS §2.6 LOCK), with a 2×2 alternative behind the render knob
    `checkSize` (1|2).** D-SR3's 2×2 proposal came from the removed I7, which was drawn at 1.45× scale, so it is not
    evidence. The choice is made on the SYNTHESIS 6.8 kit sheet at 1× on both grass bands (D-DL5).
- **Readability guard:** OKLab dE between kit and grass must be ≥ 0.10, otherwise the colour is stepped one q12 level
  (MEX, CMR, NGA, IRL). Kit clash: swap the away kit below dE 0.12. Keeper colour comes from the GK candidate
  search (D20).
- Per-match palette: the 11 ref colours plus kits, GK, skin and hair ramps, plus HUD U1/U2. Target ≤ 32 entries,
  hard cap 48. The refscene uses exactly the 11 ref colours.

## 5. Animation clips (`data/anim/*.json`, 12 fps, format SYNTHESIS §4.3, convention `tools/anim/README.md`)

`node tools/anim/validate.mjs --all` passes **16/16 clips with 0 errors** (checked 2026-12-06). `tools/anim/clips.sh`
rebuilds every clip with no fal spend. Contact sheets are at `assets/gen/anim/<clip>/<take>/sheet_*.png`.

**Quality key:**
- **A:** reviewed by the critic and fixed, reads at 13 px.
- **B:** usable, minor critic notes open.
- **C:** usable as a placeholder, known defect.

| Clip | Mode | Keys / duration | Events | Source | Quality |
|---|---|---|---|---|---|
| run | phase loop | 8, cycle 4.0 m (0.66 s) | footDown L k0–1, R k4–5 | V2 Hailuo + locofix (symmetric, lean ×0.35) | **A**: S/N/E 12–13 rows, N IoU 0.62–0.76. Plant IK **off** |
| jog | phase loop | 8, cycle 1.1 m | footDown L k0–1, R k4–5 | V2 Seedance + locofix | **B**: bounce 0.62 rp (limit 0.6); one key rounds to 14 rows in a facing (validator warns, under the 13.6-px error) |
| sprint | phase loop | 8, cycle 4.6 m | L k7/k0, R k3–4 | V3 Seedance + locofix | **B**: one E key is 11 rows. Plant IK off |
| idle | phase loop (time) | 6, 2.33 s | both feet down | V1 Seedance | **C**: head yaw steps up to 26° per key, a visible twitch (open) |
| shot | time | 9, 0.75 s | windup k3 (held), contact k5 foot L | hand-keyed legs + video arms | **A**: kick knee −68° at contact (rig-limited, D-DF6) |
| pass | time | 7, 0.58 s | windup k0, contact k2 (0.17 s) foot R | V5 Hailuo + splice | **A** |
| slide | time | 11, 0.917 s | ground **k3–8** (fixed this round), getup k8 | V6 Kling | **B**: ends in a crouch, so it relies on the crossfade |
| header | time | 9, 0.75 s | airborne k1–5, apex/headContact k3 | V7 jump + hand keys | **B**: snaps to the exact rest pose at k7–8 (open); one key rounds to 14 rows |
| fall | time | 11, 0.917 s | ground **k2–6** (fixed this round), getup k6 | V12 + hand-keyed trip | **B** |
| dive (L; R = mirror at load) | time | 13, 1.083 s | takeoff k1, airborne k1–6, apex k4, ground k6–12 | V8 Kling + hand arms | **B**: the flight is only 0.4 rp high, "apex" really means full stretch, the hands are not together (open) |
| gk_catch | time | 6, 0.5 s | catch k2, last key = hold | hand-keyed ready legs and solved arms | **A** |
| gk_throw | time | 10, 0.83 s | windup k3, release k5 | hand-keyed | **B**: no defect found. Keys at 13.5–13.6 px; one S key is 11 rows |
| gk_shuffle | phase loop | 8, 0.9 m | L k2–4, R k0–1/k4–7 | V13 Seedance | **C**: the source crosses the feet, the swing foot rises 2.6–2.9 rp, hip twist above 45°. Re-key by hand (open) |
| throwin | time | 10, 0.83 s | windup k2 (held), release k4 | hand-keyed with solved arms | **B**: the ball cannot clear the head (rig limit) |
| celeb_run | phase loop | 8, 4.0 m | = run | V11 arms + run.json legs | **B**: arms still asymmetric (critic minor) |
| celeb_kneeslide | time | 30, 2.5 s (= goalFreeze) | run-in k0–8, drop k11, ground k11–29 | V11 arms + run.json + hand kneel | **B**: one 96° arm step at k17→18 |

**Runtime rules for S4b:**
- **Phase-driven locomotion.** Foot-plant IK is allowed only below about 2.4 m/s, i.e. jog and idle. Run and sprint
  play without plant IK.
- **Kicks.** The clip starts at `kickTick − contact/fps`. windupHold freezes the `windup` key while fire is held.
- **Mirroring.** Mirror clips (dive R, shuffle right) at load: swap L/R joints and negate ry/rz and x.
- **Celebration** is chosen randomly from the seed: celeb_run or celeb_kneeslide.
- **Procedural layers** go on top, as listed in SYNTHESIS §4.7: acceleration lean ≤ 12°, head look-at, windup twist.

## 6. HUD, menus and touch: `docs/design/hud.md` (pixel target `hud_mock.png`)

This round's changes (D-DL3):
- **Holder box:** x 4..(8+w), as in the mock. It is hidden whenever the score strip shows.
- **Radar scale:** 481/40 ≈ 12.03 and 580/48 ≈ 12.08 world px per radar px on the two axes. The pitch is
  letterboxed 40×48 inside the 40×52 box.
- **Off-screen arrow:** the clamp applies to the arrow + digit + shadow box, inside x 2..317 and y 18..253, as in the
  mock.
- **Room-code entry** ignores O, I, 0 and 1.
- **Font:** the glyphs × … ❚ ✓ were added, and ↻ was dropped.
- **Mock holder name:** the real surname KOVAC was replaced by the invented `9 VIDOVIC` (CRO, `data/teams.json`).

## 7. Open design issues (owner in brackets)

1. **Adopt the clip rig in `data/tuning/anim.json`** [orchestrator/S4b]:
   - copy `rest_rp`, `armReach` and `figureDepthScale` from `data/anim/_rig.json`
   - add `locomotion.cycleJog_m` 1.1
   - set foot-plant IK to apply only below about 2.4 m/s

   Until this is done, the engine and the clips disagree by 0.4 rp at the head.
2. **Leg separation** [S2/6.1 fitter]: hips at ±1.0 with thigh/shin r 0.95/0.9 merge the legs into a 4-px block in
   front and back views (visible in `assets/gen/design-fixer/loco_13px_vs_ref.png`). The ref has 2-px legs with a
   1-px gap. Try hip/knee/ankle x ±1.5 or the diamond metric with r ≤ 0.7, then verify against ref obj 0/1/3.
3. **Held ball over the head** [S2 renderer]: during the throw-in windup, draw the held ball with priority over the
   head.
4. **Clips still open** [anim]:
   - idle: head-yaw steps
   - header: rest-pose snap at the end
   - dive: flight height and the hands not together
   - gk_shuffle: re-key by hand from the I6v ready pose
   - celeb_run: arm symmetry
   - jog: bounce 0.62 rp
5. **Kit checks: 1×1 or 2×2** [S2 + design critic]: decide on the 6.8 kit sheet at 1× (D-DL5).
6. **Top goal, corner flag/arc and night mode** have no pixel mock [S1/S3]: build them from references.md §I2/§I3
   and SYNTHESIS §2.5, then have the style critic check engine renders.
7. **Goal shadow vs player sun** (`goalShadowScale`, default 1.0) [style critic, after S3].
8. **Per-facing targets for the NE/NW/SE/SW facings:** the ref only has S, N, profile and 3/4 front. I5 is a rough
   guide; judge on engine renders [S2/motion critic].
9. **Menu screens at the dim remap** (title, team select with the ×3 figure) have no mock. Build them in engine [S7].
10. **Mock generator location:** `docs/design/gen/hud_mock.py` lives in docs because `tools/qa`/`tools/ref` are
    outside this agent's area. Move it under `tools/qa/` if wanted [orchestrator].

## 8. Changes vs SYNTHESIS.md (which wins)

| Topic | SYNTHESIS | Now | Wins |
|---|---|---|---|
| Rig rest (§4.6) | head 10.8, top 13.2 (14 rows at bias ≥ 0.3) | D-CD3 rest, top 12.8 (`data/anim/_rig.json`) | **this doc** |
| Arm length (§4.6) | fixed forearm 1.2 | stretch `1.2 + 0.8·max(0, dir.z)` (D-DF4) | **this doc** |
| Joint projection (§4.5) | full oblique matrix relative to the root | depth offset × figureDepthScale 0.5 (D-DF3) | **this doc** (TUNE in 6.1) |
| Locomotion lean (§4.7) | lean from the video (−24° run) | trunk pitch ×0.35 baked into the clips, plus procedural lean ≤ 12° (D-DF2) | **this doc** |
| Foot-plant IK (§4.7) | during every footDown range | only below about 2.4 m/s; footDown = landing key (+1) (D-MC2/D-DF2) | **this doc** |
| Jog cycle | not defined (run 4.0, sprint 4.6) | 1.1 m (stance-consistent for 0.49-m rig legs) | **this doc** |
| Pose model (§6.5/§7.3) | DWPose + colour parsing | `fal-ai/sam-3/3d-body` JSON (D-AP1) | **this doc** |
| Head proportion (§4.6 text, §7.1 I4) | design head 38% | I4 head 30%; the rig enforces the 5×5 head (D-CD2) | **this doc** |
| Kit checks (§2.6) | 1×1 [LOCK] | 1×1 default, 2×2 knob pending a 1× render (D-DL5) | **SYNTHESIS** until decided |
| Pitch length (§2.3) | 105 m / 554 px | 110 m / 580 px (D-ORC-4) | **orchestrator decision** |
| Controlled-player marker | not specified | hud.md §2: 7×4, ink at gy−18..gy−15 (D-DC2) | **hud.md** |
| Kit/HUD AI refs (§7.1 I7, I8c) | planned as references | removed (D-DC1) | – |

## 9. Spend

The ledger (`node tools/fal/fal.mjs ledger`, 2026-12-06) shows **336 runs, $21.79 estimated of the $30 cap**. That
figure double-counts submitted and completed entries for some runs (references.md "Spend"). D/design-lead spent $0.
