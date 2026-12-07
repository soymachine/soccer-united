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
| Gamepad | stick / d-pad, A = fire, B = B, Start = pause | |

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
- **Fire**: near a loose ground ball, this is a slide tackle. Near a ball in
  the air, it is a header or volley. Otherwise it switches player.
- **B**: switches player.
- **Keeper with the ball** (P1 controls him while he holds it): tap to throw,
  hold to punt.

## Scale settings

Two values control the scale of the game:
- `data/tuning/render.json` → `worldScale` (default **1.5**) sets the pixels per
  metre for the players, ball, goals and shadows. With 1.5 the players are about
  19 to 21 px tall.
- `data/tuning/gameplay.json` → `pitchScale` (default **4/3**) sets the pitch
  size: 68 × 110 m times the value, so about 90.7 × 146.6 m.

The pitch markings and goals stay at real size. `?scene=ref` and the style tests
always use the legacy scale (1 × 1). The design notes are in
`docs/tracking/DECISIONS.md` under D-U1-1.

## Project layout

`src/engine/` engine · `src/game/` rules, AI, HUD · `src/net/` netcode ·
`server/` optional signaling server · `tools/` dev and QA tools · `data/` teams,
animations, tuning · `docs/` research, design and tracking (`STATUS.md` is the
project state).
