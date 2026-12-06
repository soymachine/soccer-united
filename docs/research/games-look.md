# R1 research — Visual style & camera of 90s overhead soccer games

Label: `R1/games-look` · 2026-12-06 · Scope: look, camera, HUD, sprites. Gameplay
mechanics are covered by other R1 docs.

Confidence tags: **[src]** = stated by a cited source · **[ref]** = measured by
me from `ref/soccer_ref.png` (pixel-exact) · **[mem]** = from general knowledge
of the games, not verified against a source in this session; treat it as a
starting value to check against footage. **[?]** = uncertain or contested.

Network note: Wikipedia was reachable only via `curl ...action=raw` (WebFetch
failed DNS). The SWOS/Kick Off fan sites, MAME source and codetapper sprite rips
are on hosts this session can't reach, so exact sprite-sheet frame counts are
**[mem]**.

---

## 0. TL;DR: what to build (implementation targets)

| Item | Target value | Basis |
|---|---|---|
| Internal framebuffer | **320×256** (the size of the reference). Scale up to the canvas with integer nearest-neighbour; letterbox the rest | [ref] Amiga PAL lowres |
| Pitch orientation | **Vertical** (goals at top and bottom of the screen), as in Sensi/KO2/MicroProse | [src][ref] |
| Projection | Orthographic, **oblique "cheated 3/4"**: ground x = **≈7.0 px/m**, ground y = **≈5.4 px/m** (y foreshortened ×0.78), height z drawn straight up at **≈7 px/m** | [ref] measured, see §2 |
| Goal mouth | Draw it **~1.4× wider** than real scale (72 px rather than 51 px) | [ref] |
| Player figure | **≈11–12 px tall, 9–11 px wide** (with arms), plus a shadow that reaches ~7 px further | [ref] |
| Ball | 3×3 px (white, with grey AA corners) on the ground; 4×4 when high in the air; separate 1–2 px dark shadow on the ground | [ref]/[mem] |
| Shadows | A single flat colour **(0,48,0)** that *replaces* the grass colour (no alpha). Cast **down-right**, length ≈0.6–0.8 × object height | [ref] |
| Lines | 1 px white (240,240,240), no anti-aliasing | [ref] |
| Grass | 3 greens; horizontal mow bands **32 px tall**; a 16-px-period dither texture within each band | [ref] |
| Net | 1 px lattice, **2-px checker** in white/grey; the back of the net is drawn *below* the goal line for the bottom goal, with a stepped dark shadow to its right | [ref] |
| Camera | Ball-centred, with a velocity lead (~0.3 s) and an exponential follow (k≈6–8 /s). Clamp it to the pitch plus a 16–24 px surround. Snap to integer framebuffer pixels | [mem] + design |
| HUD | Minimal during play: a clock and the ball holder's number/name in the corners. Score appears on goals and stoppages. Optional toggleable radar | [mem] |

---

## 1. Per-game survey

### 1.1 Sensible Soccer (1992) / Sensible World of Soccer (1994), Sensible Software
- **Platform/res:** Amiga/ST first, also PC. Amiga PAL lowres is **320×256**, and the reference image is that size. PC VGA is 320×200. [src][ref]
- **View:** a "**zoomed-out bird's-eye view**". Earlier games (Kick Off, Match Day) used "a closer top-down or side view". This zoomed-out view is the series' visual signature. [src: WP Sensible Soccer]
- **Orientation:** the pitch is vertical and scrolls in all directions. [ref][mem]
- **Angle:** the ground is drawn almost top-down but slightly foreshortened in y (≈0.78, see §2). Figures and goals are drawn as seen from the front and above (head on top of body). This is an oblique "cabinet-like" projection, not a true camera. [ref]
- **Camera:** follows the ball smoothly in both axes, with no zoom. Roughly 2/3 of the pitch width and ~45% of its length fit on screen (§2). [ref-derived][mem]
- **Sprites:** tiny figures (~12 px). The game began when the developers took the *Mega-Lo-Mania* sprites and put them in a football game, and the same style carried into *Cannon Fodder*. [src: WP]
  - From the reference [ref]: 3×4 head (hair colour over skin), 9–11 px shirt row including 1-px arms with a skin-coloured hand pixel, 2-row shorts, 1-px legs/socks, 1-px boots. Total height ≈11 px from hair to boots.
