# HUD, menus and touch controls: ORIGINAL spec (D/scene-refs, 2026-12-06)

Status: design spec for S7 (HUD/menus) and the input stream. It fills the critic gaps (controlled-player marker,
P1/P2, touch layout). It is not copied from any game: the layouts, font, markers and logo treatment were designed
here. The I8 AI images (`docs/design/references.md`) were used for hierarchy only. A pixel mock built in code over
the ref is at `docs/design/hud_mock.png`, rebuilt by `python3 docs/design/gen/hud_mock.py` (`--check` compares) (×3: `hud_mock_x3.png`; also in `ref/locked/`). The font is
`docs/design/font5x7.txt`, with a preview in `font5x7_preview_x5.png`.

## 0. Conventions

- All coordinates are in the **320×256 low-res frame**: (0,0) is top-left and ranges are inclusive. The HUD is drawn
  into the low-res frame after resolve (pass order D22: resolve → HUD → present), so it is pixel-exact and scales
  with the frame.
- **Colours** are palette indices from SYNTHESIS §2.1: 3 black, 4 white, 7 shadow/dark green, 8 grey, 9 red. The HUD
  adds **two UI slots**, which count toward the ≤32 per-match budget and are on the 12-bit grid:
  - `U1 = #F0E040` (P1 yellow)
  - `U2 = #40C0F0` (P2 cyan)

  No other UI colours. **Dim** is a palette remap, not alpha: for every entry, each channel becomes
  `floor(c/2/16)*16`. It is used behind menus.
- **Text** uses the 5×7 font. Advance is 6 px and line pitch 9 px. Ink is index 4 unless stated. Every glyph gets a
  1-px **black (3) drop shadow at (+1,+1)**, drawn as a full shadow pass before the ink pass (so shadows never cover
  ink). Text is uppercase only.
  - **Big text** is the same glyphs scaled ×k with nearest-neighbour. Then a 1-px outline is added around the scaled
    ink (index 9), and a black shadow at (+k/2, +k/2) rounded down, minimum 1.
  - Text width: `w(s, k) = (6·len − 1)·k`. Centred text uses `x = 160 − floor(w/2)`.
- **Panels:** fill index 7, a 1-px border of index 4, and a 1-px black (3) line under the bottom border and right of
  the right border (a drop edge).
- **Timing** is in sim ticks (60 Hz) so that the HUD is deterministic in replays and tests. Blink phase is
  `(tick − t0) mod period`.

## 1. In-play HUD (minimal; D25)

| Element | Rect / position | Content | Rules |
|---|---|---|---|
| Ball-holder box | x 4..(8+w), y 4..15 (12 rows), fill 7, no border | `"<num> <NAME>"`, text at (6,6) | Shown while a player owns the ball and for 1.0 s after a loss (fading is not allowed, so it just disappears). **Hidden whenever the score strip is shown** (the strip wins; D-DL3). Name ≤ 12 chars (truncated). Box width = w + 5: 2 px pad, text, its shadow column, 2 px pad (as `hud_mock.png`; D-DL3). The text colour is the **owner team's shirt colour** if that colour's dE to index 7 is ≥ 0.25; otherwise white (4) |
| Clock | right-aligned to x 315, y 6 | `37'` (match minute scaled to 90), or `HT`/`FT` | No box. Hidden during replays |
| Score strip (stoppages only) | centred, y 4..15, fill 7 | `BRA 1-0 CRO` (3-letter codes) | Shown on goal (after the banner), throw/corner/free-kick dead time ≥ 1 s, pause, HT, FT. Hidden in open play |
| Radar (option, off by default) | x 276..315, y 200..251 (40×52) | Pitch outline in 8, dots 2×2 per player in shirt colour, ball 1×1 white, view rect in 4 | Opaque fill 7. **Scale (D-DL3), in world px per radar px:** across 481/40 ≈ 12.03, along 580/48 ≈ 12.08 (110-m pitch, D-ORC-4), i.e. the same scale on both axes so the radar keeps the projected pitch shape. The pitch fills 40×48 and is letterboxed in the 40×52 box with 2 fill rows above and below: `rx = 276 + floor(wx·40/481)`, `ry = 202 + floor(wy·48/580)` (wx, wy = world px from the top-left line corner). Dots are clamped inside the outline |
| Online status | x 4..20, y 247..251 | 3 bars of 1×1/1×3/1×5 px at x 4, 6, 8 | Only in online mode. Ink 4 when RTT < 120 ms, 9 when ≥ 250 ms, 8 in between; blinks (16/16 ticks) when the link is stalled > 0.5 s, plus a centred text `WAITING...` at y 120 |
| Replay tag | (6,6) | `REPLAY` | Blinks 30/30 ticks. During replay the holder box and clock are hidden |

