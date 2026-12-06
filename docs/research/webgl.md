# R1 research: WebGL2 techniques for a from-scratch low-res pixel renderer

Label: `R1/webgl` · 2026-12-06 · Scope: renderer architecture, projection and camera,
palette and dither, procedural characters, lighting and shadows, the game loop,
determinism, fallbacks, profiling. This doc has no game code; the GLSL and JS snippets
are design sketches.

Tags: **[src]** = a cited source says this · **[ref]** = I measured it pixel-exact from
`ref/soccer_ref.png` in this session · **[eng]** = an engineering judgement or a
standard technique, not from a cited source · **[?]** = uncertain, verify in build.

Measurements reused from sibling docs: the projection scale comes from
`docs/research/mechanics.md` (x 7.09 px/m, y 5.27 px/m) and
`docs/research/games-look.md` (x≈7.0, y≈5.4, z≈7 px/m).

---

## 0. Decisions in one table (what the builders should implement)

| Topic | Recommendation | Why |
|---|---|---|
| API | **WebGL2 only** for v1, GLSL ES 3.00. Without WebGL2, show a "browser not supported" screen. A WebGL1 path is optional later (§13) | About 98% of devices have WebGL2 [src: web3dsurvey] |
| Internal resolution | **320×256** logical, rendered into a **322×258** target (1 px margin for sub-pixel scroll, §3) | Same size as the reference |
| Upscale | Integer nearest scale `s = floor(min(cw/320, ch/256))` in *device* pixels, letterboxed, with one `texelFetch` blit pass | Crisp pixels, no shimmer |
| Projection | **Oblique (sheared) orthographic** affine matrix: ground x 7.0 px/m, ground y 5.3 px/m, height z 7.0 px/m. **Not** a rotated ortho camera (§2) | The ref's z/y ratio of 1.32 cannot come from a rotation |
| Camera | Integer-pixel camera by default. Snap every object root to the low-res pixel grid (§3) | Removes the pixel "crawl" on characters |
| Colour | **Index-first** pipeline. The G-buffer stores (material ramp id, light level, object id, flags), and a resolve pass maps it to the 11-colour palette. A 3D LUT (OKLab nearest) is used only for free-colour content. Bayer 4×4 is used for intentional dithers (§4) | Guarantees the exact palette. Dithers are deliberate, not noise |
| Characters | **Hybrid: animate a 3D skeleton, then rasterize each limb as an SDF capsule impostor in screen space** inside one instanced quad per character (§5) | Stable 1-px limbs at 11 px tall, real depth and normals, 1 draw call for 26 figures |
| Outline | **Off by default.** The ref has no outlines; its black pixels are hair and boots [ref]. Keep an ID-buffer outline pass as an option (§6) | Fidelity to the ref |
| Lighting | Toon: `N·L` quantized to 2–3 levels per material ramp. Sun from the upper-left, so shadows fall right and slightly down-screen (§7) | The ref's posts are white on the lit face and black on the right/under faces |
| Shadows | **Planar projected shadows into a screen-aligned low-res shadow mask** (R8, 322×258). Only the ground receives shadows. Translucent casters such as the net write 0.5 coverage, which becomes a Bayer checker (§8). A texel-snapped ortho shadow map is an optional v2 for non-planar receivers | Reproduces the ref's flat (0,48,0) shadow and checkered net shadow exactly, cheaply and without acne |
| Grass | Analytic shader. A 16×16 index tile (extracted exactly, §10), 32-px mow bands that swap base/alt colours, all locked to world pixels | Exact match to the ref |
| Pitch lines | Analytic in the pitch shader, 1-px, 8-connected "one pixel per column/row" rule (§10) | Matches the ref's Bresenham-like arcs |
| Draw calls | About 10 per frame in total (§11) | Far below any budget |
| Loop | Fixed **60 Hz** simulation with an accumulator, interpolated rendering, and a 0.25 s clamp (§12) | Standard approach [src: Fiedler] |
| Determinism | Simulation uses only `+ - * / Math.sqrt Math.floor Math.round Math.abs Math.min/max`. Trig comes from our own `dmath` polynomials or LUTs. Hash state per tick (§12) | `Math.sin` differs across JS engines [src] |
| Profiling | `EXT_disjoint_timer_query_webgl2` per pass when present (Chrome/Edge yes, Firefox no) plus CPU `performance.now()` (§14) | |

---

## 1. Frame pipeline (passes)

```
CPU: sim (fixed 60 Hz) -> interpolate -> pose skeletons -> project limbs to px (oblique) -> upload instance/limb data
GPU:
 P0  ShadowMask   R8 322x258       clear 0; MAX blend; planar-projected casters (chars, ball, goal frame, net @0.5)
 P1  GBuffer      RGBA8 322x258 + DEPTH24
       a) pitch quad: grass tile + bands + lines (analytic), reads ShadowMask -> shadow ramp
       b) goals/flags (small meshes or SDF impostors), net lattice in screen space
       c) characters: 1 instanced draw (26 quads), SDF capsule impostors, gl_FragDepth
       d) ball (same instanced draw as characters, or its own quad)
 P2  Resolve      RGBA8 322x258: G-buffer -> palette RGB (ramp LUT + Bayer); optional outline
 P3  HUD/UI       drawn straight into the Resolve target at low res (procedural bitmap font)
 P4  Present      canvas: integer-scaled texelFetch blit with letterbox (+ optional sub-pixel offset)
```

