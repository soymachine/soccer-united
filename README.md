# Soccer United

A fast 90s-style top-down pixel soccer game for the browser. It has local play
against the CPU, local 2-player, and online play by room code. The engine,
renderer, physics, animation and netcode are all in this repo. There are no
runtime libraries and no build step.

## Run it

```sh
node tools/qa/serve.mjs          # static server; it prints the URL (add a port as an argument if needed)
```

Open the printed URL (`/index.html`) in a WebGL2 browser. The title screen leads
to the menus and then a match.

Useful query parameters:
- `?go=match` goes straight into a match against the CPU.
- `?go=match&p2=1` starts a local 2-player match.
- `?scene=match&cpu=1` shows CPU vs CPU (QA).
- `?profile=legacy` switches to the old small scale (110 m pitch, 13-px players).

Tests: `node --test`. QA tools: `tools/qa/README.md`.

## Controls

| | P1 | P2 |
|---|---|---|
| Move | Arrows | WASD |
| Fire / pass (A) | Space | F |
| Shoot (X) | X | H |
| B: lofted pass / switch | Z | G |
| Y: through pass / switch (U9) | C | T |
| Sprint (hold, U10) | Left Shift | J |
| Keeper: take / leave the goalkeeper (U11) | V | K |
| Pause | Esc / P | Esc / P |
| Zoom in / out (in play) | `+` / `-` (also numpad), mouse wheel, trackpad pinch | same |
| Gamepad | stick / d-pad, A = pass / fire, X = shoot, B = lofted pass, Y = through pass, LB / RB = switch, RT (R2) = sprint (hold), LT + RT together = keeper (U11), Start = pause | |
| Touch (U9, U10, U11) | left stick, right buttons A (pass / fire), B (lofted / switch), X (shoot), Y (through / switch), S (sprint, hold), small G (keeper, when it fits the screen) | |
| Squad / tactic screen | ↑↓ row, ←→ change, Enter/Space = fire, Q / E / Tab = tab, Y = auto line-up, P = play, Esc = back | pad: LB/RB tab, Y auto, Start play |
| Squad board (U6) | mouse / finger: drag a player onto another (swap, or bench → starter = sub); keys / pad: FIRE pick, ↑↓ target, FIRE drop, Esc cancel | |
| Player orders (U6) | TACTIC → PLAYER ORDERS ▶ (or tap a shirt), arrows move between shirts, FIRE opens his panel, ←→ change an order | |
| Ball physics (U6) | OPTIONS → BALL PHYSICS: ↑↓ slider, ←→ value (or drag the bar), Y reset | |

On touch screens, pinch with two fingers (not on a control) to zoom.

**Remapping keys (U8):** OPTIONS → CONTROLS shows a KEYBOARD table: one row per action and one
key cell for P1 and for P2. Pick a cell with the arrows, press FIRE, then press the new key (Esc
cancels). A key that already belongs to another action is swapped with it, so no key drives two
actions. Esc, P, Enter, Backspace, Tab and the zoom keys cannot be bound. RESET KEYS restores the
defaults. The keys are saved in the browser (`localStorage` `su.keys`). HOW TO PLAY (on the same
screen) holds the help text.

**Online co-op (U8):** PLAY → ONLINE: CO-OP ROOM creates a room where host and guest play on the
same team against the CPU. On the team screen the host picks your team and the guest picks the
CPU team. Each player controls a different player: a switch never takes the partner's player, and
a restart or a keeper catch goes to one of you. The host sets the team's tactics.

