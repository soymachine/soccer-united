# Character design and rig fit (D/character-design, 2026-12-06)

Locked designs live in `ref/locked/` (see `ref/locked/LOCKED.md`). Raw fal outputs and rejects are in
`assets/gen/character-design/`. Everything here is reference/data. Nothing is shipped as a sprite.

| ID | Locked file | Use |
|---|---|---|
| I4 | `ref/locked/I4_character_sheet.png` | outfield design: T-pose, front, side, back (2752x1536) |
| I4v | `ref/locked/I4v_firstframe_34side.png` | video first frame, 3/4 right view (1376x768) |
| I4f | `ref/locked/I4f_firstframe_front.png` | video first frame, front view (1376x768) |
| I6 | `ref/locked/I6_keeper_sheet.png` | keeper design: long green sleeves, big grey gloves, ginger hair |
| I6v | `ref/locked/I6v_firstframe_keeper_ready.png` | video first frame, keeper ready stance, front |
| I5 | **not locked**: `assets/gen/character-design/I5_run8_q13{,_x8}.png`, `.txt` | 8-facing run silhouettes, derived by quantizing (see §4) |

Video prompts (SYNTHESIS §7.2) should pass **I4v** (side/3-4 clips) or **I4f** (front clips) as the first frame, and
**I6v** for keeper clips. The neutral kit (grey shirt, black shorts, white socks, black boots, tan skin, black hair)
gives DWPose four clearly separated regions. The style is a smooth vinyl toy with no visible toy joints. Sheet variant
`I4_sheet_a_1` was rejected because its ball-joint seams might be animated as rigid toy parts.

## 1. Measured proportions of I4 (front view, I4f, H = 519 px hair top → sole)

Measured with `tools/ref/measure_sheet.py` and column class profiles (`tools/ref/quantize.py` classifier).
Values are % of standing height from the ground.

| Landmark | I4 (% H) | Ref 13-row sprite (row → % H) | Rig §4.6 (rp, % of 13.2) | **Proposed rig** (rp, % of 12.8) |
|---|---|---|---|---|
| top of hair | 100 | 100 (r0) | 13.2 (100) | **12.8** (100) |
| chin | ≈ 73 | ≈ 62–69 (r4, shared with the shoulders) | 8.4 (64) | **8.0** (63) |
| shoulder / shirt top | 70.5 | ≈ 65 (r4) | 8.2 (62) | **7.9** (62) |
| waist (shirt → shorts) | 42 | 46 (r7 top) | ≈ 6.0 (45) | **6.0** (47) |
| shorts bottom | 27.4 | 31 (r9 top) | ≈ 4.0 | **4.0** (31) |
| knee | ≈ 24 (under the shorts hem) | – | 2.6 (20) | **2.4** (19) |
| sock top | 18.7 | 15 (r11 top) | 2.0 | **2.0** (16) |
| ankle / boot top | 11–13 | 8 (r12 top) | 0.8 (6) | **0.9** (7) |
| head height (top → chin) | **27–30** | 38 (5 of 13 rows incl. chin row) | 36 | **37** |
| head width | 21 | 5/13 = 38 | r 2.4 → 5 px | 5 px |
| torso width (without arms) | ≈ 37 | 6/13 = 46 | 6 rp | 6 rp (+1-px arms = 8) |
| shorts width | ≈ 29 | 5/13 = 38 | 5 rp | 5 rp |

**Deviation:** I4's head is about 30% of height (to the chin, neck included), not 38%. One more nano-banana-pro edit
pass that asked for a 38–40% head returned a near-identical image (`I4_sheet_b`, rejected). We accept this. The video
pipeline retargets **joint angles** (SYNTHESIS §4.6/§7.3), not lengths, so the head size of the video character does not
matter. The rig, not I4, enforces the ref's 5×5 head. Torso and leg ratios of I4 are within about 4% of the ref row
budget.

## 2. Recommended rig sizes (rig px; 1 rp = 0.14 m ≈ 1.008 screen rows at SZ 7.2)

The critic gap: §4.6 puts the head centre at 10.8 with r 2.4, so the top is 13.2 rp. With pixel-centre sampling
(row k covers z = k+0.5) that is 13 rows only with zero coverage bias. **Any bias ≥ 0.3 adds a 14th row and a 6-row
head.** Fix: lower the head and neck by 0.4 rp and drop the shoulders by 0.3. Coverage biases on the head can then be
up to 0.4 and the figure still stays at 13 rows.

