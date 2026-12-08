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
| Fire | Space / X | F |
| B (lob / switch) | Z | G |
| Pause | Esc / P | Esc / P |
| Zoom in / out (in play) | `+` / `-` (also numpad), mouse wheel, trackpad pinch | same |
| Gamepad | stick / d-pad, A = fire, B = B, Start = pause | |

On touch screens, pinch with two fingers (not on a control) to zoom.

### With the ball (one fire button)
- **Tap fire** (released within 0.15 s): a ground pass to the **nearest
  team-mate** inside ±45° of the direction you hold (or your facing if you hold
  none). A mate dead ahead wins over one at the edge of the cone, and a light
  check prefers a mate with a clear lane. If nobody is in the cone, the pass
  goes to the nearest mate within ±100° of the stick. A mate more than 90° off
  the stick is only chosen within 15 m.
- **Hold fire**: a driven kick **exactly in the direction you hold**. There is
  no auto-target. Power grows with hold time up to 0.6 s, where the kick fires
  by itself. Aimed at the goal from within about 34 m, it is a **shot**.
  Anywhere else it is a **strong pass** along the ground (28 to 35 m/s).
- **Lob after the kick**: right after a shot or strong pass, push the stick
  to the **opposite** direction within **0.45 s**. The ball lifts as a lob or
  chip, and the earlier you push, the higher it goes (about 8 m at once, about
  1.8 m near the end of the window). Tap passes do not lob.
- **Curl after the kick**: right after any pass or shot, push the stick
  **90° to one side** within **0.45 s**, for example kick north and then press
  east or west. The ball curls toward that side (about 3.8 m off line). The
  keyboard diagonal also works.
- **B**: a lob along the stick.

### Without the ball
- **Fire**, checked in this order:
  1. A ball in the air (0.4 to 2.4 m high) within 2.5 m: header or volley.
  2. The ball is on the ground, not your team's, and within **5 m**: slide
     tackle.
  3. A team-mate is nearer the ball: control **switches to the team-mate
     nearest the ball**. While you are within 7 m of the ball, he must be at
     least 1.5 m nearer than you. Beyond 7 m, any nearer team-mate takes over.
     A second press within 0.3 s of a switch does not switch again.
  4. You are already the nearest and within 7 m of a loose or opposing ball:
     you lunge (slide) at it. Otherwise nothing happens.
- **B**: switches to the team-mate nearest the ball.
- **Keeper with the ball** (P1 controls him while he holds it): tap to throw,
  hold to punt. He throws by himself after 3 s.

### When control switches by itself
Control never changes on its own while the other team has the ball. It moves
automatically only in these cases:
- A team-mate gains the ball: he receives a pass, wins a tackle, or the keeper
  catches it.
- Your team takes a set piece: you get the taker.
- Your keeper releases the ball: you get the team-mate nearest the ball.
- Your player is sent off: you get the team-mate nearest the ball.

Rules and thresholds: `data/tuning/ai.json switching` and
`gameplay.json controls.slideTriggerDist_m`. The decisions are D-U3-game-1 and
D-U3-fix-game-5.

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
