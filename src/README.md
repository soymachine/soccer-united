# src/ — module contracts (read this before building a stream)

Plain ES modules, no build step, no runtime dependencies. `index.html` loads `src/main.js`.
The build contract is `docs/research/SYNTHESIS.md`; this file documents the **APIs that exist**
so parallel builders can rely on them. Owner of the S0 modules: B1/S0-contracts.

## Global conventions

| Topic | Convention |
|---|---|
| World axes | metres; **x** across 0..68 from the left touchline, **y** along 0..105 from the TOP goal line (increases down the screen), **z** up |
| Ends | end 0 = top goal (y = 0), end 1 = bottom goal (y = 105). Team 0 defends end 1 in half 1; ends swap every half (`pitch.defendedEnd`) |
| Angles | radians, `0 = +x` (screen right), `+π/2 = +y` (screen down), i.e. `atan2(dy, dx)`. InputFrame `ang` is the same angle in 1/256 turns |
| Players | index 0..10 team 0 (0 = GK), 11..21 team 1 (11 = GK); `teamOf(i)` |
| World px | `px = SX·x`, `py = SY·y − SZ·z`; a metric value falls on pixel `round(S·v)` (`pitch.pxCol/pxRow`) |
| Determinism | `src/game/**` and `src/engine/physics/**` (and `src/engine/math/**`) must not use `Math.sin/cos/tan/asin/acos/atan/atan2/exp/log*/pow/hypot/cbrt/random` or `**`. Use `dmath` and `prng`. `tests/lint.test.mjs` enforces it; a presentation-only line may opt out with `// lint-allow: <reason>` |
| Tuning keys | unit suffixes: `_m _s _mps _mps2 _degps _deg _hz _perS _px _rp _ms`; no suffix = factor. `_doc`/`_*` keys are documentation |
| Allocation | hot-path helpers take an `out` argument and return it; constructors are for setup code |

## engine/math

### `dmath.js` — deterministic math (bit-identical in every engine)
Built only from IEEE `+ − × ÷`, `Math.sqrt` and exact helpers (fdlibm kernels). Error ≲ 1 ulp
(tests: max |err| ≈ 1e-16 for sin/cos; contract < 1e-6).
```js
import * as dm from './engine/math/dmath.js';
dm.sin(x) dm.cos(x) dm.tan(x) dm.sincos(x, out=[s,c])   // |x| < ~1.6e6 for full accuracy
dm.atan(x) dm.atan2(y, x) dm.asin(x) dm.acos(x)
dm.exp(x) dm.log(x) dm.pow(x, y) dm.cbrt(x) dm.sqrt(x) dm.hypot(x, y) dm.ldexp(x, k)
dm.wrapAngle(a) /* (-π, π] */ dm.angleDiff(a, b) dm.approachAngle(from, to, maxStep) dm.clamp(v, lo, hi)
dm.PI dm.TAU dm.HALF_PI dm.DEG dm.RAD
```
`sincos` without `out` returns a shared scratch array: copy the values before the next call.

### `prng.js` — mulberry32
```js
randU32(holder) rand(holder) randRange(holder, lo, hi) randInt(holder, n) chance(holder, p)
// holder = any object with a u32 `rngState` field, e.g. MatchState: rand(state) advances state.rngState
nextState(s) outputOf(a)            // raw step / output functions
seedFrom(numberOrString) → u32
mulberry32(seed) → { rngState, state, next(), float(), range(lo,hi), int(n), chance(p) }
```
The sim has ONE stream (`state.rngState`) consumed in fixed order. Presentation code (celebrations,
crowd) must use its own `mulberry32` instance, never the match stream.

### `hash.js` — FNV-1a
```js
fnv1a(bytes, h?) fnv1aString(str, h?) hashF64(values, h?) f64hex(x)
createHasher() → { u32(v) i32(v) int(v) q(v, scale) bool(b) str(s) bytes(a), value }
```

### `vec.js`, `mat4.js`, `oklab.js`
- `vec.js`: 2D/3D helpers on arrays with `out` params (`add2, sub2, scale2, madd2, dot2, cross2, len2, norm2,
  perpL2, clampLen2, lerp2, …3 variants`, `lerp, clamp, sign, easeInOut`). Safe for the sim (no transcendentals).
- `mat4.js`: column-major `Float32Array(16)`: `create, identity, copy, multiply(out,a,b), fromTranslation,
  fromScaling, ortho, fromBasis(out, ex, ey, ez, t), transformPoint, invert`. `fromBasis` is meant for the
  oblique world→px matrix in `render/projection.js`.