### 1.1 Goal banner (sequence)
- **t = 0** (the goal event): a band of index 7 fills rows **96..151**, with rows 95 and 152 black (3). The band is
  full width.
- **Line 1:** `GOAL!` at scale ×3 (glyph 15×21, outline 9, shadow +1,+1), centred. Its width is 87 px, at x 117 (= 160 − floor(87/2)),
  y 102.
- **Line 2** (from t = 0.5 s): `<home> <h>-<a> <away>` at ×1, centred, y 130. **Line 3:** `<NAME> <min>'` at ×1,
  centred, y 140.
- **Entry:** the band "wipes" in, 32 px per tick from the centre outwards (5 ticks). The letters drop in one at a
  time, every 3 ticks.
- The banner holds 2.0 s, then a 0.5 s rewind-noise transition into the replay (§2.9).
- Own goal: line 3 reads `OWN GOAL <NAME>`.

### 1.2 Other in-play captions (same band style, smaller)
- **Band rows 112..135.** The text is ×2 (outline 9), centred at y 117: `CORNER`, `THROW-IN`, `FREE KICK`,
  `PENALTY`, `OFFSIDE`, `GOAL KICK`.
- These show for 0.8 s, or not at all when the "quick restarts" option is on (the default is on for throw and
  corner, so only `PENALTY` and `OFFSIDE` show).

## 2. Controlled-player marker (P1/P2): critic gap, final design

Shape: an inverted triangle **7×4 px** above the head, drawn with the standard black shadow at (+1,+1).

```
P1 (solid, U1 yellow)     P2 (hollow, U2 cyan)
#######                   #######
.#####.                   .#...#.
..###..                   ..#.#..
...#...                   ...#...
```
- Two cues separate the players: **colour and fill**. Solid vs hollow keeps them distinct for colour-blind players
  and on any kit.
- **Anchor (corrected by D/design-critic to match `hud_mock.png`):** let `gy` be the screen row of the figure's
  snapped ground point (the boot row) and `hx` the head-centre column (rounded). The marker ink occupies rows
  **`gy−18..gy−15`** (apex at `(hx, gy−15)`) and columns `hx−3..hx+3`, and its shadow reaches row `gy−14`. For a
  13-row frame (top row `ty = gy−12`) the apex is at `ty−3` and two rows (the shadow row and one empty row) separate it
  from the hair. For a 12-row frame (`ty = gy−11`) there are 3 rows of separation. That is intended: the marker is
  fixed to the root and does not bob.
  - It is drawn in the HUD pass, so it is never occluded and never casts a shadow on the pitch.
  - It is anchored on the figure's **ground point**, projected and rounded with the same camera snap, at the fixed
    rows above. So it does not bob with the run cycle. Add the height-class offset (±1 row).
  - When the player is airborne (header, dive), the marker follows the root, not the head.
- **Blink (ticks at 60 Hz):**
  - Steady on while controlled.
  - After a control switch (manual or auto), blink **4 on / 4 off for 24 ticks** (0.4 s), then steady.
  - While the controlled player is **stunned or down** (after a tackle or a foul), blink **8 on / 8 off** until
    control returns.
  - During set-piece aiming, steady.
