# Pixel-exact analysis of `ref/soccer_ref.png` (strict style spec)

_R1/ref-analysis, 2026-12-06. Everything here was measured from the file. Nothing is from memory. Uncertain points are marked **[interp]**._

How to reproduce: `python3 tools/ref/analyze.py [--ascii]`. It writes every crop below plus
`docs/research/ref-crops/analysis.json` (machine-readable) and `docs/research/ref-crops/sprites.txt`
(exact per-pixel text dumps of every sprite, the goal and the grass tile).
Coordinates are screen pixels, (0,0) is top-left, x goes right and y goes down. Ranges are inclusive.

Text legend used in the dumps: `.`=0 `,`=1 `:`=2 (grass) `#`=3 black `W`=4 white `s`=5 skin `h`=6 skin shade
`d`=7 dark green `g`=8 grey `R`=9 red `k`=10 dark brown.

![full](ref-crops/full_x4.png)

## 1. Frame and palette

- 320x256, PNG mode `P`, **11 colours**, every channel a multiple of 16 (an Amiga 12-bit-palette look: 4 bits per channel, value = n*16).
- No anti-aliasing anywhere, with one exception: the penalty spot has grey corners. There is no blending and no gradients. Every edge is hard.

![palette](ref-crops/palette.png)

| idx | RGB | hex | px | % | role |
|---|---|---|---|---|---|
| 0 | 112,144,0 | #709000 | 29373 | 35.86 | grass tone A: the base of the "A" band and the minority speck in the "B" band |
| 1 | 96,144,0 | #609000 | 19738 | 24.09 | grass dark speck, the same in both bands |
| 2 | 144,144,0 | #909000 | 29278 | 35.74 | grass tone B: the base of the "B" band and the minority speck in the "A" band |
| 3 | 0,0,0 | #000000 | 285 | 0.35 | black hair, shorts (white team, keeper), boots, mouth, right/inner side of the goal frame |
| 4 | 240,240,240 | #f0f0f0 | 1508 | 1.84 | pitch lines, white shirts/shorts/socks, eyes, net mesh (roof), ball |
| 5 | 240,112,16 | #f07010 | 85 | 0.10 | skin, lit side; light (ginger) hair highlight |
| 6 | 160,64,0 | #a04000 | 84 | 0.10 | skin, shaded side; brown/ginger hair |
| 7 | 0,48,0 | #003000 | 731 | 0.89 | **all shadows** (players, goal) **and** the keeper's shirt |
| 8 | 144,144,144 | #909090 | 727 | 0.89 | net back panel, shaded eye, ball shade, penalty-spot corners |
| 9 | 240,0,0 | #f00000 | 89 | 0.11 | red kit (shirt, socks) |
| 10 | 112,32,16 | #702010 | 22 | 0.03 | darkest skin/hair shade |

Rules that follow from the palette:
- The grass greens differ **only in the red channel** (96/112/144, with G=144 and B=0 fixed).
- Shadow is **one flat colour (0,48,0)**. It replaces the colour beneath it; it does not multiply it. The result is the same on both grass bands and on lines (check: the shadow pixels under the goal-line row are all index 7).
- The kits have **no shading** (white and red are flat). **Only skin has 3 tones** (5 lit, 6 shade, 10 darkest). Grey (8) is the "shaded white".

## 2. Grass: mowing bands and texture

![bands](ref-crops/grass_bands_x4.png) ![tile](ref-crops/grass_tile_x16.png)

- The bands are **horizontal** (stripes across the screen and across the pitch width) and **32 px tall**. Period is **64 px** in y.
- Band phase in this frame: **band B** (base colour 2) covers rows `30..61` (mod 64), and **band A** (base colour 0) covers rows `62..93` (mod 64).
  In this frame band B is at y 30-61, 94-125, 158-189, 222-253, and band A is at y 0-29, 62-93, 126-157, 190-221, 254-255.
  The bands are **not aligned to the pitch lines** (the goal line y=239 is 17 px into a B band). 32 px / 5.27 px per m ≈ **6.1 m of pitch per band**.