- `oklab.js` (uses dmath, so deterministic): `rgbToOklab, oklabToRgb, deltaE(rgb1, rgb2), srgbToLinear,
  linearToSrgb, q12(c), q12rgb, isQ12, hexToRgb, rgbToHex`. Colours are `[r,g,b]` 0..255.

## engine/core

### `loop.js`
```js
const loop = createLoop({ step(dt, tick), render(alpha, frameDt), hz = 60, maxFrame = 0.25,
                          maxStepsPerFrame = 30, now, raf, caf, keepRunningHidden = false });
loop.start() loop.stop() loop.pause() loop.resume() loop.stepN(n) loop.advance(seconds)
loop.speed /* sim-time multiplier, e.g. 0.98–1.02 guest sync */  loop.tick  loop.dt  loop.stats
```
`alpha` ∈ [0,1): interpolate positions between the previous and current sim state; take discrete fields
from the newer state. While paused, `render(1, dt)` still runs. The sim does not advance while the tab
is hidden (unless `keepRunningHidden`, e.g. a network host). `advance()` drives it deterministically in
Node tests and capture tools. Keep prev/cur states with `state.copyInto(prev, cur)` before each step.

### `scene.js` — render-side registry (not gameplay state)
```js
const sc = createScene();
sc.add({ kind, id, ... }) sc.remove(id) sc.get(id) sc.has(id) sc.clear() sc.size
sc.all() sc.ofKind(kind)       // sorted arrays (by id: numbers ascending, then strings); do not mutate
sc.each(fn, kind?)             // stable id order, allocation-free
```

## engine/physics (S5, owner B1/S5-physics)