- **Both humans on one figure** (only in a future co-op, impossible in v1): draw P1 on the left, P2 shifted +8 px.
- **Ball-holder hint for the CPU team:** none. The holder box covers it.
- **Off-screen arrow:** when the marker anchor's figure root is outside the visible frame (x < 0 or x > 319 or
  y < 8 or y > 255), draw an edge arrow instead of the marker.
  - Pointing right (P1 solid / P2 hollow, 5×7; mirror it for the left edge and rotate it to 7×5 for the top and bottom edges):
    ```
    P1        P2
    #....     #....
    ##...     ##...
    ###..     #.#..
    ####.     #..#.
    ###..     #.#..
    ##...     ##...
    #....     #....
    ```
  - Position (D-DL3): the clamp applies to the **bounding box of arrow + digit + shadow** (for a right arrow: digit 5 px, 2-px gap, arrow ink 4 px (the glyph's 5th column is empty), shadow 1 px = 12×8 px). The box is clamped inside x 2..317 and y 18..253 (2-px inset), so a right-edge arrow's ink ends at x 316 and its shadow at x 317, exactly as in `hud_mock.png` (digit ink 306–310, arrow ink 313–316, shadow 317); the mock is authoritative for the spacing inside the box. The box is centred on the target point's clamped coordinate on the other axis. Choose the edge on the axis with the larger overshoot.
  - The player digit (`1` or `2`) sits in the same colour, 1 px inside the arrow, toward the screen centre.
  - Blink **30 on / 15 off**. It never overlaps the holder box or clock; on overlap, push it down to y ≥ 18.
- **Colour check:** U1 and U2 are both ≥ 0.25 OKLab dE from all three grass colours and from index 7. Against a
  yellow kit (BRA, SWE, COL), P1's yellow marker sits above the head, never on the shirt, and is separated from it
  by its black shadow and the 2-px gap.

## 3. Screens

Common to all menus:
- The background is the **live pitch, dimmed**: an AI-vs-AI demo with the camera slowly panning, using the dim remap.
- The title text is ×2 or ×4 as listed. Items are ×1, left-aligned, with a 12-px pitch.
- **Cursor:** ▶ glyph in red (9) at item x − 10, blinking 20 on / 10 off. The selected item's text is white (4);
  other items are grey (8); disabled items are index 7 on dim (barely visible).
- **Input:** up/down moves the cursor; FIRE or Enter confirms; B, Esc or Backspace goes back. Left/right changes
  values. Mouse and touch: tap an item to select it, tap again to confirm. Each item's hit box is the full row
  (x 40..279, 12 rows).
- The bottom hint line is grey (8) ×1, centred at y 244, e.g. `FIRE:OK  B:BACK`.

### 3.1 Title
- Logo `SOCCER` and `UNITED`: the font scaled ×4 (each glyph 20×28), white (4) with a red (9) outline and a black
  shadow (+2,+2).
  - `SOCCER` is 140 wide: x 90, y 28.
  - `UNITED` is 140 wide: x 90, y 64.
  - Under the logo, a 1-px red (9) underline from x 90 to 229 at y 97.
- `PRESS FIRE` ×1 centred at y 160, blinking 40 on / 20 off.
- `V0.1  AN ORIGINAL GAME` grey (8) at (4, 246).
- After 20 s idle, the screen leaves the logo and shows the attract demo without dim, with a `DEMO` tag, until any
  input.

### 3.2 Mode select (FIRE on the title)
- Header `PLAY` ×2, centred, y 24.
- Items at x 88, y 72 + 14·i:
  1. `VS CPU`
  2. `LOCAL 2 PLAYERS`
  3. `ONLINE: CREATE ROOM`
  4. `ONLINE: JOIN ROOM`
  5. `OPTIONS`
  6. `BACK`
- With no second input device for local 2P, item 2 shows a sub-hint `P2: WASD+F` in grey at y + 9.
- **Create room** (panel x 40..279, y 60..199):
  - `ROOM CODE` ×1 at y 72.
  - The code ×3 at y 90, shown as `K7M-QX`: 5 symbols from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` with a dash after the
    3rd (§5). Width = (6·6−1)·3 = 105, centred.
  - `SHARE LINK:` and the shortened `…#join=K7MQX` ×1 at y 130 and 140 (`…` is a font glyph).
  - Item `COPY LINK` at y 160 (uses `navigator.clipboard`; shows `COPIED!` for 1 s).
  - Status line at y 182: `WAITING FOR FRIEND`, then three dots cycling every 20 ticks, then `CONNECTED!` in U1.
    The screen then moves to team select.
  - `B` cancels and closes the peer.
- **Join room** (same panel):
  - `ENTER CODE` ×1 at y 72.
  - Five boxes 18×24 px at x 101 + 24·i, y 92 (a gap of 6 px; a dash glyph between boxes 3 and 4). The current box
    has a white border and a blinking underline (rows y+20..y+21, 20/10). The others have a grey border. Entered
    symbols are ×2 white, centred in the box.
  - **Entry:** keyboard typing (case-insensitive). The alphabet has no `O`, `I`, `0` or `1`, so those keys and every
    other symbol outside the alphabet are **simply ignored** (no mapping; D-DL3); pad up/down cycles through the 32 symbols and left/right moves
    between boxes; touch focuses a hidden `<input>` to raise the OS keyboard. A pasted link or a `#join=` URL fills
    all five.
  - With 5 symbols entered, `JOIN` becomes enabled (y 160). Then: `CONNECTING`, then `CONNECTED!` or an error
    (`ROOM NOT FOUND`, `ROOM FULL`, `NETWORK BLOCKED - TRY AGAIN`) in red at y 182.

### 3.3 Team select
Layout (an original arrangement): two columns plus the centre.
- Header `CHOOSE TEAMS` ×2, centred, y 8.
- **Left panel P1:** x 8..151, y 30..215. **Right panel P2 / CPU:** x 168..311, y 30..215. Panel label ×1 at
  (x+6, y+5): `P1` in U1 and `P2` in U2 (or `CPU` in grey).
- **In each panel:**
  - **Kit figure:** the engine renders the actual 3D character, front view at **×3 scale**, standing in a ready pose
    on a 64×56 patch of grass at panel centre (x+40..x+103, y+18..y+73), with its shadow. This is the real renderer
    zoomed, not a sprite.
  - The 3-letter code ×2 at y+82, and the full name ×1 at y+100.
  - Kit toggle `HOME`/`AWAY` at y+114 (B toggles).
  - Strength: 5 pips at y+128 (index 4 filled, 8 empty; from `tier`).
  - A strip of 24 team codes, 3 visible at a time (`◀ ARG BRA CRO ▶`) at y+150, the current one white.
- **Centre:** `VS` ×2 in red (9) at x 148, y 110.
- Left/right cycles teams (wraps). FIRE locks the selection; the panel border turns into U1/U2 and `READY` appears at
  y+170.
- **Kit clash:** if the clash check (D20) swaps a kit, the away panel shows `CHANGE KIT` in U1 for 1 s and its figure
  re-renders.
- **Online:** each side controls its own panel. The other panel mirrors the network state. Both READY → kick-off.
- **Vs CPU:** P1 picks first. The CPU panel then picks a random team that doesn't clash (the cursor animates over
  10 teams in 0.6 s). P1 can override with right-panel focus (press B to move to the right panel).

### 3.4 Options
- Header `OPTIONS` ×2, centred, y 16. Items at x 40, y 52 + 12·i, with values right-aligned at x 279 in U1. Left/right
  changes a value:
  - `MATCH LENGTH` 2×2.5 / 2×5 / 2×10 MIN (default 2×2.5; `×` is a font glyph)
  - `DIFFICULTY` EASY / NORMAL / HARD
  - `AFTERTOUCH` LOW / NORMAL / HIGH
  - `PITCH` NORMAL / WET / MUDDY / HARD / RANDOM
  - `OFFSIDE` OFF / ON
  - `RADAR` OFF / ON
  - `QUICK RESTARTS` ON / OFF
  - `SOUND` 0–10 (a bar of 10 1×5 ticks)
  - `CONTROLS` → submenu (key rebinding: `PRESS KEY FOR FIRE`…)
  - `TOUCH LAYOUT` RIGHT / LEFT HANDED
  - `PIXEL SCALE` AUTO / 1 / 2 / 3 / 4 / 5 / 6
  - `BACK`
- Values persist in `localStorage`. In an online match only `SOUND` and `TOUCH LAYOUT` can be changed.

### 3.5 Pause (Esc / P / Start / the touch ❚ button)
- The game is frozen and dimmed. Centred panel x 80..239, y 64..191.
- `PAUSED` ×2 at y 72. Score strip ×1 at y 96, e.g. `BRA 1-0 CRO  37'`.
- Items at x 104, y 120 + 14·i: `RESUME`, `OPTIONS`, `QUIT MATCH`. Quit asks for confirmation: `SURE? FIRE=YES
  B=NO`.
- **Online:** pause freezes both peers. The host broadcasts the pause state, and the other side shows
  `PAUSED BY P1/P2`. Each player has 3 pauses per match. A pause auto-resumes after 60 s, with a countdown in the
  corner: `RESUME IN 59`. Then there is a 3-2-1 count (×3 digits centred, 30 ticks each) before play resumes.

### 3.6 Half-time
- Fixed camera on the centre circle, dimmed. Panel x 40..279, y 40..215.
- `HALF TIME` ×2 at y 48. Score ×3 at y 72: `1 - 0` with the codes ×1 underneath at y 100.
- Stats rows ×1 from y 120, with a 12-px pitch, home value right-aligned at x 120 and away value left-aligned at x 200,
  label centred: `SHOTS`, `ON TARGET`, `POSSESSION %`, `CORNERS`, `FOULS`.
- `PRESS FIRE` blinks at y 200. Auto-continue after 8 s (online: both press FIRE, or 8 s). Then the teams swap ends
  (the sim flips the attack direction; the snapshot needs a `half` field, see the critic gap).

### 3.7 Full-time
- Same panel as half-time. `FULL TIME` ×2 and the final score ×3.
- **Scorers:** up to 4 lines per side, `NAME 37'` ×1: home at x 48 left-aligned, away right-aligned at x 271, from
  y 112. More than 4 → `+2 MORE`.
- **Stats** (compact, 3 rows: shots, possession, fouls) from y 164.
- Items at y 200 and 212 (two columns: x 56 and x 176): `REMATCH`, `NEW TEAMS`, `MAIN MENU`, plus `PENALTIES` if a
  cup draw (the shoot-out starts automatically in cup mode).
- **Online:** `REMATCH` needs both players. The other's choice shows as a `✓` glyph in U1/U2 right of the item (x + text width + 6).

## 4. Touch controls (mobile)

Touch controls are drawn on a **separate DOM canvas over the game canvas**, in CSS px, so that they can live in the
letterbox and stay crisp. Their style is pixel-art to match: shapes are rendered at an integer scale `t = max(2,
round(devicePixelRatio·2))` with nearest-neighbour, white (4) at 35 % opacity, and 70 % when pressed. The overlay is
UI, not game rendering, so opacity is allowed there; the game frame itself stays palette-exact. Touch controls are
shown only when the first input is a touch (`pointerType === 'touch'`) and hidden again on any keyboard or pad input.

**Layout (landscape, right-handed default; "left handed" mirrors the layout horizontally):**
- **Zones.** If each letterbox side bar is ≥ 140 CSS px wide (typical on phones: 844×390 CSS with a frame of about
  427×341), the stick zone is the whole left bar and the buttons sit in the right bar. Nothing covers the game. If
  not, the controls overlay the bottom 45 % of the frame.
- **Virtual stick:** *floating*. A touch that starts anywhere in the left zone (the left 40 % of the viewport width,
  below the top 15 %) sets the stick centre there.
  - Base ring radius **R = 52 CSS px** (drawn as a 1-px-pixel ring at scale t); knob radius 20; maximum travel R.
  - **Dead zone 0.18·R.** Direction is quantized to **16 sectors** (§3.1, analog → 16). Magnitude ≥ 0.6·R means
    full run, below that a jog (0.70× speed, §3.2).
  - When the finger lifts, the stick resets. A drag beyond 1.6·R makes the base follow the finger, so there is no
    dead edge.
  - The stick feeds aftertouch directly, as a pad would.
- **FIRE button:** diameter **76 CSS px**. Its centre sits 64 px from the right edge and 84 px from the bottom
  (safe-area insets added). It has the same semantics as the key: tap < 0.12 s = pass, hold = shot power, with an
  auto-release at 0.6 s. A ring around the button fills clockwise while held (a shot-power gauge, 8 steps).
- **B button:** diameter **56 CSS px**. Its centre is offset (−84, −56) from FIRE (up-left). Labels `A` and `B` use
  the 5×7 font at scale t.
- **Pause button:** 32×32 CSS px in the top-right corner (safe area), with the ❚ glyph (both pause bars in one cell).
- **Multi-touch:** track `pointerId` per control. Each touch belongs to the control it started on (no sliding from
  the stick onto the buttons). Use `touch-action: none`, prevent the context menu, and ignore multi-finger
  gestures.
- **Haptics:** `navigator.vibrate(8)` on a kick, (15) on a tackle received and (30, 40, 30) on a goal, if available.
  Off when sound is 0.
- **Portrait:** the frame sits at the top (full width, integer scale for the width). The controls go in the area
  below it: the stick zone is the left half and the buttons the right half. If the area below is < 160 CSS px, show
  `TURN YOUR DEVICE` (×2, over a dimmed frame; no rotate icon) and keep playing paused.
- **Menus on touch:** tap items. The room-code entry opens the OS keyboard (§3.2). The team strip supports
  swipe = left/right.
- **Local 2P** is not offered on a touch-only device. The menu item is disabled, with the hint `NEEDS 2 PADS OR
  KEYBOARD`.

## 5. Acceptance checks (for S7 / critics)

1. A HUD screenshot over the ref-scene fixture uses only base indices plus U1/U2: `tools/ref/quantize_grid.py --grid
   320x256 --extra '#F0E040,#40C0F0'` on the low-res readback should report 100 % within dE 0.03.
2. The marker ink sits at rows gy−18..gy−15 relative to the snapped ground row (2 clear rows above the hair of a
   13-row frame, 3 above a 12-row frame), and never moves relative to the root during a run cycle (diff 60 frames).
3. With P1 moved out of view, the arrow appears within 1 tick on the correct edge, its bounding box (arrow + digit +
   shadow) clamped inside x 2..317 and y 18..253.
4. Every glyph in `font5x7.txt` is 5×7 and every glyph this spec names (incl. × … ❚ ✓ ▶ ◀) exists; the text width formula holds; no shadow pixel overwrites ink.
5. Touch: on a 390×844 (portrait) and an 844×390 (landscape) Playwright device emulation, no control rect intersects
   the game frame when side bars are ≥ 140 px. The stick reports 16 distinct directions.