**Player switch (U8):** a tap of FIRE (or B) without the ball switches to the team-mate who reaches
the ball first (the moving ball's path counts, not only the distance). With the stick held, mates
in that direction from your player are preferred.

**Online (U7):** both players use the P1 controls (arrows, Space, X, Z, C, Left Shift), and each side picks its
own team on the team-select screen. The pause menu opens only at a dead ball (ball out, foul,
goal, kick-off). A press during play arms it for the next stoppage. The match stays frozen until
both players have left the pause menu.

**SHOOT key (U7; U9 adds the power + height bar, below):** with the ball, hold to charge and release to kick along the stick. Near goal
and aimed at it, this is a shot; otherwise it is a hard pass along the ground. It is never a tap
pass. Without the ball, SHOOT slides at once (a header when the ball is in the air within reach).

### With the ball (U9: one button per kind of kick)
Each held button fills a **charge bar** under your player (25 px, white zone ticks at a third and
two thirds). U10: the bar fills in **0.55 s** (`controls.barTime_s`, was 0.9 s) and its colour shows
the zone it has reached: **white** below the first tick, **yellow** between the ticks, **red** past
the second. Release to kick; a full bar kicks by itself 0.25 s after it is full
(`controls.barHoldFull_s`). Only one bar charges at a time. **While a bar charges your player runs and
turns exactly as without it** (U10: no slow-down, no wind-up pose); the kick goes along the stick (or
your facing) held at the release.
- **A / FIRE (press)**: an **instant short pass**, no bar. It goes to the team-mate inside ±45° of
  the stick (or your facing) chosen as before (dead ahead and a clear lane win), struck so that it
  **arrives at about 14 m/s** (`kicks.pass.human.arrive_mps`). Nobody in the cone: a medium ground
  ball along the stick. Pressing A while our pass comes to you queues a first-time pass.
- **SHOOT (X) (hold)**: the bar is **power and height** together. Released early it is a low, hard
  ground shot; the middle zone rises to about bar height; the end (red past the HIGH tick) is a high
  shot that can go over. U10: shots are struck harder (27 to 35 m/s over the bar, was 24 to 32). Away from goal the same bar is a driven pass along the stick.
- **B (hold)**: a **lofted pass**. The bar sets the distance (14 to 55 m). It goes to the team-mate
  in the stick direction whose distance is nearest that, and lands just ahead of his run; with nobody
  there it lands at that distance along the stick.
- **Y (hold)**: a **through pass** along the ground. The bar sets how far ahead of the runner
  (3 to 18 m) it is played; the most advanced mate in the stick direction gets it, paced so that he
  meets it at full speed, and he runs onto it by himself.
- **Aftertouch** after a kick still works (stick back = lob / dip, 90° = curl); the direction you
  were holding when you released counts as neutral until you move the stick.
- **Control follows your pass (U6)**: any pass with a receiver makes him your player on the kick.
- **SPRINT (hold, U10)**: Left Shift (P1) / J (P2) / pad RT / touch S. While you hold it and move,
  your player runs faster: × 1.2 at pace 5, + 0.02 per pace point (pace 9 ≈ × 1.28, pace 2 ≈ × 1.14),
  with or without the ball (you keep it: the dribble lead is shortened so the faster ball stays at your feet). Each player has his own **sprint
  energy**: about 3.5 s of sprinting empties it, and it refills in about 5.5 s once you let go (slower
  when the player is tired). With no energy left SPRINT does nothing until it refills. Sprinting also
  costs more of the long-term match stamina. A small gauge under your player (slot colour, red when
  empty) shows the energy while it is not full. CPU players do not sprint. Tunable under
  `?debug=true` → DEBUG → SPRINT (`gameplay.player.sprint`, `dribble.sprintLead_m`).
- The pre-U9 layout (tap FIRE = pass, hold = driven kick) is kept behind
  `gameplay.json controls.passOnPress = false`.

### Without the ball
Fire does two things, told apart by how long you press it (U4):
- **Tap fire** (released within **0.18 s**): control **switches to the team-mate
  nearest the ball**, not counting the player you control. If you are already
  the nearest, it goes to the next nearest, so every tap switches. A second tap
  within 0.3 s of a switch does nothing; nothing ever switches by itself while
  you defend.
- **Hold fire** (still pressed after 0.18 s): your player **slide-tackles at
  once**, along the direction you hold. With no direction held, he slides at the
  ball if it is within 7 m and not your team's, otherwise along his facing. You
  do not have to release the button. A hold that starts while your player is
  still finishing a kick counts from the end of the kick.
- **Ball in the air** within reach (0.4 to 2.4 m high, within 2.5 m): pressing
  fire heads or volleys it at once.
- **B, Y, LB, RB**: switch (same pick as the tap).
- **NEXT marker (U9)**: a small blinking arrow over the team-mate a switch would give you now
  (it follows the stick).
- **Keeper with the ball** (P1 controls him while he holds it): tap to throw,
  hold to punt. He throws by himself after 3 s.
- **KEEPER button (U11)**: see "Controlling the goalkeeper" below.
- During a foul, a send-off or the walk back to the free kick, input is
  ignored.

### Controlling the goalkeeper (U11)
Press **KEEPER** (P1 **V**, P2 **K**, remappable in OPTIONS → CONTROLS; pad **LT + RT together**;
touch: the small **G** button when the screen has room for it) to take control of your goalkeeper,
in open play or at the other team's set piece (not while your team has the ball: you stay on the
carrier). The usual marker sits over him. Press KEEPER again, or **Y / LB / RB**, to go back to the
outfield player a switch would give you. A team-mate winning the ball, a set piece your team takes,
or the keeper's own throw / punt also hands control back to the outfield.

