# Scene and UI references (D/scene-refs, 2026-12-06)

Generated with fal for SYNTHESIS §7.1 images I1, I2, I3, I7, I8, I9. In every run, `ref/soccer_ref.png` (upscaled ×4
nearest, `assets/gen/scene-refs/_input/ref_x4.png`) was passed as the edit input. Every prompt required the 320×256
Amiga pixel look, the 11 ref colours, 12–13 px players, 1-px lines, the oblique top-down view and down-right shadows.

**Rule: these are AI images.** They are approximate. They break some locked rules (pixel grid, palette, ellipse
ratio, goal geometry), and they are never shipped. If any of them conflicts with `ref/soccer_ref.png` or a [LOCK] in
SYNTHESIS §2, the ref and the spec win. Use them only for the facts that the "teaches" lists below mark as reliable.

## Files and post-processing

- Raw outputs: `assets/gen/scene-refs/raw/<id>_<model>[_n].png` (with a `.json` holding the prompt, request id and
  model).
- Quantized versions: `assets/gen/scene-refs/quant/<name>_q.png` (indexed, low-res), `_q_x4.png` (a preview) and
  `_q.json` (the conformity report).
- Tool: `python3 tools/ref/quantize_grid.py IN --out DIR [--grid auto|WxH] [--extra '#RRGGBB,..'] [--extra-teams ARG,..]`.
  - **Grid.** It finds the low-res pixel pitch per axis from the periodicity of the edges between palette indices (a
    Fourier comb, pitch 2–8 px, with a harmonic check) and also finds the grid phase.
  - **Palette mapping.** Each source pixel maps to the nearest palette colour in OKLab. The palette is the 11 ref
    colours plus any extra colours passed in.
  - **Downscale.** Each cell takes the majority index of its inner 60 %.
  - **Report.** It gives the conformity of the source palette, cell purity, the off-palette clusters and the
    histogram compared with the ref.
  - **Self-test.** `ref_x4.png` round-trips to the ref with a 100 % pixel match (pitch 4.000, 320×256). A bicubic
    1152×896 resample of the ref is detected as 320×256 with a 92.5 % match.
- Every generator output is 1152×896 (nano-banana) or 1152×928 (nano-banana-2), not 5:4. The square pixel pitch the
  model drew is about **3.57–3.63 device px**. So the content is a reframed view of about **318–324 × 249–256 cells**,
  not an exact 320×256 frame. Do not overlay these images on the ref pixel for pixel.

## Conformity summary (quantized)

| ref | file (raw → quant) | cells | src within dE .06 | cell purity | hist L1 vs ref (base 11) | verdict |
|---|---|---|---|---|---|---|
| I1 midfield | `raw/I1_nb_2.png` | 324×250 | 99.2 % | 0.74 | 0.25 | **chosen, locked** |
| I2 top goal | `raw/I2_nb_1.png` | 321×250 | 97.9 % | 0.73 | 0.24 | chosen, **not locked** (goal geometry wrong) |
| I3 corner/throw | `raw/I3_nb_1.png` | 322×250 | 99.1 % | 0.76 | 0.44 | chosen, **not locked** (flag/arc scale wrong) |
| I7 kit sheet | `raw/I7r_nb_1.png` (+ `raw/I7_nb_1.png` detail) | 322×250 | 99.2 % | 0.76 | 0.40 | was locked; **removed** by D/design-critic (1.45x scale) |
| I8a title | `raw/I8a_nb2_1.png` | 318×256 | 91.9 % (+4 extra) | 0.88 | — | **locked** (layout only) |
| I8b team select | `raw/I8b_nb2_0.png` | 318×256 | 91.7 % | 0.98 | — | **locked** (layout only) |
| I8c in-game HUD | `raw/I8c_nb2_1.png` | 318×256 | 96.9 % | 0.85 | 0.32 | was locked; **removed** by D/design-critic (contradicts hud_mock) |
| I8d GOAL + font | `raw/I8d_nb2_0.png` | 318×256 | 93.4 % | 0.88 | 0.57 | **locked** (banner layout only) |
| I9 night | `raw/I9_nb_1.png` | 320×250 | 97.9 % (+4 extra) | 0.87 | 0.60 | rejected (kept as a negative example) |

