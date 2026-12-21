# U58 — prompt for a new session: owner's feedback on 0.13.0, then the deferred list

> Paste this whole file as the first message of a new Claude Code session on the
> `soymachine/soccer-united` repo. Written 2026-12-21 at the end of U57 (v0.13.0 live, main = 2d7081e).
> **Before pasting, fill in the "Owner's test notes" section below.**

---

You are continuing **Soccer United**, a 90s-style top-down pixel soccer game for the browser, written from
scratch: plain ES modules plus WebGL2, no runtime libraries and no build step. The owner writes in Spanish.
**Answer in Spanish, always.**

## Owner's test notes on 0.13.0 (the owner's own words; this is the main task)

<!-- PEGA AQUÍ TUS COMENTARIOS DE LA PRUEBA DE LA 0.13.0 (qué va bien, qué va mal, qué cambiarías) -->

-
-
-

<!-- FIN DE LOS COMENTARIOS -->

**Work order:**
1. For each note, find the cause in the code (and measure it if it is about feel or balance). Restate it in one
   line in your plan, with what you will change.
2. If a note is ambiguous, ask once with concrete options. Do this before building, not after.
3. Fix them in the order the owner wrote them. After that, the deferred list at the end (only if the owner asks).

## Rules (read before you touch anything)

1. **Read first:** `CLAUDE.md` (hard constraints), then `STATUS.md` (global state: read the `U57 result` block),
   then `docs/research/U57-CAMBIOS-JUEGO.md` (what 0.13.0 changed, in Spanish).
   - No external runtime libraries. Everything is rendered procedurally. Do not edit `ref/`.
   - `FAL_KEY` lives in `.env`: never print, copy or commit it.
   - Use altered player names only, and no assets from existing games.
2. **Branch:** start from `main`, which holds 0.13.0 (2d7081e or later). First check with
   `git log --oneline -3` and `grep GAME_VERSION src/version.js` (it must say 0.13.0). If the checkout is older,
   run `git fetch origin main` and base your work on it. Commit on the development branch that this session's
   system instructions name (`claude/...`), and push only there.
   **Never merge to `main` and never deploy (Firebase Hosting) without asking the owner first.**
   The current version is 0.13.0 in `src/version.js`. Bump it only when the owner approves a deploy (0.13.x for fixes
   and tuning, 0.14.0 for new features). Deploy with the Firebase MCP tool (`firebase_deploy` with only `hosting`).
   After a deploy, verify live: version.js, `/.env` returns 404, and a match plays without console errors.
3. **Tracking protocol:** when you finish a round, do the following.
   - Append one entry to `docs/tracking/CHANGELOG.md` (`## U58/<label> — <date>`, with bullets for what changed,
     why, how it was verified, and open issues).
   - Record each decision with its rationale in `docs/tracking/DECISIONS.md` as `D-U58-n`.
   - Add a `## U58 result` block to `STATUS.md` and update its `_Last updated_` line.
   - Write a short Spanish report under `docs/research/`.
   - Add a `tests/u58-*.test.mjs` file and list it in `nb.txt`.
   - Run `git checkout docs/tracking/rounds/U18/J3/ docs/tracking/rounds/scratch/` before committing: the suites
     and `fun.mjs` rewrite them.
4. **The sim is deterministic at 60 Hz and rollback-netcoded.** Anything the sim reads must follow these rules:
   - it comes from the input frame or the sim state, never from wall-clock time or `Math.random`;
   - it is in the state hash, clone and codec if it is state;
   - it allocates nothing per tick.
   The renderer, director, HUD and anim may use `Math.*` freely.
   - A new phase / act / snapshot bit means bumping PROTO in `src/net/room.js` (now 12) and
     `tests/critic-b3-net.test.mjs`.
   - Snapshot spare bits: players 0–6 flag bits 6–7 carry the host input; the referee stream uses the anim byte
     bits 6–7 of all players plus the flag bits of players 7–12; player 21's flag bits 6–7 hold the 'out' kind.
     Players 13–20 are still free.
5. **Measure before you tune.** Use the probes in `tools/qa/`:
   - `fun.mjs --matches 60 --tactics equilibrado` (AI v AI);
   - `u22-feel.mjs` (passes / receptions);
   - `u57-fk-setup.mjs` (free kicks);
   - `u57-offside-replay.mjs` (browser);
   - `realism.mjs --sim` (SIMULATION).
   Fun bands: goals ≥ 0.7, ≤ 28 s per shot, saves ≤ 0.82. 0.13.0 measured goals 1.12, 20.8 s per shot, saves 0.74.
6. **Suites:** `node --test tests/*.test.mjs` (about 20 min with `--test-concurrency=4`).
   - Known failures: `match view` (pre-existing), and the room browser test "sub lands at a dead ball", which only
     times out under parallel browser load (it passes alone).
   - 3 todos are pre-existing.
   - Golden hashes (`tests/sim.test.mjs`, `tests/ai.test.mjs`, `tests/u21-match-rules.test.mjs`) change only if sim
     behaviour changes. Re-record them and note why in the test's history comment.
7. **SIMULATION mode** keeps its own calibration in `data/tuning/gameplay.json` `simulation.overlay`. When you add a
   gameplay knob to arcade, decide whether SIM gets it. U57 set every new knob to neutral there: power ×1,
   `outRun_s` 0, `fkSetupWait_s` 0, `fkBox` / `fkZone` null.
8. **Owner principle (D-U55-0):** "realism" means on-pitch behaviour that enables tactics, more than matching
   numbers.
9. End each turn with **one** concrete question to the owner.

## What 0.13.0 changed (so feedback can be mapped to code)

| # | Change | Where / knobs |
|---|---|---|
| 1 | The ball rolls on for 3 s after going out (phase `'out'`), with boards at 2.5 / 3.5 m | `rules.js` `awardOut`, `match.outRun_s`, `outBoard_m`, `outBoardBounce` |
| 2 | Team-mate ground passes are cushioned (31 % → 85 % controlled at the first reach) | `actions.js possession`, `dribble.trapGround_mps` 9 |
| 3 | Offside replay: held 1.8 s on the pass, with the line and PASS / OFFSIDE marks; camera between both players, zoom out if needed (the zoom path has not been seen in a browser yet) | `director.js`, `hud.js drawOffside`, `scenes/game.js replayZoom`, `camera.replay.offside` |
| 4 | Free kick-off: Y / B / SHOOT | `control.js`, `actions.restartKick`, `controls.freeKickoff` |
| 5 | B = slide tackle, X = header / volley only (single-player mode unchanged) | `control.js`, `controls.tackleOnB` |
| 6 | Free kicks near the box: box runners, marking, zones, a 4 s CPU set-up wait | `ai/setpiece.js`, `ai.setPieces.fkMark/fkBox/fkZone`, `match.fkSetupWait_s` |
| 7 | FIRE without the ball switches on the press; cooldown 0.1 s | `control.js`, `controls.instantSwitch`, `ai.switching.cooldown_s` |
| 8 | Radar colours fixed: grass green, own team white, rivals orange | `hud.js RADAR_RGB` |
| 9 | +35 % power on shots, headers at goal, through balls and lofted free kicks (not penalties). Close near-post shots now go in 9 of 10 | `kicks.shot/header/thruPass.powerMul`, `kicks.loftPass.freeKickMul` |

## Deferred (keep; do only if the owner asks)
- A wall pass (one-two) with the forward who drags his defender out.
- The dropping forward turning when his marker does not follow.
- Cut-backs from the byline.
- Through balls into the low block, which are still mostly cut out (72/130).
- Runners arriving late from deep.
