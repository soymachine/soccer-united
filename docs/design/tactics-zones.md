# Positions and zones per phase (U66)

What the user draws on the BOARD page of the SQUAD / TACTIC screen, and what the match does with it.

## 1. Model
Each outfield slot may have, for each phase (0 IN ATTACK = with the ball, 1 IN DEFENCE = without it):

| field | meaning |
|---|---|
| x, d | preferred spot (slot frame: 68 × 110 m, own right = +x, d from the own goal line) **with the ball on the centre spot** |
| x0..x1, d0..d1 | action zone, at least 10 × 14 m, holding the spot |
| freedom | NORMAL, HOLD (no runs, half the shift to the ball's side, no slack), ROAM (more shift, more slack) |
| effort | NORMAL (runs from 14 m away), HARD (from 6 m, with SPRINT), EASY (jogs until 34 m away) |

`state.zones[t]` = 176 small integers (`src/game/zones.js`), 1-based: 0 = not drawn = the formation decides, bit for bit
as before (checked: same hashes over 6 matches, arcade and SIMULATION). Hashed and sent only when drawn. FULL v13, PROTO 14.

## 2. In the match (`ai/shape.js`, `ai/roles.js`, `ai/team.js`)
- **Phase**: the side of the ball's owner, else of the pass receiver, else of the last touch (`ctx.znPh`).
- **Target** (`drawnTarget`): spot + the ball's displacement × `formations.follow`, then held inside the zone. The team
  settings (block, line, width, score bands) add their difference from the balanced team, so they still work on top.
- **Back line**: without the ball the drawn defenders (and whoever is drawn at their height) stay one line: goal side of
  the ball, box edge, trap and drop as before, from the drawn height. With the ball everybody stays onside.
- **Work outside the zone**: chasing costs 1.5 s more in the pick (0.6 s for a loose ball); no pressing, marking,
  doubling or coming short outside zone + 5..8 m. A carrier within 26 m of the goal, the receiver of a pass, blocks and
  covers ignore the zone.
- **Marking** goes by where he is drawn, not by his position: a winger or striker drawn back marks; a defender drawn high
  and wide makes the winger's runs.
- A human-controlled player is free. In PLAYER MODE the position aid shows the drawn target.

## 3. Consequences
They come from the match itself: distance between the two spots costs stamina, a man drawn back is not there for the
counter, a back line of three leaves the flanks. The board says so beforehand (`zoneAdvice`).

## 4. The board (`view/tac-board.js`)
Drag a player, the edges of his zone, or the ball (shows all eleven with the match's own code, `shape-preview.js`).
SHAPE puts the ten on a ready-made shape per phase (cheapest assignment). MIRROR, copy to the other phase, RESET, CLEAR.
MY TACTICS: four whole tactics on the device (`localStorage su.board`). The team's own save (`su.tac.<CODE>`) keeps the
drawing. A new formation clears it (the slots are others). Same page before a match, in the manager and in the pause.

## 5. Set plays (U67; `setplays.js`, `ai/setdraw.js`, `view/set-board.js`)
- Third tab of the board, SET PLAYS: our corner, their corner, our free kick (from 45 m to goal), their free kick (35 m: a wall).
  Per man: a spot and a job (takes it / marks a man / stands in the wall). Data after the zones in the same array (`ZN` 308; older
  arrays are padded by `upgradeZones`).
- Four ready plans per kind; the men are chosen by attribute (best header at the near post, best passer takes it). One line of
  advice says what a plan costs. Nothing drawn = the engine's own places.
- The kick waits up to 6 s for the men to arrive. Only while the ball is dead: from the kick on the normal AI decides.

## 6. CPU teams (U67; `cpu-plan.js`)
- From normal difficulty on, a CPU side draws: shapes by its style and men, set plays by its headers and passers; on hard, the
  full back stays home against a quick winger. Easy: nothing. Through `autoTactic` / `matchSetup` (`cpuPlan: false` = off).

## 7. Simulated manager matches (U67; `manager/plan.js`, `quicksim.withPlan`)
- `planOf` reads the saved tactic (formation, pressing, line, passing, risk, drawing, set plays), the eleven and the rival →
  factors for our goals and theirs, inside 0.8–1.25, with the reasons. Checked against the real engine: the same tendencies, no
  preset better at both ends, a balanced tactic exactly 1. Without a tactic the results are the old ones.
- Seen in the HUB (SIMULATE tip) and in the match report. CPU against CPU keeps the plain model.

## 8. Limits
- Throw-ins and goal kicks keep their own places. Not drawn men of a set play keep the engine's.
