# U56 — prompt for a new session: slimmer players and right-stick dribbles

> Paste this whole file as the first message of a new Claude Code session on the
> `soymachine/soccer-united` repo. Written 2026-12-21 at the end of U55 (v0.11.0 live).

---

You are continuing **Soccer United**, a 90s-style top-down pixel soccer game for the
browser, written from scratch: plain ES modules plus WebGL2, no runtime libraries and no build step.
The owner writes in Spanish. **Answer in Spanish.**

## Rules (read before you touch anything)

1. Read `CLAUDE.md` (hard constraints) and `STATUS.md` (global state) first.
   - Key constraints: no external runtime libraries, everything rendered procedurally,
     and do not edit `ref/`.
   - `FAL_KEY` lives in `.env`: never print, copy or commit it.
   - Use altered player names only, and no assets from existing games.
2. **Branch:** commit on the session's development branch and push there.
   **Never merge to `main` and never deploy (Firebase Hosting) without asking the owner first.**
   The current version is 0.11.0 in `src/version.js`. Bump it only when the owner approves a deploy.
3. **Tracking protocol:** when you finish a round, do the following.
   - Append one entry to `docs/tracking/CHANGELOG.md` (`## U56/<label> — <date>`, with bullets for
     what changed, why, how it was verified, and open issues).
   - Record each decision with its rationale in `docs/tracking/DECISIONS.md` as `D-U56-n`.
   - Add a `## U56 result` block to `STATUS.md` and update its `_Last updated_` line.
   - Write a short Spanish report under `docs/research/`.
   - Add a `tests/u56-*.test.mjs` file and list it in `nb.txt`.
   - Run `git checkout docs/tracking/rounds/U18/J3/` before committing: the suites rewrite it.
4. **The sim is deterministic at 60 Hz and rollback-netcoded.** Anything the sim reads must
   follow these rules:
   - it comes from the input frame or the sim state, never from wall-clock time or `Math.random`;
   - it is in the state hash, clone and codec if it is state;
   - it allocates nothing per tick.
   The renderer and anim (presentation) may use `Math.*` freely.
5. **Measure before you tune.** Use the existing probes in `tools/qa/`: `fun.mjs`, `realism.mjs`,
   `lowblock.mjs`, screenshots, and the pose inspector `src/scenes/poses*.js`.
   - The suites are `node --test` (non-browser plus browser tests). The known match-view failure and
     1 todo are pre-existing.
   - Golden hashes (`tests/sim.test.mjs`, `tests/ai.test.mjs`) only change if sim behaviour
     changes. Note why in the test's history comment.
6. **Owner principle (D-U55-0):** "realism" means on-pitch behaviour that enables tactics and
   strategies, more than simulation numbers matching reality. Probe bands are guards to report, not targets.
7. End each turn with **one** concrete question to the owner.

## Task A: slimmer, slightly taller player models

The owner wants the players' 3D models **somewhat slimmer and a little taller**.

- The character model is **v2**. The renderer comment says v2 is the default and `?model=v1` falls back.
  Check this first: `src/engine/render/renderer.js`, `src/engine/render/char-model.js` and the
  `_doc` in `data/model/body-v2.json` disagree about which model is the default.
- The single body definition is `data/model/body-v2.json`: part radii `r0`/`r1`, flattening
  `sx`/`sy`, and skeleton offsets such as `hipSide_rp`, `clavIn_rp` and `chestTopUp_rp`.
  It is compiled by `src/engine/model/body-v2.js` and the skeleton is derived in `src/engine/anim/skeleton-v2.js`.
- Three consumers share it:
  - the pixel pass `src/engine/render/passes/characters-v2.js`;
  - the 3D view `src/engine/render3d/match3d.js`;
  - the pose inspector `src/scenes/poses-ref3d.js`.
- Height lives in the rig / joint scale, not only in the radii. Check how the joint positions and
  the `rp` unit are produced. The animation clips in `data/anim` and the rest height must stay
  coherent: feet on the ground, ball contact points, and heading/keeper reach visuals.
- Rules for the change:
  - Prefer data changes in `body-v2.json` and the skeleton offsets over code.
  - Keep the 11-colour pixel look of `ref/soccer_ref.png`.
  - Do not change sim collision or reach, which are gameplay.
- Steps:
  1. Take before/after screenshots at deviceScaleFactor 1 for your own checks, and 2 for the owner.
     Shoot both the in-match camera and the pose inspector.
  2. Propose 2–3 variants, for example −10/−15 % girth and +5/+8 % height, as images.
  3. Ask the owner to choose, then ship the chosen one.
