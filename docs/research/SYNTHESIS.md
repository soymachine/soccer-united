# SYNTHESIS — Soccer United: locked spec and build plan (R1/synthesis)

_Date: 2026-12-06. Inputs: `games-look.md`, `mechanics.md`, `ref-analysis.md` (+ `ref-crops/`),
`webgl.md`, `netcode.md`, `teams.md`, `data/teams.json`._

This document is the contract for the design phase and the build rounds. Where the research docs disagree, this doc
chooses, and the choice is recorded in `docs/tracking/DECISIONS.md` (D4–D27).

Tags:
- **[LOCK]** must match exactly; change only through a DECISIONS entry.
- **[TUNE]** a starting value that lives in `data/tuning/*.json` and is expected to move in playtests.
- **[?]** uncertain; it has a named verification step.

Numbers marked [LOCK] in §2 were re-measured in this session against `ref/soccer_ref.png`. One example: the exact
16×64 grass index tile reproduces **100%** of grass pixels at screen phase (0,0).

---

## 1. Vision: what we are building (one page)

**Soccer United** is an original, fast, arcade top-down football game for the browser. It is drawn as a 320×256 pixel
image on a 12-bit "Amiga-grid" palette. It belongs to the late-80s/90s overhead genre (zoomed-out vertical pitch, tiny
readable players, one-button controls, swerving shots), but its names, UI, fonts, menus, sounds and assets are all our
own. Nothing is a stamped sprite. Every pixel of the pitch, the players, the ball, the nets and the shadows comes out of
our own WebGL2 engine: 3D skeletons, real 3D ball physics and a real sun.

The pillars, in priority order:
1. **Fast and fun before realistic.** Kick-off to shot in under 5 s is possible. Restarts take ≤ 3 s of dead time.
   Matches default to 2 × 2.5 min. The goals are ~1.4× real width, aftertouch swerve is strong, and keepers are
   dramatic but beatable.
2. **One button + 8 directions.** Tap to pass, hold to shoot, fire without the ball to slide, fire under a high ball to
   head or volley. The skill ceiling comes from timing (aftertouch, hold power, tackle timing), not from button count.
   A second button is optional.
3. **The reference look, exactly.** The ref screenshot's palette, grass tile, 1-px lines, 12–13 px players, 4×4 ball,
   flat `(0,48,0)` shadows falling down-right, and the 2-px net mesh with its patterned shadow. The engine reproduces
   these by *rendering*. A "ref-scene" fixture must reproduce `ref/soccer_ref.png` pixel for pixel, region by region.
4. **Wide, smooth camera.** A ball-led camera with integer-pixel scrolling and no radar needed. The view covers about
   45 × 48.6 m.
5. **Play a friend in 10 seconds.** "Create room" shows a 5-character code and a link; the friend types or opens it, and
   the two connect peer-to-peer over WebRTC. Free signalling (the PeerJS cloud broker) is used with no account and no
   key. A self-hostable zero-dependency fallback broker is in `server/`.
6. **Juice.** Goal replays (8 s ring buffer, slow-mo, rewind-noise transition), a net ripple, crowd roar synthesised
   with WebAudio, slide tackles that send players sprawling, and keeper parries that create rebounds.

Content at v1:
- 24 national teams (`data/teams.json`): real kit colours snapped to the 12-bit grid, and invented players whose full
  names were checked to have no Wikipedia article.
- Modes: Friendly vs CPU, local 2-player (shared keyboard or two pads), Online friendly (room code), and a penalty
  shoot-out after a draw in cup mode.
- Options: match length, difficulty, aftertouch strength, pitch type (normal, wet, muddy, hard), offside (off by
  default), and radar (off by default).

Out of scope for v1: leagues and career mode, more than 2 online humans, host migration, rollback netcode, and stadium
graphics. Like the genre, the crowd is audio only.

---

## 2. Locked STYLE SPEC (matches `ref/soccer_ref.png`)

### 2.1 Frame, upscale, palette

| Item | Value | |
|---|---|---|
| Logical framebuffer | **320×256**, rendered into a 322×258 target (1-px margin) | [LOCK] |
| Present | Integer nearest upscale, `s = max(1, floor(min(cw/320, ch/256)))` in device px, letterboxed black, with a `texelFetch` blit | [LOCK] |
| Sub-pixel scroll | Off by default (toggle `subpixelScroll`) | [TUNE] |
| Colour grid | Every output colour has channels = n·16 (n 0..15), the Amiga 12-bit look | [LOCK] |
| AA / outlines | None. The only "AA" is the grey corners of the 3×3 spots. Players have no outline: black is hair, shorts, boots and mouth | [LOCK] |
| Gradients | None. Every colour comes from a ramp lookup, so off-palette output is impossible | [LOCK] |