G-buffer texel layout (RGBA8, `R`=ramp id 0–255, `G`=light level 0–255, `B`=object id
1–255 with 0 meaning none, `A`=flags such as "receives shadow" or "selected"). A single
RGBA8 colour attachment means no MRT is needed, which also makes WebGL1 simpler. [eng]

Keeping the 320×256 **Resolve** image as its own texture matters for QA:
`tools/qa` can `readPixels` that low-res image and diff it **pixel-exactly** against
`ref/soccer_ref.png` (palette histogram, band phase, shadow offsets). Do the readback
only in a debug or QA build. In the main loop, `readPixels`, `getError` and `finish`
force a CPU/GPU sync [src: MDN WebGL best practices]. [eng]

---

## 2. Projection: how 90s overhead games faked perspective, and how to do it in 3D

### 2.1 What the reference does [ref]
- Ground x: about 7.0–7.09 px/m. Ground y: about 5.27–5.4 px/m, so the pitch length is
  squashed to ×0.75.
- Height z is drawn **straight up the screen** at about 7 px/m. The crossbar (2.44 m) sits
  17 px above the goal line: crossbar row 221–222, goal line row 239 in the ref, and
  17/2.44 = 7.0 px/m.
- Objects keep their front-on look (a head above a body). The goal frame is a 1-px
  white front with a **black 1-px line on the right post's outer side and under the
  crossbar**. Lit-from-the-left toon shading on the frame is consistent with that.

### 2.2 Why not a tilted orthographic camera
Pitch an orthographic camera down by angle α from horizontal. Ground y then scales by
`sin α` and height by `cos α`, and since `sin²+cos²=1` you can't get y=0.75 and z=1.0
together. For y=0.75 (α≈48.6°), z comes out at 0.66: players would look 34% shorter
than in the ref. The ref therefore uses an **oblique (cabinet-like) projection**: an
affine shear in which z maps straight to screen-up, independent of the ground squash.
In 90s games this "projection" was simply the sprite artist's convention. [eng/ref]

### 2.3 The oblique matrix (world: x right, y toward the top goal, z up; metres)
Screen (low-res px, v up): `u = SX·x`, `v = SY·y + SZ·z`, with `SX=7.0, SY=5.3, SZ=7.0`.
These are tunables in `data/tuning`.

Depth must follow the implied view ray. Points that project to the same pixel differ by
`D = (0, SZ, -SY)`, which points away from the viewer (further up the pitch and lower).
The depth is `d = (SZ·y − SY·z)/√(SZ²+SY²)`. Smaller d is nearer, so it is in front.
With this, a player's head correctly covers the ground and players further up the
pitch. [eng]