| Joint | §4.6 rest (x, z) | **Proposed rest (x, z)** | Primitive |
|---|---|---|---|
| pelvis (root) | (0, 5.0) | (0, 5.0) | shorts box 5 × 2 (z 4.0–6.0) → rows r7–r8 |
| spine | (0, 7.6) | **(0, 7.2)** | torso box 6 × 2.6 (z 6.0–8.6), r_corner 1 → r4–r6 |
| neck | (0, 8.6) | **(0, 8.2)** | – |
| head | (0, 10.8), r 2.4 | **(0, 10.4), r 2.4** (z 8.0–12.8) | 5 rows r0–r4 (chin row shared with shoulders) |
| shL/shR | (∓3.0, 8.2) | **(∓3.0, 7.9)** | upper arm r 0.5 |
| elL/elR | (∓3.4, 6.6) | **(∓3.3, 6.4)** | forearm r 0.5 |
| haL/haR | (∓3.5, 5.4) | **(∓3.4, 5.2)** | hand point → r7 (ref: hand at r6/r7) |
| hipL/hipR | (∓1.0, 4.6) | **(∓1.0, 4.4)** | thigh r 0.95 |
| knL/knR | (∓1.0, 2.6) | **(∓1.0, 2.4)** | shin r 0.9 (sock z < 2.0) → legs r9–r10, sock r11 |
| anL/anR | (∓1.0, 0.8) | **(∓1.0, 0.9)** | boot r 0.6, toe +1.2 forward → r12 |

Row check (`top = head.z + r`): §4.6 gives 13 rows at bias 0 and 14 at bias 0.3 or 0.5. The proposal gives 13 rows at
bias 0, 0.25 and 0.4, with exactly 5 head rows. **12-row frames** (ref obj 0/1: front/back passing pose, legs 1 row)
happen when the pelvis drops ≥ 0.3 rp, which the bent-knee passing phase of the run gives naturally. The stride frames
with a straight planted leg stay at 13. Height classes 0/2 scale the thigh and shin by ∓/±0.5 rp each (±1 row).
These are starting values for the 6.1 fitter, not final.

## 3. Per-facing silhouette notes (targets for 8-direction rendering)

Taken from the ref sprites (`docs/research/ref-crops/sprites.txt`) and the quantized I5 run sheet:

| Facing | Width (ref) | Notes |
|---|---|---|
| S (towards camera) | 9 | face pixels: lit eye W at left, nose s, grey eye g at right, mouth # in the chin row. Hair cap 2 rows plus side columns on r2. Arms are 1-px columns outside the shirt and hands sit at r6/r7 asymmetrically (stride). Shorts 5 wide |
| SE / SW (3/4 front) | 8 | ref obj 2: head shifted toward facing, 1 eye visible (W), hair mass on the back side 2 columns. Shirt 6 wide plus 1 arm. The far arm is hidden |
| E / W (profile) | 5–6 | ref obj 4/6: head 4–5 wide, hair covers the back half and the top. Shirt 4–5 wide, so no arm column on the far side. The arm is in front of the torso (skin pixels inside the shirt). Stride legs splay to 4–5 wide |
| NE / NW (3/4 back) | 6–8 | no eyes. Hair covers ≥ 3/4 of the head and one skin column shows on the facing side (ear/cheek). The shirt back is visible |
| N (away) | 9 | ref obj 0: head all hair (4 rows, 5 wide, no chin row), shirt from r4. Arms and hands are symmetric skin pixels at r7 |

Light is always from the upper-left: lit skin (5) on the screen-left side and shade (6/10) on the right,
**independent of facing**. Mirrored facings must re-light, not mirror the shading (the I5 tool swaps 5↔6 on mirrored
slots).

## 4. I5 — pixel turnaround: result and deviations

Two attempts to make nano-banana-pro draw 13-px sprites directly in the ref style failed and were rejected:
- `I5_turn_a`: ~24-block figures, an afro, a detached head and motion blur.
- `I5_turn_b`: inpainting next to real ref sprites produced a blurred, broken image.

The model cannot hold a 13-px grid. The kept I5 is **derived instead**:
1. `I5_run8_hires.png`: the I4 character in one mid-stride run frame, 8 copies, from a high camera.
2. The model did not follow the facing order. It gave front, 3/4-front-left ×2, left profile, back, 3/4-back-right
   and left profile again, and the feet are motion-blurred.
