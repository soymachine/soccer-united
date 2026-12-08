# tools/qa — QA tools (SYNTHESIS §6.1–6.3, §6.10)

All tools are zero-dependency Node scripts (plus Playwright/Chromium, Python with
numpy/PIL, and ffmpeg, which are preinstalled). Each one starts its own static
server (`serve.mjs`) on a free port and drives headless Chromium (SwiftShader by
default; `--gpu` skips the software flags). Output goes to
`docs/tracking/rounds/<round>/` (`--round`, default `scratch`).

| Tool | Command | Output |
|---|---|---|
| Static server | `node tools/qa/serve.mjs [port]` (`SU_ISOLATE=1` adds COOP/COEP for 5 µs timers) | — |
| Ref scene | `node tools/qa/refscene.mjs --round R [--score]` | `refcompare/render.png`, `render_x4.png`, `meta.json` |
| Scorer | `python3 tools/ref/score.py --img render.png [--meta meta.json] --out DIR [--prev old/score.json]` | `score.json`, `score.md`, `diff_x4.png`, `side_by_side_x2.png`, `crops/*` |
| Shots | `node tools/qa/shot.mjs --scene pitch --ticks 0,60 [--tape t.json] [--param k=v] [--check]` | `shots/<name>_t<tick>.png` (+ `_x3`) and `<name>_shots.json` |
| Video | `node tools/qa/shot.mjs --scene pitch --video --from 0 --to 300 [--every 2 --fps 30 --format gif]` | `shots/<name>.mp4` / `.gif` |
| Perf | `node tools/qa/perf.mjs [--seconds 60] [--prev old/perf.json]` | `perf.json` |
| Critic pack | `node tools/qa/critic-pack.mjs --round R [--prev-round P] [--perf-seconds 20] [--tests] [--net]` | `critic-pack.md`, `critic-pack.json` + all of the above |
| Character fitter (S2) | `node tools/qa/charfit.mjs global\|pose\|gp\|keys\|yaw [iters] [objs] --out fit.json` | `fit.json` ({ shape, rig, poses } to copy into render.json / ref-poses.js) |
| Motion sheets (B2 motion critic) | `node tools/qa/motion-sheet.mjs [--clips a,b] [--speeds clip=v,...] [--stepped 0] [--gif 0]` | `<clip>_sheet_x1/_x4.png` (8 facings × anim frames), `<clip>_main_x4.png/.gif`, `metrics.json` (G-buffer bboxes) in `docs/tracking/rounds/B2/motion/` |
| Motion metrics (B2 motion critic) | `node tools/qa/motion-metrics.mjs [--out f.json]` (Node only, <1 s) | drawn-px foot slide, kick contact (3-D and drawn), transition jumps (start/interior/end), hands vs head top, dive flight, lean head shift |
| Facings sweep (style critic) | `node tools/qa/facings.mjs --round R [--clips idle,run] [--classes 0,1,2]` | `style/facings.json` (body rows/px per clip·key·facing·height class, 1° flicker count per step) |
| Front end (S7) | `node tools/qa/front-shots.mjs [--round B3] [--scale 2]` | `S7-hud-menus/shots/NN_<screen>.png` (+ `_x2`), `front.json` (hud.md §5.2 marker rows vs ground, §5.3 arrow latency + box) |
| Font table (S7) | `node tools/qa/gen-font.mjs [--check]` | regenerates `src/engine/render/font5x7.js` from `docs/design/font5x7.txt` |
| Goal replay (S7) | `node tools/qa/replay-shots.mjs [--seed 11] [--video 1] [--scale 2]` | `B3/S7-camera-audio-replay/shot_{banner,rewind,replay,slowmo,return,kickoff_pan}.png` (+ `_x2`), `goal_x2.mp4`, `replay.json` (phase lengths, replayed-vs-live frame equality, camera modes) — a real CPU-vs-CPU goal |
| Audio render (S7) | `node tools/qa/audio-render.mjs` | `B3/S7-camera-audio-replay/audio/<voice>.wav`, `crowd_sequence.wav`, `audio.json` (peak/RMS per voice; bed < attack < roar) via OfflineAudioContext |

`node tools/qa/<tool>.mjs --help` prints the full usage from the file header.

## The engine hook these tools rely on

`src/main.js` publishes `window.__SU` (`window.__su` is accepted as an alias):
`{ ready, error, params, loop, scene, renderer, layout, T }`.

- `renderer.readLowRes()` → `Uint8Array(320·256·4)` RGBA, top-down (the exact P2 image).
- `renderer.passes` → names; the tools treat a missing `characters` / `props` /
  `shadow` pass as "feature not implemented" and report the dependent metrics as **n/a**.