Deterministic (dmath/prng only), allocation-free step functions. **`ball.z` is the height of the ball's
lowest point** (0 = on the grass); the centre is `z + r`. Left normal of a direction d is `(dy, −dx)`;
positive `spin` curls toward it (the kicker's left).

### `ball.js`
```js
const P = makeBallParams(T)            // flat params: dt 1/120, substeps 2, g, drag, roll, bounce, curl, aftertouch (option mul folded in)
kickBall(ball, vx, vy, vz, atMult = 1, kicker = -1)   // sets v, spin = 0, opens the aftertouch window along (vx, vy)
applyAftertouch(ball, sx, sy, P, 1/60) → bool        // once per tick BEFORE the ball substeps (§4.8 step 1); stick in world axes, |s| clamped to 1
aftertouchActive(ball, P)  isGrounded(ball)  speedXY(ball)  rotateVelXY(ball, angle)  rotateVelXYAt(ball, f64buf, i)
stepBall(ball, P, dt = P.dt, contacts?)              // one substep: gravity, drag, curl, spin decay, bounce/settle, rolling (trapezoid position)
pushContact(contacts, kind, id, end, ball, f64buf, i) // records at the ball position, speed = f64buf[i] (no boxed doubles)
createContacts(cap = 16) → { n, list[{ kind, id, end, x, y, z, speed }] }   CONTACT = { BOUNCE, POST, BAR, NET, PLAYER }
```
### `collide.js`
```js
const goals = createGoals(pitch.GOAL, pitch.CX, pitch.LENGTH)
stepBallTick(ball, P, goals, state.players | null, ignoreA, ignoreB, rng /*state*/, contacts)
//  = P.substeps × (stepBall + swept posts/bar capsules + net panels + player body capsules); resets contacts.n;
//  skips HELD balls; ignoreA/B = owner / recent kicker (−1 none); rng only consumed on post/player contacts;
//  NaN/∞ ball state after the tick → restored to the last finite state, at rest.
setPathStart(x, y, zc); collideGoal(ball, P, goal, rng, contacts); collidePlayers(ball, P, bodies, ignoreA, ignoreB, rng, contacts)
centreInGoal(goal, x, y, zc, margin)   FLAG_IN_NET FLAG_HELD (aliases of state.BALL_FLAGS)
```
Net: an impact keeps `netAbsorb` (0.1) of the reflected velocity; slow (< 1 m/s normal) contacts slide (a ball
on the roof rolls off). Once the ball is fully over the line inside the goal, physics sets `IN_NET` and the
mouth becomes a wall, so the ball stays in the net until the rules re-spot it (IN_NET clears automatically
when the ball is away from both goals). Contacts slower than 1 m/s are resolved but not reported.

### `kinematic.js`
```js
const MP = makeMoverParams(T, speedAttr = 5, withBall = false, extraMul = 1)  // topSpeed, accel 28, decel 42, turnRate, reverse
stepMover(player, desiredVx, desiredVy, MP, 1/60) → bits (MOVER.REVERSED)    // integrates x/y, sets vx/vy/face
const S = makeSeparationParams(T); separateMovers(state.players, S, 1/60)    // after all stepMover calls
```
Separation: closing speed along the line of centres is removed, a soft dt² push drifts overlapping bodies
apart, and a hard floor keeps centres ≥ 0.72 m apart (0.8 × diameter, D-S5-5).
Allocation: the whole physics step allocates nothing, boxed doubles included (no computed double crosses a
non-inlined call; dmath `atan2To`/`sincosAt` write into Float64Arrays) — `tests/helpers/critic-alloc.mjs`.
Facing turns at most turnRate (snaps when slower than 1 m/s); a turn over 120° while moving snaps round and
keeps 60% of the speed (REVERSED: S6 uses it for the dribble-loss rule). Speed is always along the facing.
Separation: soft push (20 m/s² × overlap fraction) plus a hard floor at 0.45 m between centres.

Debug plotter for critics: `/tools/qa/physics.html?preset=flights|rolls|aftertouch|posts|net|players|custom`.

## game

### `pitch.js` — locked geometry (SYNTHESIS §2.2–§2.4)
```js
SX SY SZ RIG_PX_M worldToPx(x, y, z, out) depthKey(y, z) pxCol(x) pxRow(y)
WIDTH LENGTH CX CY CENTRE_CIRCLE_R PENALTY_BOX GOAL_AREA PENALTY_SPOT_DIST CORNER_ARC_R
GOAL = { halfWidth: 5.0, postRadius: 0.06, crossbarZ: 2.5, depth: 1.7, backBarZ: 1.65 }
PX = { width 481, length 554, halfway 277, centreSpot, centreCircle{cx,cy,rx,ry}, penaltyBox{x0,x1,y0},
       goalArea{x0,x1,y0}, penaltySpot, dArc{cx,cy,rx,ry,yMax}, cornerArc, posts [205,276],
       crossbarHeight 18, grassTileOffset [7,5], refFrameOrigin [73,315] }   // bottom half; mirrorPxY(py)
goalLineY(end) intoPitch(end) penaltySpot(end) corner(end, side) goalKickSpot(end, side) postCentres(end)
defendedEnd(team, half) attackedEnd(team, half) attackDirY(team, half)
inPitch(x,y) inPenaltyBox(x,y,end) inGoalArea(x,y,end) halfOf(y)
ballOut(x, y, r) → 'side'|'end0'|'end1'|null   // whole ball beyond the line
isGoal(x, y, z, r, end)  netRoofZ(depth)  inGoalVolume(x, y, z, end)
PITCH  // frozen bundle of the above constants
```
Every metric constant rounds to the locked pixel table (`tests/pitch.test.mjs`). `PX.centreCircle.rx` = `PX.dArc.rx` = 63.5 (S1, D-S1-1): with the stepped-ellipse rule it reproduces the ref D-arc runs exactly.

### `state.js` — the sim data contract (SYNTHESIS §4.3)
```js
createMatch({ seed, teams?: [teamA, teamB] /* teams.json objects */, kickoffTeam = 0,
              humans = [{team:0}, null] }) → MatchState
placeForKickoff(state, team)          // kick-off layout (placeholder 4-4-2 until data/formations.json)
clone(state)  copyInto(dst, src)      // deep copy; in-place copy reusing objects (zero alloc)
quantize(state)                       // in place, to the snapshot codec grid Q (idempotent)
hashState(state) → u32                // FNV-1a over fixed-order, grid-rounded fields; pure
makeBall() makeEvent(tick, kind, data) → { t, kind, ...data }
createInput() inputFromVector(dx, dy, fire, fire2, out) inputVector(inp, out)
encodeInput(inp, bytes, offset) decodeInput(bytes, offset, out)   // 2 bytes: [ang, mag<<4 | buttons]
PHASES ACTS ROLES EVENT_KINDS RESTART_KINDS BALL_FLAGS BUTTONS Q TEAM_SIZE NUM_PLAYERS AT_NEVER
phaseIndex actIndex roleIndex eventKindIndex teamOf quantizeAngle
```
MatchState (exact keys; plain data, JSON-serialisable):
```js
{ tick, phase, phaseT, clock, half, score: [0,0], rngState,
  restart: { kind, team, x, y, takerId } | null,
  ball: { x, y, z, vx, vy, vz, spin, owner, lastTouch, lastTeam,
          at: { t, dx, dy, kicker, mult }, flags /* BALL_FLAGS.IN_NET|HELD|OUT */ },
  players: [22 × { id, team, num, role, x, y, vx, vy, face, act, actT, actDir, stamina, card, sentOff,
                   ctrl /* -1 AI, 0/1 human slot */, attr: { speed, shooting, passing, tackling, keeping } }],
  ctrlOf: [p0, p1] /* -1 = slot unused */ }
```
Enum strings are stored as strings; their **list order is part of the hash/codec contract (append only)**.
Adding a field to MatchState: add it to `hashState` (fixed position) and tell S8a (codec) in your changelog.
`step(state, inputs, T) → Event[]` lives in `game/sim.js` (S6) and must follow the §4.8 order.

### `tuning.js`
```js
const T = await loadTuning({ base = 'data/tuning/', readJson = fetch-based, options });
// T = { render, gameplay, ai, camera, anim, options }
// resolved views: T.ai.level, T.gameplay.surface, T.gameplay.aftertouch.mul
applyOptions(T, { difficulty: 'easy'|'normal'|'hard', pitchType: 'normal'|'wet'|'muddy'|'hard',
                  aftertouch: 'low'|'normal'|'high' })
makeTuning(rawObjects, options)  deepMerge(dst, src)  get(T, 'a.b.c')  set(T, 'a.b.c', v)
numericLeaves(T) → [[path, value]]   // dev overlay sliders
```
Node: `loadTuning({ readJson: async p => JSON.parse(await fs.readFile(p, 'utf8')) })`.
The tuning files and what they hold: `render.json` (frame, palette, light, shadow, pitch/net patterns,
character rules, ball pattern, budgets), `gameplay.json` (sim rate, controls, player, dribble, ball,
kicks, aftertouch, tackle, keeper, header, match flow, pitch types, acceptance targets), `ai.json`
(formation follow, roles, carrier, switching, difficulty levels), `camera.json` (§2.8),
`anim.json` (animFps, joint list + parents, rig rest pose and radii, locomotion, blend, IK).
Locked geometry is **not** duplicated in JSON: it lives in `pitch.js`.

## engine/gl and engine/render (S1, owner B1/S1-gl-pitch)

Pass graph (SYNTHESIS §4.4, order locked). Targets are 322×258 (320×256 + 1-px margin), bottom-up in GL.

| Pass | Target | Owner | Notes |
|---|---|---|---|
| `shadow` (P0) | `mask` R8 | S3 | cleared to 0 every frame; pitch reads it: shadowed iff `mask > bayer2(worldPx)` |
| `pitch` (P1a) | `gbuf` RGBA8UI + depth tex | S1 | TILE64 grass, analytic lines/arcs/spots; **does not write depth** (ground = far plane, depth cleared to 1) |
| `props`, `characters`, `particles` (P1b–d) | `gbuf` | S3/S2 | write `uvec4(ramp, level, objId, flags)` + depth (`projection.depth01(key)`) |
| `resolve` (P2) | `resolve` RGBA8 | S1 | ramp lookup → palette RGB (100% palette); debug views |
| `hud` (P3) | `resolve` | S7 | |
| `present` (P4) | canvas | S1 | integer upscale (texelFetch), black letterbox, optional sub-pixel shift (`view.subpixel`) |

```js
import { createGLContext } from './engine/gl/context.js';
const glc = createGLContext(canvas);              // null without WebGL2; glc.gl, glc.caps, glc.lost
glc.resource({ create: (gl) => obj, destroy })    // EVERY GL object: re-created after context restore
glc.onRestore(fn) glc.onLost(fn) glc.debugLoseContext() glc.debugRestoreContext()

createProgram(glc, { name, vs?, fs, defines })    // gl/program.js; vs defaults to FULLSCREEN_VS; '#include "x"' via registerInclude
  → { program, u: {uniformName: location}, use(), dispose() }   // no #version line in sources
createTarget(glc, { name, w, h, color: 'rgba8'|'r8'|'rgba8ui', depth: 'none'|'texture'|'renderbuffer' }) → { fbo, color, depth, bind() }
createDataTexture(glc, { w, h, format: 'rgba8'|'r8'|'r8ui'|'r32i'|'rgba32f', data }) → { tex, update(data, w?, h?) }   // keeps CPU copy for restore
createGpuTimer(glc) → { begin(label), end(), collect(), ms, available }   // gl/timer.js, no-op without the extension

const r = createRenderer({ glc, T, layout });     // render/renderer.js (main.js makes one: ctx.renderer, __SU.renderer)
r.frame(view)                                     // RenderView §4.3: camPx (INTEGER), pitch {markings, type, tileOffset}, debugView
r.addPass({ name, draw(fc), target?, enabled?, dispose? }, { after: 'pitch' })   // target defaults by name (PASS_TARGETS)
r.getPass('pitch').setGeometry(geo)               // pitch-size variants (default = pitch.js PX)
r.readLowRes() → Uint8Array(320·256·4) RGBA top-down    // QA only (GPU sync)
r.readGBuffer() → { ramp, level, id, flags }            // QA only
r.stats → { frames, drawCalls, cpuMs, gpuMs{pass}, gpuTimer, renderer, software }
r.palette, r.targets, r.debugView ('none'|'ramp'|'level'|'mask'|'depth'|'ids'|'grid')
// fc (per-frame, reused) = { gl, view, targets{mask,gbuf,resolve}, palette, rampTex, proj (world m → clip), layout,
//   drawFullscreen(), drawArrays(), drawArraysInstanced(), drawElements(), drawElementsInstanced() }  ← use these so draws are counted
```
- `render/projection.js`: `SX SY SZ worldToPx(x,y,z) worldToScreen(x,y,z,camPx) groundPxToWorld depthKey(y,z)
  depth01(key) /* gl_FragDepth, nearer = smaller */ shadowGround(x,y,z,L) matrix(camPx, out, {w,h,margin}) KEY_MIN KEY_MAX`.
  The matrix puts world px p on target pixel `p − camPx + margin` (pixel covers [p, p+1)).
- `render/palette.js`: `createPalette(T.render.palette)` → `add(name, rgb) → index` (q12 grid, dedupe, cap 48),
  `defineRamp(name, [i0..i3]) → rampId`, `ramp(name)`, `rampTexels()`. Standard ramps: `0 void`, `1 grass:normal`
  (levels = TILE64 index), `2 shadow` (all 7), `3 line` (0 white, 1 grey). Ramp-table changes re-upload automatically.
  G-buffer level = step 0..3; with flag `DITHER` (4) G is 0..255 and resolve Bayer-4×4 dithers (`passes/resolve.js FLAGS`).
- `render/passes/pitch.js`: `TILE64`, `tileIndices()`, `ellipseExtents(rx, ry)`, `ellipseLit(ext, dx, dy)` — the
  stepped-ellipse rule `X(Y) = floor(rx·sqrt(1 − (max(Y−½,0)/ry)²))` that reproduces the ref D arc (rx 63.5, ry 50).
- Scene `?scene=pitch[&cam=x,y][&view=grid][&markings=0]`: arrows scroll (Shift fast), V cycles debug views, M toggles
  markings; `__SU.scene.setCam(x, y)`.

## main.js — boot and scenes
Query params: `?scene=<name>` (default `blank`), `?seed=<u32|string>` (default random),
`?debug`, `?bench`; all others are in `params.raw` (e.g. `?ticks=` for `tools/qa/shot.mjs`).

Boot: WebGL2 check (message + `__SU.error = 'webgl2'` if missing) → load tuning + `data/teams.json` →
size the canvas in device pixels → load the scene → start the loop → `__SU.ready = true`.

Scene contract — register a lazy import in `SCENES` in `main.js`:
```js
// src/scenes/<name>.js
export async function create(ctx) { return { step(dt, tick) {}, render(alpha, frameDt) {}, dispose() {} }; }
// ctx = { gl, canvas, T, teams, params, layout, present(rgb), FRAME_W: 320, FRAME_H: 256 }
// layout = { scale, x, y, w, h, cw, ch }  device px, top-left origin, kept current on resize
```
`layout.scale = max(1, floor(min(cw/320, ch/256)))`, frame centred, letterbox black. `ctx.present(rgb)`
is the boot-time stand-in (blank frame); the S1 renderer's present pass replaces it and should use
the same `layout`.

QA hook `window.__SU = { ready, error, params, T, teams, layout, loop, scene, gl, canvas }`.
S1 should add `__SU.renderer` (with `readLowRes()`) for `tools/qa`.

## Tests
`node --test` from the repo root runs `tests/*.test.mjs`:
dmath accuracy, determinism goldens (prng, dmath bit hashes, 600-tick pseudo-sim tape, createMatch),
determinism lint, state/pitch/tuning/core contracts, and two Playwright tests (skipped if Playwright
is missing): Chromium-vs-Node bit-identity of the shared workload `tests/helpers/det-vectors.mjs`,
and the boot/present smoke test at 5 viewport sizes. `tests/helpers/browser.mjs` has a static
server and a Chromium launcher for further browser tests.