3. Five usable figures were remapped to the 8 slots S, SE, E, NE, N, NW, W, SW, with SE, E and NW mirrored.
4. `tools/ref/quantize.py figures` downsampled them with a class-majority rule to exactly 13 rows (and 12 rows, `_q12`)
   using only ref palette indices: grey shirt → white slot (to compare with the ref white team).

The quantizer produces `I5_run8_q13.png`, `_x8.png`, `.txt` and `I5_vs_ref_x8.png` (ref obj 3/4/0 on the left).

| Metric | Ref (obj 0,1,2,3,4,6,9) | I5 q13 (8 slots) | Verdict |
|---|---|---|---|
| height | 12–13 | 13 (forced) | ok by construction |
| width | front/back 9, 3/4 8, profile 5–6 | 7–9 for all slots | **profiles too wide** (8, an arm swinging out); front 7 is too narrow (arms tight) |
| head width | 5 (4 in the side-back view) | 3–4 | **too narrow**, from I4's smaller head |
| head rows before the shirt | 4–5 | 4–5 | ok |
| hair | 2-row cap + side columns, 3/4/5 wide stack | 1 row on front views | **too little hair**. The rig rule must be a 2-row cap |
| face pixels | W eye, g eye, # mouth | none (lost in downsampling) | expected: the engine draws them as point features |
| skin tones | 5/6/10 all present, lit left | 5/6 present, 10 rare | ok after the tercile split; 10 underused |
| legs | 2-px legs, 1-px gap, sock row, boot row | ragged, sock/boot rows broken by the blurred feet | **poor**, from the source blur |

Conclusion: I5 is **not locked**. It is useful only as a rough per-facing width/arm-swing guide. The ref sprites
remain the pixel targets for the fitter. Hair cap (2 rows), head width (5) and face points must come from the rig
rules, not from I4.

## 5. Hair styles and skin tones → palette ramps

Ref facts: black hair is **index 3** (#000000, flat). Ginger/brown hair reuses the **skin ramp 1** (5 lit / 6 /
10 dark). Skin has 3 tones, lit on the left. Every colour must be on the 12-bit grid (n·16).

| Skin idx | lit | mid | dark | source |
|---|---|---|---|---|
| 0 | #F0A070 | #D07040 | #A05020 | teams.md §5 |
| 1 (ref) | #F07010 (5) | #A04000 (6) | #702010 (10) | ref palette |
| 2 | #C06020 | #904010 | #602010 | teams.md |
| 3 | #905020 | #603010 | #402010 | teams.md |
| 4 | #603010 | #402000 | #201000 | teams.md |

| Hair colour | Ramp (lit → dark) | Note |
|---|---|---|
| black | #000000 flat (index 3) | **use index 3, not teams.md's #101010**, to stay on the ref colour |
| darkbrown | #402010 / #702010 (10) | 2 tones, so the lit-left pixel shows |
| brown / ginger | skin ramp 1: 5 / 6 / 10 | exactly as the ref's ginger heads (obj 4, 8, 9, 13) |
| red | #C04010 / #902010 | |
| blond | #F0D060 / #C0A030 | |
| grey | #909090 (8) / #606060 | |

| Style | Rule on the 5×5 head sphere (normal n, facing f) | Silhouette |
|---|---|---|
| short | hair where n·up > 0.35, or n·f < −0.2 (back) | 2-row cap (ref obj 1/3: 3 then 5 wide) plus side columns on r2 in front view; back view all hair |
| long | short + back-facing pixels down to the chin row + 1 px below the head at the back | +1 row behind in back/profile views |
| bald | no hair; the top row is skin with the lit pixel (5) at the upper-left | head reads as skin, 5×5 |
| afro | head radius +0.6 rp (6×6 / 7×6), hair everywhere except the face disc (n·f > 0.55) | widest silhouette; the only style allowed to break 5 wide |
| ponytail | short + a 1-px point at (−0.9 f, z head+0.3) trailing behind, swinging ±1 px with run phase | visible in profile and back |
| curly | short cap at 2 rows, dithered 1-px checker of hair dark / hair lit on the cap edge | texture only, same silhouette as short |

## 6. Keeper differences (I6)

- Same skeleton and sizes.
- Long sleeves: the arm capsules use the shirt slot down to the wrist, so no skin shows on the arms.
- Gloves: the hand point becomes a **2-px** blob (hand + 1 px toward the forearm direction) in the GK glove colour.
  Default light grey #C0C0C0 → in-palette grey 8 (#909090) when the palette is tight. The ref keeper has bare skin
  hands (obj 13: `s`/`h`), so gloves are a design addition. Keep them 1 px if the fitter loses the hand read.