While you control the keeper without the ball:
- **Stick**: move him. He stays inside his penalty box (a push across its edge does nothing).
- **A / FIRE (press)**: **low dive** (along the ground, catches balls up to 0.75 m,
  `gameplay.keeper.lowDiveZ_m`) in the stick direction, at the ball with the stick neutral.
- **B (press)**: **mid-height dive** (catches balls from 0.3 to 1.9 m, `midDiveZ_m`), same direction rule.
- **SHOOT (hold)**: rush out at the ball.
- He never dives by himself while you control him, but a ball that reaches him standing is still
  caught or parried as usual. If you control an outfield player when the opponents shoot, the CPU
  keeps goal exactly as before.
- With the ball in his hands: tap A to throw, hold A (or press SHOOT) to punt, as before.

**CPU keeper (U11):** he comes off his line for a loose ball or a through ball he reaches before every
opponent inside his box (`ai.keeper.claim*`), rushes a carrier inside the box (`rushBox_m`, always in the
six-yard box) and dives at his feet from close range (`smotherDist_m`; the smother wins the ball, or
rarely gives a penalty: `gameplay.keeper.smother*`). Low shots straight at him are judged on their
closest approach to his body (`offLookMax_m`), so they no longer slip through. Tunable under
`?debug=true` → DEBUG → KEEPER BOX.

**Who a switch picks (U9, `ai.json switching.mode = "action"`):** the mate with the lowest score,
where the score is his time to the ball; when we defend, a mate between the ball and our goal gets
up to `goalSide_s` (1.0 s) off and one behind the play pays `behind_sPerM` (0.1 s) per metre (capped
at 25 m). The stick adds `stickBonus_s` × cos toward mates in its direction. `mode = "ttb"` is the
U8 pick (time to the ball only).

### When control switches by itself
With OPTIONS → SWITCH: **MANUAL** (default) control never changes on its own while the other team
has the ball. **ASSISTED** adds one case: the tick the ball comes loose from a player (an opponent's
pass or shot, a tackle), control moves to the best-placed mate if your stick is not pushed hard,
your last switch is 0.6 s old, you are not near the ball, the ball is not our own pass, and he scores
clearly better (`assist*` keys in `ai.json switching`). Otherwise control moves
automatically only in these cases:
- You pass to a team-mate: he is yours from the kick (U6, above).
- A team-mate gains the ball: he receives a pass, wins a tackle, or the keeper
  catches it.
- Your team takes a set piece: you get the taker.
- Your keeper releases the ball: you get the team-mate nearest the ball.
- Your player is sent off: you get the team-mate nearest the ball.

Rules and thresholds: `gameplay.json controls.tapMax_ticks` (the tap/hold
split with the ball, 9 ticks = 0.15 s), `controls.tapNoBall_ticks` (without the
ball, 11 ticks = 0.18 s) and `data/tuning/ai.json switching` (`tapAlways`,
`cooldown_s`). The decisions are D-U3-game-1, D-U3-fix-game-5, D-U4-game-0,
D-U4-fix-game-1 and D-U4-fix-game-2.

### Fouls, cards and send-offs (U4)
After a foul the referee whistles and play stops for a few seconds:
- Everyone else stops and watches. A sliding tackler finishes his slide and
  gets up. The fouled player falls, lies on the pitch and gets up.