- **Animation [mem][?]:** 8 facing directions, with a run cycle of about 3–4 frames per direction (two strides plus a passing pose), played at about 8–10 fps of animation while the game runs at 50 Hz. Separate poses exist for slide tackle (one long low frame, see the reference blob at (140,90): body 12×9 px, 13×11 px including its shadow, horizontal), header/jump, throw-in, keeper dive (2–3 frames), fallen/injured, and celebrations (arms up, shirt over head, knee slide).
- **Kits [mem]:** palette swap on fixed sprite masks. SWOS kits have a shirt type (plain / contrasting sleeves / vertical stripes / horizontal hoops) plus colours for shirt, stripes, shorts and socks. Players have individual skin and hair tones. Jon Hare: "it's not about … authentic trim on the team strips". [src: Hexus interview]
- **Graphics format:** compressed IFF ILBM, and kit colours come from palette changes. [src: codetapper (via search summary)]
- **Pitch [ref][mem]:** mown horizontal bands plus a fine 3-colour dither. SWOS has pitch types (normal, muddy, wet, soft, hard, dry, frozen) that change both the palette tint and the ball physics.
- **Signature feel:** *aftertouch*, i.e. bending the ball after the kick with the joystick ("effective but unrealistic swerves"). The controls are simple (one fire button), and CGW (1994) called the game "fast and responsive". [src]
- **Replay [mem]:** an automatic goal replay at normal speed with a "REPLAY" overlay. Highlights can be saved.
- **Radar [mem][?]:** not used. The zoomed-out view makes one unnecessary.
- **Crowd/stands [mem]:** no stands visible in play, only the pitch surround (plain grass) and the touchline. The crowd exists only as audio (chants, roars).

### 1.2 Kick Off (1989) / Kick Off 2 (1990), Dino Dini / Anco
- **Platform/res:** Amiga/ST, 320×256 PAL area. [mem]
- **View:** a *closer* top-down view than Sensi [src: WP Sensi]. KO2 is "a full size multi directional scrolling pitch and the players, markings, goals etc., in correct proportions" [src: WP Kick Off series]. Because the view is closer, the camera shows less of the pitch, so a **scanner (radar)** is needed.
- **Scanner:** shows the positions of off-screen players [src: search summary of everygamegoing / Amiga Power]. Amiga Power said you "very rarely (if ever) have time to look at the scanner" [src]. **Lesson: a radar is optional, and a wide view beats it.**
- **Ball:** not stuck to the feet. The ball is "kicked ahead" and dribbling is a series of pushes [src]. Visually this means the ball leads the runner by roughly 4–12 px.
- **Camera [mem]:** tightly centred on the ball, so fast long balls whip the view across the pitch. This is part of KO's "frantic" feel and also a common complaint. The C64 port's scroll "sometimes fails to keep up with the ball" [src: Zzap!64 via search].
- **Sprites [mem][?]:** somewhat larger than Sensi (~16–20 px tall), with 8 directions and a 3–4 frame run.
- **Replay:** "Action Replay" at normal speed or slow motion, and it can be saved to disk [src]. KO2 also has changeable strip colours [src].
- **Extras:** 24 referees with different temperaments, plus fouls, cards and injury time [src].