- Watch for:
  - silhouette readability at the small in-match pixel size: thin limbs may vanish below 1 px;
  - shadows;
  - the keeper's gloves;
  - hair volumes;
  - the v1 fallback still working.

## Task B: dribbles — inventory, then a right-stick trigger for gamepad

The owner could not try the dribbles and asks **which ones are integrated**. Answer that first
with a short table: move, how a human triggers it now (keyboard / pad / touch), what the CPU does,
and tuning. Then design and implement **triggering dribbles with the gamepad right stick**.

### What exists (verify in the code; this summary is from U55)

- `src/game/skills.js`, built in U16/R1, U17/R2 and U18/R3:
  - the moves: `SK.CUT`, `KNOCKON`, `DRAGBACK`, `STEPOVER` and `ROULETTE`, plus `BITE`, which is the
    defender biting on a stepover;
  - scripted and deterministic; act `'skill'`, with subtype `p.skill` (kind & 7, bit 3 = mirror);
  - cooldown `p.skCd` and sprint cost;
  - risk and advantage windows: `skillStealMul`, `skillAdvantage` and `skillDuel`;
  - `knockChase`.
- **Human trigger now:**
  - a **double tap of SPRINT** (within `gameplay.skill.tapWindow_s` = 0.25 s) with the ball at his feet;
  - the left stick at the second tap, relative to the run, picks the move via `skillPick`:
    - neutral → STEPOVER;
    - < `cutMin_deg` → KNOCK-ON;
    - cut range → CUT;
    - back diagonal → ROULETTE;
    - straight back → DRAG-BACK.
  - Code: `src/game/control.js` (around `canSkill` / `skillPick` / `startSkill`, ~l.315–350).
  - Touch: a small **D** button plays a synthetic SPRINT double tap (`src/engine/input/touch.js`, `dribActive` / `dribSpr`).
  - Pad: SPRINT = RT, so the double tap is RT RT.
- **CPU:**
  - `cpuSkill` in `src/game/ai/carrier.js` picks a move from the defender's distance, closing speed
    and lean and from the open side;
  - it runs through `skillIntent` (`src/game/ai/team.js`);
  - tuning is `gameplay.skill.cpu` in `data/tuning/gameplay.json`, and the rate is `ai.levels.<level>.skillRate`.
- Animations for the moves come from the view (`src/game/view/match.js` and the anim codes 48..63 in the snapshot).

### Right-stick design (proposal to confirm with the owner, then implement)

- `src/engine/input/gamepad.js` reads only `axes[0..1]`, the left stick, plus buttons. Ask the
  owner whether the right stick (`axes[2..3]`) is still free. L3 = LOOK is a button, not the stick.
- Idea:
  - with the ball at his feet in open play, a **flick of the right stick** (past a threshold, then
    back to centre, or a hold) starts a move;
  - the flick direction relative to the run picks it, reusing `skillPick`'s angular bands so the
    moves and tuning stay the same;
  - a click or a tiny flick could be STEPOVER;
  - one tap, no double-tap timing.
  - Keep the SPRINT double tap for keyboard and touch.
- **Netcode:** the input frame is 3 bytes (`src/game/state.js`
  `createInput` / `encodeInput` / `decodeInput`, `src/net/codec.js`):
  - byte 2 has spare bits beyond SPRINT and KEEPER;
  - encode a **skill request** there, for example 3 bits for none or the move direction relative to
    the run, or an absolute octant;
  - quantise it deterministically in the input layer (`src/engine/input/index.js`), not in the sim;
  - the sim (`control.js`) consumes it like the second tap;
  - add the field to the input codec tests and keep old frames decoding as "no request".
- Also do these:
  - an option in the CONTROLS screen (the pad remap from U24, `src/engine/input/index.js` map) to
    turn it on or off;
  - a test that a right-stick flick yields the same move and the same state hash as the equivalent SPRINT double tap;
  - a short visual check with a Playwright script that feeds a fake gamepad (`navigator.getGamepads` stub).
- Make the moves **easy to try**. For example, add an "academy" or practice scene with one
  defender, if one does not exist yet. Check `tools/qa` academies (U25) and `src/scenes/`.

## Deferred work (do NOT do it now, do not drop it)

These U55 follow-ups (see `docs/research/REALISM-U55-SIM.md`, `STATUS.md`) come after this round:
- a wall pass (one-two) with the forward who drags his defender out;
- the dropping forward turning when his marker does not follow;
- cut-backs from the byline;
- through balls into the low block still mostly cut out (72/130);
- runners arriving late.

Start by reading `STATUS.md`, then give the owner the dribble inventory and the Task A
variant images, each with one question.