- With a card, the referee runs to the offender, faces him and raises the card
  (the banner names the player). The camera keeps both of them in view.
- After a red card, the player runs off the pitch (8 m/s) by the nearest way
  out: a touchline, or the goal line beside the goal. Play stays stopped, and
  the camera follows him until he is off, then pans back to the ball.
- Then everyone walks or jogs back to the free-kick positions (taker, wall,
  markers), and the free kick or penalty is taken. Your taker can kick as soon
  as play restarts (or it is taken for you after 4 s); a CPU taker waits about
  1–1.5 s.
- Typical dead time from the whistle to the kick on the LARGE pitch: about 5 s
  with no card, 8–9 s with a yellow, 11–13 s with a red.

### Squad, tactics and offside (U5)
After CHOOSE TEAMS each human side gets a **SQUAD / TACTIC** screen (vs CPU:
you; local 2P: P1, then P2; online: the host's side). Press **Start / P** on
CHOOSE TEAMS for a quick start with your last saved tactic.
- **SQUAD** lists all 16 players with their **internal stats** (0–10, one
  coloured digit per column; yellow ≥ 8, grey ≤ 4): SPD speed, SHT shooting,
  PAS passing, TCK tackling, END endurance, HEA heading, DRI dribbling, POS
  positioning, VIS vision, then **OVR** (his best role fit, so a keeper's OVR
  is his keeping; GK keeping itself is in the panel below). The panel below shows the selected
  player's stats as bars with what they mean in the game (e.g. `9.5 M/S`,
  `REACH 2.6 M`); POS and VIS only steer the players the computer moves
  (`AI ONLY`). ROLE is the job of his slot (e.g. CB, IFB inverted full back,
  REG playmaker, POA poacher), FIT his suitability for it (%), BEST his two
  best roles. Fire on two players swaps them (starter ↔ starter or bench);
  ←/→ changes a starter's role; Y (pad Y, touch AUTO) picks the best eleven
  for the roles.
- **TACTIC**: a **preset** (BALANCED, HIGH PRESS, SMOTHER, MID BLOCK, LOW
  BLOCK, PARK THE BUS, POSSESSION, DIRECT PLAY, COUNTER ATTACK, TOTAL ATTACK;
  the data ids stay Spanish: equilibrado … ataque-total), the formation and 8 controls: BLOCK (low … high block), LINE (HOLD /
  DROP / TRAP — the offside trap), PRESS, PRESS AT (where pressing starts),
  AFTER LOSS (regroup or counter-press 3 / 5 s), BUILD-UP (short / mixed /
  direct), TEMPO, WIDTH, plus AUTO ADJ (the tactic changes with score and
  time). Touching a control turns the preset into PERSONAL. The mini pitch
  shows the shape without the ball (dots), with the ball (rings), the
  defensive line and the press zone; FIT says how well your eleven suit the
  tactic and which player limits it; LINE / PRESS / POSS / LOW / CNT / AIR are
  the team's six profile indexes. Vs CPU the screen shows the tactic the CPU
  picked for its own squad.
- **In a match**: PAUSE → TACTICS opens the same screen (formation, preset,
  controls, swaps and substitutions; see U6 below). SQUAD shows each player's energy (NRG).
  APPLY AND RESUME (or P / Start) applies the change; the HUD shows
  `BRA: NEW TACTIC`. When a CPU team changes its plan by the score (PROTECT,
  CLOSE, CHASE, ALL IN, MAN DOWN / MAN UP) a short notice shows under the
  clock row.
- **Tactical view**: in the pause menu Q/E (pad LB/RB, touch: tap the hint)
  shows the whole pitch: both teams' players, each team's shape (dotted box)
  and back line (dashed, the line the rival is offside against), each
  team's tactic in words and the measured back-line height, shape length and
  width (metres on a 105 m pitch). Any key goes back to the pause menu.