- Texture: a fixed **16x16 tile** that repeats exactly in x (x-period 16: 100 % match over all grass pixels) and in y within a band. It is not random per pixel. The tile is aligned to screen x mod 16 = 0 and y mod 16 = 0 in this frame. **[interp]** In a scrolling game it must be anchored to world/pitch coordinates (scroll by whole pixels), so it does not swim.
- Tile composition, band A: 146 px (57 %) colour 0, 63 px (25 %) colour 1, 47 px (18 %) colour 2. Band B uses the **same tile with colours 0 and 2 swapped**. This holds for 97.7 % of pixels. Band B rows 36-38 and 45 have a few extra hand edits. Both exact tiles are in `sprites.txt` and `analysis.json` (`grass.tile_16x64`).
- The pattern is white-noise-like with no visible structure, and has small clusters of 1-3 px. The dark speck (1) has the same density in both bands.
- Band A tile (row = y mod 16, col = x mod 16; band B = swap `.`↔`:`):
```
.....,.,:.,:,...
,.,.:.:....,.,:.
...,....,,:..,..
.,:..,.,.:.....,
::.,..:...,::,.,
..,:..,,..:,,...
,,...,..,.:,:..:
,..:..,.:...:.:.
....,.:.,,:.,...
,:,.:.:,:....,:.
.:...,,..:,...,:
,,:........,,...
.,.:,.,:.,...,:.
,..:.,:..:.:....
.....,:.::..:,.,
,.::,.,...,...,:
```
- Engine recipe: `idx = tile[(wy)&15][(wx)&15]`. If `band(wy)` is B, swap 0 and 2. Then use `band = floor((wy - phase)/32) & 1`. Implement it in the pitch shader with an R8 16x16 texture (NEAREST, REPEAT).

## 3. Pitch lines and the scale / projection they imply

![arc](ref-crops/arc_spot_x4.png)

| feature | pixels |
|---|---|
| line thickness | **1 px**, colour 4, everywhere (no AA, no 2-px lines) |
| goal line | row y=239, spans the full width x 0..319 |
| penalty box | top edge y=152, x 25..310. Sides x=25 and x=310, from y 152 to 239 |
| 6-yard box | top edge y=210, x 105..230. Sides x=105 and x=230, from y 210 to 239 |
| penalty spot | 3x3 plus shape centred at (168,181): white centre plus N/S/E/W, grey (8) corners. This is the only "AA" in the image |
| penalty arc | 1-px stepped arc from y=131 (apex) to y=151, x 117..219, centred at x=168. It stops at the box line |

Arc pixel runs per row (left and right halves are mirror images about x≈168):
`131: 160-176 | 132: 153-159,177-183 | 133: 149-152,184-187 | 134: 145-148,188-191 | 135: 142-144,192-194 | 136: 140-141 | 137: 137-139 | 138-140: 2 px | 141: 1 px | 142-143: 2 px | 144-146: 1 px | 147: 2 px | 148-151: 1 px`. These are classic midpoint-ellipse runs.

Scale against real dimensions (box 40.32x16.5 m, 6-yd 18.32x5.5 m, spot 11 m, arc r 9.15 m):

| measure | px | metres | px/m |
|---|---|---|---|
| penalty box width (25→310) | 285 | 40.32 | **7.07 (x)** |
| 6-yd box width (105→230) | 125 | 18.32 | 6.82 (x) |
| arc half-chord at box line | 51 | 7.31 | 6.98 (x) |
| penalty box depth (152→239) | 87 | 16.5 | **5.27 (y)** |
| 6-yd depth (210→239) | 29 | 5.5 | 5.27 (y) |
| spot to goal line (181→239) | 58 | 11.0 | 5.27 (y) |
| arc radius vertical (181→131) | 50 | 9.15 | 5.46 (y) |
| crossbar height (239→221) | 18 | 2.44 | **7.38 (z, height)** |
| player height (feet→hair) | 12-13 | ~1.8 | ~7.0 (z) |
| goal inner width (132→204) | 72 | 7.32 | 9.8. **The goal is drawn 1.39x too wide** |

Ellipse fit of the arc: centred on the spot, rx≈63.8 and ry=50 (ry/rx = 0.78). A free least-squares fit gives rx 61.0, ry 45.1 (0.74). Both show the arc is **an ellipse squashed in y by about 0.75**, consistent with the boxes (5.27/7.07 = 0.745).