```js
// column-major mat4, world metres -> clip. camU,camV = camera centre in low-res px (integers, §3)
function obliqueMatrix(SX, SY, SZ, camU, camV, W, H, depthRange /* e.g. 80 m */) {
  const n = Math.hypot(SZ, SY), kx = 2 / W, ky = 2 / H, kz = 1 / depthRange;
  return new Float32Array([
    SX * kx, 0,        0,               0,   // column x
    0,       SY * ky,  (SZ / n) * kz,   0,   // column y
    0,       SZ * ky, -(SY / n) * kz,   0,   // column z
    -camU * kx, -camV * ky, 0,          1,   // translation
  ]);
}
```
Lighting and shadows still use the true world-space normals and the light vector, so the
shear only affects where pixels land. (Math.hypot here is render-side only, so
determinism doesn't matter.)

### 2.4 Faking goals and nets [ref]
- **Bottom goal** in the ref, 72 px wide (drawn about 1.4× real width; see games-look
  and mechanics):
  - row 221: crossbar (W)
  - row 222: black underside
  - rows 223–235: the net **roof**, a lattice of single white pixels on a 2-px grid,
    offset by 1 px on alternate rows (diamond), with grass showing through
  - rows 236–238: solid grey (144) with grey dots, i.e. the back panel seen through
  - row 239: goal line interleaved with grey
  - rows 240–248: the back of the net *below* the goal line, about 9 px ≈ 1.7 m deep
  - its shadow: the (0,48,0) checker and a solid block running right and down to
    x≈215, y≈254
- In 3D this all follows from the oblique matrix if the goal is modelled as frame
  cylinders/boxes plus a roof plane and a back plane. **Draw the net lattice in screen
  space**: `lattice = ((px.x + px.y) & 1) == 0 && (px.y & 1) == 0`, evaluated on the
  integer low-res pixel coordinate. The pattern then stays exactly 2-px regular whatever
  the plane's orientation, which is what the 90s art did. Set ramp=white for the roof
  and ramp=grey for the back. Where the lattice is off, `discard` (see-through) or write
  the grey back colour. [eng] [?] The exact roof/back split must be matched against the
  ref by the design phase.
- **Top goal**: same model; the net extends up-screen behind the crossbar, and the frame
  occludes it naturally through depth.
- Corner flags and a ball in the air are "vertical lift": the same z-up rule. The
  ball's shadow stays on the ground at `(x,y)` shifted by the sun offset (§8), so the
  gap between ball and shadow reads as height, the classic 90s cue.

---

## 3. Low-res target, integer upscale, and stable (shimmer-free) motion

### 3.1 Target and present
- Create `RT = 322×258` RGBA8 with `NEAREST` filtering, plus DEPTH_COMPONENT24
  (renderbuffer, or a texture if a pass needs to read depth).
- Canvas: `canvas.width = round(cssW·dpr)` (same for height), and CSS
  `image-rendering: pixelated` as a safety net.
  `s = max(1, floor(min(canvas.width/320, canvas.height/256)))`, viewport
  `(⌊(cw−320s)/2⌋, ⌊(ch−256s)/2⌋, 320s, 256s)`, and clear the letterbox to black or a
  stadium colour.
- Present shader: `texelFetch(uScene, ivec2(floor(gl_FragCoord.xy - vp.xy)/s) + margin + subpixShift, 0)`.
  Use `texelFetch`, not `texture()`, so no sampler state is involved. `blitFramebuffer`
  with NEAREST also works for the plain case, but a shader pass is needed for sub-pixel
  offsets and CRT options.
- If the canvas is smaller than 320×256 (a small phone in portrait), `s` drops below 1,
  so fall back to the "sharp bilinear" trick: prescale by `ceil` and then apply linear
  minification once. [eng]
- Context attributes: `{antialias:false, alpha:false, depth:false, stencil:false, premultipliedAlpha:false, preserveDrawingBuffer:false, powerPreference:'high-performance'}`.
  The default framebuffer needs no depth because all 3D work happens in the RT.

### 3.2 Pixel-perfect camera [eng; problem statement src: Godot/Unity forum threads, UPixelator docs]
The shimmer problem: when the camera moves by a fraction of a low-res pixel, every
rasterized edge re-quantizes differently and the world "crawls". The fix is to make each
pixel's content depend only on integer offsets.
1. `camPx = round(camWorld·(SX,SY))`. The matrix translation then uses integer pixels
   only, so the pitch, lines and grass tile scroll as rigid integer blocks.
2. **Snap object roots**. For each character, ball and shadow caster, compute the root's
   projected pixel `p = (SX·x, SY·y + SZ·z)`, then `pSnap = round(p)`. Draw the figure
   relative to `pSnap`, with limb endpoints projected relative to the root (§5). The
   pixel pattern of a figure then depends only on its pose, never on its sub-pixel
   position.
3. **Step the animation pose** at 10–12.5 fps. 90s run cycles ran at about 8–10 fps of
   animation (games-look [mem]). Stepping avoids per-frame limb crawl and looks
   authentic. Expose this as a tunable `animFps`.
4. **Optional sub-pixel scroll trick.** Render the 322×258 target with integer `camPx`.
   In P4, shift the sampled image by `−frac(camWorldPx)·s` device pixels. The margin
   hides the edge. Scrolling becomes smooth at 3–5× scale while the art stays on its
   grid.
   - Caveat: snapped objects then move relative to the screen by up to 1 low-res pixel
     against the smooth background. This is the same trade-off the UPixelator docs
     describe. Because the camera follows the ball, the ball would visibly jitter by
     ±1 scaled px.
   - Default: **off**. Amiga games scrolled in whole pixels at a locked 50 Hz. Make it a
     toggle (`subpixelScroll`) and let the critics judge.
5. A follow camera with an exponential lerp also needs a **dead-zone/hysteresis** of
   0.5 px on the *rounded* value (only re-round once `|camWorldPx − camPx| > 0.6`).
   Otherwise slow ball motion makes the screen flip between two integer positions
   ("ping-pong" jitter).

---

## 4. Palette pipeline: material ramps, 3D LUT, Bayer dithering

### 4.1 Reference palette [ref] (11 colours, see STATUS.md)
grass A (144,144,0), grass B (112,144,0), grass C (96,144,0), white (240,240,240),
shadow (0,48,0), grey (144,144,144), black (0,0,0), red (240,0,0),
orange/skin (240,112,16), brown (160,64,0), dark brown (112,32,16).
Kit colours for other teams extend this palette: each team needs 2–3 ramp entries.
Keep the global palette ≤ 32 entries (Amiga OCS lowres had 32).

### 4.2 Primary path: index-first "ramps" [eng, recommended]
Every material writes `rampId` and a light `level` instead of RGB. A tiny ramp texture
(`RGBA8`, width = 4 levels, height = number of ramps, NEAREST) holds the palette colours
for {shadowed, dark, base, highlight}. Examples:
- shirt-red: {dark brown, dark brown, red, red}
- goal-post: {black, grey, white, white}
- grass is a special ramp chosen in the pitch shader

The resolve pass looks up the colour, so the output **cannot contain an off-palette
colour**. That makes the critics' "palette exactness" metric trivial.

```glsl
#version 300 es
precision highp float; precision highp int;
uniform highp usampler2D uG;   // or sampler2D + *255.0 if RGBA8 (non-integer) is used
uniform sampler2D uRamps;      // 4 x N
out vec4 o;
const float B4[16] = float[16](0.,8.,2.,10., 12.,4.,14.,6., 3.,11.,1.,9., 15.,7.,13.,5.);
void main(){
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 g = texelFetch(uG, p, 0) ;            // r=ramp, g=level(0..255), b=id, a=flags
  float lvl = g.g / 255.0 * 3.0;              // 0..3 continuous
  float t = (B4[(p.y & 3) * 4 + (p.x & 3)] + 0.5) / 16.0;
  int i = int(floor(lvl)) + int(fract(lvl) > t);   // ordered dither between adjacent ramp steps
  o = texelFetch(uRamps, ivec2(min(i,3), int(g.r)), 0);
}
```
Only some ramps should dither (flag bit). Kit lighting in the ref is flat, with hard
band steps rather than dither. Dithering is for intentional effects: the net shadow at
50%, wet pitch, floodlight pools. [ref/eng]

Integer textures (`RGBA8UI` + `usampler2D` + `texelFetch`) avoid float rounding of ids.
A normalized RGBA8 with `round(v*255.)` also works and keeps WebGL1 parity.

### 4.3 Secondary path: free-colour → nearest palette via a 3D LUT
Use this for particles, UI fades, weather and debugging.
- Build it on the CPU at startup: a **32×32×32 LUT**. For each cell centre, convert to
  **OKLab** and choose the palette entry with minimum squared ΔE. That is
  32,768 × 11–32 comparisons, under 5 ms in JS. Upload as a `TEXTURE_3D` `RGBA8`
  (index in R, or the colour directly), NEAREST.
- OKLab conversion from linear sRGB, with the M1 row 1 being
  `0.4122214708, 0.5363325363, 0.0514459929` [src: Wikipedia Oklab]:
  `lms = M1·rgbLin; lms' = cbrt(lms); Lab = M2·lms'` (Björn Ottosson's published
  matrices).
- Shader: `vec3 c = clamp(rgb + (bayer-0.5)*uSpread, 0., 1.); o = texture(uLut, c*31./32. + 0.5/32.);`
  with `uSpread ≈ 1/8` for an 11-colour palette.
- Bayer matrix: 4×4 and 8×8 threshold maps give the characteristic cross-hatch
  [src: Wikipedia Ordered dithering]. Use 4×4: at 320×256 an 8×8 pattern reads as
  texture, not tone.
- WebGL1 alternative: no 3D textures, so pack the LUT as a 2D atlas of 32 slices
  (1024×32).

---

## 5. Procedural pixel characters (8–16 px tall)

Target from the ref [ref]: about 11 px from hair to boots and 9–11 px wide with arms.
- Head 3–5 px: hair on top in black/brown, then the face in skin with a dark eye/mouth
  pixel.
- Shirt rows 30–32 (local): a 9-px span including 1-px arms with skin hands.
- Shorts: 2 rows, white.
- Legs/socks: 1 px each, 2 rows.
- Boots: black, 1 px.
- No outline.

### 5.1 The three options compared
| | (a) Tiny voxel models (e.g. 8×6×14) | (b) 3D primitives (capsules/boxes) rasterized as triangles | (c) Screen-space SDF limbs |
|---|---|---|---|
| Fidelity at 11 px | Chunky. Rotating a voxel grid at this scale aliases badly: 45° facings lose 1-px limbs | Thin limbs (< 1 px projected width) **drop out intermittently** because triangle coverage is a pixel-centre test, so they flicker | Full control: coverage threshold per limb, a guaranteed minimum 1-px width, crisp 8-connected limbs |
| Temporal stability | Poor under rotation | Poor (pixel-centre lottery) | Good with root snap and pose stepping |
| Lighting/shadows | Real normals, cast shadows easy | Real normals, shadows easy | Analytic normals (impostor), shadows by projecting the same skeleton |
| Animation | Needs rigging of voxels | Skeletal, natural | Skeletal: the limbs *are* the bones |
| Cost | Many cubes (instanced) | ~300 tris/char, fine | 1 quad/char, ~14 capsule evaluations per pixel × ~600 px = trivial |
| Detail control (hair/face side, stripes) | Per voxel | Needs textures | Per-limb material functions in bone-local coordinates |

**Recommendation: (c) driven by a real 3D skeleton** ("capsule impostors"):
1. CPU: animate a ~15-joint 3D skeleton (pelvis, chest, neck/head, 2× shoulder, elbow,
   hand, hip, knee, foot) from clip data (the fal video→pose pipeline). Pose time is
   stepped (§3.2).
2. CPU: project each joint with the oblique matrix **relative to the snapped root**,
   giving pixel offsets plus per-joint depth `d` (§2.3). Build ~14 limb records
   `{a.xy, b.xy, rA, rB, dA, dB, rampId, matFn}`.
3. Upload to a `RGBA32F` data texture: one row per character, 2–3 texels per limb.
   26 characters × 14 limbs × 3 texels ≈ 1 KB/frame.
4. GPU: one instanced draw of 26 quads, each 24×24 low-res px around `pSnap`. The
   fragment shader loops over the limbs:

```glsl
// p = pixel centre relative to root, in low-res px (ivec + 0.5)
float sdCapsule(vec2 p, vec2 a, vec2 b, float ra, float rb, out float h){
  vec2 pa = p - a, ba = b - a;
  h = clamp(dot(pa,ba)/max(dot(ba,ba),1e-4), 0., 1.);
  return length(pa - ba*h) - mix(ra, rb, h);
}
// loop: if (sd < 0.0 + uBias) { depth = mix(dA,dB,h) - sqrt(max(r*r - dist*dist,0.))*k; keep the nearest }
// normal (view space) = normalize(vec3(pa - ba*h, sqrt(max(r*r-dist*dist,0.)))) -> rotated to world for N·L
```
- **Minimum width rule**: use `r_eff = max(r, 0.5)` and test coverage with the L∞ or
  "diamond" metric (`abs(q.x)+abs(q.y) < r+0.5`) for limbs whose `r < 0.75`. A 1-px arm
  then always produces a continuous 8-connected pixel line, like the hand-drawn ref
  sprites. [eng] [?] Tune the bias per limb against the reference sprite.
- Depth: write `gl_FragDepth` = the nearest limb's depth, so characters interleave
  correctly with each other, the goal frame and the ball. Early-Z is lost, but at
  26×576 px that doesn't matter.
- **Material functions** (bone-local u,v, i.e. `h` along the limb and the signed side):
  - head sphere: hair where the surface normal faces away from the facing direction or
    up (`dot(n, facing) < hairCut`), skin elsewhere, an eye pixel on the facing side
  - torso: kit pattern (plain, stripes `floor(u·k)&1`, hoops, sleeves) using the team's
    ramp ids
  - shorts and socks: separate ramps
- **Per-character colour** (team kits, skin and hair variety) comes from ramp ids in the
  limb record: palette-swap in spirit, as in the 90s [src: games-look → codetapper].
- **Ball**: the same shader with one sphere "limb" of r≈1.2–1.5 px. That gives the ref's
  3×3 plus-shape with grey corners (rows 180–182 in the ref: `gWg/WWW/gWg`). Corner
  pixels at partial coverage map to the grey ramp. [ref]
- Voxels (a) remain useful for **static props**: corner flags, a bench, the
  ad-board-free surround. Triangle meshes (b) suit the goal frame (thin but axis-aligned,
  so stable under an integer camera).

### 5.2 Facing directions
The skeleton rotates freely in 3D (continuous yaw). Because limbs are capsules there is
no 8-direction sprite limit. For a 90s look, optionally **quantize yaw to 8 or 16
directions** at render time (tunable `facingSteps`), which also improves stability.

---

## 6. Outline pass (optional)
The ref has **no** dark outline on players (the black is hair and boots) [ref]. Provide
the option for readability modes or a highlight of the controlled player:

```glsl
// in Resolve: id = G.b; draw outline on background pixels adjacent to an object id
int c = id(p);
if (c == 0) { int n = max(max(id(p+ivec2(1,0)), id(p-ivec2(1,0))), max(id(p+ivec2(0,1)), id(p-ivec2(0,1))));
  if (n != 0 && outlineMask(n)) o = uOutlineColor; }
// inner outline between overlapping figures: c != 0 && n != c && depth(n) < depth(c)
```
The 4-neighbour version gives 1-px outlines. The id buffer also gives free mouse/touch
picking in debug tools.

---

## 7. Lighting: toon ramps and the "sun"

- Measured shadow geometry [ref]: for an 11-px player at (26..40, 26..37), the shadow
  is a (0,48,0) blob covering **x +3…+9 px right of the feet and 0…+2 rows down**:
  ```
  37 ......kk#kk###
  38 .........#######
  39 ............####
  ```
  The head's shadow therefore lands about +7 px right and +2 px down. With ~1.8 m figure
  height: horizontal offset = 1.0 m (7 px / 7 px/m) and down-screen = 0.38 m
  (2 px / 5.3 px/m).
- So the sun direction (towards the sun, world) is **L ≈ normalize(−0.55, +0.21, 1.0)**:
  about 58° elevation, coming from the left and slightly from the top of the screen
  [ref-derived; ±0.1]. Put this in `data/tuning` as `sunDir`.
- Toon shading: `level = clamp(ambient + kd·max(dot(N,L),0), 0, 1)`, then quantize to
  the ramp's 2–3 steps with fixed thresholds (e.g. <0.35 dark, <0.75 base, else
  highlight). At 1-px limb width there is barely room for shading. For figures the ref
  shows dark shading only on a larger brown sprite (rows 195–198: brown→dark brown on
  the lower right), consistent with `N·L` using this L.