- **Offside** is ON by default (OPTIONS → OFFSIDE; online the host's choice).
  A pass to a team-mate who is in the rival half, beyond the ball and beyond
  the second-last defender when the ball is played is whistled: `OFFSIDE` and
  a free kick to the defenders. Throw-ins, goal kicks and corners are exempt.
  The radar draws each team's offside line (in its shirt colour) while the
  ball is in play. The LINE: TRAP setting needs the rule on.
- **What each setting does, in numbers** (measured vs BALANCED, 40 CPU
  matches each, LARGE pitch; `docs/tracking/rounds/U5/U5.md`): HIGH PRESS
  holds the back line about 16 m higher and wins the ball high twice as often
  (6.5 vs 3.3 per match), and it lets in half the shots; LOW BLOCK sits 13 m
  deeper, keeps 39 % of the ball and wins 57 % of its recoveries in its own
  third; DIRECT PLAY makes 14 % fewer passes and 1.4× more long balls.
  The CPU picks its tactic from its players' stats (pace at the back → high
  line, passers → possession, fast forwards → counter, tall forwards →
  direct) and the rival's, and changes it by score and time.
- **How it works in the code** (Spanish, for tuning): every tactic setting,
  player role and player stat, and the CPU's choice rules, are described in
  `docs/ai/MOVIMIENTO.md` §12 "Tácticas"; the research is
  `docs/research/tacticas-modernas.md` and the design
  `docs/design/tactics.md`.

### Squad board, player orders, team editor, ball physics (U6)
- **SQUAD board**: the list is on the left, a tactics board on the right
  with each starter's shirt number, short name and role. **Drag** a player
  (mouse or finger; list row or shirt) onto another: starter ↔ starter swaps
  their positions, bench → starter brings him on. While dragging, the target
  ring and the FIT header turn **green** (the change fits better) or **red**
  (worse). Keyboard / pad: FIRE picks, ▲▼ moves the target (with the same
  preview), FIRE drops, BACK cancels.
- **In a match** (PAUSE → TACTICS → SQUAD) the same moves are swaps and
  **substitutions**: 5 subs per team (`SUBS LEFT n`), a substituted or
  sent-off player cannot come back, and only a keeper can go in goal. The
  HUD shows `BRA: 15 BEZERRA ON` / `BRA: 7 <> 9 SWAP` when the change is
  made (at the next stoppage if the ball is live). Online each side changes
  only its own team; the host checks every change.
- **Player orders** (TACTIC → PLAYER ORDERS ▶, or tap a shirt): pick a
  player on the board, then set his ROLE and his orders: MOVEMENT (e.g. a
  centre back's STEP OUT, a keeper's SWEEPER / STAY ON LINE), PRESSING and
  MARKING (keepers have movement only); each option has a one-line meaning
  in the panel. Players with orders show a small arrow. The team tactic
  (preset and controls) still applies to everyone.
- **Passing**: the receiver becomes your player as soon as you pass.
- **TEAM EDITOR** (PLAY → TEAM EDITOR): paste a Wikipedia link (or type a
  page title; pick the language and an optional year) and the game reads the
  page through the Wikipedia API from your browser (`origin=*`, one request,
  no server). Pages with several squads (World Cup squads) let you pick one.
  Stats are estimated from position, age, caps, goals and club; edit names,
  numbers, positions, the starting eleven, the ten stats, the formation and
  the kit, then SAVE. Saved teams stay in this browser (localStorage) and
  appear at the end of CHOOSE TEAMS, for friendlies vs CPU and online (the
  host sends them in the room setup). EXPORT JSON / CSV copies and downloads
  a team; PASTE A CSV OR TEAM JSON imports one. **Transfermarkt is not
  read by the game** (its terms forbid scraping): copy a squad table from it
  by hand and paste it, or type a CSV. Imported real names are your own
  local data; the shipped teams keep invented names.