### 1.3 Goal! (1993) / Dino Dini's Soccer (MD), Dino Dini / Virgin
- Spiritual successor to KO2. "Improved dynamics and A.I. … innovative features, such as **multiple camera views**" [src: WP Dino Dini's Goal].
- The pitch can be played **up–down or left–right**: the SNES port was "played up and down the pitch, without the left-to-right option of *Goal*" [src]. **Lesson: support both orientations as a camera/projection setting**, with vertical as the default to match the reference.
- More user-friendly controls than KO2 [src: WP Dino Dini]. The MD version had 4-player support [src].
- Scanner present, closer view similar to KO2 [mem][?].

### 1.4 MicroProse Soccer (1988), Sensible Software (C64; Amiga/ST port)
- Sensi's direct ancestor. An "arcade conversion" of Tehkan World Cup [src].
- **Vertically scrolling** (it is in WP's "Vertically scrolling video games" category) [src].
- Controls: tap fire to pass, hold to chip, back+fire for an overhead kick, forward+fire to shoot. The "**banana kick**" swerve had 3 strength settings [src].
- **Replay:** "action replay" after goals. The C64 version **imitated a rewinding VHS tape with black & white stripes** [src]. Cheap, charming effect to copy (scanline noise bars during rewind).
- 11-a-side or 6-a-side indoor [src]. Weather (rain) [mem].
- C64 hardware sprites are 24×21 (12×21 in multicolour, double-wide pixels) [mem].

### 1.5 Tehkan World Cup (arcade, 1985), Tehkan/Tecmo
- **Bird's-eye view** that was "unique for its time". Multi-directional scrolling with only part of the field visible [src: WP].
- **Mini-map/radar** showing every player's position [src], overlaid on one side of the screen [src: search summary].
- Display: horizontal monitor. Sibling hardware (*Gridiron Fight*) is 256×224 at 60 Hz, so this game likely is too [src-inferred][?].
- **Feel:** trackball control. Fluid and "akin to ice hockey". You can score **within ~3 s of kick-off** [src: KLOV via WP]. The trackball sets shot direction *and* speed. **Lesson: player and ball velocity carry momentum, and speed is shown by how fast things move rather than by animation detail.**

### 1.6 Nintendo World Cup (NES, 1990), Technōs
- NES 256×240 (≈256×224 visible on NTSC) [mem].
- **Not top-down.** It is a horizontally scrolling side-on/3/4 view in the *Kunio-kun* style, with "short-legged, big-headed characters having varied faces" [src].
- **6 players per side**, no offside, no fouls. Tackled players can be knocked out. Up to five "super shots" per half [src]. Pitches can be grass, sand, ice or dirt [src]. 4 players via Four Score [src].
- Super-deformed sprites (~16×24, about 2 heads tall), with sprite flicker on NES [mem].
- **Lesson (contrast):** exaggeration such as super shots, KO'd players and surface types makes the game fun. We can borrow the *juice* (special-shot trails, ball sparks) without its camera.

### 1.7 Super Sidekicks series (Neo Geo, 1992–96), SNK (contrast reference)
- Neo Geo 320×224 [mem].
- **3/4 perspective side view** with the pitch horizontal and the stands/crowd visible at the top edge. **Large, detailed sprites** of roughly 48–64 px [mem][?].
- Cinematic **close-up cut-ins** on scoring chances and goals, plus full-screen celebration animations [mem]. "Praise was directed towards the graphic presentation and fast gameplay" [src].
- SS2 made the goal *smaller* and allowed switching player control [src]. This hints that the first game's oversized goal made scoring too easy, so **goal size is a tuning knob**.
- **Lesson:** keep our in-play view Sensi-small, but cut-ins and celebration overlays are a good "arcade" layer for goals.

### 1.8 Empire Soccer 94 (Amiga/PC, 1994), Empire Interactive
- Top-down, but with a **small, square-ish pitch so players look very large**. Bird's-eye view with "drawn silhouettes of the players and a good animation" [src: MobyGames/GamePressure summaries].
- Deliberately "comical and unrealistic touches" rather than a Sensi/KO clone [src: LaunchBox]. Special/power shots [mem].
- **Lesson:** a big-sprite top-down view loses the overview. Stay at Sensi scale.

---

## 2. Measured from the reference (`ref/soccer_ref.png`, 320×256)

All measurements are [ref], made with a PIL script in the scratchpad (not committed).

**Palette (11 colours, pixel counts):** grass A (112,144,0) 29373; grass B (144,144,0) 29278; grass C (96,144,0) 19738; white 1508; shadow (0,48,0) 731; grey (144,144,144) 727; black 285; red 89; orange/skin (240,112,16) 85; brown (160,64,0) 84; dark brown (112,32,16) 22.

**Grass**
- Horizontal mow bands, each **32 rows** tall, alternating between "A-dominant" (rows 0–29, 62–93, 126–157, 190–221) and "B-dominant" (30–61, 94–125, 158–189, 222–253). The phase is offset so a band boundary falls at y≡30 (mod 32) in this frame. The bands are fixed in **world space** and scroll with the camera.
- Inside each band, a 3-colour dither texture repeats every **16 px horizontally**. It is *not* 8/16/32-periodic vertically in a simple way (probably a 16×16 tile with a band-dependent palette remap, or a larger tile) [?]. SWOS pitch editing uses **16×16 patterns** [src: sensiblesoccer.de forum], so treat the grass as 16×16 tiles whose palette mapping depends on the band.
- Implementation: in the shader, pick the band from `floor(worldY_px/32)`, then sample a 16×16 index texture of {A,B,C}, then remap through a band palette.

**Pitch scale (from markings, bottom goal)**
- Goal line y=239. Penalty-box line y=152 (87 px = 16.5 m → **5.27 px/m in y**). Box sides x=25..310 (285 px = 40.3 m → **7.07 px/m in x**).
- Six-yard box: y 210..239 (29 px / 5.5 m = 5.3 px/m), x 105..230 (125 px / 18.3 m = 6.8 px/m).
- Penalty spot at (168,181), 58 px above the goal line = 11 m × 5.27 ✔. Drawn as a 3×3 "plus" with grey corners.
- Penalty arc: top at y=131 (ry = 50 px), half-width 49 px at dy=30 → rx ≈ 61 px. That gives 9.15 m → 6.7 px/m in x and 5.5 px/m in y ✔. **The y:x ratio is ≈ 0.78** throughout.
- Goal: posts x=132 and x=203 (**72 px** wide = 7.32 m → 9.8 px/m). The goal is drawn ~1.4× wider than the markings scale.
- Crossbar at y=221, **18 px** above the goal line. With z for 2.44 m, that gives ≈7.4 px/m in z, so **height is drawn at about the x scale and is not foreshortened.**
- Lines are 1 px wide, pure white, and there is no anti-aliasing even on the arc.
- Implied full pitch (68×105 m) ≈ **480 × 567 px**, or about 1.5 screens wide by 2.2 screens tall. The screen shows ≈45 m × 47 m of ground.

**Projection to implement:** `sx = x*7.0`, `sy = y*5.4 - z*7.0`, where x and y are metres on the ground and z is metres of height. Values are integer-snapped in framebuffer space. Goals use their own exaggerated width.

**Players**
- Bounding blob including shadow: ~12×14 px. Figure ≈ **11 px tall** (rows 4→14 for the white player at x≈173), so z-scale ≈ 6 px/m for a 1.8 m player, matching the ~7 px/m above.
- Example (white team), top to bottom: hair 3 px then 5 px wide (black) · shirt 7→9→9 px with 1-px arms · hands (skin/brown) · black shorts 5 px wide ×2 rows · skin knees (orange+brown) · white socks · black boots touching the shadow.
- Red team: red shirt and socks, with white or black shorts.
- Goalkeeper (bottom, at y≈195): brown/orange (hair/skin-heavy) top and black shorts, with the shadow drawn *over* the grass at its feet.
- **2-tone shading on skin:** orange (240,112,16) for lit areas and brown (160,64,0) for the shaded right side; dark brown (112,32,16) is used sparingly. This fits a light coming from the **upper-left**.

**Shadows**
- Flat (0,48,0), with no gradient and no alpha. They are cast **toward the lower-right**. For a standing player, the shadow runs from the feet ~7 px right and 2–3 px down as a 3-row wedge (widths 2,7,4).
- Goal shadow: an offset copy of the net/frame drawn to the right and below, keeping the **checker pattern** where net holes let light through. Light therefore comes from the upper-left at a low-ish angle. The shadow length is roughly 0.6–0.8 × object height in pixels.
- Implementation hint: render a stencil/shadow mask by projecting each voxel/primitive with offset `(+0.6h, +0.25h)` px on the ground plane, then any grass pixel covered becomes (0,48,0). Transparent net cells produce holes in the shadow.

**Goal and net (bottom goal)**
- Front frame: crossbar row y=221 (white), then a black row 222 (the inside-of-net shadow line), with 1-px white posts plus a 1-px black inner edge.
- Net face y=223..235: alternating rows, with a white dot every 2 px on even rows (offset by 1 on alternate rows). This is a 2-px diamond lattice.
- Net roof/back y=236..248: in grey (144), drawn *below* the goal line as if seen from above-behind. A grey/shadow checker overlaps where the net shadow falls.
- Shadow block extends right and down to x≈320 and y≈254, with stepped edges.
- The top goal should be the mirror: the net drawn *above* the goal line (back of the net visible), with the crossbar still offset *upward* by z.

**Ball** — The 4×4 object at (164,188) (white/black patterned, with a grey corner) is probably the ball, slightly raised [?]. The 3×3 at (167,180) is the penalty spot.

---

## 3. Camera: behaviour across games + recommended algorithm

Observed patterns [mem unless noted]:
- **Sensi/SWOS:** ball-centred with smooth catch-up. The view leads a fast ball a little and never zooms. Kick-offs are framed on the centre circle. For goal kicks and corners, the camera snaps or pans to the restart spot during the stoppage.
- **Kick Off 2:** tight on the ball and fast. Long balls make the view race; the scanner exists because of the close view [src].
- **Tehkan WC:** scrolls with the ball, plus a radar overlay [src].
- **Super Sidekicks:** horizontal follow plus scripted close-up cut-ins [mem].

**Recommended (design proposal, tune in playtests):**
```
lead      = clampLen(ball.vel_px * 0.30 s, 48 px)            // look ahead
bias      = attackDir(controlledTeam) * 12 px (y only)       // see more of where you attack
target    = ball.screenPos(z ignored, ground point) + lead + bias
deadzone  = 12×10 px box around current centre: if target inside → no move on that axis
cam      += (target - cam) * (1 - exp(-k*dt)),  k = 7 /s (normal), 3 /s (cut-scene pans), 12 /s (after goal-kick long ball)
maxSpeed  = 900 px/s (prevents jarring jumps after teleports)
clamp cam so view stays within pitch rect expanded by 20 px (touchline, goal net + shadow visible)
render   : camInt = round(cam); grass/lines rendered in world space so stripes scroll 1:1
```
- Ignore ball height z for camera tracking (use the ground point / shadow). Otherwise lobs make the view bob.
- For shots on goal, increase the lead toward the goal (k up to 10) so the net is on screen before the ball arrives.
- Stoppages (goal kick, corner, throw-in, kick-off) pan to a scripted framing over ~0.6–0.8 s with ease-in-out.
- Goal celebration: hold on the scorer, then do the replay.
- Use integer camera pixels only. Sub-pixel scroll of a 320×256 buffer causes shimmer on 1-px lines. If smoothness suffers, allow sub-pixel offset only in the final upscale pass (scroll the upscaled image by fractional *output* pixels). Recommended: an option with integer snapping as the default.

---

## 4. HUD, radar, replay, presentation

- **During play (Sensi-like) [mem]:** keep the playfield almost uncluttered. Show the ball holder's shirt number and name in a top corner, and the match clock (game minutes, e.g. `37'`) in the other. Score is shown only briefly after goals, at half-time, and when paused. Use a bitmap pixel font about 5×7 or 8×8 with a 1-px black drop shadow.
- **Radar (optional, off by default):** a corner box of about 40×52 px (pitch aspect 68:105 at ~0.5 px/m), drawn with 1-px dots in team colours, a white dot for the ball, and an outline for the view rectangle. KO2 and Tehkan used one; Sensi's wider view made it less needed. Reviewers said KO's scanner was rarely useful [src].
- **Replay:** keep a ring buffer of the last ~8–10 s of state (positions, anims, ball xyz) at 50 Hz, or snapshots at 25 Hz with interpolation. Play the goal replay automatically at 1× with an optional 0.5× slow-mo (as in KO2 [src]), and blink a "REPLAY" label. Optional transition: MicroProse-style rewind with black/white noise bars [src].
- **Goal moments (arcade layer, Super Sidekicks influence):** big pixel "GOAL!" text, net ripple, crowd roar, and a scorer name banner.
- **Crowd/stands:** in Sensi-style top-down there are no visible stands. Outside the touchline, draw ~16–24 px of surround grass (a darker or unstriped green), optional advertising boards (1 row of coloured blocks, invented brands only), and dugout benches at halfway. Crowd is audio only.

---

## 5. Kits / team colour approach
- Render each player from a **procedural body plus indexed material slots**: hair, skin-light, skin-shade, shirt, shirt-alt (sleeves/stripes/hoops), shorts, socks, boots. Map each slot through a per-team palette (as SWOS did with palette swaps [src]).
- Shirt patterns: plain / contrasting sleeves / vertical stripes (1-px alternate columns at this size) / hoops (alternate rows).
- Both kits plus a GK kit per team. Clash rule: if the home and away shirts are too close (ΔE < ~25, or the same palette index), use the away kit.
- At 11 px tall the shirt is ~9×3 px, so **shirt colour and shorts colour are the only readable identity cues**. Pick strongly contrasting team pairs.

---

## 6. What makes these games feel "fast and fun" (checklist for design)
1. **A wide view** (Sensi) means you see team-mates and can play long passes instantly, with no reliance on a radar.
2. **Tiny, readable figures:** high contrast between shirt and grass, plus a black outline-like hair/boots pixel. Readability comes before detail.
3. **Ball physics as the star:** aftertouch/banana swerve (MicroProse, Sensi), a ball that runs ahead of the dribbler (KO), and trackball-like momentum (Tehkan). Goals can come within ~3 s of kick-off [src].
4. **One-button controls:** tap, hold, and direction plus fire [src].
5. **Snappy camera:** fast but smoothed, leading the ball.
6. **Exaggeration:** an oversized goal (~1.4× in the reference), lob heights drawn tall, and bouncy ball shadows that show height.
7. **Short matches:** real-time 3–10 minutes. Replays and celebrations give a breather.
8. **Juice:** replays, net ripple, crowd roar, slide tackles that send players sprawling, and pitch types/weather (SWOS, NWC).

---

## 7. Open questions / to verify with footage (next research loop)
- Exact Sensi/SWOS frames per action and the animation fps [mem].
- SWOS in-play HUD layout (which corner holds the name and which the clock) [mem].
- Tehkan World Cup pitch direction inside its horizontal monitor [?].
- Whether the reference's 4×4 object at (164,188) is the ball in the air.

---

## Sources
- Wikipedia (fetched via `action=raw`):
  https://en.wikipedia.org/wiki/Sensible_Soccer ·
  https://en.wikipedia.org/wiki/Sensible_World_of_Soccer ·
  https://en.wikipedia.org/wiki/Kick_Off_(series) ·
  https://en.wikipedia.org/wiki/Dino_Dini%27s_Goal ·
  https://en.wikipedia.org/wiki/Dino_Dini ·
  https://en.wikipedia.org/wiki/MicroProse_Soccer ·
  https://en.wikipedia.org/wiki/Tehkan_World_Cup ·
  https://en.wikipedia.org/wiki/Nintendo_World_Cup ·
  https://en.wikipedia.org/wiki/Super_Sidekicks
- Search-result summaries (hosts not fetchable here):
  https://www.everygamegoing.com/larticle/kick-off-vs-gary-linekers-hot-shot-000/45333 (Amiga Power on the KO scanner) ·
  https://www.everygamegoing.com/larticle/Kick-Off-2-000/29620 ·
  https://www.mobygames.com/game/empire-soccer-94 ·
  https://www.gamepressure.com/games/empire-soccer/z11493 ·
  https://gamesdb.launchbox-app.com/games/details/90058-empire-soccer-94 ·
  https://codetapper.com/amiga/rips/sensible-soccer ·
  https://www.sensiblesoccer.de/forum/pc/24981-editing-pitches-information (16×16 pitch patterns) ·
  https://sensiblesoccer.de/forum/swos-related/27189-swos-field-size ·
  https://hexus.net/gaming/features/industry/4529-sensible-soccer-jon-hare-interview/?page=2 ·
  https://www.arcade-museum.com/Videogame/tehkan-world-cup ·
  https://www.pixelatedarcade.com/video_resolutions/arcade-256-x-224-60-000000-hz
- Primary: `ref/soccer_ref.png` pixel measurements (§2).