- Goal frame [ref]: white on the faces pointing −x/+z, black on the right post's
  outside and under the crossbar. This is a 2-step ramp {black, white}, with the
  threshold at `N·L ≈ 0.2`.
- Extendable lights (floodlights or a night mode later): add point lights that only
  raise `level` by +1 step within a radius. Render them as ramp steps, not as RGB. The
  lighting system stays "real" (geometry-driven) and still palette-exact.

---

## 8. Shadows: choice and implementation

### 8.1 Options considered
| Option | Pros | Cons |
|---|---|---|
| Ortho **shadow map** (e.g. 512² or 1024², texel-snapped to the light-space grid, PCF or hard) | General: shadows on players and goals | Shadow-map texels never align with 320×256 screen pixels, so edges staircase twice and crawl; acne/peter-panning needs bias tuning; tiny 11-px casters need a high-res map |
| **Planar projection** onto z=0 | Exact, cheap, edges land on the screen grid | Only the ground receives shadows |
| Blob/ellipse fakes | Trivial | Doesn't follow the pose (the ref shadows clearly follow the legs/arms silhouette) |

### 8.2 Recommendation: planar shadows into a screen-space mask [eng]
In the ref the only visible receiver is the pitch (shadows simply *replace* grass with
(0,48,0)), so:
1. Pass P0 renders into `R8 322×258` (same pixel grid as the G-buffer), cleared to 0,
   with blend `MAX` (`gl.blendEquation(gl.MAX)`, core in WebGL2). Overlapping shadows
   then never double-darken, matching the single flat shadow colour.
