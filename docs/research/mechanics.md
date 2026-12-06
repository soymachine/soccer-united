# Gameplay mechanics research: 90s top-down soccer, plus a tuning proposal

Author: R1/mechanics. Date: 2026-12-06.
Status: research only. Every number in section 4 is a **proposal**. Tune it in play. Facts about the original games are marked
**[src]** when a source below supports them, **[mem]** when they come from general genre knowledge with no source found (verify before relying on them), and **[est]** when they are my own estimate.

---

## 0. Executive summary (what to build)

- **One button + 8 directions** (keyboard: arrows + one action key, with an optional second "sprint/switch" key). Behaviour depends on context: tap = pass, hold = power, no possession = slide tackle, ball in the air nearby = header/volley. This is the core design that SWOS proves works. [src]
- **Ball model: a "sticky but losable" hybrid.** The ball is pushed 0.6–1.0 m ahead of the dribbler, and its position is clamped toward the foot. A sharp turn drops it a little behind (SWOS feel). This is *not* full Kick Off free-ball. Make glue strength a tuning value so a "Pro/free ball" option can exist.
- **Aftertouch is the signature mechanic.** A 0.30 s window after the kick, with strength fading linearly. The stick *relative to the kick direction* sets the effect: lateral = curl, back = lift (lob), forward = low drive. Earlier input = stronger effect. [src: SWOS manual, Kick Off 2 15-frame window]
- **Fast pace:** player top speed is about 8.5 m/s (world-class sprint is about 9–10 m/s, but the whole squad runs at it). Shots are 28–34 m/s, so ball:player speed ratios are about 2× for passes and about 3.6× for shots.
- **Simple rules:** halves are 1.5–5 real minutes, with the clock running at 45 game-min per half. Fouls lead to free kicks, cards and penalties. **Offside off by default.** Corners, throw-ins and goal kicks are short scripted restarts.
- **Reference scale** (measured from `ref/soccer_ref.png`): **7.09 px/m across the pitch (screen X)** and **5.27 px/m along the pitch (screen Y)**, so the Y axis is squashed by 0.74. The visible window is about 45 m × 48 m. The full pitch at 68 × 105 m is about 482 × 553 px.

---

## 1. The games studied