- Shirt colour from the `gkCandidates` search. The ref keeper wears index 7 (the shadow colour). Apply the
  readability guard so a green keeper does not vanish into his own shadow.
- **Refscene exception (D-DL4):** the ref-scene keeper (obj 13) uses shirt = index 7, glove colour = skin (bare hands,
  1-px hand point) and the readability guard **off**, so the fixture stays pixel-exact. I6 governs the keeper's
  shape only (sleeves, glove blob), never its colours in the refscene.
- The ready pose (I6v) is the keeper idle: knees bent (pelvis −0.8 rp, so 12 rows), hands up at z ≈ 6–7 in front of the
  torso. The ref obj 13 is 13 rows with the hands at r6/r7 at the sides.
- Hair in I6 is ginger to match the ref keeper (skin-ramp hair).

## 7. Spend and rejects (this task)

| File | Model | Est. $ | Status |
|---|---|---|---|
| I4_sheet_a_0 / _1 | nano-banana-pro/edit ×2 | 0.30 | _0 locked; _1 rejected (toy joints) |
| I4_sheet_b | nano-banana-pro/edit | 0.15 | rejected (no change: head did not grow) |
| I4v, I4f | nano-banana-pro/edit ×2 | 0.30 | locked |
| I6_sheet, I6v | nano-banana-pro/edit ×2 | 0.30 | locked |
| I5_turn_a, I5_turn_b | nano-banana-pro/edit ×2 | 0.30 | rejected (not 13-px, broken) |
| I5_run8_hires | nano-banana-pro/edit | 0.15 | used as data, not locked (wrong facing order, blurred feet) |
| **total** | | **1.50** | of a $3 budget |

## 8. Rig the clips are authored against (D/design-fixer, 2026-12-06)

`data/anim/_rig.json` is the rig every clip in `data/anim/` is now lifted, spliced and validated against. The
`tools/anim/` scripts (`rig.py`, `validate.mjs`, `sheet.py`, `rast13.py`) read it in place of
`data/tuning/anim.json` rig.rest_rp. **It must be adopted by the owner of `data/tuning/anim.json` and the engine
animator** (open issue). After that the file can go.

| Item | Value | Why |
|---|---|---|
| rest_rp | the §2 "Proposed rest" column (D-CD3): head 10.4, top 12.8 | The old 13.2-rp top gave 14-row keys in the run contact sheet |
| armReach.extra_rp | 0.8: the forearm length is `1.2 + 0.8·max(0, dir.z)` after FK | Raised arms reach z ≈ 11.4, the top head row, instead of 10.6. Hanging and horizontal arms keep the ref's hand rows r6/r7 (D-DF4) |
| figureDepthScale | 0.5: each joint's depth offset from the snapped root is projected with `SY·0.5` | With the full shear the run measures 14–15 rows in N, and the trailing foot sits 1.5 px under the planted one. The ref draws front/back strides in 12–13 rows (D-DF3) |

**Rig limit, not fixable with these proportions:** the head sphere (r 2.4, top 12.8) is taller than any reach of a
2.7–3.5 rp arm. Hands and a held ball therefore never clear the head. The throw-in windup puts the ball behind the
upper head, which the head hides in the S facing. Raised celebration arms show as skin columns beside the head up to
rows 1–2. A renderer rule could fix the ball: draw a held ball above the head priority during the throw-in windup.
That rule is proposed, not specified.

**Row budget check:** `node tools/anim/validate.mjs` now measures every key in the S, N and E facings using the
oblique projection, figureDepthScale and the primitive radii. The tolerance is ±0.1 px around rounding.
- An extent above 13.6 px (14 rows) is an error for every clip.
- An extent below 11.4 px is an error for the locomotion clips.

After the fixes:
- Locomotion and idle measure 12–13 rows, and celeb_run 12–13.
- gk_throw and header have keys at 13.5–13.6 px.
- `tools/anim/rast13.py ... tun` gives run S/N/E of 12–13 rows. N IoU against ref obj 0 is 0.62–0.76, up from 0.43–0.65; S IoU is 0.70–0.78. The output is `assets/gen/design-fixer/loco_13px_vs_ref.png`, and `_fullshear.png` shows k = 1 for comparison.