- **Wikipedia import from the command line** (Node 22, no dependencies):

  ```
  node tools/teams/import-wiki.mjs "https://en.wikipedia.org/wiki/1986_FIFA_World_Cup_squads" --list
  node tools/teams/import-wiki.mjs "en:1986 FIFA World Cup squads" --squad Argentina --year 1986
  node tools/teams/import-wiki.mjs "es:Selección de fútbol de España" --squad 0 --csv
  ```

  It reads the page wikitext through the MediaWiki API (en and es squad
  templates such as `nat fs g player` / `Football squad player`, and squad
  tables), estimates the ten stats from position, caps, goals, age and club,
  guesses a formation and a kit (the shipped kit of the same country when
  there is one), and writes `data/teams-custom/<CODE>.json` (git-ignored; load
  it in TEAM EDITOR → PASTE). Behind a proxy set `NODE_USE_ENV_PROXY=1`. Be
  kind to Wikipedia: pass `--contact <your URL or e-mail>` (or
  `SU_WIKI_CONTACT`) for the User-Agent; replies are cached in
  `data/teams-custom/.cache/`, and a 429 / 503 makes it wait and retry. Use
  `--fixture <file>` to parse a saved API reply offline (tests use
  `tests/fixtures/wiki/`, whose player names are scrambled into invented
  ones).
- **Transfermarkt**: neither the game nor the CLI fetches it. Its terms of
  use forbid automated scraping (and the host is blocked from the build
  machine). Open the squad page yourself, copy the table and paste it into
  TEAM EDITOR → PASTE (`teamFromPaste` understands en/es position words and
  market values), or write a CSV (`num,name,short,pos,...`; EXPORT CSV shows
  the columns).
- **BALL PHYSICS** (OPTIONS → BALL PHYSICS): BALL SPEED, GRAVITY, AIR DRAG,
  GRASS FRICTION, BOUNCE and SPIN / CURL as multipliers of the tuned ball,
  with RESET (Y). The side view underneath flies a 20 m pass, a lob and a
  shot with the real ball model (your values over the grey defaults). Saved
  in this browser; changed in a pause it applies at once offline; online the
  host's values apply to both players.
- **Default ball (U6 retune)**: gravity 11 → 13 m/s² (lobs come down
  sooner; free lofted kicks keep their path and fly 1.087× faster), air drag
  0.010 → 0.008, rolling friction 0.36/0.9 → 0.33/0.85, human tap pass
  +2.5 m/s. A 20 m tap pass takes 0.93 s (was 1.07 s), a B lob hangs 1.38 s
  (was 1.49 s), a shot averages 33.8 m/s over 20 m (was 32.9). BALL SPEED
  also speeds up CPU kicks, so values far from 1 change the AI's balance.

### International Cup (cup round)
PLAY → INTERNATIONAL CUP. Pick one of 53 national teams (or RANDOM); 32 nations
are drawn into 8 groups of 4 (max 2 European teams per group, 1 from each other
region). You play your 3 group matches; the top 2 of each group reach the
single-match knockouts: Round of 16, quarter-finals, semi-finals, final. Other
matches are simulated. Knockout matches that end level go to extra time
(2 × 15 game minutes) and then a penalty shootout (5 kicks each, then sudden
death): you control the taker when you kick and your keeper when you defend
(the stick direction at the kick is the dive). From the cup hub you can PLAY or
SIMULATE your match and look at the groups, bracket, results and top scorers.
The cup is saved in the browser (localStorage) after every match; quitting a
match from the pause menu does not record it.

Squads are mid-2000s national teams with altered player names and ratings that
follow the real players' level (`tools/data/import-pes5.mjs`).

### International Cup co-op
- NEW CUP asks for 1 PLAYER, 2 PLAYERS CO-OP (P1 + P2 on the same nation; P2 uses
  WASD + F or a second pad) or ONLINE CO-OP. The hub has a PLAYERS toggle and an
  ONLINE CO-OP item that turns the current cup into a room.
- Online co-op: the host owns the cup (draw, results, save) and gets a room code;
  the friend joins with PLAY → ONLINE: JOIN ROOM and sees a read-only copy of
  the hub. The host starts each match; both play the user's nation vs the CPU,
  including extra time and penalties.
- In co-op shootouts P1 and P2 alternate as taker and as keeper.

### Debug settings (`?debug=true`)
Open the game with `?debug=true` (or `?debug=1`): PLAY and the pause menu get a
DEBUG item with 7 pages of sliders (players, shooting/passing, tackles, keepers,
CPU, ball physics, match). Changes apply live in offline matches and are kept in
the browser. They are off online (both peers must use the same tuning).
EXPORT copies or downloads a JSON patch of the changed values; apply it to the
shipped game with `node tools/data/apply-tune.mjs patch.json` (`--dry` to preview).
Without `?debug` nothing changes.