**Reference palette** (indices as in `ref-analysis.md`; these are the engine's base palette slots):

| idx | RGB | name | role |
|---|---|---|---|
| 0 | 112,144,0 | grassA | grass tone (light-band base / minority speck) |
| 1 | 96,144,0 | grassDark | grass dark speck |
| 2 | 144,144,0 | grassB | grass tone (other band base) |
| 3 | 0,0,0 | black | hair, dark shorts, boots, mouth, shaded face of goal frame |
| 4 | 240,240,240 | white | lines, white kit, eye, net roof, ball |
| 5 | 240,112,16 | skinLit | skin lit; ginger hair lit |
| 6 | 160,64,0 | skinShade | skin shade; ginger/brown hair |
| 7 | 0,48,0 | shadow | **every ground shadow** (and the ref keeper's shirt) |
| 8 | 144,144,144 | grey | net back panel, shaded eye, ball shade, spot corners |
| 9 | 240,0,0 | red | red kit |
| 10 | 112,32,16 | skinDark | darkest skin/hair |

The per-match palette is these 11 colours plus the two teams' kit colours (`q12` values from `data/teams.json`), the GK
colours, and any extra skin and hair ramps (§2.6). The target is ≤ 32 entries and the hard cap 48. The ref-scene fixture
must use exactly the 11 colours.

### 2.2 World ↔ pixel mapping (projection) [LOCK]

World coordinates are metres. **x** runs across the pitch from the left touchline (0..68). **y** runs along the pitch
from the **top** goal line (0) to the bottom goal line (105), so it increases *down the screen*. **z** is up.

```
SX = 481/68  = 7.0735 px/m   (across)
SY = 554/105 = 5.2762 px/m   (along; ground squash 0.746)
SZ = 7.2     px/m            (height, drawn straight up the screen, NOT foreshortened)
worldPx.x = SX*x
worldPx.y = SY*y - SZ*z
screen    = worldPx - camPx        // camPx is an integer vector
```
- This is an **oblique (cabinet) orthographic** projection, not a tilted camera: 0.746² + 1.02² ≠ 1, so no rotation can
  produce it. Implement it as an affine matrix (`webgl.md` §2.3, with the y sign adapted to y-down).
- **Depth key** (nearer = larger): `near = SZ*y + SY*z`. Points along (0, SZ, SY) project to the same pixel; the
  "camera" sits in front of and above the pitch.
- The visible window is 320/SX = **45.2 m** wide and 256/SY = **48.5 m** deep.
- 1 px ≈ 0.141 m horizontally and 0.139 m in height. Characters are modelled in **rig pixels** (1 rp = 0.14 m) so that
  pixel rules are easy to write (§2.6).

### 2.3 Pitch, grass, lines (world pixel table) [LOCK]

The world-pixel origin is the top-left corner pixel where the left touchline meets the top goal line. The pitch is
**481 × 554 world px** between line pixels (x 0..481, y 0..554). Lines are 1 px, colour 4, with no AA. Every marking is
an analytic rule in the pitch shader.

**Grass:** use the exact **16×64 index tile** `analysis.json → grass.tile_16x64`. It holds palette indices 0/1/2 and
covers both 32-px mowing bands, and it matches 100% of the ref's grass pixels.
```
idx = TILE64[(py + 5) & 63][(px + 7) & 15]      // world-anchored phase, derived from the ref frame
```
The offsets come from the ref frame: there, screen (0,0) = world px (73, 315), because the box lines at screen x 25/310
sit at world 98/383 and the bottom goal line at screen y 239 sits at world 554. The grass continues with the same rule
outside the lines; there are no stands. Pitch-type variants (wet, muddy, hard) remap indices to other ramps and do not
change the tile.

**Markings.** The bottom half is given below; the top half mirrors it with `y' = 554 − y`. The arc centre x = 241 is
deliberately 0.5 px off the box centre, as in the ref.

| Feature | World px |
|---|---|
| Touchlines | x = 0 and x = 481, y 0..554 |
| Goal lines | y = 0 and y = 554, x 0..481 |
| Halfway line, centre spot | y = 277; spot = 3×3 plus centred at (241, 277), white centre + N/S/E/W, grey(8) corners |
| Centre circle | ellipse centred at (241, 277), **rx ≈ 64, ry = 50**, 1 px, 8-connected midpoint runs [?] (tune rx so the D arc runs match exactly) |
| Penalty box (bottom) | sides x = 98 and x = 383 for y 467..554; top edge y = 467, x 98..383 |
| Goal area (bottom) | sides x = 178 and x = 303 for y 525..554; top edge y = 525 |
| Penalty spot | 3×3 plus centred at (241, 496), grey corners |
| D arc | the same ellipse as the centre circle, centred at (241, 496), drawn only where y < 467 (rows 446..466). **Must reproduce the ref run table exactly**: `131: 160-176 \| 132: 153-159,177-183 \| 133: 149-152,184-187 \| …` with screen = world − (73, 315) |
| Corner arcs | quarter ellipse rx 7, ry 5 |
| Goal posts (bottom) | post columns x = 205 and x = 276 (mouth 72 px incl., about 10.0 m) |

The rule-side metric constants map onto exactly these pixels:
- penalty box 40.3 × 16.5 m
- goal area 17.7 × 5.5 m (the ref draws it 0.6 m narrower than real; we copy that)
- spot at 11 m
- goal mouth **10.0 m** between inner post faces (D5)

### 2.4 Goal and net [LOCK geometry, ? on the exact back-net top height]

The goal geometry is 3D and renders through the normal projection:
- **Posts:** 1-px white columns at the post x, standing on the goal line. The crossbar is at **z = 2.5 m (18 px)**.
- **Frame toon ramp `{black, white}`:**
  - faces lit by the sun (−x, +z) → white
  - right/outer side of the right post → black
  - under the crossbar → black (row 222 in the ref)
  - inner column of the left post → black on alternate rows
  - This comes from `N·L` with the threshold at 0.2, not from hand-placed pixels.
- **Net roof:** a plane from the crossbar (z 2.5, depth 0) sloping down to the back top bar at **depth 1.7 m behind the
  line, z ≈ 1.65 m**. On screen it covers ref rows 223–235.
  - Material: white lattice, **1 px in 4**. White only on even screen rows, every 2nd x, with the phase alternating
    each even row.
  - Lattice test on integer low-res pixel coordinates: `(py & 1) == 0 && ((px + (py >> 1)) & 1) == 1` in ref screen coordinates (ref rows 224/226/228 start on odd/even/odd x) [?]. The
    phase is calibrated by refcompare on rows 223–235.
- **Net back panel:** a vertical plane at depth 1.7 m from z 0 to 1.65 m. On screen it covers ref rows 236–248.
  - Material: grey, **75%**. Even rows are solid grey; odd rows are grey on alternate pixels with a **constant** phase
    (grey on odd screen x on every odd row 237–247; it does not alternate, unlike the roof). Panel spans x 133..203.
  - Goal-local form of both patterns (R1/research-critic, verified on the ref): with `gx = px − leftPostPx`,
    `gy = py − crossbarRowPx` (ref: 132, 221), roof white iff `(gy & 1) == 1 && ((gx + (gy >> 1)) & 1) == 0` for
    gy 3..13; back grey iff `(gy & 1) == 1 || (gx & 1) == 1` for gy 15..27. Anchoring to the goal's projected pixel
    (not to the screen) keeps the pattern fixed to the goal while the camera scrolls.
  - Holes are see-through: the goal line and the shadow show through them.
- **Top goal:** the same 3D model mirrored in y. The net appears *above* the goal line on screen, and the frame
  occludes it through depth.
- **Goal shadow:** the planar projection of the frame and both net planes. The nets cast their coverage (roof 0.25,
  back 0.75) with the same 2×2 pattern, so the shadow shows the mesh pattern (ref rows 249–254: solid rows alternating
  with 50% rows).
  - [?] With the player-calibrated sun, the goal shadow comes out shorter than the ref's (+18 px right of the post).
  - Knob `goalShadowScale` (default 1.0) exists for the critic to decide. The player shadows are the calibration source.

### 2.5 Lighting and shadows [LOCK]

- **One sun.** Direction towards the sun is `L = normalize(−0.55, −0.21, 1.0)` (x right, y down-screen, z up): from the
  upper-left of the screen at an elevation of about 58°.
  - A point at height z casts its shadow onto the ground at `(x + 0.55·z, y + 0.21·z)`.
  - For a 1.8 m head that is +7 px right and +2 px down, which matches the ref.
- **Shadows replace the ground colour with flat index 7.** They do not multiply and are never doubled. Only the ground
  receives shadows in v1. The shape is a projected silhouette (pose-accurate), not a blob. A standing player's shadow is
  3 rows (about 5/7/4 px), starts at the feet, and is drawn under the body.
- **Ball:** on the ground its shadow is hidden under the ball, so there is no separate shadow (as in the ref). In the
  air, its shadow separates from it, which is the height cue.
- **Toon shading:** `level = quantize(ambient + kd·max(N·L, 0))` into the ramp's steps.
  - Skin has 3 tones (5 lit / 6 shade / 10 dark), lit on the left/upper-left.
  - Kits are **flat** (one colour per slot; `kitShade` off).
  - Grey (8) is "shaded white", used for the eye, the ball shade and the net back.
  - Goal frame: 2 steps.
- **Extensible:** the shadow mask is RGBA8 with one channel per light. v1 uses R (sun). A night mode adds up to 3
  floodlight channels, each its own projected shadow, with the ramp level stepping down per covered channel.

### 2.6 Players [LOCK sizes/rows; pixel patterns verified by refcompare]

**Size:** **12–13 px** depending on the frame (re-measured by R1/research-critic): the front/back run frames with both
legs under the body (ref obj 0 and 1) are **12 rows** (legs 1 row); the stride, 3/4, profile and keeper-ready frames
(obj 2, 3, 4, 6, 8, 9, 10, 13) are **13 rows** (the planted leg shows 2 skin rows). 13 px = 1.8 m at SZ. Height classes
0/2 shift this by −1/+1 px. Width is 8–9 px with
the arms in front/back view and 5–6 px in profile. The slide-tackle silhouette is about 12×9 px.

**Row budget for a front-view stride figure** (from the ref's obj 3; row 0 = top). In the 12-row passing frame (obj 1)
r9 is the only leg row, so socks are r10 and boots r11. Back view (obj 0): hair rows r0–r3 (no chin row), shirt r4–r6.

| Rows | Part |
|---|---|
| r0–r3 | head (5 wide): hair cap rows 0–1, face rows 2–3 |
| r4 | chin/mouth + shoulders |
| r5–r6 | shirt (8 wide incl. 1-px arms; hand pixel at r6/r7) |
| r7–r8 | shorts (5 wide) |
| r9–r10 | legs (2 px each, 1-px gap) |
| r11 | socks |
| r12 | boots (black) |

**Head:** a 5×5 sphere. Hair is where the normal faces away from the view or up. Face features are **projected point
features**, exactly 1 px each:
- lit eye: white, at yaw −25°
- shaded eye: grey, at yaw +25°
- nose: skin
- mouth: black

The back view is all hair.

**Colour slots per figure:**

| Slot | Values |
|---|---|
| hair | ramp: black, darkbrown(10), ginger(5/6/10), blond `#F0D060`, grey(8), none |
| skin | 3-tone ramp; ramp 1 = ref (5/6/10); others from `teams.md` §5 |
| shirt | flat kit colour |
| shirt2 | flat kit colour (pattern: vstripes, checks, sash, sleeves) |
| shorts | flat kit colour |
| socks | flat kit colour |
| boots | always black |

Patterns are computed in **body space**:
- vstripes = 1-px columns
- checks = 1×1 checker
- sash = a 1–2 px diagonal band
- sleeves = arm limbs use shirt2

**Facing:** yaw is quantized to **8 directions** for rendering (`facingSteps` 8, can be raised to 16). The ref shows
front, back, side and 3/4 views.

**Readability guard:** the kit-vs-grass OKLab distance must be ≥ 0.10. Otherwise the shirt is darkened or lightened one
q12 step (affects MEX, CMR, NGA, IRL; `teams.md` §6).

### 2.7 Ball [LOCK]

- **Render:** a sphere of radius 2 px rasterized to the ref's **4×4, 12-px pattern**, lit from the upper-left with grey
  shade on the lower-right:
  ```
   WW
  #W#W
  WWWg
   #g
  ```
- The black panel pixels are a procedural "panel" function on the sphere that spins with the ball's rotation, so the
  pattern rolls.
- When z = 0, the sprite occupies rows gy−2..gy+1 around the ground point.
- Render size is 0.57 m, about 2.6× real (`ballRenderRadiusPx = 2`). The physics radius is 0.11 m.

### 2.8 Camera [TUNE values; LOCK integer snapping]

```
target   = ballGroundPx + clampLen(ballVelPx * 0.30 s, 48 px) + attackBiasY(12 px)
deadzone = 12×10 px box; exponential follow k = 7/s (shots on goal 10/s, scripted pans 3/s); max 900 px/s
clamp    = view inside pitch lines expanded by: sides 20 px, top 28 px (top net/crossbar), bottom 16 px (ref shows 16 rows)
snap     = camPx = round(cam) with 0.6-px hysteresis; every object root is rounded to the same grid
```
Ball height is ignored for tracking. Restarts get scripted pans of about 0.7 s with ease-in-out. After a goal the camera
holds on the scorer.

### 2.9 HUD and presentation (original designs)

- **Pixel font:** our own 5×7 glyphs with a 1-px black drop shadow, drawn at low resolution. The font is designed in
  code as data, not copied from any game.
- **In play:** top-left shows the ball holder's number and name; top-right shows the clock (e.g. `37'`). The score is
  shown only after goals, at half-time and on pause.
- **Optional radar:** 40×52 px, bottom-right.
- **Goal:** "GOAL!" banner, net ripple (lattice pixels displaced for 0.5 s), scorer banner, then an automatic replay
  (8 s at 1×, last 2 s at 0.5×) with a rewind-noise transition.
- **Menus:** our own layout over a dimmed, slowly panning live pitch.

---

## 3. GAMEPLAY SPEC (fast and fun)

All values live in `data/tuning/gameplay.json` [TUNE] unless marked LOCK. The sim runs at 60 Hz and the ball substeps
at 120 Hz. Units are m, s and m/s. The source is `mechanics.md` §2–4 with the deltas noted.

### 3.1 Controls
| Input | Context | Action |
|---|---|---|
| 8-way stick | always | run direction; analog is quantized to 16 directions |
| Fire tap (< 0.12 s) | has ball | ground pass via auto-aim cone ±35°, 5–40 m; score = `ang/35 + dist/40·0.6 + risk·1.5 − fwd·0.3` |
| Fire hold 0.12–0.6 s | has ball | shot; power p = linear in hold time; auto-releases at 0.6 s |
| Back + fire | has ball | chip/lob |
| Stick in the 0.30 s after a kick | own kick | **aftertouch** (§3.3) |
| Fire | no ball, ground ball ≤ 3.5 m | slide tackle |
| Fire | ball in air z 0.4–2.4 m within 2.5 m | volley (z < 1.1) / header / diving header |
| Fire | no ball, nothing near | switch player |
| B (optional) | defending / attacking | switch / chip shortcut |

Default keys:
- P1: arrows + **X** (fire) + **Z** (B)
- P2 (local): WASD + **F** / **G**
- Gamepad: stick or d-pad + A/B

### 3.2 Tuning table

| Group | Param | Value |
|---|---|---|
| Player | top speed | **8.5 m/s** × (0.85 + 0.03·speed attr) |
| | with ball / jog | 0.92× / 0.70× |
| | accel 0→top / stop | 0.30 s (28 m/s²) / 0.20 s |
| | turn rate (no ball / ball) | 900 / 540 °/s; reverse > 120° → speed ×0.6 |
| | body radius, separation | 0.45 m, push 20 m/s² |
| Dribble | lead | 0.65 m (still) → 0.95 m (top speed); spring `v = v_p + (target − p)·12` |
| | own / lose | owner while dist < 1.2 m and z < 0.5; reverse > 135° at > 70% speed → loose impulse 0.4·v, 0.25 s no-own |
| | trap | ground ball ≤ 0.9 m and rel speed < 14 m/s (10–17 by attr), else deflect e 0.3 ±15° |
| Ball | gravity / air drag | **11 m/s²** / `a = −0.010·|v|·v` |
| | rolling | `a = −(0.40·v + 1.0)` (14 m/s pass rolls 23 m) |
| | bounce | e_z 0.55, horizontal 0.80, stop-bounce at |vz| < 1.5 |
| | posts/bar | e 0.6 ±5°, radius 0.06 m; net absorbs v×0.1 |
| Kicks | ground pass | `v0 = clamp(0.47·d + 4, 8, 22)`, leads the receiver |
| | shot | vxy **18→32** × (0.8 + 0.04·shooting), vz 1.5→4.0; ±12° goal assist within 30 m |
| | chip / lob / hoof | (10–16, 9–13) / (12–18, 7–10) / (22–24, 10) |
| | header / volley | 14–20 m/s / ×1.1 shot, ±6° |
| | throw-in / GK throw / punt | 9–16 (vz 2–4) / 14 (vz 3) / 24 (vz 11) |
| Tackle | slide | v0 = max(v, 6) + 3, decel 18 → ~0.5 s, 2.8 m; 0.45 s down; hitbox capsule 0.9 m × r 0.45 |
| | ball-first | knock 8–12 m/s, steer ±60° by stick, no foul |
| | auto-steal | ≤ 0.6 m, p/0.1 s = clamp(0.12 + 0.025·(tck − ctrl), 0.03, 0.4) |
| | foul p | 0.15 + 0.6·bodyFirst + 0.25·behind − 0.02·tck, × referee 0.7/1.0/1.3 (random per match) |
| | cards | severity > 1.2 yellow, > 1.8 or last-man red; foul in box → penalty |
| Keeper | position | on the ball–goal line at min(5.5, 0.18·dist) m; move 6.5 m/s |
| | reaction | 0.18 s (Easy 0.26 / Hard 0.12) × keeping attr |
| | dive | 7.5 m/s, reach 0.9 + 2.8 m, 0.5 s + 0.6 s ground; jump catch 2.9 m |
| | catch p | clamp(1.2 − v/30 − |off|/3, 0.1, 0.95); else parry 0.5·v at 30–70° out |
| | rush | dribbler < 16 m with no defender closer → charge + feet dive (foul p 0.1) |
| | hold | human taps throw / holds punt; auto-release 3 s |
| Header | jump | 0.35 s, head volume z 1.4–2.1 (+0.5 jump); diving header 7 m/s × 0.3 s then 0.6 s down |

### 3.3 Aftertouch (the signature)

On a kick, store the kick direction **d** and its left normal **n**. For t ≤ **0.30 s**, read stick **s** and use the
weight `w = 1 − t/0.30`:
- **Curl:** `spin += (s·n)·w·6·dt`, clamped to ±1.
- **Lift:** when s·d < −0.3, `vz += −(s·d)·w·40·dt` and `vxy *= 1 − 0.75·(−s·d)·w·dt`.
- **Dip:** when s·d > 0.3, `vz −= (s·d)·w·25·dt` with a floor at −1, and `vxy *= 1 + 0.3·(s·d)·w·dt`.
- **In flight:** lateral acceleration `n̂(v)·spin·11·(|v|/25)`; spin decays with τ = 1.4 s in the air and 0.8 s on the
  ground (× 0.5 on the ground).
- **Multipliers:** 0.6 / 1.0 / 1.4 by option, × 0.5 for penalties. Passes get aftertouch too.
- **Target:** a full shot bends 5–6 m over 25 m.

### 3.4 AI (outfield)

- **Formations** (`data/formations.json`): 4-4-2, 4-3-3, 5-3-2 and 3-5-2. v1 uses `target = home + (ball − centre)·(0.35, 0.55)`.
  - The block moves 12 m up in attack and 8 m back in defence.
  - The defensive line is shared and never deeper than 6 m from the goal line.
  - v2: a 5×7 ball-zone table.
- **Roles, re-picked every 0.2 s:**
  - CHASE: the minimum time-to-ball player, from an intercept solver stepping 0.05 s up to 3 s.
  - PRESS: the second nearest, within 8 m.
  - MARK: within 20 m of the ball, stand 1.5 m goal-side of an opponent.
  - SUPPORT, with one forward run every 4 s.
  - RECEIVE.
  - RETURN, at 0.7× speed (sprinting if more than 15 m away).
- **Carrier decisions, every 0.25 s by utility:**
  - shoot if within 24 m and the open cone is > 25%
  - pass if pressed within 3 m
  - cross in the final 20 m within 12 m of the touchline (vz 8)
  - otherwise dribble toward the least-crowded of 7 directions
- **Human switching:**
  - automatic to the minimum time-to-intercept player, with 0.25 s hysteresis
  - after a pass, control goes to the receiver
  - never switch during a slide
- **Difficulty:**

  | Knob | Easy | Normal | Hard |
  |---|---|---|---|
  | decision interval (s) | 0.40 | 0.25 | 0.15 |
  | aim σ | 9° | 5° | 2.5° |
  | steal × | 0.5 | 1.0 | 1.4 |
  | slide rate (/s) | 0.2 | 0.5 | 0.8 |
  | CPU speed × | 0.94 | 1.0 | 1.03 |

  No rubber-banding.

### 3.5 Set pieces and match flow

- **Dead time:** ≤ 3 s. A human taker auto-takes after 4 s. Walk-back is 1.2 s, or a fade-teleport if > 2 s.
- **Kick-off:** opponents ≥ 9.15 m away; tap = short, hold = long.
- **Throw-in:** aim ±80° from perpendicular; tap 9 m/s to a team-mate, hold up to 16 m/s; cannot score directly.
- **Corner:** a 0–90° aim sweep, aftertouch allowed. The AI crosses at (20, 9) to the spot ± 6 m. 4 attackers and
  4 markers in the box.
- **Goal kick:** from the goal-area corner; tap short, hold punt (24, 10).
- **Free kick:** a wall of 4/3/2 players at 9.15 m for distances < 20/25/30 m. The wall jumps 0.4 s at the kick. Full
  aftertouch.
- **Penalty:** taker stick + hold, aftertouch × 0.5. The keeper is human (stick + fire dives) or AI (guess 1/3 L,
  1/3 stay, 1/3 R).
- **Out / goal:** decided only when the **whole ball** is beyond the line. A goal also needs the ball between the inner
  post faces and below the bar.
- **Match:** 2 × **2.5 min** by default (options 1.5 / 4 / 5). The clock runs 45 game-min per half, with 0–2 min of
  stoppage time. Ends switch at half-time. Extra time (2 × half/2) and a 5-kick shoot-out only in cup mode.
- **Offside:** off by default; optional last-defender check at the pass moment.
- **Goal:** 2.5 s freeze on the scorer, then the replay (skippable with fire).
- **Pitch types:** Wet (roll ×0.75, bounce ×0.9), Muddy (roll ×1.5, bounce ×0.6, speed ×0.95), Hard (roll ×0.85,
  bounce ×1.25). Optional wind of 0–3 m/s² on airborne balls.

### 3.6 Fun acceptance (gameplay critic)

Run 20 seeded AI-vs-AI 5-minute matches. Requirements:
- 2–8 goals per match on average
- 0 stuck states (no phase lasting > 8 s without the ball moving)
- median restart dead time ≤ 3 s
- ≥ 1 shot per 25 s of play
- keeper save rate 45–70%

Scripted-bot checks:
- a full aftertouch shot bends 5 ± 1 m over 25 m
- a 14 m/s pass rolls 23 ± 1.2 m

---

## 4. ENGINE ARCHITECTURE

### 4.1 Principles

- **Pure sim, separate presentation.** `src/game/sim` is a pure step `step(state, inputs, tuning) → events`. It does no
  DOM, GL or `Math.random` work and calls no transcendental `Math.*`.
  - Render, animation, audio, HUD and camera read state and never write it.
  - The guest predicts with the same functions.
- **Plain data.** `MatchState` is plain JS objects and typed arrays: serialisable, cloneable and hashable. There is no
  generic ECS for gameplay. The engine's "ecs" is just a render-side scene registry.
- **Everything tunable is in `data/`.** Each module exposes `configure(tuning)`, and a dev overlay edits values live.
- **Fixed budgets:**
  - ≤ 20 draw calls/frame
  - 0 allocations per frame in the steady state
  - sim ≤ 1.5 ms, render prep ≤ 1 ms and GPU ≤ 2 ms on an integrated laptop GPU

### 4.2 Module list and responsibilities

```
index.html, src/main.js            boot: feature check (WebGL2), load data, menu → match; ?debug, ?scene=, ?seed=, ?bench
src/engine/
  core/loop.js        createLoop({step(dt,tick), render(alpha, frameDt)}): 60 Hz accumulator, 0.25 s clamp, pause/hidden
  core/scene.js       render-side registry: add/remove renderables {kind, id, ...}; iteration in stable id order
  math/vec.js mat4.js dmath.js prng.js oklab.js hash.js
                      dmath: sin/cos/atan2/sqrt/exp built from + − × ÷ sqrt (polynomial/LUT; identical across engines)
                      prng: mulberry32(seed) → {next():u32, float():[0,1)}; hash: FNV-1a over quantized state
  gl/context.js       WebGL2 context, resource registry (re-create on context restore), extension caps
  gl/program.js       compile/link/cache uniforms; tiny #include resolver
  gl/target.js        RenderTarget (color RGBA8 / R8 / RGBA8UI + depth24), DataTexture (RGBA32F rows), Quad/Tri helpers
  gl/timer.js         EXT_disjoint_timer_query_webgl2 wrapper (pooled; no-op if absent)
  render/projection.js  Oblique {SX,SY,SZ}: worldToPx(x,y,z), depthKey(y,z), shadowGround(x,y,z,L), matrix(camPx)
  render/palette.js   PaletteBuilder: base 11 + kits + skins → RGB table; RampTable (rampId → 4 palette indices) → texture
  render/renderer.js  pass graph [{name, target, draw(frameCtx)}], per-pass GPU timing, debug views (ramp ids, mask, depth, ids)
  render/passes/shadow.js     P0 shadow mask (R8/RGBA8, MAX blend) from casters (characters, ball, goal frame, nets)
  render/passes/pitch.js      P1a fullscreen: TILE64 grass + analytic lines/arcs/spots + shadow mask → (ramp, level)
  render/passes/props.js      P1b goal frames (tiny meshes, toon), net planes (lattice alpha-test), corner flags
  render/passes/characters.js P1c instanced SDF impostors (characters + ball), gl_FragDepth
  render/passes/particles.js  P1d optional (net ripple pixels, divots, rain) as ramp-indexed points
  render/passes/resolve.js    P2 G-buffer → palette RGB (ramp texture), optional outline/highlight
  render/passes/hud.js        P3 bitmap-font text/rects into the resolve target
  render/passes/present.js    P4 integer upscale + letterbox (+ optional sub-pixel shift)
  render/font.js      own 5×7 font as bit data; measure/draw → HUD quads
  light/sun.js        sun dir L, ambient/kd, ramp thresholds; light/lights.js (v2 floodlights: ≤3 extra mask channels)
  anim/skeleton.js    RIG definition (§4.6), FK: localEuler[] → joint world positions (Float32Array 16×3)
  anim/clip.js        load/validate data/anim/*.json; sample(clip, t|phase) → localEuler[]; mirror(clip)
  anim/animator.js    per-character layers: base clip (+ crossfade), phase-synced locomotion blend, additive (lean, look),
                      IK post-pass, pose quantization (stepped)
  anim/ik.js          two-bone analytic IK with pole vector; foot-plant lock; reach target (ball contact, keeper hands)
  physics/ball.js     stepBall(ball, P, dt, contacts): gravity, quadratic drag, rolling, spin/curl, bounce; fills the
                      preallocated contacts list (amended B1, D-S5-4: no per-call allocation)
  physics/collide.js  sphere vs capsule (posts/bar), sphere vs net volume, sphere vs player body capsule, ground
  physics/kinematic.js stepMover(p, desiredVx, desiredVy, params, dt): accel/decel/turn-rate limited 2D motion;
                      separateMovers(players, S, dt) (amended B1, D-S5-4)
  input/input.js      keyboard/gamepad/touch → InputFrame per local controller; edge detection; key remap
  audio/audio.js      WebAudio graph; synth.js procedural SFX (kick, bounce, post, whistle, net) + crowd bed
  debug/overlay.js    tuning sliders (from JSON schema), stats (fps, ms per pass, draws), net graph
src/game/
  tuning.js           load data/tuning/{render,gameplay,ai,camera,anim}.json, merge difficulty/pitch-type overrides
  pitch.js            locked dimensions (§2.3) in metres + px; goal/net geometry; area tests
  state.js            createMatch(setup) → MatchState; clone; quantize; hashState
  sim.js              step(state, inputs, T) → events[]  (fixed order, see §4.8)
  control.js          human InputFrame → intents (pass cone, hold power, aftertouch, switching)
  actions.js          kick/pass/shot/chip/header/tackle/dive resolution (uses physics + tuning)
  rules.js            out/goal detection, fouls/cards, restarts, clock, half/extra/shoot-out
  ai/team.js ai/player.js ai/keeper.js ai/carrier.js ai/intercept.js
  teams.js            load teams.json; kit clash (OKLab 0.12), GK search, match palette entries
  view/characters.js  state → CharacterDraw (anim selection from player state, IK targets, kit ramps)
  camera.js           §2.8 follow camera + scripted pans
  hud.js menus.js     HUD layout, menu screens (create/join room, team select, options)
  replay.js           ring buffer of encoded snapshots (codec reuse), playback at 1×/0.5×, rewind effect
  director.js         match presentation: goal freeze, replays, sounds from events
src/net/              broker.js rtc.js room.js codec.js sync.js loopback.js   (§5)
server/broker.mjs     zero-dep Node PeerJS-subset broker (+RELAY); server/cf-worker/ (Durable Object variant + /turn)
data/                 teams.json, formations.json, tuning/*.json, anim/*.json, refscene.json
```

### 4.3 Key interfaces (contracts for parallel builders)

```js
// ---------- sim state (src/game/state.js) ----------
MatchState = {
  tick: 0,                 // u32
  phase: 'kickoff'|'play'|'goal'|'throw'|'corner'|'goalkick'|'freekick'|'penalty'|'halftime'|'end',
  phaseT: 0,               // s in phase
  clock: 0, half: 1, score: [0, 0], rngState: 0 /*u32*/,
  restart: { kind, team, x, y, takerId } | null,
  ball: { x, y, z, vx, vy, vz, spin: 0, owner: -1, lastTouch: -1, lastTeam: -1,
          at: { t: 1e9, dx: 0, dy: 0, kicker: -1, mult: 1 }, // aftertouch window
          flags: 0 /* IN_NET, HELD, OUT */ },
  players: [ /* 22, index 0..10 team 0 (0 = GK), 11..21 team 1 */ {
    id, team, num, role /*'GK'|'DF'|'MF'|'FW'*/, x, y, vx, vy, face /*rad*/,
    act: 'idle'|'run'|'dribble'|'windup'|'kick'|'slide'|'down'|'header'|'dive'|'catch'|'hold'|'throwin'|'celebrate',
    actT: 0, actDir: 0, stamina: 1, card: 0, sentOff: false,
    ctrl: -1,               // -1 AI, 0/1 = human controller slot
    attr: { speed, shooting, passing, tackling, keeping } } ],
  ctrlOf: [p, p],           // controlled player index per human slot
};
InputFrame = { ang: 0..255 /* stick angle */, mag: 0..15, fire: bool, fire2: bool };  // = codec 2-byte form (u8 ang, u8 mag<<4|buttons)
Event = { t: tick, kind: 'kick'|'bounce'|'post'|'goal'|'out'|'foul'|'card'|'whistle'|'save'|'tackle'|'phase', ...data };

step(state, inputs /*[InputFrame, InputFrame]*/, T /*tuning*/) → Event[]   // mutates state, deterministic

// ---------- render contract (src/engine/render) ----------
RenderView = {
  camPx: [ix, iy],                           // integer
  sun: [lx, ly, lz],
  pitch: { tileOffset: [7, 5], markings: true, type: 'normal' },
  goals: [{ y: 0|554, mirror: bool }],
  characters: CharacterDraw[],               // ≤ 26 (22 + ref + extras)
  ball: { x, y, z, rot: [q0,q1,q2,q3] },
  hud: HudOp[], debugView: 'none'|'ramp'|'mask'|'depth'|'ids'
};
CharacterDraw = {
  id, rootPx: [ix, iy],                      // snapped ground point of pelvis projection
  depthKey,                                  // SZ*y + SY*z of root
  joints: Float32Array(16*3),                // posed joint positions, metres, root-relative, world axes
  yawStep: 0..7,                             // quantized facing used for face features/patterns
  ramps: { hair, skin, shirt, shirt2, shorts, socks, boots },  // ramp ids
  pattern: 'plain'|'vstripes'|'checks'|'sash'|'sleeves'|'hoops'|'halves',
  look: { hairStyle, height }, flags /* HIGHLIGHT, NO_SHADOW */
};
renderer.frame(view: RenderView) → void ; renderer.readLowRes() → Uint8Array(320*256*4)   // QA only

// ---------- animation contract ----------
Clip (data/anim/<name>.json) = {
  name, version: 1, fps: 12, loop: bool, mode: 'time'|'phase', cycleLength_m?: 4.0,
  joints: ['pelvis','spine','neck','head','shL','elL','haL','shR','elR','haR','hipL','knL','anL','hipR','knR','anR'],
  frames: [{ root: [dx, dy, dz] /* rig px */, rot: [[rx,ry,rz] /* deg, local XYZ */ ×16] }],
  events: { footDownL: [[f0,f1]], footDownR: [[f2,f3]], contact?: { frame, foot: 'L'|'R' }, release?: frame },
  mirrorOf?: 'name', source: { video, frameRange, method: 'dwpose+lift'|'manual', reviewer }
};
animator.update(dt, { clip, t|phase, speed, face, lookAt, ikTargets: { footL?, footR?, handL?, handR? } }) → joints
```

### 4.4 Render pipeline (passes in order) [LOCK order]

| # | Pass | Target | Contents |
|---|---|---|---|
| CPU | prep | — | interpolate the sim (α); camera; pose skeletons (stepped); snap roots; build limb records (≤ 26 × 16 primitives) into a RGBA32F data texture; build shadow casters |
| P0 | **Shadow mask** | R8 (RGBA8 when floodlights are on) 322×258, MAX blend | planar-projected character impostors (same SDF, projected joints), ball sphere, goal frame (1.0), net roof (0.25) and back (0.75) coverage |
| P1a | **Pitch** | G-buffer RGBA8 (ramp, level, objId, flags) + depth24 | TILE64 grass, analytic lines, `mask > bayer2(worldPx)` → shadow ramp (index 7) |
| P1b | **Props** | G-buffer | goal frames (toon), net planes (lattice alpha-test: roof white, back grey), corner flags |
| P1c | **Characters + ball** | G-buffer | 1 instanced draw; capsule/sphere/rounded-box SDF per primitive; min-width rule; analytic normals → N·L level; point features; `gl_FragDepth` from depthKey |
| P1d | Particles | G-buffer | ramp-indexed points (v1: net ripple) |
| P2 | **Resolve** | RGBA8 322×258 | ramp texture lookup → palette RGB (dither only for flagged ramps) |
| P3 | HUD | resolve target | font and rects at low res |
| P4 | **Present** | canvas | integer upscale, letterbox |

That is about 8–12 draws per frame. The QA hook reads P2, the exact 320×256 palette image, back for refcompare.

### 4.5 Character approach (chosen: **3D skeleton → screen-space SDF impostors**)

**Decision D9.** Each character is a 16-joint 3D skeleton. Its joints are projected with the oblique matrix relative to
the snapped root. Body parts are evaluated as 2D SDF primitives in a single instanced quad per character (24×24 px):
- capsules for the limbs
- a sphere for the head
- a rounded box for the torso and shorts
- 1-px point features for the eyes, nose, mouth and hands

**Why this over the alternatives:**
- *Voxels* alias badly when rotated at 13 px and drop 1-px limbs at 45°.
- *Triangle meshes* lose sub-pixel limbs to the pixel-centre rule and flicker frame to frame.
- *Hand-drawn sprites* are forbidden by CLAUDE.md.
- **SDF impostors** give per-primitive coverage control, so a limb is guaranteed at least 1 px and is 8-connected. They
  give analytic normals for real toon lighting, real depth for interleaving with goals and other players, and the
  *same* primitives projected along L produce pose-accurate shadows. Patterns (stripes, sash, checks) are computed in
  limb-local space, so they stick to the body.
- Cost: one draw for 26 figures, about 16 primitive evaluations × about 576 px each. Trivial.

**Rules that make it hit the ref's pixels:**
- Coverage uses `sd < bias_k`, with a per-primitive bias. Primitives of radius < 0.75 px use the diamond metric
  `|dx| + |dy| < r + 0.5`.
- Resolution order when primitives overlap is depth, then a fixed priority: point features > head > hands > arms >
  torso > shorts > legs.
- Face features are 3D points on the head sphere. Each is drawn as one pixel if `n·view > 0`.
- Hair is decided by the angle between the normal and the facing direction plus a style rule (cap rows, long-back,
  afro size +1).
- Height class scales the legs by ±1 px.
- Per-primitive radii and biases are **fitted with tools/ref** (§6.1) so that the ref poses re-rendered from the
  ref-scene fixture match the ref crops.

### 4.6 Rig (rig px; 1 rp = 0.14 m; ground = 0) [LOCK topology, TUNE sizes]

| Joint | Parent | Rest position (x side, z up) rp | Primitive to child / radius |
|---|---|---|---|
| pelvis (root) | — | (0, 5.0) | shorts rounded box 5×2 |
| spine (chest) | pelvis | (0, 7.6) | torso rounded box 6×3, r_corner 1 |
| neck | spine | (0, 8.6) | — |
| head | neck | (0, 10.8) | sphere r 2.4 (5×5 px) |
| shL / shR | spine | (∓3.0, 8.2) | upper arm capsule r 0.5 |
| elL / elR | sh | (∓3.4, 6.6) | forearm capsule r 0.5 |
| haL / haR | el | (∓3.5, 5.4) | hand point (skin) |
| hipL / hipR | pelvis | (∓1.0, 4.6) | thigh capsule r 0.95 |
| knL / knR | hip | (∓1.0, 2.6) | shin capsule r 0.9 (sock segment z < 2) |
| anL / anR | kn | (∓1.0, 0.8) | boot capsule r 0.6 to toe (+1.2 forward) |

The stylised proportions are a big head (38% of the height) and a wide torso. Joint angles from video are applied as
local rotations, so the realistic human proportions in the videos retarget cleanly.

### 4.7 Animation system

- **Clips** are keyframed local joint Euler angles (degrees, XYZ) plus a root offset at 12 fps, derived from the video
  pose pipeline (§7.3). Mirror clips (dive R = mirrored dive L) are generated at load.
- **Playback and stepping** (pixel stability):
  - Locomotion clips are **phase-driven**: phase += distance / cycleLength (4.0 m per 2-step cycle at a run, 4.6 m at a
    sprint).
  - Phase is quantized to the clip's key count (run 8 keys). That gives about 17 pose changes per second at top speed.
  - One-shot clips are time-driven and stepped at `animFps` = 12 (every 5 sim ticks). Tunable 8–15.
- **Blending:**
  - Idle ↔ jog ↔ run ↔ sprint share a phase and blend by speed.
  - Other transitions crossfade over 0.08–0.12 s (quaternion slerp per joint).
  - The pose is quantized after blending.
- **Procedural layers:**
  - lean into acceleration (up to 12°)
  - head look-at to the ball (yaw ±60°)
  - torso twist toward the aim during windup
  - windup hold (the leg-back pose is held while fire is held)
  - hit-react (spin 0.2 s for a lost header)
  - celebration choice is random from the seed
- **IK** (`ik.js`, two-bone analytic with a pole vector):
  - **Foot plant:** during `footDownL/R` ranges, lock the foot's ground point, solve the leg, and release at lift. This
    removes foot slide at low speed.
  - **Ball contact:** a kick clip's `contact` frame is aligned with the sim's kick tick: the clip starts at
    `kickTick − contact/fps`. At that frame the kick foot targets the ball.
  - **Keeper hands:** the hands reach toward the ball during catch and dive frames.
- **The sim never reads poses.** Action durations (windup, slide, dive, header) are tuning values. Clip lengths are
  authored to match them, and the clip validator checks this.

### 4.8 Physics, timestep and determinism

- **Loop:** fixed 60 Hz, a 0.25 s clamp, and render interpolation of positions. Discrete fields come from the newer
  state.
- **Sim order per tick** [LOCK]:
  1. inputs → control intents (aftertouch first)
  2. AI intents (every 0.2/0.25 s on staggered ticks)
  3. player kinematics (`stepMover`)
  4. actions (kicks, tackles, dives, headers), resolved in player index order
  5. ball: 2 substeps of `stepBall` at 120 Hz, then collisions with posts, bar, net, players and ground
  6. possession, trap and deflection
  7. rules: out, goal, fouls, restarts, clock
  8. events
- **Ball:**
  - 3D position and velocity plus a scalar spin (side curl). An optional `topspin` affects bounce only.
  - Bounce: `vz = −e·vz`, `vxy *= 0.8`, `spin *= 0.6`.
  - Posts and bar are capsules with r 0.06.
  - The net is an AABB with a sloped roof: entry damps v by ×0.1 and keeps the ball inside.
- **Players:**
  - 2D kinematic movers with acceleration and turn-rate limits.
  - Circle–circle soft separation (0.45 m radius).
  - No rigid-body dynamics. Falls and dives are animation-driven states with scripted displacement curves.
- **Determinism:**
  - The sim uses `dmath` (no `Math.sin/cos/atan2/exp/pow/hypot`) and `prng` (mulberry32, one stream per match, consumed
    in fixed order).
  - It iterates arrays in index order and stores nothing render-side.
  - `hashState` (FNV-1a over a quantized state) is checked by a golden test: the same seed and input tape must give the
    same hash in Node and Chromium.
  - This keeps replay-by-input and future rollback possible even though v1 netcode is host-authoritative.

---

## 5. NETCODE PLAN (from `netcode.md`, locked choices)

| Layer | Primary | Fallback |
|---|---|---|
| Signalling | **PeerJS cloud broker** `wss://0.peerjs.com:443/peerjs?key=peerjs&id=<ID>&token=<TOK>&version=1.5.5`, spoken with a raw `WebSocket` (no library) | our PeerJS-protocol-compatible broker: `server/broker.mjs` (zero-dep Node, e.g. Render free) or `server/cf-worker` (Durable Object per room). The client tries the `BROKERS` list in order |
| Transport | WebRTC with 2 **negotiated** DataChannels: `u` (id 0, unordered, maxRetransmits 0) and `r` (id 1, ordered reliable) | TURN: PeerJS public `turn:{eu-0,us-0}.turn.peerjs.com:3478` (`peerjs`/`peerjsp`), optional Cloudflare TURN via the Worker; last resort `RELAY` over our broker WS |
| ICE | STUN `stun:stun.l.google.com:19302`, `stun:stun.cloudflare.com:3478` | — |
| Model | **Host-authoritative 60 Hz.** The guest sends redundant inputs; the host sends a full snapshot every tick. The guest interpolates others (D = 2–8 ticks), predicts its controlled player (and the ball while dribbling), and reconciles | — |

**Room code:** 5 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`, displayed as `K7M-QX`. The host's broker id is
`sutd1-<CODE>-h`, a guest's is `sutd1-g-<rand10>`. The share link is `#join=CODE`. If the code's id is taken, regenerate
it. If the guest's OFFER comes back EXPIRE, show "Room not found".

**Broker messages** (JSON). Clients **never send LEAVE** and keep every frame under 16 KB.
- Server → client: `OPEN`, `ID-TAKEN`, `ERROR`, `EXPIRE`, `LEAVE`, and relayed `OFFER`/`ANSWER`/`CANDIDATE`
  (`src` is set by the server).
- Client → server: `{"type":"HEARTBEAT"}` every 5 s.
- OFFER:
  `{"type":"OFFER","dst":H,"payload":{"sdp":{"type":"offer","sdp":…},"type":"data","connectionId":cid,"label":cid,"reliable":false,"serialization":"raw","metadata":{"v":1,"name":…,"rejoin"?:token}}}`
- ANSWER: `{"type":"ANSWER","dst":G,"payload":{"sdp":{"type":"answer","sdp":…},"type":"data","connectionId":cid}}`
- CANDIDATE: `{"type":"CANDIDATE","dst":X,"payload":{"candidate":{candidate,sdpMid,sdpMLineIndex,usernameFragment},"type":"data","connectionId":cid}}`
- Queue remote candidates until `setRemoteDescription` resolves.

**Game packets** (binary, little-endian):
- **Quantization:** pos `u16 = round((v+32)·256)`, z `u16 = round(z·256)`, vel `i16 = round(v·64)`, angle `u8`.
- **SNAPSHOT 0x01** (host → guest on `u`, every tick, **215 B**):

  | Offset | Fields |
  |---|---|
  | 0 | `u8 type` |
  | 1 | `u32 tick` |
  | 5 | `u32 ackInput` |
  | 9 | `u16 echoMs` |
  | 11 | `u8 phase` |
  | 12 | `u16 clock(0.1 s)` |
  | 14 | `u8×2 score` |
  | 16 | `u8 ballOwner` |
  | 17 | `u8×2 ctrl` |
  | 19 | `u8 eventSeq` |
  | 20 | ball `3×u16 pos` |
  | 26 | ball `3×i16 vel` |
  | 32 | `i8 spin`, `i8 lift` |
  | 34 | `u8 ballFlags` |
  | 35 | 22 × [`u16 x`, `u16 y`, `u8 face`, `u8 anim(6 bit state + 2 bit variant)`, `u8 animPhase`, `u8 flags`] |
  | 211 | `2×i16` guest-controlled velocity |

- **INPUT 0x02** (guest → host on `u`, every tick, **25 B** = 9 + 2·8; corrected by R1/research-critic from 33 B): `u8 type`, `u32 newestTick`, `u16 sendMs`, `u8 ackSnap`,
  `u8 N=8`, then 8 × [`u8 ang`, `u8 (mag<<4)|buttons`]. Each packet repeats the last 8 ticks.
- **PING 0x03 / PONG 0x04** (4 Hz while idle): `f64 t0 [, f64 tRemote]`.
- **Reliable JSON on `r`:** `hello{proto,build,name,team}`, `setup{seed,teams,kits,duration,hostTick,sessionToken}`,
  `event{id,tick,kind,data}`, `stats{stamina[22]}` at 2 Hz, `full{snapshot,…}` (rejoin keyframe), `pause`, `emote`,
  `bye`, `lead+`.
- **Sync:**
  - The guest leads the host by `ceil((RTT/2 + 2J)/16.67) + 1` ticks, adjusted by running at 0.98–1.02× speed.
  - The host repeats the last input with button edges never invented; late presses apply on the next tick.
  - Reconcile errors: < 0.05 m ignore; 0.05–2 m correct with a 100 ms visual offset decay; > 2 m snap.
- **Bandwidth:** about 16.5 KB/s down and 5.1 KB/s up. Drop to 30 Hz snapshots if `bufferedAmount` > 16 KB or RTT
  > 150 ms.
- **Disconnects:**
  - Silence > 2 s → the host pauses.
  - ICE `failed`, or `disconnected` for > 5 s → the host calls `restartIce` over the broker (which stays connected).
  - A rejoin with the session token gets a `full` keyframe and a 3-2-1 countdown.
  - If the host leaves, the match ends (no host migration in v1).
- **Build order:** `codec` → `loopback` (fake network with latency, jitter and loss) → `sync` → `broker` → `rtc` →
  `room` UI → `server/broker.mjs` → `cf-worker`.

---

## 6. TOOLS TO BUILD

| # | Tool | Path | What it does / output | Used by |
|---|---|---|---|---|
| 6.1 | **Ref-scene fixture + compare scorer** | `data/refscene.json`, `tools/qa/refscene.mjs`, `tools/ref/score.py` | Fixture: camera, the 11 ref figures (team, kit ramps, pose clip + frame, yaw, ground position), ball, grass offset. It renders the ref frame. Playwright loads `index.html?scene=ref`, reads the low-res image (`renderer.readLowRes`) and saves a PNG. `score.py` reports: palette conformity (must be 100%), exact pixel match overall and **per region** (grass, lines, D arc, goal rows 218–255, each sprite bbox, shadow pixels), per-sprite silhouette IoU, shadow IoU, colour histogram L1. It also writes an x4 diff heatmap and side-by-side crops to `docs/tracking/rounds/<round>/refcompare/`. Includes a **per-sprite fitter** that grid-searches primitive radii and biases to maximise sprite match | style critic, character builder |
| 6.2 | Screenshot harness | `tools/qa/shot.mjs` | Deterministic capture: `?scene=&seed=&ticks=`, an input tape (JSON), N frames at given ticks, low-res and x3 PNGs. `--video` writes an mp4/gif via ffmpeg for motion review | all critics |
| 6.3 | Perf bench | `tools/qa/perf.mjs` | `?bench=1`: 60 s AI-vs-AI at a fixed seed. Records per-frame sim ms, render-prep ms, GPU ms per pass (timer query when present), draw calls, JS heap delta, long tasks, renderer string. Writes JSON with pass/fail against the §4.1 budgets and the previous run | perf critic |
| 6.4 | Unit tests | `tests/*.test.mjs` (`node --test`) | ball roll and flight tables ±5%, aftertouch bend, pass arrival ≈ 3 m/s, codec sizes and round-trip, dmath accuracy and bit-stability, golden `hashState` tape, rules (out/goal edge cases), kit clash over 552 fixtures | builders |
| 6.5 | **Video → pose → clip pipeline** | `tools/anim/` | `gen.mjs` (fal video job from a prompt and a locked design image) → `frames.sh` (ffmpeg 12 fps, crop) → `pose.mjs` (fal `dwpose`, `draw_mode: body-pose`, per frame) → `parse_pose.py` (colour-coded skeleton image → 18 COCO keypoints with L/R) → `lift.py` (2D → joint Euler angles, smoothing, contact detection) → `data/anim/<clip>.json`. Writes a contact sheet `assets/gen/anim/<clip>/sheet.png` | anim builder |
| 6.6 | Manual keypoint annotator | `tools/anim/annotate.html` | Fallback when DWPose fails: click 14 joints per frame over the video frames, with interpolation between keyed frames, exporting the same 2D JSON as `parse_pose.py` | anim builder |
| 6.7 | **Animation previewer** | `tools/anim/preview.html` | Uses the real engine renderer. Shows a clip on a character at x1/x4/x8, in 8 facings, with its shadow on grass, next to the source video frame and a stick-figure overlay. Has a timeline scrubber, joint sliders, IK toggles, kit/skin selector, mirror, and JSON export | anim builder, motion critic |
| 6.8 | Palette/kit tools | `tools/palette/kits.mjs`, `tools/palette/sheet.html` | Port of the teams generator (clash and GK search over all 552 fixtures, q12 snap, grass-readability check dE ≥ 0.10). Renders a kit swatch sheet of all 24 teams standing on grass | design critic |
| 6.9 | Net test rig | `tools/qa/net.mjs` | Loopback scenarios (0/80/150/250 ms, 0/5% loss): prediction error histograms, lost-press counter. Two Playwright pages + local broker, with real WebRTC on localhost: create → join → 60 s → kill → rejoin | net critic |
| 6.10 | Critic pack | `tools/qa/critic-pack.mjs` | One command that runs 6.1–6.3 (and 6.9 when net changed) and writes `docs/tracking/rounds/<round>/critic-pack.md` with embedded image paths and score deltas vs the previous round | orchestrator |

---

## 7. DESIGN-PHASE GENERATION PLAN (fal)

Budget: $30 total, of which about $0.02 is spent; plan for ≤ $14 with $16 held in reserve. Every run goes through
`tools/fal/fal.mjs` and lands in `assets/gen/<topic>/`. Approved images are copied to `ref/locked/` (orchestrator).
Endpoints and live prices checked this session:

| Endpoint | Price | Use |
|---|---|---|
| `fal-ai/nano-banana/edit` | $0.04/img | image edit with the ref as input |
| `fal-ai/flux-pro/kontext` | $0.04/img | image edit |
| `fal-ai/flux/schnell` | $0.003/MP | cheap exploration |
| `fal-ai/minimax/hailuo-02/standard/image-to-video` | ≈ $0.017/s at 512p, ≈ $0.10 per 6 s | default video |
| `fal-ai/kling-video/v2.1/standard/image-to-video` | $0.28 per 5 s | hard motions |
| `fal-ai/dwpose` | $0.0006/compute-s | pose |
| `fal-ai/birefnet/v2` | $0 | background removal |
| `fal-ai/sam-3/image` | $0.005 | segmentation |

### 7.1 Reference images (style is locked to `ref/soccer_ref.png`, always passed as the input image)

| ID | What | Purpose | Model | Est. |
|---|---|---|---|---|
| I1 | Same style and palette: a midfield view with the centre circle, halfway line and players of both teams | confirm centre-circle drawing and density; a second fixture for refcompare (style only) | nano-banana edit (ref input) ×3 | $0.12 |
| I2 | Same style: the top goal at the top of the screen, a keeper and an attack | how the top goal's net and shadow look when the net is drawn behind the line | nano-banana edit ×3 | $0.12 |
| I3 | Same style: corner area with flag and a corner kick, touchline throw-in | corner flag, corner arc, throw pose, surround grass | nano-banana edit ×2 | $0.08 |
| I4 | **Character design sheet (hi-res):** a chunky stylised footballer (head ≈ 38% of height, wide torso, short legs) in neutral plain kit, T-pose plus front, side and back, flat light, plain background | the locked design that video generation starts from; proportions for the rig (§4.6) | flux-pro/kontext from a schnell draft | $0.10 |
| I5 | Pixel turnaround at ref scale (8 facings × run, x8 upscale), drawn in the ref style | proportion and silhouette targets per facing for the fitter (6.1); a check of the 8-direction look | nano-banana edit (ref + I4) ×3 | $0.12 |
| I6 | Keeper design sheet (gloves, long sleeves) plus dive keyframe stills | keeper silhouette, glove pixel | kontext ×2 | $0.08 |
| I7 | Kit sheet: 8 kits on one pixel template on grass | readability and pattern rendering (stripes, checks, sash) | nano-banana edit ×2 | $0.08 |
| I8 | Original UI: title screen, team select, in-game HUD, "GOAL!" banner, pixel font sample (no existing-game marks) | HUD/menu design target (original) | nano-banana / kontext ×4 | $0.16 |
| I9 | Night match with 4 floodlights (optional) | v2 lighting target | nano-banana edit ×1 | $0.04 |

Subtotal ≈ $0.9. Fold one or two retries into the reserve.

### 7.2 Animation videos

All videos start from **I4** (locked design), using this framing in every prompt:
- locked camera, orthographic-like long lens, full body always in frame
- plain light-grey background, even lighting
- 5–6 s; "the camera tracks sideways at the same speed" for locomotion so the figure stays centred

Default model: Hailuo-02 512p (≈ $0.10). Kling only where Hailuo fails.

| ID | Clip | View | Notes / events to extract | Est. |
|---|---|---|---|---|
| V1 | idle / ready | front 3/4 | breathing, weight shift, keeper-style ready variant | $0.10 |
| V2 | jog → run cycle | side (sagittal) | 2+ clean cycles; footDownL/R | $0.10 |
| V3 | sprint | side | longer stride, more lean | $0.10 |
| V4 | shot / instep kick | side | windup, contact frame, follow-through | $0.10 (+ $0.28 Kling) |
| V5 | side-foot pass | side + front | contact frame | $0.10 |
| V6 | slide tackle | side | ground contact duration, get-up start | $0.10 (+ $0.28) |
| V7 | header (standing jump) | side | jump apex frame | $0.10 |
| V8 | keeper dive (to his left) | front | take-off, full stretch, landing; **R = mirror** | $0.10 (+ $0.28) |
| V9 | keeper catch + overarm throw | front 3/4 | catch frame, release frame | $0.10 |
| V10 | throw-in | side | ball behind head, release | $0.10 |
| V11 | celebration (run with arms up, knee slide) | front 3/4 | two variants | $0.20 |
| V12 | fall (tackled) + get up | side | fall time, ground time | $0.10 |
| V13 | keeper side-shuffle / set | front | lateral steps | $0.10 |

Subtotal ≈ $1.5–2.5 with Kling retries. The total design-phase spend, including about 40 DWPose frame jobs per clip
(about $0.01 each, so about $5 for everything), stays ≲ $9.

### 7.3 Frames → joint-angle keyframes (pipeline in 6.5)

1. **Extract.** `ffmpeg -vf fps=12` gives 60–72 frames. Remove the background (birefnet) if DWPose struggles. Trim to
   the action: a cycle is found by detecting the repeat of the ankle-x minima. Note that 12 fps equals the runtime
   `animFps`.
2. **Pose.** Run `fal-ai/dwpose` per frame (`body-pose`). The endpoint returns **only a rendered skeleton image** (no
   keypoint JSON), so `parse_pose.py` recovers keypoints from it:
   - Each OpenPose limb is drawn in a fixed colour (18-keypoint COCO body order). Segment by colour (tolerance ±12 per
     channel), fit a line to each limb's pixels, and take the endpoints.
   - Joints are clustered where limbs meet. L/R comes from the limb colour.
   - Validate bone-length consistency (±20% over the clip). Frames that fail go to the annotator (6.6).
3. **Clean.** Fix L/R swaps by temporal continuity (choose the labelling that minimises joint jumps; for locomotion,
   enforce leg alternation). Smooth with a centred window of 3, keeping contact frames.
4. **Lift to angles** (orthographic, single view):
   - **Sagittal clips** (side view): the plane angles are hip, knee and ankle flexion, shoulder flexion, elbow flexion,
     trunk pitch and head pitch.
   - **Frontal clips** (front view): hip and shoulder abduction, trunk roll, and the lateral dive's body roll.
   - **Out-of-plane components:** estimate from foreshortening `depth = ±sqrt(L² − l²)`, with L = the max observed
     length of that bone in the clip. The sign comes from the motion's rest assumption. Otherwise use defaults (arms
     abducted 10°, toes out 5°).
   - Angles are relative to the parent, so the real human proportions retarget onto our stylised rig unchanged.
5. **Root and contacts:** the pelvis trajectory becomes the root offset (vertical for jumps and dives; horizontal only
   for slide and dive). Contact frames come from the foot being lowest and stationary, giving `footDownL/R`. Clip
   events (`contact`, `release`, apex) are marked automatically and confirmed in the previewer.
6. **Key reduction:** cyclic clips are resampled to K keys over the phase (run 8, sprint 8, jog 8, idle 6). One-shots
   keep 12-fps frames, trimmed to match the tuning durations (e.g. slide 0.5 s + 0.45 s down).
7. **Review:** play in the previewer (6.7) at x1 on grass, next to the source frames. The motion critic checks that it
   reads at 13 px against the ref poses (front run stride and back run must match the ref sprites in refcompare).

---

## 8. WORK BREAKDOWN (build streams)

The dependency graph uses S0 as the root. Streams in the same row can run in parallel.

```
S0 contracts ──┬─> S1 GL core+pitch ──┬─> S2 characters ──> S4b anim runtime
               │                       ├─> S3 props/shadows/ball render
               ├─> S5 physics ─────────┴─> S6 gameplay/AI ──> S7 camera/HUD/menus/audio/replay
               ├─> S8a net codec/loopback/sync ───────────────> S8b broker/rtc/room/server
               ├─> S9 QA tools (refscene, shot, perf, tests)  (starts with S1)
               └─> S10 design assets (fal) ──> S4a anim pipeline+previewer ──> data/anim clips
```

| Stream | Scope (files) | Depends | Acceptance criteria |
|---|---|---|---|
| **S0 Contracts** | `data/tuning/*.json` skeletons, `src/game/state.js` (shapes and stubs), `src/engine/math/*` (dmath, prng, hash), `pitch.js` constants, `index.html` + `main.js` boot, `tests/` scaffold | — | `node --test` passes on dmath accuracy (sin/cos error < 1e-6) and bit-identical results in Node and Chromium; the state shapes in §4.3 are exported; the page boots to a blank 320×256 present |
| **S1 GL core + pitch** | `engine/gl/*`, `render/projection.js`, `palette.js`, `renderer.js`, passes pitch / resolve / present, `core/loop.js` | S0 | ref-scene with pitch only: grass **100%** exact, line pixels **100%** (incl. D arc runs and spot), palette 100%; crisp integer scaling 1×–6×; context-loss restore works; 60 fps |
| **S2 Characters** | `render/passes/characters.js`, `anim/skeleton.js`, the static rig and test poses, `game/view/characters.js` kit ramps | S1 | the 11 ref figures from the fixture: per-sprite silhouette IoU ≥ 0.80 and exact pixels ≥ 70% (round 1), ≥ 0.90 / ≥ 85% (final); heights 12–13 px; no flicker across 8 facings when rotating slowly (≤ 1 px change per yaw step except at step boundaries) |
| **S3 Props, light, shadows, ball** | `render/passes/shadow.js`, `props.js`, `light/sun.js`, ball impostor | S1 (S2 for character shadows) | goal rows 218–255 exact ≥ 90% (final ≥ 95%); player shadow IoU ≥ 0.75; the ball 4×4 pattern exact at rest; net shadow carries the 2×2 pattern; airborne ball shadow separates by `0.55·z·SX` px |
| **S4a Anim pipeline + previewer** | `tools/anim/*` | S10 (I4 + videos), S2 (preview) | ≥ 10 of 13 clips produced with automatic pose extraction (the rest via the annotator); every clip passes schema validation and bone-length checks; the previewer exports a clip that round-trips |
| **S4b Anim runtime** | `anim/clip.js`, `animator.js`, `ik.js` | S2 | foot slide ≤ 0.5 px per stance at a jog; kick contact lands within 1 px of the ball at the kick tick; crossfades have no pops (joint delta ≤ 30° per frame); front/back run poses match the ref sprites per S2 thresholds |
| **S5 Physics** | `engine/physics/*`, `tests/physics.test.mjs` | S0 | roll and flight tables within ±5%; aftertouch bend 5 ± 1 m; posts and net behave (no tunnelling at 32 m/s with 120 Hz substeps); sim step ≤ 0.3 ms for the ball and 22 movers |
| **S6 Gameplay + AI** | `game/sim.js`, `control.js`, `actions.js`, `rules.js`, `ai/*`, `teams.js` | S5, S0 | §3.6 fun acceptance; every set piece resolves; the golden hash is stable; a human-vs-CPU smoke test (scripted bot input tape) scores and concedes |
| **S7 Camera, HUD, menus, audio, replay** | `game/camera.js`, `hud.js`, `menus.js`, `replay.js`, `director.js`, `engine/audio/*`, `render/font.js`, `passes/hud.js` | S1, S6 | the camera never shows beyond the clamp; no 1-px ping-pong jitter in 60 s of play (frame-diff test); the menu flow works by keyboard and pad; the goal replay plays from the ring buffer; audio starts after a user gesture |
| **S8a Net core** | `net/codec.js`, `loopback.js`, `sync.js` | S0, S6 (step API) | codec sizes 215/25 B and round-trip exact; with loopback at 150 ms ±15, 5% loss: p95 prediction error < 0.3 m, 0 lost kick presses, no dribble rubber-band (ball–foot offset stays within 1.5 m) |
| **S8b Net transport + rooms** | `net/broker.js`, `rtc.js`, `room.js`, room UI, `server/broker.mjs`, `server/cf-worker/` | S8a, S7 menus | two Playwright pages + local broker: create → join → 60 s → kill tab → rejoin passes; a live handshake against `0.peerjs.com` (OPEN, OFFER→EXPIRE for a missing room); the server has no npm deps |
| **S9 QA tools** | `tools/qa/*`, `tools/ref/score.py`, `data/refscene.json` | S1 (render hook) | scorer outputs are stable (same input, same score); critic-pack generates in < 2 min |
| **S10 Design assets** | `assets/gen/*`, `ref/locked/*` (orchestrator) | — | I1–I8 and V1–V13 generated; lock list approved by the design critic; ledger total < $14 |

**Critic roster each round:**
- **style** (refcompare numbers + visual)
- **design** (kits, readability, HUD originality)
- **motion** (shot/video review, foot slide, readability of actions at 1×)
- **performance** (perf bench)
- **gameplay/fun** (§3.6 metrics + scripted play)
- **net** (6.9)

A change that lowers any locked metric is reverted unless the orchestrator accepts the trade-off in DECISIONS.

---

## 9. RISKS (ranked) and mitigations

| # | Risk | Impact | Mitigation |
|---|---|---|---|
| 1 | SDF characters can't reproduce the hand-pixelled 13-px sprites closely enough | style fails | the per-sprite fitter (6.1) tunes radii and biases; per-primitive priority and point features; allow per-yaw-step bias tables (data, not sprites). Escalation: research "rule-based pixel cleanup" passes (orphan-pixel removal, 1-px limb continuity) in resolve |
| 2 | Generated videos have bad anatomy (limb swaps, morphing) or DWPose fails on stylised bodies | motion quality, cost | realistic-proportion prompts for video (the stylisation happens in our rig, not the video); background removal; the annotator fallback; only 12 fps × ≤ 6 s per clip to annotate |
| 3 | DWPose returns only an image | pipeline breaks | the colour-parsing parser plus annotator fallback. [?] Check the exact OpenPose colour table on the first frame before batch runs |
| 4 | The PeerJS cloud broker changes its validation or goes down | online play breaks | the broker URL list with our own broker; ids namespaced `sutd1-`; clear error UI |
| 5 | WebRTC/TURN can't be tested from the sandbox (no UDP) | late surprises | localhost two-page tests; a manual cross-network test listed for the user; TURN optional |
| 6 | Gameplay is not fun (too easy or hard to score, AI stuck) | core value | §3.6 automated metrics each round; every constant in tuning JSON with live sliders; difficulty knobs |
| 7 | Goal shadow and net geometry don't match the ref with a single sun | style detail | `goalShadowScale` knob; a refcompare region score that isolates goal rows; geometry [?] values tuned by the fitter |
| 8 | Green kits (MEX, CMR, NGA, IRL) unreadable on the grass | readability | dE ≥ 0.10 guard with a q12 step shift; the design critic checks the kit sheet |
| 9 | Determinism breaks (`Math.*` used by accident, iteration order) | replays, future rollback, tests | a lint test greps `src/game` and `src/engine/physics` for banned calls; the golden hash test in CI (`node --test`) |
| 10 | Performance on low-end/mobile (present pass at 4K, JS GC) | fps | low-res everything; preallocated arrays; perf bench budgets; low mode (animFps 10, no particles) |
| 11 | Scope creep (11v11 AI, cup, replays, net) | schedule | streams ordered so a playable local match exists after S1–S3, S5–S6 and S7; net and polish come after |
| 12 | Originality/IP | legal | own names (checked), own font, UI and audio synthesis; no game names or logos in data or UI; kit colours only, no crests |
| 13 | The fal budget cap of $30 | blocked design | plan ≲ $9; cheap models first; never resubmit ambiguous jobs |

---

## Sources

- Project research docs (all R1, 2026-12-06):
  - `docs/research/games-look.md`
  - `docs/research/mechanics.md`
  - `docs/research/ref-analysis.md`, with `docs/research/ref-crops/analysis.json` and `sprites.txt`
  - `docs/research/webgl.md`
  - `docs/research/netcode.md`
  - `docs/research/teams.md`
  - `data/teams.json`
- Re-measured in this session: the 16×64 grass tile matches 100% of `ref/soccer_ref.png` grass pixels at phase (0,0);
  line rows and columns 239, 152, 25 and 310 confirmed.
- Pitch dimensions: IFAB Law 1 via https://en.wikipedia.org/wiki/Football_pitch
- Fixed timestep: https://gafferongames.com/post/fix_your_timestep/ ; WebGL2 support: https://web3dsurvey.com/webgl2
- PeerJS protocol: https://registry.npmjs.org/peerjs/-/peerjs-1.5.5.tgz , https://peerjs.com/peerserver.html
- fal model pages: https://fal.ai/models/fal-ai/dwpose , https://fal.ai/models/fal-ai/minimax/hailuo-02/standard/image-to-video ,
  https://fal.ai/models/fal-ai/kling-video/v2.1/standard/image-to-video , https://fal.ai/models/fal-ai/nano-banana/edit
  (prices read live with `tools/fal/fal.mjs info`, 2026-12-06)
- Genre sources (aftertouch, controls, match length, scanner): see the source lists of `mechanics.md` and `games-look.md`
  (e.g. https://en.wikipedia.org/wiki/Sensible_World_of_Soccer , https://en.wikipedia.org/wiki/Kick_Off_(series)).