**Projection conclusion.** The projection is **orthographic and oblique, with no perspective.** The side lines x=25 and x=310 are exact vertical columns, so there is no convergence. Ground depth is squashed (y ≈ 0.745·x scale), but heights are *not* squashed (z ≈ 1.0–1.04·x scale). A rigid tilted orthographic camera cannot produce this, because it would need sin²+cos² = 0.745² + 1.04² ≠ 1. It is a cheated "cabinet" projection. Engine formula (world metres; x across, y down-pitch toward the camera, z up):
```
screen_x = 7.07 * x            screen_y = 5.27 * y - 7.2 * z      (px, before camera offset)
```
(z scale 7.0–7.4. Use 7.2.) The visible window is 320/7.07 ≈ **45.3 m wide** and 256/5.27 ≈ **48.6 m deep**, so the 68x105 m pitch scrolls in both axes. In this frame the pitch centreline (box centre x=167.5) is 7.5 px right of the screen centre. The camera follows the ball and is not locked to the pitch centre.

**Proportions are not exact** (**[interp]** these look intentional, for gameplay): the goal is 72 px instead of 52. The 6-yd box leaves only 26.5 px (3.7 m) each side of the posts instead of 5.5 m. The ball is drawn about 2.6x real size (section 6). The engine should use separate "render size" constants for the goal and ball.

## 4. Goal and net (bottom goal, seen from the pitch side)

![goal](ref-crops/goal_x8.png)

Exact dump (x 128..224, y 218..255) is in `sprites.txt`. Structure:

| part | pixels |
|---|---|
| crossbar | row 221, x 132..204 (73 px), white. Row 222 below it is **black** x 133..202 (underside/inner shade), giving a 2-px bar: white top, black under |
| left post | column x=132, white, y 221..238 (18 px). The inner column x=133 is black on odd rows 223-235 (shade) |
| right post | column x=203 white plus x=204 **black** on the outside/right, y 221..239. On the shadow side the black edge continues to y=239 |
| net "roof/top" (white dots) | y 223..235 (13 rows), x 133..202. White pixel only on **even rows**, every 2nd x, with the phase alternating each even row (row 224 odd x, 226 even x, 228 odd x, ...). That is 1 pixel in 4, a **diamond mesh with 2-px pitch**. Odd rows are fully transparent (grass shows) |
| net back panel (grey) | y 236..248 (13 rows), x 133..203. **Even rows are solid grey (8)**. **Odd rows** have grey on every other pixel with the same phase, so 75 % coverage and transparent holes. The goal line (row 239) and the shadow show through the holes |
| goal depth | the back panel reaches y=248, which is 9 px behind the goal line, ≈1.7 m at 5.27 px/m |

**[interp]** Geometry: the posts stand on the goal line and rise 18 px (2.44 m at 7.4 px/m). The white-dot area is the roof net, seen almost from above, so it is sparse and lit. The grey area is the hanging back net, seen more face-on and in shade, so it is denser and grey. Both meshes are transparent, so draw them as alpha-tested patterns over the ground and shadow, not as solid fills.

**Goal shadow** (colour 7): it falls **down-right**.
- **Right of the goal**, rows 240-248: x 204..~222, so about 18 px past the right post at its widest (rows 245-246).
- **Below the goal**, rows 249-254: the left edge slants down-right. Row 249 starts at x 134, then 136, 139, 141, 144, 147, so the edge moves **≈2.6 px right per row**. The right edge reaches x 219-222.
- **The shadow contains the net mesh**: rows 249, 251 and 253 alternate shadow and grass every other pixel, and rows 250, 252 and 254 are solid. That is a projected silhouette of the mesh, not a blob. Inside the back-panel holes (rows 241-247) the shadow shows on the left part (rows 241/243/247 up to x≈143-151, the whole of row 245). Elsewhere grass shows.
- So the lighting system must **project real geometry, including alpha-tested mesh, onto the ground** (shadow map or planar projection), then output a flat colour 7.

## 5. Players

![objects](ref-crops/objects_sheet_x8.png)

Individual crops: `ref-crops/obj_NN_<kind>_x12.png`.

### 5.1 Count and teams

| team | count on screen | shirt | shorts | socks | boots | hair seen |
|---|---|---|---|---|---|---|
| "white" | 5 (obj 0,3,8,9,10) | white 4 | **black 3** | white 4 | black 3 | black 3 (×3), ginger 5/6/10 (×2) |
| "red" | 5 (obj 1,2,4,5,6) | red 9 | **white 4** | red 9 | black 3 | black (×4), ginger/brown (×1) |
| keeper | 1 (obj 13), in front of the bottom goal | **dark green 7** (the shadow colour) | black 3 | white 4 | black 3 | ginger/brown (5/6/10) |