2. Casters use the shadow-flatten matrix composed with the oblique matrix:
   `x' = x − z·Lx/Lz, y' = y − z·Ly/Lz, z' = 0`. For characters, the **same limb
   records** are projected along L on the CPU (each joint's shadow pixel = its ground
   point shifted by `−z·(Lx/Lz·SX, Ly/Lz·SY)`). The shadow shader then evaluates the
   capsules again in a quad at the snapped shadow root, which gives a pose-accurate
   silhouette for 1 more instanced draw.
3. Coverage values: opaque casters write 1.0. **The net writes 0.5 on its lattice
   texels**. The pitch shader computes `shadowed = mask > bayer2x2(p)`, which yields
   exactly the ref's `#.#.` checker for the net shadow and solid shadow for the posts.
   [ref rows 240–254]
4. Ball: the shadow sits at the ball's `(x − z·Lx/Lz, y − z·Ly/Lz)` with r≈1 px. When
   the ball is high, the shadow separates from the ball: the height cue.
5. Snap each shadow root to integer pixels exactly like the caster roots (§3.2).

### 8.3 Optional v2: a stable shadow map for non-planar receivers
If players or the ball must be shadowed by the goal or the crossbar:
- ortho light camera covering the visible area (≈50×55 m), 1024² → ~5 cm texels
- snap the light-camera origin to whole texels in light space:
  `origin = floor(origin/texel)*texel`, the standard fix for shadow shimmer