### Pose inspector (`?scene=poses`)
`?scene=poses` (or DEBUG → POSES with `?debug=true`) shows every animation clip
as a sheet of 8 facings × key frames, drawn by the real pixel pipeline. Tap a
cell for a large pixel view next to a smooth 3D reference of the same joints;
step frames, facings, angle (with the game's hysteresis), speed, kit and look.
REPORT DEFECT saves the case (note, joint positions, PNG crops) in the browser;
REPORTS → EXPORT JSON gives a file to send to the developers, IMPORT reopens one.
In a `?debug=true` match, pause → CAPTURE POSES saves every visible figure and
opens the inspector on them.

### Character model v2 (default; `?model=v1` for the original figures)
`?model=v2` draws players from a richer body: extra joints derived from the
16-joint animations (chest/waist, clavicles, wrists, neck, heel/ball/toe) and
stylised shapes from `data/model/body-v2.json` (tapered limbs, shaped torso,
sleeves, flared shorts, socks, boots). It works in the pixel game, in
`?view=3d&model=v2` and in the pose inspector (MODEL v1 / v2 / v1|v2 compare).
Since D-MV2-5 it is the default everywhere; `?model=v1` shows the original figures.

### 3D view prototype (`?view=3d`)
`?view=3d` draws matches with a smooth 3D renderer (own WebGL2 code,
procedural bodies driven by the same skeleton; `src/engine/render3d/`) instead
of the pixel view. Key C cycles the TV / TOP / LOW cameras (`?cam=top` to start
overhead). Menus and the HUD stay pixel. It is an exploration prototype.

## Pitch size and zoom

The game always fills the whole screen (any aspect ratio, portrait phones
included) with crisp, square game pixels:
- **ZOOM** (OPTIONS, or `+`/`-`, wheel, pinch in play) picks the integer pixel
  size, so it sets how much of the pitch you see. Zooming out shows more pitch
  with smaller pixels. The available levels depend on the screen (on 1920×1080:
  320×180 up to 960×540 game px visible). The default level shows about the
  classic 256 rows. A short ZOOM bar shows the level. It is saved in the
  browser and is local to each player online.
- **PITCH SIZE** (OPTIONS) is CLASSIC (68 × 110 m), MEDIUM (× 7/6), LARGE
  (× 4/3, the default, about 90.7 × 146.6 m) or HUGE (× 3/2, 102 × 165 m). The
  players, ball and goals keep their size. Online, the host's choice applies to
  both players (the guest's row shows `HOST: <size>`).
- **RADAR** (OPTIONS, ON by default since U4) is the mini-map in the bottom-right
  corner: all 22 players, the ball and the camera's view. Each team plays 11 v 11,
  but the view shows about 45 × 34 m of the pitch, so most players are off screen
  at any moment; the radar shows where they are.

Design notes: `docs/tracking/DECISIONS.md` D-U2-*.

## Scale settings

Two values control the scale of the game:
- `data/tuning/render.json` → `worldScale` (default **1.5**) sets the pixels per
  metre for the players, ball, goals and shadows. With 1.5 the players are about
  19 to 21 px tall.
- `data/tuning/gameplay.json` → `pitchScale` (default **4/3**) is the default
  pitch size: 68 × 110 m times the value, so about 90.7 × 146.6 m. The
  PITCH SIZE option overrides it per match.
- `data/tuning/render.json` → `zoom` bounds the zoom levels (cover range and a
  pixel-count cap).

The pitch markings and goals stay at real size. `?scene=ref` and the style tests
always use the legacy scale (1 × 1). The design notes are in
`docs/tracking/DECISIONS.md` under D-U1-1.

## Project layout

`src/engine/` engine · `src/game/` rules, AI, HUD · `src/net/` netcode ·
`server/` optional signaling server · `tools/` dev and QA tools · `data/` teams,
animations, tuning · `docs/` research, design and tracking (`STATUS.md` is the
project state).
