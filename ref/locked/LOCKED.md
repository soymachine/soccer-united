# ref/locked — approved derived references

One line per file: file | source | purpose | why approved.

- `I4_character_sheet.png` | assets/gen/character-design/I4_sheet_a_0.png (fal-ai/nano-banana-pro/edit, req 01a24c3f-e39f, D/character-design) | THE locked outfield character design: T-pose, front, side (profile facing left), back; input/identity reference for all V1–V13 animation videos and rig proportions (docs/design/character.md) | one consistent character across 4 views, full body on one ground line, plain light background, flat light, plain neutral kit (grey shirt/black shorts/white socks/black boots), clear neck/elbow/knee/ankle; no text/logos. Head is ~30% of height (not 38%): accepted, the rig enforces the 5x5 head
- `I4v_firstframe_34side.png` | assets/gen/character-design/I4v.png (nano-banana-pro/edit from I4) | video first frame for side/3-4 clips (run, sprint, kicks, slide, header, throw-in, fall) | same character as I4, single full-body figure, 3/4 right view, centred at ~55% height with wide margins on plain light grey, 1376x768 (16:9)
- `I4f_firstframe_front.png` | assets/gen/character-design/I4f.png (nano-banana-pro/edit from I4) | video first frame for front clips (idle, side-foot pass front, celebrations) | same character as I4, front view, centred, plain light grey, 16:9
- `I6_keeper_sheet.png` | assets/gen/character-design/I6_sheet.png (nano-banana-pro/edit from I4) | locked keeper design: same body as I4 with long-sleeve dark green jersey, big light-grey gloves, ginger hair; 4 views | identical proportions/layout to I4, sleeves to the wrist and oversized gloves read clearly in every view
- `I6v_firstframe_keeper_ready.png` | assets/gen/character-design/I6v.png (nano-banana-pro/edit from I6) | video first frame for V8 dive, V9 catch/throw, V13 shuffle | front keeper ready stance (knees bent, gloves up), centred with wide lateral margin for a dive, plain light grey, 16:9
- `I1_midfield_raw.png` / `I1_midfield_q.png` | assets/gen/scene-refs/raw/I1_nb_2.png (fal-ai/nano-banana/edit, ref input, D/scene-refs); _q = tools/ref/quantize_grid.py (324x250 cells, 11 colours) | midfield composition: halfway line, centre circle, about 10 players of 11–13 rows, density and spacing in a 45 m window (docs/design/references.md §I1) | best of 3: closest circle size, natural spread, both kits readable on both bands. Its circle is too round (0.86 vs the spec's 0.78) and its spot is 5x5 solid: SYNTHESIS §2.3 wins
- `I8a_title_raw.png` / `I8a_title_q.png` | assets/gen/scene-refs/raw/I8a_nb2_1.png (fal-ai/nano-banana-2/edit 1K, ref input) | title screen hierarchy: big two-line SOCCER UNITED logo with a red block shadow over a dimmed live pitch, left-aligned menu, red cursor | original, no existing-game marks; cleaner than variant 0. Final layout and sizes are in docs/design/hud.md §3.1–3.2
- `I8b_teamselect_raw.png` / `I8b_teamselect_q.png` | assets/gen/scene-refs/raw/I8b_nb2_0.png (nano-banana-2/edit) | team select hierarchy: P1 / VS / P2 panels, kit figures zoomed, selection rectangle, names, hint line | coherent (the selected kit matches its name); variant 1 had headless shirts and wrong labels. Final spec in hud.md §3.3
- `I8d_goal_font_raw.png` / `I8d_goal_font_q.png` | assets/gen/scene-refs/raw/I8d_nb2_0.png (nano-banana-2/edit) | GOAL! banner layout: a full-width dark band, a big outlined word, a score/scorer subline | full apostrophe and layout. Its bottom font strip has glitches: do NOT copy the glyphs; the font is docs/design/font5x7.txt
- `hud_mock.png` | built in code: `python3 docs/design/gen/hud_mock.py` (D/design-lead generator; with the old name it reproduces the D/scene-refs mock with 0 differing pixels) over ref/soccer_ref.png; palette = 11 ref + U1 #F0E040 + U2 #40C0F0 | pixel-exact target for the HUD: holder box `9 VIDOVIC` (invented, data/teams.json; was the real surname KOVAC), clock, P1 solid / P2 hollow 7x4 markers (ink rows gy−18..gy−15), P2 off-screen edge arrow (box clamped to x 2..317) | deterministic, reproducible and palette-exact; matches hud.md §1–2 after D-DL3
- `I4s_firstframe_side.png` | crop of ref/locked/I4_character_sheet.png (side view, x 1570–1990 y 230–1320, scaled 0.44, pasted on flat #DDDDDD 1376x768 with a feathered edge; D/anim-pipeline, no fal) | video first frame for pure side-view clips (V2 run/jog, V3 sprint, V4 shot, V6 slide, V7 header, V10 throw-in, V12 fall): profile facing screen-left, centred, wide margins | it is the locked I4 design exactly (no regeneration drift). I4v is 3/4, so videos started from it are not sagittal. Both V2 takes from this frame stayed in profile and were lifted cleanly (data/anim/run.json, jog.json)

## Removed by D/design-critic (2026-12-06)

These files were deleted from `ref/locked/` because they contradict the ref or another locked file. Their sources
are still in `assets/gen/scene-refs/` for reading, but nobody should build from them.

- `I7_kits_raw.png` / `I7_kits_q.png` (source `assets/gen/scene-refs/raw/I7r_nb_1.png`, quant `assets/gen/scene-refs/quant/I7r_nb_1_q.png`). Removed because the figures are 18–19 rows x 11–12 px (measured on the _q image). The ref sprites are 12–13 rows x 8–9 px. The file's stated purpose was kit legibility "at game scale", but it shows the patterns at about 1.45x scale, so it cannot show legibility at 13 px: a 1-px stripe at 1.45x is not a 1-px stripe at 1x. Its kit set is also wrong (BRA shorts, NED twice, no GER). Kit legibility has to be judged on engine renders (SYNTHESIS 6.8 `tools/palette/sheet.html`).
- `I8c_hud_raw.png` / `I8c_hud_q.png` (source `assets/gen/scene-refs/raw/I8c_nb2_1.png`). Removed because it contradicts the locked `hud_mock.png` and hud.md section 2. It shows P1 both on screen and as an off-screen arrow, "P1"/"P2" text labels on the markers, a brown (index 10) holder box where the spec uses index 7, and a different arrow shape. Two locked HUD targets that disagree would leave a builder guessing. `hud_mock.png` is the only HUD target now.


## Precedence notes (D/design-lead, 2026-12-06)

- **hud.md overrides I8a, I8b and I8d wherever they differ** (layout, sizes, glyphs, colours, the I8b 3x2 kit grid,
  the I8a title+menu on one screen). They stay locked only for hierarchy; neither contradicts `ref/soccer_ref.png`.
- **I1 is for density/composition only.** Never sample its lines, centre spot (5x5 solid, wrong), circle (0.86, wrong),
  grass (noise, not the 16x64 tile) or figure widths (7–8 px vs 9). The refscene must not use it.
- **I6 governs keeper shape only, never colour.** The refscene keeper (ref obj 13) wears shirt = index 7 with bare
  skin hands and the readability guard off (character.md §6).
- **I4 / I6 proportions are not rig sizes.** The rig is `data/anim/_rig.json` (D-CD3 + D-DF4); see docs/design/DESIGN.md §3.
- The single index of everything locked is `docs/design/DESIGN.md` §1.