That is 11 people plus the ball. Which team the keeper belongs to cannot be determined from the image. **[interp]** He is probably the white team's, since he defends the bottom goal and white players are inside the box.
Kit model per player: shirt, shorts, socks (boots are always black). The hair colour varies per player: black, or ginger (5 lit, 6 base, 10 dark). Skin always uses the same 3 tones, and no other skin tones appear.

### 5.2 Sizes

| obj | kind | pose **[interp]** | body bbox (w×h) | shadow bbox (w×h) | shadow px |
|---|---|---|---|---|---|
| 0 | white | run, back view (facing up) | 9×12 | 8×3 | 15 |
| 1 | red | run/stand, front view, arms out | 9×12 | 8×3 | 15 |
| 2 | red | run, 3/4 view facing left-down | 8×13 | 7×3 | 13 |
| 3 | white | run, front view, stride (one leg up) | 9×13 | 7×3 | 16 |
| 4 | red | run, side view facing up-right | 6×13 | 7×3 | 15 |
| 5 | red | **slide tackle**, lying to the left | 12×9 | 10×4 | 19 |
| 6 | red | run, side/back view | 5×13 | 6×3 | 12 |
| 8 | white | = obj 3 with ginger hair (94 % identical) | 9×13 | 7×3 | 16 |
| 9 | white | run front view, other stride | 9×13 | 9×3 | 16 |
| 10 | white | = obj 9 with black hair | 9×13 | 9×3 | 16 |
| 13 | keeper | stand/ready, back view (faces the ball) | 9×13 | (merged with the green shirt) | – |

- **Standing height: 12–13 px** (≈1.8 m at z 7.2 px/m). **Width: 8–9 px** with the arms in front/back views and 5–6 px in profile. The slide tackle is 12×9.
- Players come from **shared templates** with palette swaps (hair, kit). Obj 3 and 8, and obj 9 and 10, are the same frame. That makes 7–8 distinct frames and 5 pose types visible: front run (2 stride phases), back run, side run, 3/4 run, slide tackle, and keeper ready.

### 5.3 Anatomy (front-view run frame, obj 3; 13 rows)

```
    ###       r0  hair (3 wide)
   #####      r1  hair (5)
   #ssh#      r2  forehead: hair sides, lit skin, shade on the right
    Wsg       r3  eyes: W = lit eye, s = nose, g = shaded eye
  WWs#hW      r4  shoulders + chin/mouth (s # h)
 WWWWWWWW     r5  shirt (8)
sW WWWWWW     r6  shirt + left hand (lit s)
h  #####W     r7  hand shade + shorts (5)
   #####h     r8  shorts + right hand (shade h)
   sk sh      r9  legs (2 px each, 1 px gap): lit left, shaded right
   sh         r10 one leg (other raised = stride)
   WW ddddd   r11 sock + shadow start
   ##ddddddd  r12 boot + shadow
        dddd  r13 shadow tail
```
Vertical budget: head 5 rows (≈38 %, chunky proportions), shirt 3, shorts 2, legs 2, socks 1, boots 1. Head is 5×5 px.
- **No outline.** Black appears only as hair, shorts, boots and the mouth. Sprites sit directly on the grass.
- **Shading follows the light from the left**: skin is lit (5) on the left (x-) side and shaded (6/10) on the right. The left eye is white and the right eye grey. The kits are flat.
- Back view (obj 0): the head is all black hair (5×4), with no face pixels.

## 6. Ball

![ball](ref-crops/ball_x16.png)

At (164..167, 188..191), **4×4 px, 12 pixels**:
```
 WW
#W#W
WWWg
 #g
```
The ball is white with black panel pixels, plus grey (8) on the lower-right, lit from the upper-left. It is ≈0.57 m at 7.07 px/m, about **2.6x real size**.
**No separate ball shadow is visible**: the ball is on the ground and there are no colour-7 pixels next to it. **[interp]** The two black pixels on the lower-left may double as a contact shade. When the ball is airborne the game should draw a colour-7 blob at the ground position, offset by the light vector (section 7).