- hard compare (1 tap) to keep the pixel-art look; slope-scaled bias of 1–2 texels
- **then quantize the result to the receiver's ramp** (shadowed level)

Cost: one extra depth pass of ~30 draws' worth of geometry, still trivial. [eng]

### 8.4 Ambient-occlusion fakes [eng]
- Contact pixels: in the ref the shadow touches the boots (row 37 `kk#kk`), so no extra
  AO is needed under players.
- Goal: the black underside of the crossbar acts as AO/self-shadow and comes from the
  ramp.
- If needed for props: write `level −= 1` within 1 px of a contact using the depth
  difference against the ground (a screen-space test in Resolve). Skip it for v1.

---

## 9. Instancing and data upload
- Characters: one VAO with a static unit quad, plus per-instance attributes
  `{rootPx: ivec2, rowInLimbTex: int, flags}` with `vertexAttribDivisor(…,1)` (core in
  WebGL2). One `drawArraysInstanced(TRIANGLE_STRIP, 0, 4, 26)` for P1c and one for P0.
- Limb data: a `RGBA32F` texture of 64×32 updated with `texSubImage2D` from a
  preallocated `Float32Array` once per rendered frame.
  - Float textures are sampleable with NEAREST in WebGL2 without extensions;
    `RGBA32F` needs no filtering.
  - Use 2 buffers in round-robin to avoid sync stalls on mobile, or
    `bufferSubData` into a UBO (16 KB minimum guaranteed; 26×14×3×16 B = 17.5 KB, so a
    texture is safer).
- No per-frame allocations: reuse typed arrays and avoid closures in the render loop,
  for GC-free frames.

## 10. Pitch shader: grass tile, mow bands, lines

### 10.1 Grass, exact from the ref [ref]
- Tile period: **16×16 px**, repeating in x and y.
- **Mow bands**: 32 px tall. The "light" band (base = (144,144,0)) covers screen rows
  30–61, 94–125, 158–189 and 222–253 in the ref; the "dark" band (base = (112,144,0))
  covers the others.
- The two bands use the **same tile with base and alt colours swapped**. The third
  colour (96,144,0) is identical in both.
- Index tile from ref rows 32–47, x 0–15. 0 = band base, 1 = band alt, 2 = (96,144,0).
  Frequencies: 57% / 17% / 26%.
```
0000020210212000
2020101000020210
0002000022100200
0210020201000002
1102001000201202
0021002200022000
2200020020120001
2001002010001010
0000201022102000
2120101210000210
0100022001200021
2210000000022000
0201202102000210
1012001220210020
0000021011001202
2011202000200021
```
- Implementation:
  - pass this as a 256-entry `uint` array uniform or a 16×16 R8 texture (a "procedural"
    constant; the design phase may replace it with a hash-generated tile of the same
    statistics)
  - `wp = pixel coordinate in world-locked pixel space` = `gl_FragCoord.xy − margin + camPx`
    (integer)
  - `idx = tile[(wp.y & 15)*16 + (wp.x & 15)]`
  - `band = ((wp.y − bandPhase) >> 5) & 1`
  - colour = idx==2 ? C : (idx==band ? B : A)
  - shadow mask → (0,48,0)
- Anchor `bandPhase` and the tile origin to the pitch so bands stay locked to world
  positions; 32 px ≈ 6.0 m in world y. [?] Whether the ref's bands are pitch-anchored
  (e.g. symmetric about halfway) can't be told from one frame; choose
  `bandPhase` so the halfway line falls on a band boundary.
- Note that the Y screen axis is flipped relative to `gl_FragCoord` (origin bottom-left)
  versus the PNG (top-left). Do the comparison in top-left coordinates.

### 10.2 Lines (1 px white, no AA) [ref]
- Straight lines: `row == round(SY·yLine − camV)` within the x span (or the column test
  for verticals).
- Arcs and circles (the centre circle and the penalty "D") are ellipses in screen space
  with radii `(SX·r, SY·r)`. To get the ref's 8-connected thin arc (rows 131–139
  above), use the **one-pixel-per-major-axis rule**:
  - where `|slope| ≤ 1`, light the pixel if `floor(yc(x+0.5)) == y`, with
    `yc = cy ± b·sqrt(1−((x+0.5−cx)/a)²)`
  - otherwise use the transposed test with `xc(y)`
  - clip the D outside the penalty box with `y` tests

  This reproduces midpoint-algorithm output exactly and stays stable because the camera
  and pitch are on integer pixels.
- Penalty spot and centre spot: 1–2 px.

---

## 11. Draw-call and frame budget
| Pass | Draws | Pixels |
|---|---|---|
| P0 shadow mask | 1 (chars+ball instanced) + 1 (goal frame) + 1 (nets) | ~5 k |
| P1 pitch | 1 fullscreen tri | 83 k |
| P1 goals/flags/props | 2–4 | small |
| P1 characters+ball | 1 instanced (27) | ~16 k |
| P2 resolve | 1 | 83 k |
| P3 HUD | 1–2 | small |
| P4 present | 1 | full canvas (e.g. 2560×1440 at 4–5×) |
| **Total** | **≈ 10–12** | |