| Game | Year | Key mechanic lessons |
|---|---|---|
| Tehkan World Cup (arcade) | 1985 | Bird's-eye view with multidirectional scrolling and a mini-map. A trackball plus **one button**. Trackball speed sets both shot direction and velocity. Very fast "ice-hockey" flow: "as little as three seconds required to score from kick-off". It is the direct ancestor of MicroProse Soccer and SWOS. [src W-TWC] |
| MicroProse Soccer (Sensible Software) | 1988 | Tap fire = pass forward. Longer hold = **chip at height**. Back + fire = overhead kick. Forward + fire = shot. The **"banana kick"** (pushing diagonally as the shot is taken bends the ball) has a strength option with 3 settings. This is where aftertouch came from. [src W-MPS] |
| Kick Off / Kick Off 2 (Dino Dini, Anco) | 1989/1990 | **The ball is not stuck to the feet.** It is kicked ahead as the player runs, so dribbling is a skill. A full-size scrolling pitch in correct proportions, plus a scanner. Teams move into position strictly by tactics. 24 referees with different temperaments. Pitch types: Normal, Wet (more travel and speed), Soggy (less bounce, travel and stamina), Plastic (more bounce, speed and travel, less stamina). Wind option. Half length 3/5/10/20 min. Extra time optional. Aftertouch ("After Touch") was introduced by *Kick Off: Extra Time*, a 1989 data disk for the **first** Kick Off (not a KO2 disk), and carried into KO2; it is **read for 15 frames after the kick** and was off by default [?: the 15-frame figure is from RD-KO2, secondary]. (Corrected by R1/research-critic; sources: https://en.wikipedia.org/wiki/Kick_Off_(series) lists "Kick Off Extra Time (Data disk) (1989)"; https://www.mobygames.com/game/13006 ) [src W-KO, RD-KO2, RG-KO2] |
| Goal! (Dini, Virgin) | 1993 | Kick Off 2 dynamics plus **one-touch passing** (from Sensi) and **player acceleration**. Better AI and several camera views. The console port "Dino Dini's Soccer" made the ball **stick to the foot** for accessibility. [src W-KO, search summary of Dino Dini's Soccer] |
| Sensible Soccer / SWOS | 1992/1994–97 | Zoomed-out bird's-eye view with players about 12 px tall. **8 directions + 1 fire button** with context-sensitive actions. Tap = pass to the nearest team-mate in the facing direction. Hold = harder kick. No ball: fire = slide tackle in the running direction, and holding a direction after a successful tackle deflects the ball. **Aftertouch: the sooner you move the stick after the kick, the stronger the effect.** Up = low, down = high, centred = mid lob, left/right = curl, and the height directions flip when attacking the bottom goal. Set pieces use the same controls with aim limited to legal directions. Match length is 3/5/7/10 real minutes **per match** (3 is the default). The displayed clock is scaled to 90 min. Cards came in from 92/93. '95/'96 added standing headers and curled low passes. Each player has skills: speed, tackling, heading, finishing, shooting, passing, ball control. [src W-SWOS, W-SS, SWOS manual via search, Amiga Reviews] |
| International Sensible Soccer | 1993/94 | **No offside rule.** Fouls lead to a free kick, yellow, red or penalty depending on the circumstances. [src Sega-16 review] |
| Sociable Soccer (Jon Hare, 2016–25) | modern | "Exaggerated aftertouch". The ball is **"practically glued"** to the feet, unlike Sensi's escape-prone ball. Accounts differ on buttons: pass, shoot, chip and "hoof", each with power set by hold time. [src review snippets via search] |
| AfterTouch Soccer (kickoffworld, itch.io) | modern WIP | Built around AfterTouch swerve. The ball does **not** stick by default, with an optional "glued-on easy setup". A one-button accessibility option. A camera with 3 top-down heights. An "in position" single-player mode. [src itch.io page snippet] |
| Kick Off Revival (2016) | modern | A cautionary tale. Analog dribbling where push amount sets speed and touch was called "almost impossible to run with the ball", and the reviews were poor. **Lesson: do not make basic dribbling hard.** [src review snippets] |

### What made these games fun (design principles)
1. **Instant readability:** one button, so every action is discoverable in a few seconds. [src]
2. **Skill ceiling from timing, not from button count:** aftertouch timing, hold-to-power, tackle timing.
3. **Speed:** goals come quickly, there are few stoppages, and restarts are fast. SWOS's default match is 3 real minutes.
4. **Exaggeration:** unrealistic bends, big goals, keepers who make dramatic but beatable saves.
5. **Losing the ball should feel fair:** a visible ball separation on sharp turns (Sensi) beats random stat checks.

---

## 2. Mechanics in detail (reference behaviour → our rule)

Conventions: world coordinates are in metres. **x** = across the pitch (touchline to touchline, 0..68). **y** = along the pitch (goal line to goal line, 0..105). **z** = height. The screen shows x horizontally and y vertically, like the reference, which shows a goal at the bottom. Fixed timestep **60 Hz** (16.67 ms).

### 2.1 Controls
| Input | Context | Action |
|---|---|---|
| Direction (8-way, or analog quantised to 16 directions) | always | run direction of the controlled player |
| Fire **tap** (< 0.12 s) | has ball | **ground pass** to the best team-mate in a cone (2.3) |
| Fire **hold** (0.12–0.6 s) then release | has ball | **shot/long kick**. Power scales with hold time (2.4). It auto-releases at 0.6 s |
| Direction changes in the 0.30 s after a kick | ball just kicked by me | **aftertouch** (2.5) |
| Fire | no ball, ball on the ground within 3.5 m | **slide tackle** in the running direction (2.8) |
| Fire | ball in the air, z 0.4–2.6 m, within 2.5 m | **header / volley / diving header** (2.7) |
| Fire | no ball, nothing nearby | **switch player** to the team-mate best placed for the ball (2.9). Optional: a dedicated key B |
| Key B (optional) | has ball | sprint burst / or a "chip" shortcut. Not needed for one-button play |
| Back (relative to facing) + fire | has ball | **chip/lob** (MicroProse rule). The same result is possible by pulling back during aftertouch |

The one-button design is required, and the second key is optional. Gamepad: stick plus A (action), B (switch/sprint).

### 2.2 Ball control model
- **Kick Off (free ball):** every touch pushes the ball ahead at about 1.3× player speed, and the player must catch up. There is no possession state. Hard to learn. [src]
- **SWOS (semi-sticky):** the ball sits just ahead of the feet while running. Sharp turns or a collision make it come loose. [src: Sociable review contrasts its "glued" ball with Sensi's "escape-prone" one]
- **Goal! console / Sociable (glued):** the ball is attached to the foot. [src]
- **Our rule (hybrid "dribble spring"):**
  - The dribbler owns the ball while the distance to the target point is under 1.2 m and z < 0.5 m.
  - The target point is the player position + facing × `dribbleLead` (0.65 m standing, 0.95 m at top speed).
  - Every frame, the ball velocity is set toward the target: `v_ball = v_player + (target − p_ball) × dribbleStiffness` (stiffness 12 /s). This is a critically-damped feel, not a teleport.
  - **Turning:** facing turns toward the stick at `turnRate` (with ball 540°/s, without ball 900°/s). The ball spring then lags behind the turn, which looks natural.
  - **Heavy-touch loss:** if the turn is over 135° (reverse) at more than 70% speed, the ball gets a "loose" impulse forward of 0.4 × speed and ownership drops for 0.25 s. This gives Sensi's escape-prone feel and creates tackle chances. Make it a tuning flag (`looseOnReverse`).
  - **Speed with ball:** 0.92 × top speed.
  - **Trap/receive:** a ground ball within 0.9 m of a player whose team is not already in possession is taken if its relative speed is under `trapMaxRelSpeed` (14 m/s). Otherwise it deflects (reflect off the body with restitution 0.3 plus a random ±15°). A ball in the air below 0.5 m is cushioned (vz × 0, horizontal × 0.4).
  - **Stat influence:** `ballControl` 0..1 scales trapMaxRelSpeed (10–17 m/s) and the reverse-loss chance (100% → 40%).

### 2.3 Passing (auto-aim cone)
SWOS rule [src]: a tap passes to the nearest team-mate in the facing direction. Our version:
- Candidates are team-mates within **±35°** of the stick direction (or of facing if the stick is neutral) and **5–40 m** away.
- Score = `angleDiff/35°·1.0 + dist/40·0.6 + interceptRisk·1.5 − forwardness·0.3`. Lowest wins. `interceptRisk` = 1 if any opponent lies within 1.5 m of the pass line segment (sampled at 4 points).
- If there is no candidate, kick the ball along the stick direction (a "pass into space") with power for 18 m.
- **Pass speed:** choose v0 so the ball arrives with about 3 m/s left: from the roll model (4.1), v0 ≈ `0.47·d + 4.0` (m/s) for d in m, clamped to 8–22 m/s. Lead the receiver by their velocity × flight time (one iteration is enough).
- **Lob pass** (back + tap, or tap with the target over 28 m or an interceptor on the line): vz = 7–10 m/s, horizontal chosen for the landing distance (4.2).
- After a pass, **control switches to the receiver when the ball is released** (2.9). The receiver runs at the interception point.

### 2.4 Shooting and power
- SWOS: holding fire kicks harder the longer it is held. [src] MicroProse: holding longer chips. [src]
- **Our rule:** hold time h from 0.12 s up to `maxHold` 0.6 s maps linearly to power p ∈ [0,1].
  - Horizontal speed v = lerp(18, 32, p) m/s, times `shooting` stat (0.9–1.08).
  - Default elevation vz = lerp(1.5, 4.0, p) m/s. A clean hit flies about 0.3–1 m high. Aftertouch changes it.
  - Direction = stick direction, or facing if the stick is neutral. Snap toward goal-centre ±12° if within 30 m and facing the goal half (generous auto-aim for fun).
  - Show the power as player wind-up animation frames (no UI bar, to keep the pixel look). An optional small bar can be a HUD option.
- **Volley:** a shot when the ball is at z 0.3–1.0 m takes ×1.1 speed and random spread ±6°.

### 2.5 Aftertouch (swerve/lift/dip) — the signature mechanic
Sources:
- SWOS manual: "bends, lobs or drives are controlled by moving the joystick after you've kicked the ball, and the sooner you move it, the stronger the effect". Up (toward the attacked goal at the top) = low, down = high, centred = mid lob, left/right = curl. When attacking the bottom goal, height is reversed. [src]
- Kick Off 2 (aftertouch first added by the Kick Off 1 *Extra Time* data disk, 1989): the joystick is read for 15 frames (0.3 s at 50 Hz) after the kick. AFTER: Up = dip, Up+Right = dip and swerve, Right = swerve. [src RD-KO2, Lemon Amiga manual snippet]
- MicroProse: banana kick from pushing diagonally *as* the shot is taken, with 3 strengths. [src]
- A related devlog describes a Sensible-style rule where aftertouch effectively selects one of 9 kick shapes. [src, secondhand]

**Our rule (works with digital or analog input):**
- On kick at t=0, store the kick direction **d** (unit 2D) and **n** = left-perpendicular of d.
- For each frame with t ≤ `atWindow` (**0.30 s**), read the stick **s** (unit or 0). Take `w(t) = 1 − t/atWindow` (earlier = stronger). Then:
  - `fwd = dot(s,d)` and `side = dot(s,n)`.
  - **Curl:** `spin += side · w(t) · atCurlRate · dt`. `atCurlRate` = 6 /s, so holding full side for the whole window gives spin about 0.9. Clamp spin to [−1,1].
  - **Lift (pull back, fwd < −0.3):** `ball.vz += −fwd · w(t) · atLiftRate · dt`, with atLiftRate = 40 m/s² (about +6 m/s total at most). Also `ball.vxy *= 1 − 0.25·(−fwd)·w·dt·3`, so a lob trades speed for height.
  - **Dip/drive (push forward, fwd > 0.3):** `ball.vz −= fwd · w(t) · atDipRate · dt` (atDipRate 25 m/s², floor at vz = −1 so it skims). `ball.vxy *= 1 + 0.10·fwd·w·dt·3` (a slight speed-up).
  - The stick input is **relative to the kick direction**, so it works for every shot angle. This generalises SWOS's screen-relative rule, and the "reversed when attacking the bottom goal" quirk comes out naturally because pulling back is always "lift".
- **Spin during flight:** lateral acceleration `a = n · spin · atCurlAccel · (|v|/25)` with atCurlAccel = **11 m/s²**. Spin decays: `spin *= exp(−dt/1.4)`. A full-spin 30 m/s shot bends about 4–6 m over 25 m. It is clearly "unrealistic but effective", as SWOS was. [est]
- **On the ground:** spin persists at ×0.5 strength (curled low passes, as in SWOS '95/'96). [src]
- **Passes get aftertouch too** (the GameFAQs SWOS guide says it applies to both). [src]
- **Difficulty knob:** `atStrength` multiplier 0.6 / 1.0 / 1.4. The MicroProse "banana" setting had 3 levels. [src]
- **Netcode:** aftertouch input is part of the normal input stream. Ball spin, vz and v must be in the state snapshot.

### 2.6 Lobs and chips
- **Chip** (back + fire, or pull back in aftertouch): vxy 10–16 m/s and vz 9–13 m/s. Apex 4–7 m, landing 20–28 m (see 4.2). Use it to chip an advancing keeper: the keeper cannot reach z > 2.6 m unless he jumps.
- **Clearance/hoof** (full power with a big pull-back): vxy 22–24 m/s, vz 10 m/s gives about 32 m carry with a 4 m apex.
- **Overhead/bicycle kick** (MicroProse: back + fire [src]): our version uses fire when the ball is at z 1.2–2.2 m behind/above the player and the stick points away from the goal. Kick toward the goal at 24 m/s, then the player lies on the floor for 0.8 s. Rare and flashy.

### 2.7 Headers and volleys
- Kick Off 2: fire with the ball in the air makes the player jump, and the stick direction in the air aims the header. Reversing the stick gives a scissor kick. [src]
- SWOS 2006 remake guide: fire hurls the player toward the ball to head or volley it, and glancing headers are possible. [src]
- SWOS '95/'96 added standing headers. [src]
- **Our rule:**
  - Ball z 0.0–0.4 → normal kick.
  - z 0.4–1.1 → **volley** (foot, ×1.1 speed).
  - z 1.1–2.4 → **header**: header speed 14–20 m/s (stat `heading`), direction = stick or toward goal. Jump visual 0.35 s.
  - Ball 1–3 m away horizontally at z 0.3–1.2 → **diving header**: the player launches at 7 m/s for 0.3 s, then lies down for 0.6 s.
  - **Auto-header** for the AI and for the human if fire is not pressed: if the ball passes through the head volume (r 0.5 m, z 1.4–2.1 m), deflect it at 0.4× incoming speed with no aim.
  - Contest: if two players are within 1 m of the ball's landing point, the higher `heading` + random(0..0.3) wins. The loser is spun 0.2 s.

### 2.8 Tackles, fouls, cards
- SWOS: fire without the ball = slide tackle in the running direction. After a successful tackle, the stick direction deflects the ball. [src]
- **Slide tackle (our rule):**
  - Initial speed = max(current speed, 6 m/s) + 3 m/s, along facing.
  - Friction 18 m/s², so the slide lasts about 0.5 s and covers about 2.8 m. Recovery on the ground: 0.45 s (cannot act).
  - Hitbox: a capsule from the feet 0.9 m forward, radius 0.45 m.
  - **Ball first:** if the hitbox touches the ball before the opponent's body, the ball is knocked away at 8–12 m/s along the slide direction, rotated toward the stick by up to 60° (SWOS deflection). Clean, no foul.
  - **Player first:** foul. The fouled player falls (0.9 s).
  - **From behind/side:** the angle between the tackle direction and the victim's facing is under 60°, which means from behind. In that case foul severity += 0.5.
  - **Foul probability:** `pFoul = base 0.15 + 0.6·(body-first) + 0.25·(from behind) − 0.2·tackling stat`, then a referee-strictness multiplier (0.7 lenient / 1.0 / 1.3 strict). Kick Off had 24 referees with temperaments [src], so randomise the strictness per match.
  - **Card:** severity = speed factor + from-behind + last-man (the victim heading at goal within 30 m with no other defender between). Severity > 1.2 gives a yellow. Severity > 1.8, or "last man and a clear chance", gives a red. A second yellow becomes a red. Players sent off are removed, and the formation fills the gap.
  - Fouls inside the defender's penalty area give a **penalty**. [src: ISS review describes free kick/yellow/red/penalty outcomes]
- **Standing tackle / shoulder** (automatic, no button): when an AI or human defender gets within 0.6 m of the dribbler, the chance per 0.1 s to steal the ball is `0.12 + 0.25·(tackling − ballControl)`, clamped 0.03–0.4. It does not foul. This keeps pressure on without spamming slides.
- **Advantage:** if the fouled team keeps possession 1 s after the foul, play on (card still given at the next stoppage). Optional.

### 2.9 Player switching
- Genre norm [mem]: control goes to the team-mate nearest the ball when you do not have it, and to the pass receiver as soon as a pass is struck.
- **Our rule:**
  - With **possession**, you control the carrier.
  - **After a pass**, you control the intended receiver right away.
  - **Defending, auto mode (default):** every 0.15 s, pick the player with the minimum *time to intercept* the ball (solve |p_ball(t) − p_i| = speed·t on the predicted path, step 0.05 s, up to 3 s). Add **hysteresis**: switch only if the new time is less than the current time − 0.25 s. Never switch during a slide, or while the stick is held for less than 0.2 s after a switch.
  - **Manual mode (option):** fire with no ball nearby (2.1), or key B, switches to the best candidate.
  - **Marker:** a small number or arrow above the controlled player in team colour (a pixel triangle, 3 px). Local co-op on one team gets 2 markers.

### 2.10 Goalkeepers
- Kick Off 2: the keeper is user-controlled with the stick mapped to dives/jump/stoop and centre = catch. [src]
- SWOS: the keeper is computer-controlled in open play. In penalties you control the keeper. [src] (Remakes let you move him out or back. [src]) Once the keeper holds the ball, the human controls the kick or throw [mem].
- **Our rule (automatic keeper, human-controlled distribution):**
  - **Positioning:** stand on the line from the ball to the goal centre, at distance `min(5.5, 0.18 × dist(ball, goal))` m from the goal line, clamped inside the goal area. Move at 6.5 m/s. When the ball is in his own half beyond 35 m, stand at 2 m.
  - **Shot reaction:** when a ball heads at the goal mouth (the ray crosses the goal plane within the posts ±0.5 m), predict the crossing point and time T. Reaction delay `kReact` = 0.18 s (Easy 0.26, Hard 0.12).
    - Reachable by stepping (lateral distance ≤ 0.9 m): **catch** (if the ball is under 26 m/s and z under 2.2 m) or **parry**.
    - Otherwise **dive**: horizontal dive speed 7.5 m/s. Reach = 0.9 m body + dive distance in (T − kReact) up to 2.8 m. Dive vz 2.5 m/s, takes 0.5 s, then 0.6 s on the ground.
    - If the ball cannot be reached, a "despair dive" lands short (it reads better).
  - **Catch vs parry:** `pCatch = clamp(1.2 − speed/30 − |lateralOffset|/3, 0.1, 0.95)`. A parry deflects the ball at 0.5× speed, at a random 30–70° outward. Parries create rebounds, which are fun.
  - **High balls:** the keeper can jump to z 2.9 m (catch reach). Lobs with apex above 3 m that drop in the goal area beat him unless he is on the line. The bar is 2.44 m (real), or bigger per the visual decision.
  - **Rushing out (1-on-1):** if a dribbler is within 16 m, heading at goal, with no defender closer, the keeper charges at 6.5 m/s and slides at 3 m (a dive at the feet: uses the slide-tackle rules with foul probability fixed at 0.1, so a penalty is possible but rare).
  - **Distribution:** after a catch, the keeper holds the ball (the player cannot be tackled). The human gets control: tap throws (14 m/s ground or overhead throw), hold punts (vxy 24, vz 11, about 40 m). If there is no input, it auto-releases after 3 s to the best open full-back. Movement while holding is limited to the area.
  - **Penalties:** the defending human controls the keeper: stick + fire at the kick dives in that direction. The AI keeper guesses with 1/3 left, 1/3 right, 1/3 stay and dives at the kick moment.
  - **Back-pass rule:** skip it (not in SWOS, keeps play flowing). [est]

### 2.11 AI team positioning (outfield)
Kick Off 2: "Both teams play the game strictly according to tactics. Players move into position to receive passes." SWOS: formations come from tactics files that give each player a position per ball zone [mem: SWOS tactics editor, a grid of 35 ball positions × 10 players].

**Our rule (formation-relative zones):**
- **Formation table:** for each formation (4-4-2, 4-3-3, 5-3-2, 3-5-2), each of the 10 outfielders has a **home position for each of the 5 × 7 ball zones** (5 across × 7 along). This matches the SWOS grid approach.
  - Simpler start: base position + ball offset. `target = home + (ball − pitchCentre) · (0.35 across, 0.55 along)`. Then shift the team block up 12 m in attack and down 8 m in defence, clamped to role-specific boxes.
  - Defenders hold a line: all defenders share the y of the deepest defender + 0, never deeper than 6 m from their own goal line.
- **States:** each AI player picks one role per 0.2 s tick:
  - `CHASE`: the team-mate with the lowest time-to-ball (same solver as switching) chases. If the opponent has the ball, a second-nearest also **presses** within 8 m of the ball (closes the angle, does not tackle).
  - `MARK`: defending players within 20 m of the ball pick the nearest unmarked opponent in their zone and stand 1.5 m goal-side of him (between him and the goal).
  - `SUPPORT`: in attack, players run to their formation spot plus a forward offset. One forward makes a **run** behind the defence when the carrier looks up (rate: one run per 4 s).
  - `RECEIVE`: the intended receiver runs to the interception point.
  - `RETURN`: everyone else jogs to the formation target at 0.7× top speed (sprint if more than 15 m away).
- **Carrier AI (CPU dribbler):** a decision every 0.25 s with utility scoring:
  - **Shoot** if distance to goal < 24 m and the shot cone (posts ± keeper coverage) is over 25% open.
  - **Pass** to the team-mate with the best `(forward gain − risk)` if pressed (opponent within 3 m).
  - **Dribble** toward the goal along the least-crowded direction (sample 7 directions ±90°, score by distance to the nearest opponent).
  - **Cross** when in the final 20 m and within 12 m of the touchline (lob to the far post area, vz 8).
  - The difficulty knob sets the reaction time and how random the choices are.
- **Offside: OFF by default** (ISS had none [src]; SWOS is believed to have none [mem]). It can be an option: a simple last-defender-line check at the moment of the pass, giving an indirect free kick.

### 2.12 Set pieces (all fast; target ≤ 3 s of dead time)
SWOS: corners, throws, goal kicks and penalties use the normal kick controls, but **aim is restricted to sensible directions**. [src]
| Restart | Trigger | Procedure |
|---|---|---|
| Kick-off | start, half-time, after a goal | Both teams reset to their own halves (1.2 s walk-back, or teleport behind a fade when the delay is over 2 s). The taker stands at the centre spot. Opponents must be over 9.15 m away. Tap = short pass to the nearest team-mate, hold = long ball. The CPU waits 0.6 s. |
| Throw-in | ball crosses a touchline (x<0 or x>68) | The last-touch opponent takes it. The nearest player walks to the spot (or is placed there after 0.8 s). Aim within ±80° of perpendicular to the line, never out. Tap = 9 m/s throw at the selected team-mate. Hold = up to 16 m/s, vz 4. **Cannot score directly.** Auto-throw after 4 s. |
| Corner | ball crosses the goal line (out of the goal) off a defender | The taker is placed at the corner arc. The aim arrow sweeps 0–90° into the field. Aftertouch is allowed (SWOS fans curl corners by pulling back about 30° from the goal line [src]). The AI takes a lofted cross at vxy 20, vz 9 to the penalty spot ± 6 m. Attackers fill 4 box slots, defenders mark them. |
| Goal kick | ball crosses the goal line off an attacker | The keeper (or a defender) places the ball at the goal-area corner. Tap = short to a full-back. Hold = punt-like kick (vxy 24, vz 10). Opponents must be outside the area. |
| Free kick | foul outside the box | The ball is placed at the foul spot. If within 30 m of goal: **wall** of 2–4 players at 9.15 m on the ball–goal-centre line (number by distance: <20 m → 4, <25 m → 3, else 2). The wall jumps (z +0.5 m for 0.4 s) when the kick is taken. The aim arrow is free (±90° of goal), with full aftertouch (the Roberto Carlos fantasy). |
| Penalty | foul inside the box | The ball is on the spot (11 m). Everyone else stays outside the box and D. The taker chooses: stick direction + hold for power, aftertouch allowed but reduced ×0.5. The keeper is human/AI as in 2.10. |
| Shoot-out | draw after extra time in cup mode | 5 each, then sudden death. Alternate kicks with a quick 1.0 s camera hold. |

**Ball out detection:** the ball is out only when its **whole** circle crosses the line (centre beyond line + radius). Use the ground projection; for balls in the air, use the projection when it crosses. The goal counts when the whole ball is past the line, between the posts, and below the bar.

### 2.13 Match flow
- **Length:** SWOS 3/5/7/10 real minutes per match (default 3). [src] Kick Off 2 half length 3/5/10/20. [src]
- **Our default:** 2 × **2.5 min** halves (5 min match), with options 2×1.5, 2×2.5, 2×4, 2×5. The game clock shows 0–45 / 45–90 (clock rate = 45 / halfSeconds game-minutes per second).
- **Stoppage time:** 0–2 displayed minutes (+1 per 2 goals/fouls), in real time ≈ halfSeconds × (added/45).
- **Extra time:** cup mode only, 2 × 0.5 × halfLen, then penalties. [src KO2: extra time YES in cup matches]
- Half-time: switch ends (attack direction flips). This matters for aftertouch if it were screen-relative, but ours is kick-relative.
- **Goal celebration:** freeze for 2.5 s with the camera on the scorer, then an optional instant replay (store a 6 s ring buffer of snapshots; our deterministic state makes this cheap). Kick Off 2 had action replay with slow motion. [src]
- **Pitch conditions (option, from KO2):** Normal, Wet (roll friction ×0.75, bounce ×0.9), Muddy (friction ×1.5, bounce ×0.6, player speed ×0.95), Hard/Plastic (friction ×0.85, bounce ×1.25). Wind 0–3 m/s² of constant acceleration on airborne balls only. [src KO2 surfaces; numbers est]

### 2.14 Difficulty
SWOS had different difficulty versions, and the early edition was "noticeably easier ... computer opponents rarely able to tackle the player". [src] Sensible Soccer FAQ: difficulty "U18/Pro". [src]
| Knob | Easy | Normal | Hard |
|---|---|---|---|
| CPU decision interval | 0.40 s | 0.25 s | 0.15 s |
| CPU reaction to loose ball | 0.30 s | 0.18 s | 0.10 s |
| CPU pass/shot aim error (σ) | 9° | 5° | 2.5° |
| CPU auto-tackle steal chance × | 0.5 | 1.0 | 1.4 |
| CPU slide tackle usage (per s, when in range) | 0.2 | 0.5 | 0.8 |
| CPU player speed × | 0.94 | 1.0 | 1.03 |
| Keeper reaction (human team's keeper unaffected) | 0.26 s | 0.18 s | 0.12 s |
| Human pass assist cone | ±45° | ±35° | ±25° |

Avoid rubber-banding. Keep CPU speed changes small (under ±6%). Big speed changes feel unfair.

---

## 3. Reference-scale measurements (from `ref/soccer_ref.png`, 320×256)

Measured from the exact pixels of the white line pixels (240,240,240):
| Feature | Pixels | Real size | Scale |
|---|---|---|---|
| Penalty-area width (x 25→310 incl.) | 286 px | 40.32 m | **7.09 px/m (screen X)** |
| Penalty-area depth (y 152→239) | 87 px | 16.5 m | **5.27 px/m (screen Y)** |
| Goal-area width (x 105→230) | 126 px | 18.32 m | 6.88 px/m (consistent ±3%) |
| Goal-area depth (y 210→239) | 29 px | 5.5 m | 5.27 px/m (consistent) |
| Goal mouth (posts x 132→203) | 72 px | 7.32 m real | **exaggerated ×1.39** → about 10.2 m at the X scale |
| D arc apex above the box line | 12 px | 3.65 m real ≈ 19 px | stylised, drawn smaller |
| Player sprite incl. shadow | about 8 × 12–15 px (body about 10–12 px) | 1.8 m ≈ 9.5 px | exaggerated about ×1.25 (SWOS: "12 pixels high" [src]) |
| Ball + shadow | about 3 × 3 px | 0.22 m ≈ 1.6 px | exaggerated about ×2 |

Derived:
- **Y squash = 5.27 / 7.09 = 0.743.** This is a steep oblique, not a pure top-down view. Use the same factor for the vertical spacing of all ground features.
- **Visible area:** 320 / 7.09 = **45.1 m** across, 256 / 5.27 = **48.6 m** along. That is about 2/3 of the pitch width and less than half the length, as in SWOS. The SWOS full pitch was measured at 520 × 642 px (playing area). [src forum]
- **Full pitch** 68 × 105 m → **482 × 553 px** at the ref scale, plus run-off of about 4 m (28 px / 21 px) on each side.
- **Height to screen:** the ref gives no direct measure. Recommend **z → −6.1 px/m on screen Y** (= 7.09 × sin(~60°)). A 2.44 m crossbar then shows as about 15 px above the goal line, which is close to the drawn net top-to-line distance of 17 px (y 221→238). The ball shadow stays at (x, y·0.743) and the ball draws at that point − z·6.1.
- **Recommendation for gameplay goal size:** to match the ref visual, use goal **width 10.0 m** (71 px) and **crossbar height 2.6 m**. That is about 1.37× real, the classic arcade generosity. The keeper's dive reach (2.8 m + 0.9 m body) covers 3.7 m each side, about 74% of the half-width, so well-placed corner shots and curlers beat him. Keep the 16.5 m box and the 11 m penalty spot real.

---

## 4. Proposed tuning table (fast and fun)

Pixel/sec values use the reference scale: X = 7.09 px/m, Y = 5.27 px/m (so a value moving along the pitch is ×0.743 on screen). At 60 Hz, px/frame = px/s ÷ 60.

### 4.1 Players
| Param | Value (m/s or as noted) | px/s X / Y | Notes |
|---|---|---|---|
| Top run speed (`runSpeed`) | **8.5** | 60 / 45 | crosses the visible screen width in 5.3 s. Stats scale ×0.90–1.10 |
| Speed with ball | 0.92 × run = 7.8 | 55 / 41 | |
| Jog (AI returning) | 0.70 × run = 6.0 | 42 / 32 | |
| Acceleration (0 → top) | **0.30 s** (a = 28 m/s²) | | Goal! added acceleration [src]. Keep it snappy |
| Deceleration (stick released) | 0.20 s to stop (42 m/s²) | | |
| Turn rate without / with ball | 900 °/s / 540 °/s | | 8-way input; the facing is interpolated |
| Reverse-turn speed penalty | speed ×0.6 when turning over 120° | | |
| Player collision radius | 0.45 m | 3.2 px | soft separation push 20 m/s² |
| Slide tackle | v0 = max(v, 6) + 3, decel 18 m/s², ≈ 0.5 s, ≈ 2.8 m | | then 0.45 s on the ground |
| Tackle hitbox | capsule 0.9 m forward, r 0.45 m | | |
| Auto-steal range | 0.6 m | | p per 0.1 s 0.03–0.4 |
| Fall after foul | 0.9 s | | |
| Header jump | 0.35 s, head volume z 1.4–2.1 m (jump +0.5) | | |
| Diving header | 7 m/s for 0.3 s, then 0.6 s down | | |
| Stamina (optional) | −0.02 run speed per real minute of sprinting, min 0.9× | | off by default |

### 4.2 Ball physics
| Param | Value | Notes |
|---|---|---|
| Ball radius | 0.11 m (renders 2–3 px) | |
| Gravity | **11 m/s²** (×1.12 real) | snappier lobs. 9.81 also works |
| Air drag (quadratic) | `a = −0.010·|v|·v` | real ≈ 0.013 (ρ=1.2, Cd 0.25, A 0.038 m², m 0.43 kg) |
| Rolling deceleration | `a = −(0.40·v + 1.0)` m/s² (linear + constant) | simulated stopping distances (below) |
| Bounce restitution (vertical) | **0.55** | grass ~0.5–0.7 |
| Bounce horizontal retention | 0.80 | plus spin ×0.6 per bounce |
| Stop-bounce threshold | |vz| < 1.5 m/s → roll | |
| Spin decay | `spin *= exp(−dt/1.4)` air, `/0.8` ground | |
| Curl accel | 11 m/s² × spin × (|v|/25) | perpendicular to velocity |
| Post/bar restitution | 0.6, plus ±5° random | posts radius 0.06 m |
| Net | absorb: v ×0.1 on contact, ball stays in the goal volume | |
| Player body deflection | restitution 0.3, ±15° random | |

**Simulated ground roll** (dt 1/120, roll model above):
| v0 (m/s) | 6 | 10 | 14 | 18 | 22 | 26 | 32 |
|---|---|---|---|---|---|---|---|
| distance (m) | 7.3 | 14.9 | 23.1 | 31.7 | 40.6 | 49.6 | 63.4 |
| time to stop (s) | 3.0 | 4.0 | 4.7 | 5.2 | 5.7 | 6.0 | 6.5 |

**Simulated flights** (g 11, drag 0.010, first landing):
| kick (vxy, vz) m/s | 30, 2.5 (driven) | 30, 5 | 24, 8 | 22, 10 (hoof) | 16, 12 (chip) | 12, 13 (lob) | 18, 6 (cross) |
|---|---|---|---|---|---|---|---|
| carry (m) | 12.4 | 23.1 | 28.4 | 31.7 | 28.0 | 23.3 | 17.3 |
| flight time (s) | 0.44 | 0.87 | 1.37 | 1.70 | 2.05 | 2.23 | 1.05 |
| apex (m) | 0.3 | 1.0 | 2.6 | 4.0 | 5.8 | 6.8 | 1.5 |

### 4.3 Kicks
| Kick | vxy (m/s) | vz (m/s) | px/s X | Notes |
|---|---|---|---|---|
| Ground pass | 8–22 (`0.47·d + 4`) | 0 | 57–156 | ball:player ≈ 1–2.6× |
| Lob pass | 12–18 | 7–10 | | solve carry from table 4.2 |
| Shot (hold 0.12→0.6 s) | **18 → 32** × stat | 1.5 → 4.0 | 128–227 | full shot crosses the 45 m screen in about 1.6 s |
| Volley | ×1.1 shot | from the ball | | ±6° spread |
| Header | 14–20 | −1 … +3 | | aim = stick / goal |
| Chip | 10–16 | 9–13 | | |
| Clearance/hoof | 22–24 | 10 | | about 32 m carry |
| Throw-in | 9–16 | 2–4 | | |
| Keeper throw / punt | 14 / 24 | 3 / 11 | | |
| Dribble touch (loose) | 0.4 × player speed impulse | 0 | | only on reverse turns |
| Tackle knock-away | 8–12 | 0–1 | | rotated toward the stick ±60° |

### 4.4 Aftertouch
| Param | Value |
|---|---|
| Window | **0.30 s** (18 frames at 60 Hz). KO2 = 15 frames at 50 Hz [src] |
| Weight | `w = 1 − t/0.30` (earlier = stronger, SWOS [src]) |
| Curl build rate | 6 /s → max spin about 0.9 (clamped ±1) |
| Curl lateral accel | 11 m/s² × spin × |v|/25 |
| Lift (pull back) | 40 m/s² × w (≈ +6 m/s vz max), speed −25% × w |
| Dip (push forward) | 25 m/s² × w, floor vz −1, speed +10% × w |
| Ground spin factor | 0.5 |
| Difficulty multiplier | 0.6 / 1.0 / 1.4 |
| Penalty multiplier | 0.5 |

Rough results [est]: a full-power shot with full side input in the first frames bends **5–6 m** over a 25 m flight. A pass bends 2–3 m. That is enough to wrap around a wall from 20 m.

### 4.5 Keeper
| Param | Value |
|---|---|
| Move speed | 6.5 m/s |
| Reaction | 0.18 s (Easy 0.26 / Hard 0.12) |
| Dive speed / max reach | 7.5 m/s / 2.8 m + 0.9 m body |
| Dive duration / ground time | 0.5 s / 0.6 s |
| Catch prob | `clamp(1.2 − v/30 − |off|/3, 0.1, 0.95)` |
| Parry speed | 0.5 × v, 30–70° outward |
| Jump catch height | 2.9 m |
| Rush-out trigger | dribbler < 16 m, no defender closer |
| Hold before auto-release | 3 s |

### 4.6 Rules and flow
| Param | Value |
|---|---|
| Half length | 2.5 real min (options 1.5 / 2.5 / 4 / 5) |
| Game-clock rate | 45 / halfSeconds |
| Set-piece max dead time | 3 s (auto-take after 4 s for humans) |
| Goal freeze | 2.5 s (+ replay 6 s optional) |
| Wall distance / size | 9.15 m; 4/3/2 players by distance <20/<25/<30 m |
| Offside | off (option) |
| Foul base chance | 0.15 (see 2.8), referee ×0.7/1.0/1.3 random per match |
| Yellow / red severity | > 1.2 / > 1.8 |

### 4.7 Camera (mechanics side, for the camera/render agent)
- Follow the ball with a look-ahead of `ball.v × 0.35 s`. Critically-damped spring with ω = 4 /s, max camera speed 40 m/s.
- Clamp to the pitch bounds plus 4 m of run-off. The ref shows run-off below the goal line (y 239→256 ≈ 3.2 m visible), so clamp with the goal visible.
- Snap the camera to integer framebuffer pixels **after** smoothing, to avoid shimmer.
- Optional mini-map/scanner (Tehkan, Kick Off 2): 1 px per 2 m, so 34 × 53 px, in a corner. [src]

---

## 5. Implementation notes for builders
- **Determinism (for netcode):** fixed 60 Hz step and seeded PRNG (one per match, consumed in a fixed order). No `Math.random` in the sim. Use float math in one code path only. Inputs per tick per player are 1 byte (8-way dir + fire), which is ideal for lockstep/rollback.
- **Data-driven:** put all of section 4 in `data/tuning.json` (or a JS module) with these names. Give the dev overlay live sliders.
- **Order per tick:** input → aftertouch update → player intents (AI/human) → player kinematics → tackles/kicks → ball integration (substep 2× at 120 Hz for bounce accuracy) → collisions (posts, players, net) → rules (out, goal, fouls) → camera.
- **Animation hooks** (for the anim agent): run cycle rate = speed / 2.6 m per stride (≈ 3.3 strides/s at top speed); kick wind-up frames tied to hold time; slide, dive, header jump, fall, celebrate, throw-in, keeper hold/throw/punt.
- **Tests (`node --test`):** check the roll and flight tables against section 4.2 within ±5%; aftertouch bend ≈ 5 m; pass-speed formula arrival ≈ 3 m/s.

---

## 6. Uncertainties and gaps
- No primary source was found for SWOS internal constants (player and ball speeds in px/frame, aftertouch frame count). The reverse-engineering projects (zlatkok/swos-port, benbaker76/SWOS-RE, OpenSWOS) are on GitHub, which is outside the allowed hosts, so they were not read. All speeds here are tuned estimates, not SWOS-exact.
- SWOS offside: believed absent [mem]. ISS is confirmed to have none.
- SWOS keeper control after catching: [mem].
- Kick Off 2's base kick-strength rule conflicts across sources (hold vs random). It does not matter for our design.
- The SWOS tactics grid size (35 zones) is [mem]. Our 5×7 grid is a design choice anyway.
- en.wikipedia.org was reachable by `curl ...action=raw` but **not** via the WebFetch tool (DNS failure). MobyGames is behind a Cloudflare JS challenge (not readable by curl).

## 7. Sources
- [W-SWOS] https://en.wikipedia.org/wiki/Sensible_World_of_Soccer (raw wikitext fetched)
- [W-SS] https://en.wikipedia.org/wiki/Sensible_Soccer
- [W-MPS] https://en.wikipedia.org/wiki/MicroProse_Soccer
- [W-TWC] https://en.wikipedia.org/wiki/Tehkan_World_Cup
- [W-KO] https://en.wikipedia.org/wiki/Kick_Off_(series)
- https://en.wikipedia.org/wiki/Goal!_(video_game) (Jaleco Goal!: modes only)
- SWOS original manual (via search snippets): http://worldofstuart.excellentcontent.com/swos/manual3.htm ; SWOS 96/97 manual: https://www.abandonwaredos.com/docawd.php?sf=sensibleworldofsoccermanual.txt&st=manual&sg=Sensible+World+of+Soccer+96/97&idg=3299 ; https://www.lemonamiga.com/doc/sensible-world-of-soccer/1416
- SWOS Xbox 360 FAQ (aftertouch on passes, 45–90° tip): https://gamefaqs.gamespot.com/xbox360/935845-sensible-world-of-soccer/faqs/51406
- SWOS PC FAQ (slide tackle): https://gamefaqs.gamespot.com/pc/581640-sensible-world-of-soccer-96-97/faqs/24014
- Sensible Soccer 2006 tips (headers/volleys, keeper, corners): https://www.sensiblesoccer.de/forum/sensible-soccer-2006/1445-sensible-soccer-2006-hints-amp-tips
- SWOS pitch size 520×642 px: https://sensiblesoccer.de/forum/swos-related/27189-swos-field-size
- Sensible Soccer men "12 pixels high": https://readonlymemory.com/?p=1024
- Match length options: https://www.amigareviews.leveluphost.com/swos.htm , https://www.amigareviews.leveluphost.com/sensisoc.htm
- ISS (no offside, foul outcomes): https://www.sega-16.com/2006/05/sensible-soccer-international-edition/
- [RD-KO2] Kick Off 2 aftertouch 15 frames, Extra Time disk: https://retrodelights.co.uk/football/kick-off-2/
- [RG-KO2] Kick Off 2 pitch types, wind, half lengths: https://retrogames.biz/games/amiga/kick-off-2/
- Kick Off 2 manual (pass, before/after-touch, headers, keeper): https://www.lemonamiga.com/games/docs.php?id=924 , https://www.cheatbook.de/wfiles/kickoff2.htm
- Super Kick Off swerve: https://www.smspower.org/Reviews/SuperKickOff-SMS-SegaForce
- Goal!/Dino Dini's Soccer: https://everygamegoing.com/larticle/Dino-Dinis-Goal-000/31979 , https://www.mobygames.com/game/snes/dino-dinis-soccer
- Kick Off Revival reviews: https://godisageek.com/reviews/dino-dinis-kick-off-revival-review/ , https://www.thesixthaxis.com/2016/06/27/dino-dinis-kick-off-revival-review/
- Sociable Soccer reviews: https://www.thexboxhub.com/?p=137786 , https://godisageek.com/reviews/sociable-soccer-24-review/ , https://fullsync.co.uk/?p=69967
- AfterTouch Soccer: https://kickoffworld.itch.io/aftertouch-soccer , https://rawg.io/games/aftertouch-soccer
- Sensible-style aftertouch devlog (9 kicks, ½ s window): https://juanitogan.itch.io/sendit-soccer/devlog/202398/version-020-released-bending-it
- Reverse-engineering leads (not read): https://github.com/zlatkok/swos-port , https://github.com/benbaker76/SWOS-RE , https://github.com/benbaker76/OpenSWOS
- Reference image measurements: `ref/soccer_ref.png` (pixel analysis with PIL in this session).