- `loop.stepN(n)` and `scene.render(alpha, frameDt)` drive deterministic capture.
- Optional scene methods: `setCam(x, y)` (pitch), `setInputs([InputFrame, InputFrame])`
  (match scenes; used by tape `inputs`), `report()` (ref scene: e.g. which figures were n/a;
  copied into `meta.json`), `limits` (perf's camera pan).

### Hold mode (determinism)

`shot.mjs` and `refscene.mjs` open the page with an init script that queues every
`requestAnimationFrame` callback, so the real-time loop never runs. The sim is at
tick 0 when the scene reports ready; the tool steps it with `loop.stepN()` and
renders once with alpha 1. Same scene + seed + tape → byte-identical PNGs
(`shot.mjs --check` captures twice in separate pages and compares SHA-1s).

### Input tape

```json
{ "events": [ { "tick": 0, "type": "keydown", "key": "ArrowLeft" },
              { "tick": 45, "type": "keyup", "key": "ArrowLeft" } ],
  "inputs": [ { "tick": 0, "p": [ { "ang": 64, "mag": 15, "fire": false, "fire2": false }, null ] } ] }
```

`events` are dispatched as `KeyboardEvent`s on `window` before the step of that
tick; `inputs` go to `scene.setInputs(p)` (ignored with a warning when absent).

## Ref scene fixture (`data/refscene.json`)

The fixture describes `ref/soccer_ref.png` as engine data: camera `[73, 315]`,
grass tile offset `[7, 5]`, the bottom goal, the 11 figures (team, kit as base
palette indices, hair/skin ramps, pose clip + phase [interp], `face_rad` and
`yawStep`, root ground point in screen px / world px / metres, and the ref
bboxes) and the ball (ground point, 4×4 pattern). `score` holds the region
boxes the scorer uses.

**Scene contract for `?scene=ref`** (to be added to `SCENES` in `src/main.js` by
the render streams): load `data/refscene.json`, set `view.camPx = camPx`, draw the
goal(s), the figures (rootPx from `rootWorldPx`, yaw from `yawStep`, ramps from the
kit indices) and the ball, and expose `report()` → `{ figures: [{ refObj, status:
'ok'|'n/a', reason }] }`. Until it exists, `refscene.mjs` falls back to
`?scene=pitch&cam=73,315` (pitch only) and says so everywhere.

## Scorer metrics (`tools/ref/score.py`)

- **palette** conformity (must be 100%), **overall** exact.
- Per region: **grass** (ref grass outside figure/ball boxes and the goal block),
  **lines** (ref white/grey outside them: lines, spots, arcs), **dArc** (whole arc
  box + arc-pixel recall), **spot**, **goal** (rows 218–255, x 128–225; plus full
  rows), **shadow** (exact over the union of idx-7 pixels + IoU; keeper shirt box excluded).
- Per figure: bbox exact, silhouette IoU, shadow IoU (keeper: the shirt is idx 7,
  so its body is every non-grass pixel inside the body box).
- Colour histogram L1 (0 = identical).
- Thresholds (§8): grass/lines/arc/spot 100%, goal ≥ 90%, shadow IoU ≥ 0.75,
  sprites exact ≥ 70% and IoU ≥ 0.80 (round 1).
- `score.json` is deterministic (no timestamps): the same input gives identical
  bytes (tested in `tests/qa-tools.test.mjs`).

## Perf bench (`perf.mjs`)

Runs `?scene=match&bench=1&seed=1` (60 s AI vs AI) once S6/S7 add that scene;
until then it falls back to the pitch scene with a scripted camera pan. Budgets
come from `data/tuning/render.json → budgets` (§4.1): draws ≤ 20, sim p95 ≤ 1.5 ms,
render prep p95 ≤ 1 ms, GPU p95 ≤ 2 ms (n/a without the timer query; headless
SwiftShader has none), 0 allocations/frame (sync probe: `gc()`, 60 × step+render,
heap delta / 60, median of 7 windows; windows with a scavenge inside are rejected
because they under-report; `--alloc-slack` B tolerated).
`perf-chars.mjs` runs the same bench on `?scene=match&cpu=1` with all 22 players
drawn as animated characters (it installs a view hook until B3's view/match.js
exists) and adds per-pass allocation, draws per pass (characters must be 1) and
a 3× context-loss leak/restore check. In headless SwiftShader fps/GPU numbers are not
representative of real hardware.

## Tactics (U5)

- `tactics-metrics.mjs --n 40 --preset all` — each tactic preset v BALANCED with
  the same seeds (line height, team length, PPDA, recoveries by third, possession,
  passes, shots, offsides, stamina, points) and the §10.4 checks; `--auto` (the
  CPU's pick for the 24 teams), `--bands` (score-state changes), `--attr <name>`.
  `--difficulty hard` now loads the hard AI level (U5-verify).
- `u5-verify-frames.mjs --part squad,strip,offside,band,video` — real-game
  captures at the farthest zoom (×2, 1920×1080): squad/tactic screens, a frame
  strip of two presets at the same moment type + the pause tactical view, an
  offside-trap call, a CPU side changing plan when trailing, and a 25 s
  side-by-side video with a full-pitch schematic (`docs/tracking/rounds/U5/`).