Off-palette content in every image is small (each cluster < 0.3 % of pixels). It is soft-edge blending:
near-whites like (208,224,176) and dark fringes like (0,16,0). The only big systematic deviations are the dimmed
background of I8a (the model's own dark greens, about (48,64,0)) and I9's night greens; both were passed as extra
colours. The high histogram L1 on I1/I3/I7 comes from the **grass mix**: the AI grass is about 48–58 % grassA,
10–20 % grassDark and 31 % grassB, against the ref's 36/24/36. Its texture is noise, not the ref's 16×64 tile.
**Never sample grass from these images; use the tile (D6).**

## Per image

### I1: midfield and centre circle (`ref/locked/I1_midfield_{raw,q}.png`)
Variants: nb_0 has a circle too small and too round (about 82×73 cells). nb_1 is nearly circular (about 126×124).
**nb_2** is chosen: its circle is closest to spec in size and the players are dense and natural.

Teaches (measured on the quantized image):
- The halfway line is one white row across the full width (row 122). A centre spot sits on it. The AI drew the spot
  as a **5×5 solid** square; the spec's **3×3 plus with grey corners** wins.
- **Circle bbox ≈ 125×108 cells (ry/rx ≈ 0.86).** The spec (D6, §2.3) has rx≈64, ry=50, i.e. 129×101, ratio 0.78. The
  AI circle is too round: **keep the spec**. The run structure is still useful: long horizontal runs at the top and
  bottom (≈ 20–25 px), single-pixel vertical steps at the sides, and 1-px-wide 8-connected runs. There are a few
  quantization doublings at the sides, which are grid artefacts.
- Six measured player blobs are 11–13 rows tall and 7–8 px wide. This confirms that **12–13 px figures at this
  framing read well** with about 10 players in a 45×47 m window. The spacing (typically 40–90 px apart) is a good
  target for AI shape at midfield.
- Red/white kits on both grass bands stay readable. The shadows are a flat dark green to the down-right, about
  6×2–3 px.

Reliability: **medium**. Use it for density and composition. Its line geometry is not authoritative.

### I2: top goal (`assets/gen/scene-refs/raw/I2_nb_1.png`, not locked)
Five variants were made (3 first, plus 2 retries with an explicit geometry prompt, `I2r_*`). **All of them get the
top goal wrong**, in two ways. Some draw the posts hanging *down* from the goal line into the goal area, as if it
were the bottom goal flipped. Others (`I2r_nb_0`) reproduce the bottom goal unchanged, or (`I2r_nb_1`) squash two
boxes into one screen. nb_1 is the least wrong: the box and the goal area hang down from the line, the keeper is on
the line and the net is above it. So it was chosen as a composition reference only.

What the engine must do instead follows from the locked projection (§2.2, D4/D5). It is an analytic statement, not
read from the AI image:
- The top goal line is at world py = 0. The posts stand on it and rise **18 px up the screen** (z 2.5 m). The
  crossbar row is line − 18.
- The net is behind the line, on the far side (y < 0). The back panel's foot is at y = −1.7 m, which is −9 px on
  screen. The panel rises 1.65 m (12 px), so on screen it spans rows line − 9 … line − 21. It sits **above and
  behind** the crossbar, partly hidden by the frame through depth. The roof runs from the crossbar (line − 18) to the
  back bar (line − 21), so it is only about 3 rows tall on screen.
- Unlike the bottom goal, the top goal shows the net mostly **above** the crossbar and between the posts. The mesh is
  a thin band, not a big rectangle.
- The shadow goes down-right **into the goal area**, i.e. in front of the goal, on the pitch side. This is visible in
  all variants (as a mesh-patterned dark green area) and is plausible.

Reliability: **low** for the goal. Medium for "the box hangs down from the line; the keeper stands 3–6 px below the
line".

### I3: corner and throw-in (`assets/gen/scene-refs/raw/I3_nb_1.png`, not locked)
nb_0 was rejected: its penalty box lies sideways along the touchline. **nb_1** shows the corner (touchline x≈15, goal
line y≈231 in cells), a corner arc, a flag, a red corner-taker next to the ball, and a white player in a throw-in pose.

Teaches:
- **Throw-in silhouette:** both arms up with the ball held above the head. The blob is **18 rows tall** (13-row body
  plus about 4 rows of arms and ball) and 8 wide. That is a usable pose target for the throw clip (ball top ≈ 5 rows
  above the head top).
- The corner flag is a 1-px white pole with a 1-px black right side (consistent with the toon frame rule in §2.4)
  and a red pennant of about 8×6 px. But the **pole is about 30 rows ≈ 4 m tall, far too tall**. The engine should
  use a 1.5 m pole = **11 px** with a pennant of about 4×3 px.
- The AI corner arc is about 11×12 px. The spec arc (rx 7, ry 5) wins.
- The grass continues outside the lines, which matches §2.3.

Reliability: **low**. Use it only for the pose and flag-material ideas.

### I7: kit sheet (`assets/gen/scene-refs/raw/I7r_nb_1.png`; removed from ref/locked by D/design-critic: figures are 18–19 rows, not 12–13)
The first batch (`I7_nb_0/1`) drew 12 figures at **31 rows**, about 2.4× scale, and nb_1 added a "KIT SHEET" label.
The retry **`I7r_nb_1`** drew 8 figures in one row at **18–19 rows × 11–12 px**, about 1.45× scale. It was chosen.
`I7_nb_1` is kept as the larger-scale pattern detail.

Kits left to right: ARG (vstripes), CRO (checks), NGA (green; sleeves missing), PER (sash), BRA (yellow; black shorts,
wrong), NED (orange), NED duplicate (GER missing), ITA (blue). Team q12 colours were passed as extra palette entries.

Teaches:
- **Vertical stripes:** 1-px columns that alternate sky/white across the 8-px shirt. They read as stripes even at
  small size. This confirms "vstripes = 1-px columns" (§2.6).
- **Checks:** a 1×1 checker reads as pink-ish noise at 13 px. The 2×2-ish blocks in the detail image (`I7_nb_1`)
  read as "checks" much better. **Recommendation: a 2×2 checker on the shirt** (DECISIONS D-SR3).
- **Sash:** one red diagonal band, 2 px wide, from the left shoulder to the right hip. It reads clearly. Keep
  "1–2 px diagonal", use 2 px.
- **Readability:** the dark-green NGA shirt nearly vanishes on grass (both batches). This confirms the dE ≥ 0.10
  guard (D20). For NGA, the shirt must step lighter or the light-green sleeves (shirt2) must be visible. Orange,
  yellow, white, sky and blue all read well.
- **Template:** black hair; a skin face with a 1-px dark mouth; a shirt with 1-px arms and skin hands; shorts; socks;
  black boots; a shadow down-right. This matches the ref figures (obj 3).

Reliability: **medium** for pattern legibility. **Low** for scale and anatomy: it is about 1.45× too big, so do not
fit the rig to it.

### I8: original UI (`ref/locked/I8{a,b,d}_*`; I8c removed from ref/locked by D/design-critic)
Model: **nano-banana-2/edit** (1K), chosen for clean text rendering. All the text is the model's own blocky font, not
copied from a game. Our real font is `docs/design/font5x7.txt` (hand-designed in this round).
- **I8a title** (nb2_1 chosen; nb2_0 has centred menu items that look ragged when left-aligned). Teaches: a
  two-line logo "SOCCER UNITED" about 25 rows per line, in white with a red (9) offset block shadow, over a **dimmed
  live pitch**. A left-aligned menu with a red ▶ cursor; "PRESS FIRE" in grey at the bottom. Its glyphs are about 9–11
  rows, too big; the spec uses the 5×7 font. Layout taken into `hud.md` §3.1–3.2.
- **I8b team select** (nb2_0 chosen; nb2_1 has headless shirts and wrong team labels). Teaches: two panels P1 | P2
  with a red "VS" between them; kit figures shown large (about 45 rows) as a menu-only zoom; a white 1-px selection
  rectangle; the team name under each panel; a grey control hint line. The outer light-grey border is off-palette;
  ignore it.
- **I8c in-game HUD** (nb2_1 chosen for its smaller markers; both variants show P1 both on screen *and* off screen,
  which was an error in my prompt). Teaches: a top-left holder box with a number and surname (a dark box; the AI wrote the surname of real footballers, so the mock now uses the invented `9 VIDOVIC` from data/teams.json), a top-right clock "37'",
  a small yellow ▼ above P1, a blue ▼ above P2, and an edge arrow for an off-screen player. The final, pixel-exact
  design is in `hud.md` §2 and `docs/design/hud_mock.png` (built in code over the ref).
- **I8d GOAL! + font** (nb2_0 chosen; nb2_1 drops the apostrophe). Teaches: a full-width dark-green (7) band across
  rows ≈ 96–152, a big "GOAL!" (white, red outline, black shadow) and a subline "1 - 0 <NAME> 37'" (the AI used a real footballer surname; use team-file names only). The font strip at
  the bottom has glitches (M/N swapped), so **do not copy** its glyphs.

Reliability: **layout and hierarchy only**. Sizes, glyphs and colours come from `hud.md`.

### I9: night match (rejected)
`I9_nb_0` shows a radial-gradient spotlight, which breaks the no-gradient rule. `I9_nb_1` has a hard-edged circular
light pool and random X-shaped streaks. The retry `I9r_nb` asked for even lighting and four shadows per player. It
stayed a day scene with blob shadows. None shows the four-floodlight shadow cross that §2.5 needs. Kept in
`assets/gen/scene-refs/raw/` only as a "don't" example. The night mode should be specified analytically instead:
- Up to 3–4 light channels, each casting its own projected shadow in index 7.
- The grass ramp steps down one level per shadow channel that covers a pixel.

Reliability: **none**.

## Spend

nano-banana/edit at $0.04/img for 17 images, and nano-banana-2/edit 1K at $0.08/img for 8 images: **$1.32 in actual
estimates.** The ledger shows $2.64, because `fal.mjs` logs each run's estimate twice (a "submitted" entry plus a
"completed" entry, both counted by `spent()`). See the changelog's open issues.