Target budgets: GPU < 2 ms on integrated laptop GPUs, < 4 ms on mid-range phones; CPU
render prep < 1 ms. Most of the cost is the present pass (1 fetch per device pixel).
State changes are negligible. [eng] Keep a hard cap of 50 draws/frame and flag
anything above it in the perf tool.

## 12. Fixed timestep, interpolation, determinism

### 12.1 Loop [src: Fiedler "Fix Your Timestep"]
```js
const DT = 1/60; let acc = 0, last = performance.now()/1000;
function frame(nowMs){
  const now = nowMs/1000; let ft = Math.min(now - last, 0.25); last = now;   // clamp: avoid spiral of death
  acc += ft;
  while (acc >= DT) { prev.copy(cur); input.sample(tick); sim.step(cur, DT); tick++; acc -= DT; }
  render(lerpState(prev, cur, acc/DT));      // alpha = acc/DT, positions only (not discrete events)
  requestAnimationFrame(frame);
}
```
- 60 Hz sim works with 60/120/144 Hz displays. At 60 Hz displays expect 0 or 2 steps
  occasionally; interpolation hides it.
- Interpolate positions, then **snap** (§3.2). For a ball moving at 30 m/s
  (~210 px/s ≈ 3.5 px/frame) interpolation matters on 120 Hz screens.
- Pose time used for anim stepping: `floor(animTime·animFps)`, derived from sim ticks,
  not wall time.
- `document.hidden`: pause the sim, or in network play keep stepping from network
  ticks.