## 7. Shadows and the light direction

| object | foot/base row | shadow rows (relative) | shadow x extent relative to feet | shape |
|---|---|---|---|---|
| standing player (obj 3) | boots at x 209-210, y 69 | y 68..70 (sock row → 1 below boots) | x 211..217 → **tip +7 px right, +1..2 px down** | 3 rows: 5 px / 7 px / 4 px, sheared to the right (parallelogram) |
| standing player (obj 0/1) | boots y 15 / 37 | 3 rows | tip +7..8 px right | `##d##ddd / ddddddd / dddd` |
| slide tackle (obj 5) | lying | 4 rows under the body | +1..3 px right | elongated, follows the body |
| goal (2.44 m tall) | goal line | 15 rows below | right edge +18 px from the post | real silhouette including the mesh |

- **Shadow vector** (from standing players): a 13-px figure casts its tip about (+7, +2) px. In metres (7.07 / 5.27 px/m) that is about (+1.0 m, +0.38 m) per 1.8 m of height. The **sun is from the west-north-west (screen upper-left), azimuth ≈ 21° above the −x axis, elevation ≈ 60°**. Light direction (surface→sun, world x,y,z; y toward the camera) ≈ normalize(−0.56, −0.21, 1.0). **[interp]** The goal shadow reaches farther (+18 px) because the roof and back net stand behind the posts. Treat the goal as a sanity check, not the calibration.
- The shadow lies **behind/under the sprite** and starts at the feet. It shows on both sides of the socks in obj 9/10 (`ddWWdddd`), so it is drawn before the body.
- It is a **sheared silhouette, not a round blob**, but very short: 3 rows, because the body's ground footprint is narrow. The engine should rasterize the projected body (or a projected low-poly proxy) and quantize it to one flat colour 7. An offset ellipse is wrong.
- **One shadow colour** (7). No penumbra or dithering on players. The mesh pattern appears only where the caster is a mesh (the net).

## 8. Dithering / AA summary

| element | pattern |
|---|---|
| grass | fixed 16×16 noise tile in 3 colours; band swap 0↔2 every 32 rows |
| net roof | 1-in-4 diamond dots (white) on even rows |
| net back | solid grey even rows plus 50 % grey odd rows (75 %) |
| goal shadow | solid even rows plus 50 % odd rows, inherited from the mesh |
| lines / arc | 1 px, no AA; stepped midpoint ellipse |
| penalty spot | 3×3 plus with grey corners (the only AA) |
| sprites | no AA, no outline, hard pixels; 3-tone skin only |

## 9. Implementation checklist derived from this spec

1. Internal framebuffer **320×256**, nearest upscale, with an output palette clamp to these 11 colours (an optional palette-quantize pass in the final shader) so that lit/shaded results snap to the reference colours.
2. Projection: `sx = 7.07x`, `sy = 5.27y − 7.2z` (orthographic oblique). Snap the camera to integer pixels.
3. Pitch shader: world-anchored 16×16 tile plus 32-px band swap, 1-px lines (rasterize the ellipse arc with the y-squash), and a 3×3 spot.
4. Goal: posts and crossbar 1 px white with a black shade side, 2-px mesh alpha patterns, render width 72 px (≈10.2 m) and depth ≈1.7 m.
5. Lighting: a single directional sun from the upper-left (dir above). Skin gets lit / shade / dark by N·L thresholds. Kits are flat. Shadows are a projected silhouette written as flat colour 7, with mesh casters keeping their alpha pattern.
6. Players: 12–13 px tall, 8–9 px wide, head 5×5, part rows as in §5.3, palette-swap kits and hair. Ball: 4×4 with a grey shade on the lower-right.

## Sources
- Reference: `ref/soccer_ref.png` (project source of truth). All numbers come from `tools/ref/analyze.py` plus the ad-hoc numpy checks recorded in R1/ref-analysis.
- Standard pitch dimensions: IFAB Laws of the Game, Law 1 (penalty area 16.5 m, goal area 5.5 m, goal 7.32×2.44 m, penalty mark 11 m, arc r 9.15 m), as summarised at https://en.wikipedia.org/wiki/Football_pitch
- Cross-check: `docs/research/games-look.md` and `docs/research/mechanics.md` (R1) got the same 7.0–7.09 / 5.27–5.4 px/m scales independently.