### 12.2 Determinism for netcode [src + eng]
- IEEE-754 double `+ − × ÷` and `Math.sqrt` are correctly rounded, so they are
  identical across engines. `Math.sin/cos/tan/exp/pow/atan2/hypot` are **not specified
  bit-exact**. V8 uses fdlibm, while Firefox historically differed (Mozilla discussed
  switching to fdlibm), and a physics library reported Node/Chrome divergence from
  `Math.sin` [src: codeberg bounce#8, Mozilla dev-platform, macwright "Math keeps changing"].
- Rules for `src/engine/physics` and `src/game` sim code:
  1. All trig goes through `dmath.sin/cos/atan2`: polynomial (minimax) or 4096-entry
     LUT plus linear interpolation, built from basic ops at load time. Use
     `dmath.hypot = Math.sqrt(x*x+y*y)`.
  2. No `Math.random` in the sim. Use a seeded integer PRNG (xorshift32/mulberry32 on
     `|0`/`>>>0` ints).
  3. Iterate arrays in index order. Never iterate a `Set`/`Map` that was built in
     different orders on different peers (insertion order is deterministic, but only if
     the build order is).
  4. Don't put render-side values (interpolated or snapped positions) back into the sim.
  5. Optionally `Math.fround` quantize positions to float32 when serializing, or
     quantize velocities to 1/1024 m/s so state snapshots are compact and exact.
  6. Compute a per-tick FNV-1a hash of quantized state, exchanged every N ticks to
     detect desync. Rollback and lockstep need it; host-authoritative snapshots
     (likely, see the netcode doc) mostly don't, but the hash is still a cheap test
     tool.
- Fixed-point (Int32, 1/256 px) is an alternative. It isn't needed if rule 1 holds,
  since double arithmetic without transcendental functions is deterministic. [eng]

## 13. WebGL1 fallback (optional, low priority)
WebGL2 support is ≈98% overall (Windows 98.9%, Android 98.8%, iOS 97.9%, Safari 94.4%,
Linux 84.4%) [src: web3dsurvey]. If a fallback is ever built:
- Instancing: `ANGLE_instanced_arrays`.
- `gl_FragDepth`: `EXT_frag_depth`.
- Depth texture: `WEBGL_depth_texture` (only needed for the shadow-map option).
- Float data texture: `OES_texture_float`. Otherwise pack limbs into RGBA8, since
  pixel offsets fit in 8 bits.
- No `texelFetch` and no integer textures: use `texture2D` at texel centres and `round()`.
- No 3D textures: use a 2D LUT atlas.
- `MAX` blending: `EXT_blend_minmax`.
- Shaders: write GLSL 3.00 and convert with a tiny `#define` shim (`in/out`→
  `attribute/varying`, `texture`→`texture2D`), or keep two small sources.

The single-RGBA8 G-buffer design already avoids MRT (`WEBGL_draw_buffers`).

## 14. Mobile and robustness
- The low-res RT keeps fill cost tiny. The only full-res pass is present: 1 fetch, no
  math.
- Watch CPU: keep JS per frame < 3 ms on mid-range Android and avoid GC (preallocated
  arrays).
- Handle `webglcontextlost` (with `preventDefault`) and `webglcontextrestored` by
  rebuilding all GL resources from a resource registry. The engine should own a
  `gl.resources` list with `create()` closures.
- About 7.8% of WebGL2 contexts report `failIfMajorPerformanceCaveat` conditions
  (software rendering) [src: web3dsurvey]. Don't request it. Detect software renderers
  via `WEBGL_debug_renderer_info` (if exposed) and offer "low" mode: animFps 10, no
  sub-pixel.
- iOS Safari: use `visualViewport` for size, and redo the integer scale on
  `resize`/`orientationchange`.
- Throttling: requestAnimationFrame drops to 0 in background tabs. Network play must
  step the sim from timers or the network, not rAF.

## 15. GPU profiling (timer queries) [src: Khronos EXT_disjoint_timer_query_webgl2, caniuse]
Supported in Chrome/Edge (since ~v80), not in Firefox [src: caniuse]; WebKit has an
implementation bug marked fixed [src]. Values may be coarsened for security.
```js
const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
function timed(label, fn){
  if (!ext) return fn();
  const q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); fn(); gl.endQuery(ext.TIME_ELAPSED_EXT);
  pending.push({label, q});
}
function collect(){ // call once per frame, results arrive 1-3 frames later
  const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
  for (let i = pending.length - 1; i >= 0; i--) { const {label, q} = pending[i];
    if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) continue;
    if (!disjoint) stats.add(label, gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); // ms
    gl.deleteQuery(q); pending.splice(i, 1); }
}
```
- Only one `TIME_ELAPSED` query can be active at a time, so time passes sequentially.
- Pool queries instead of creating them per frame.
- In headless Chromium (Playwright QA) the GPU is usually SwiftShader, which is useful
  for *relative* comparisons and draw counts, not absolute ms. Record the renderer
  string with each perf log.

## 16. Engine structure suggestions (extendable, lightweight) [eng]
- `engine/gl/`: context, resource registry (handles context loss), `Program` (compile,
  link, cache uniform locations once), `RenderTarget`, `DataTexture`, a timer-query
  wrapper, and a GLSL `#include` resolver (string concatenation at load).
- `engine/render/`: `Projection` (oblique params), `Camera2p5` (snap and dead-zone),
  pass graph (an ordered array of `{name, target, draw()}` with per-pass timing),
  `PaletteRamps` (JSON → ramp texture), `Lut3D` (OKLab builder), `CharacterImpostors`,
  `ShadowMask`, `Pitch`, `Present`.
- `engine/anim/`: skeleton, clips (keyframes per joint from the pose data), IK for foot
  plant/ball contact, pose stepping.
- Debug views toggled by key: show the G-buffer ramp ids as false colour, the shadow
  mask, depth, object ids, and an overlay grid of 16-px tiles and 32-px bands for
  comparison with the ref.
- All visual constants (SX, SY, SZ, sunDir, ramps, animFps, facingSteps, bandPhase,
  subpixelScroll) live in one `data/tuning/render.json` so critics can tune without
  touching code.

## 17. Open questions / for the design phase
1. Exact goal-net layering (which plane is the roof and which the back, and their grey
   levels) needs a careful match of rows 221–254 against a modelled goal. [?]
2. Sun direction ±0.1: verify on 3–4 more ref figures (games-look notes 0.6–0.8 ×
   height for shadow length).
3. Limb radii and coverage bias per limb, to reproduce the ref sprite rows exactly: a
   per-pixel diff tool against crops of the ref figures should be built in
   `tools/ref/`.
4. Integer-only scroll vs. the sub-pixel trick: needs a critic decision on real
   hardware.
5. The SX/SY/SZ choice (7.0/5.3/7.0 here vs 7.09/5.27 in mechanics.md) must be locked
   in DECISIONS.md along with the goal width exaggeration.

## Sources
- MDN, WebGL best practices (sync calls: getError/readPixels/finish; fences): https://developer.mozilla.org/en-US/docs/Web/API/WebGL_API/WebGL_best_practices
- MDN, `invalidateFramebuffer`: https://developer.mozilla.org/docs/Web/API/WebGL2RenderingContext/invalidateFramebuffer
- Khronos, EXT_disjoint_timer_query_webgl2: https://registry.khronos.org/webgl/extensions/EXT_disjoint_timer_query_webgl2/
- caniuse, EXT_disjoint_timer_query_webgl2: https://caniuse.com/mdn-api_ext_disjoint_timer_query_webgl2
- WebKit bug 252388 (implement timer query webgl2): https://bugs.webkit.org/show_bug.cgi?id=252388
- web3dsurvey WebGL2 support and caveats: https://web3dsurvey.com/webgl2 , https://web3dsurvey.com/
- Glenn Fiedler, Fix Your Timestep: https://gafferongames.com/post/fix_your_timestep/
- Math.sin divergence across engines: https://codeberg.org/perplexdotgg/bounce/issues/8 ; Mozilla fdlibm intent: https://groups.google.com/a/mozilla.org/g/dev-platform/c/0dxAO-JsoXI ; https://macwright.com/2020/02/14/math-keeps-changing ; MDN Math.sin: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Math/sin
- Wikipedia, Ordered dithering (Bayer threshold maps): https://en.wikipedia.org/wiki/Ordered_dithering
- Wikipedia, Oklab colour space (matrices): https://en.wikipedia.org/wiki/Oklab_color_space
- Pixel-snapping trade-offs (snap vs sub-pixel offset): UPixelator docs https://github.com/Radivarig/UPixelator_Documentation ; Godot forum https://godotforums.org/d/36180-subpixel-snapping-in-a-3d-pixel-art-game ; Bevy pixel_grid_snap example https://docs.rs/bevy/0.15.2/src/pixel_grid_snap/pixel_grid_snap.rs.html
- Texel Splatting (perspective-stable 3D pixel art; cites t3ssel8r's world-grid snapping): https://arxiv.org/abs/2603.14587
- Sibling docs: `docs/research/games-look.md`, `docs/research/mechanics.md`; reference `ref/soccer_ref.png` (measurements in §2, §5, §7, §8, §10 were made in this session with PIL).
