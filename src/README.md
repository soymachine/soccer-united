# src/ — module contracts (read this before building a stream)

Plain ES modules, no build step, no runtime dependencies. `index.html` loads `src/main.js`.
The build contract is `docs/research/SYNTHESIS.md`; this file documents the **APIs that exist**
so parallel builders can rely on them. Owner of the S0 modules: B1/S0-contracts.

## Global conventions

| Topic | Convention |
|---|---|
| World axes | metres; **x** across 0..WIDTH from the left touchline, **y** along 0..LENGTH from the TOP goal line (increases down the screen), **z** up. Legacy profile 68 × 110 m (D-ORC-4); game profile 90.67 × 146.57 m (U1, D-U1-1) |
| Ends | end 0 = top goal (y = 0), end 1 = bottom goal (y = 110). Team 0 defends end 1 in half 1; ends swap every half (`pitch.defendedEnd`) |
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
**Scale profiles (U1, D-U1-1).** Every export is a live binding of the active profile:
`PROFILES.legacy` (the lock below: 68 × 110 m, 481 × 580 px) or `PROFILES.default` (the game:
render ×1.5 → SX 10.61 / SY 7.914 / SZ 10.8, pitch ×4/3 → 90.67 × 146.57 m = 962 × 1160 px).
```js
setProfile('legacy' | 'default' | { worldScale, pitchScale })  onProfile(fn)  profileFromTuning(T, legacy?)
PROFILE WORLD_SCALE PITCH_SCALE      // module default = 'default'; main.js applies render.worldScale × gameplay.pitchScale
```
Create renderers/passes after `setProfile` (they read SX/SY/SZ, PX, FLAG at creation); `?scene=ref` and
`?profile=legacy` render the legacy profile; Node tests of the locked look import `tests/helpers/legacy-profile.mjs` first.
Formation slots stay in the legacy 68 × 110 frame (`teams.toWorld` scales them by PITCH_SCALE).
```js
SX SY SZ RIG_PX_M worldToPx(x, y, z, out) depthKey(y, z) pxCol(x) pxRow(y)
WIDTH LENGTH CX CY CENTRE_CIRCLE_R PENALTY_BOX GOAL_AREA PENALTY_SPOT_DIST CORNER_ARC_R
GOAL = { halfWidth: 5.0, postRadius: 0.06, crossbarZ: 2.5, depth: 1.7, backBarZ: 1.65 }
PX = { width 481, length 580, halfway 290, centreSpot, centreCircle{cx,cy,rx,ry}, penaltyBox{x0,x1,y0},
       goalArea{x0,x1,y0}, penaltySpot, dArc{cx,cy,rx,ry,yMax}, cornerArc, posts [205,276],
       crossbarHeight 18, grassTileOffset [7,43], refFrameOrigin [73,341] }   // bottom half; mirrorPxY(py)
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
S6 added `state.form` (formation names), `state.ctl[2]` (CTL_KEYS: fire hold, previous buttons, aftertouch
kicker, switch timer, set-piece aim) and `state.aux` (AUX_KEYS: kick/no-own timers, pass target, throw-in
"no direct goal", hold timer, keeper reaction, penalty guess, slide/header hit masks, shot statistics,
stillness timer). All are hashed in key order; the S8a codec must carry them (D-S6-2).

### S6 sim modules (owner B2/S6a-sim)
```js
import { createSim, step, retune } from './game/sim.js';
const sim = createSim(T);              // per-T scratch: intents, prediction, physics params, events
const ev = sim.step(state, [inp0, inp1]);   // or step(state, inputs, T) (cached ctx per T)
// ev is REUSED until the next step; records { tick, kind, ...data } with kind ∈ EVENT_KINDS
```
- `sim.js` — §4.8 order: predict (ai/intercept) → humans (control: aftertouch first) → AI (`ctx.ai` =
  ai/team aiThink) → movers → actions (requests, acts, keeper saves, dribble) → ball tick + contact events →
  possession → rules → tick++.
- `control.js` — tap = pass (< 0.12 s), hold = shot (power 0→1 to 0.6 s), back+tap = chip, B = lob,
  no ball: header/volley | slide | switch; aftertouch for 0.30 s; auto-switch (min time-to-ball,
  margin 0.4 s, never away from a player ≤ 4 m from the ball); human keeper only while he holds the ball.
- `actions.js` — kicks (pass cone + lead, assisted shot for humans only, chip, lob, cross, clear, keeper
  throw/punt, every restart kick), dribble spring + loss on a sharp reverse, slide/foul, header/volley,
  keeper dive/save/catch, possession/trap/auto-steal. Requests: `common.REQ`.
- `rules.js` — phases kickoff/play/goal/throw/corner/goalkick/freekick/penalty/halftime/end; every
  restart ends on the taker's kick (`ctx.taken`) and is forced after 7 s; halves `gameplay.match.halfLength_s`
  (or the setup's `halfLength_s`), no stoppage time; cards by foul severity; penalty in the box.
- `events.js` — `CONTACT_EVENT` (physics CONTACT → EVENT_KINDS: bounce, post (bar flag), net, deflect)
  and `emit(out, tick, kind, k1, v1, …)`. Data fields per kind are listed in the file header.
- `teams.js` — `attachFormations(T, formationsJson)`, `formationOf(T, name)`, slot frame
  `toWorld(team, half, x, d)` (d = m from own goal line), `kickoffSlots`, `pickKits` (OKLab ΔE < 0.12 →
  away kit), `matchSetup(teamsJson, { home, away, seed, halfLength_s, humans, formations })`.
- `camera.js` — presentation only: `createCamera(T, {w, h})` → `reset(state)`, `update(state, dt)`,
  `snap(alpha, out)` (camera.json lead/deadzone/follow/clamp, integer snap with hysteresis).
- `ai/*` — CPU players (S6b, owner B2/S6b-ai; tuning `data/tuning/ai.json`). Entry `ai/team.js
  aiThink(ctx, state)` (sim step 2; `ctx.ai` so tools can wrap it), workspace `ctx.aiw` (`ai/roles.js initAI`).
  All are pure functions of (state, T, match PRNG), recomputed every tick (no stored AI memory except
  the carrier's committed dribble direction in `p.actDir` and the keeper's `aux.react0/1`):
  - `intercept.js` ball path (0.05 s × 3 s) + time-to-ball per player (`ctx.ttb/ttk`).
  - `roles.js` CHASE / PRESS / MARK / RECEIVE per tick (`ctx.aiw.role`, `markOf`).
  - `shape.js` `prepareShape` (shared defensive line per team), `formationTarget(ctx, state, i, poss, out)`,
    `supportTarget` (open-lane side step, rotating forward runs).
  - `lanes.js` `laneMargin(ctx, state, team, x0, y0, x1, y1, vAvg)` → integer ms (opponent − ball time),
    `marginToP`, `leadTarget`, `passSpeed`.
  - `util.js` `posValue` / `shotXG` (xG-unit value model), `levelOf(ctx, state, team)` (difficulty: CPU
    team = selected level, a human's AI mates = `ai.matesLevel`), `moveTo`, `request`, `gauss`, `aimNoise`.
  - `carrier.js` utility decision every `level.decisionInterval_s`: shoot / pass / dribble / cross / clear.
  - `keeper.js` arc positioning, 1-v-1 narrowing, rush, reaction-delayed dives, distribution, penalty guess.
  - `setpiece.js` dead-ball positions (box set-ups held, wall held, throw-in options) and the CPU taker.
  - QA: `node tools/qa/fun.mjs [--matches 20]` → `docs/tracking/rounds/B2/fun.{md,json}` (§3.6 acceptance);
    `tests/ai.test.mjs` (includes the 20-match acceptance).
- `data/formations.json`: 4-4-2, 4-3-3, 5-3-2, 3-5-2, 4-5-1 (slot 0 = GK; `{tag, role, x, d}`).
- Scene `?scene=match` (`scenes/match.js`): `&home=&away=&half=&cpu=1&p2=1&diff=&form=a,b`
  (`&net=loopback&lat=&jit=&loss=&reorder=&hostcpu=1&netview=host`: S8a host + guest in one page); P1 arrows +
  Space/X (fire), Z (B); P2 WASD + F/G; gamepads 0/1. Players are debug markers on a 2D overlay until
  B3 installs `scene.setViewHook(fn(view, state, prev, alpha, frameDt))`. QA: `__SU.match`.

## net (S8a, owner B2/S8a-net-core)

Host-authoritative 60 Hz netcode (SYNTHESIS §5, netcode.md §7). Transport-agnostic: each side gets
`send(channel, data)` (`'u'` unreliable/unordered, `'r'` reliable/ordered) and is fed packets with
`receive(channel, data)`. The loopback link and (S8b) the WebRTC data channels both fit.

### `codec.js` — binary packets (little-endian DataView, caller-owned buffers)
```js
MSG = { SNAPSHOT: 1, INPUT: 2, PING: 3, PONG: 4, FULL: 5 }   SNAPSHOT_BYTES 215  INPUT_BYTES 25  INPUT_REDUNDANCY 8
encodeSnapshot(state, { ackInput, echoMs, eventSeq, hostInput?, atWindow? }, guestSlot = 1, out?) → Uint8Array(215)
decodeSnapshot(bytes, state, guestSlot = 1, meta?) → meta { tick, ackInput, echoMs, eventSeq, hostInput }
snapshotQuantize(state)        // snaps every carried field to the codec grid (exact round trip on it)
encodeInputPacket(newestTick, sendMs, ackSnap, ring /*2 B per tick*/, mask, out?) → Uint8Array(25)
decodeInputPacket(bytes, out?) → { newestTick, sendMs, ackSnap, n, data }
createFullEncoder().encode(state) / encodeFull(state) → FULL keyframe (~2.7 KB, every field exact, form/ctl/aux)
decodeFull(bytes, state)  fullTick(bytes)  snapshotTick(bytes)  encodePing/encodePong/decodePingPong
qPos/dPos qZ/dZ qVel/dVel qAng/dAng qSpin/dSpin   // the scalar grid
```
SNAPSHOT byte 11 = phase (bits 0-3) | half−1 (bits 4-5) | restart.team (bit 6) | restart present (bit 7):
the half gives the attack direction (`pitch.attackDirY`). Byte 33 = aftertouch age in ticks (255 = none).
Player flags bits 6-7 of players 0..6 carry the host's InputFrame (14 bits) so the guest can predict
the host's player. The decode writes only carried fields; hidden state (stamina, attr, aux, ctl, rng,
restart x/y/taker, other players' velocities) comes from FULL keyframes.

### `loopback.js` — simulated link (deterministic)
```js
const link = createLoopback({ latencyMs /*one-way*/, jitterMs, loss, reorder, reorderMs, dup, seed });
link.a.onmessage = (ch, data) => …; link.b.send('u' | 'r', bytes | string); link.advance(nowMs);
link.a.stats  link.inFlight  link.configure({ latencyMs, … })
```
'u': drop with `loss`, delay latency ± jitter (uniform), extra hold-back with `reorder`, duplicates with
`dup`. 'r': never lost (a "loss" costs one RTT), in order. Payloads are copied into pooled buffers; the
receiver's view is valid only during onmessage.

### `sync.js` — host and guest
```js
const host = createHost({ T, state, send, guestSlot = 1, sim? });
host.receive(ch, data); host.tick(localInput, nowMs) → events | null (paused)
host.stats { guestMisses, lateInputs, forcedPresses, guestRises, snapshots, keyframes, leadUps, … }  host.link 'ok'|'warn'|'paused'
const guest = createGuest({ T, state /*createMatch(same setup)*/, send, guestSlot = 1, now?: () => ms, recordErrors? });
guest.receive(ch, data); guest.frame(nowMs, input) → ticks advanced
guest.view   // MatchState to render: others interpolated D ticks back, own player predicted (+ offset), dribble ball predicted
guest.events // reliable sim events {t:'ev', id, tick, kind, …} for sounds; drain it
guest.rtt guest.jitter guest.lead guest.interpDelay guest.offset guest.dribbling guest.stats { predErr?, maxErr, presses, … }
wireLoopback(link, hostOpts, guestOpts) → { host, guest }
```
Host: missing guest input → repeat the last one with held buttons (no edge invented); a press that
arrives late is applied on the next tick (once). Snapshot every tick (every 2nd when the guest asks
for 30 Hz at RTT > 170 ms), FULL keyframe on phase change and at `net.keyframe_hz` (2), events as
reliable JSON, `lead+` when > 2 % of inputs were missing over 2 s, pause after 2 s of silence.
Guest: leads the host by ceil((RTT/2 + 2J)/tick) + 1 (+lead+) ticks with ±2 % time dilation; on each
new snapshot it rebases (predicted state at that tick + snapshot fields, or an exact keyframe) and
re-runs the S6 `sim.step` with its own inputs up to its tick (the host slot gets the last host input
from the snapshot, buttons released). Tuning: `gameplay.json net`. Dev page: `?scene=match&net=loopback`.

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
| `shadow` (P0) | `mask` RGBA8 | S3 | one channel per light (R = sun), MAX blend; cleared to 0 every frame; pitch: shadowed iff `mask[c] > bayer2(worldPx)` |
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

## engine/light, render props/ball/shadow (S3, owner B2/S3-props-shadows)

- `light/sun.js`: `createSun(T.render.light)` → `{ dir /* normalize(-0.55,-0.21,1) */, perMetrePx, shadowPoint(x,y,z,out),
  shadowPx, offsetPx, goalShadowScale /* number | [sx, sy] */, goalNetShadowZScale, lambert, ndotl }`;
  `sunInScreenFrame(L)`; `lights(cfg, sun)` night hook (`light.night.enabled` + `floodlights[]` take channels 1..3,
  `MAX_LIGHTS` 4); `pointLightShadow`.
- `render/goal.js`: analytic goal + corner flag on the pixel grid (CPU twins `goalPixel`, `flagPixel`,
  `goalShadowCoverage` used by tests; GLSL twins in include `"goal"`). `PROP_IDS = { GOAL0: 240, GOAL1: 241,
  FLAG0: 242.., BALL: 250 }`. `FLAG = { poleRows: 11, pennantW: 4, pennantH: 3 }`.
- `render/ball.js`: ball impostor model (r 2 px, truncated-icosahedron panels, view frame), `panelAxesView(q, out)`,
  `ballPixel` CPU twin, include `"ball"`. Identity rotation = the ref 4×4 pattern.
- `passes/shadow.js` (P0, target `mask`): casters are `{ castShadow(enc) }`; register with
  `r.getPass('shadow').addCaster(c)` / `removeCaster(c)`. Encoder (world px, y down, all allocation-free):
  `enc.project(x,y,z,out)` (sun → ground world px), `enc.projectPx`, `enc.perMetrePx`,
  `enc.disc(cx,cy,r,cov,ys)`, `enc.capsule(x0,y0,x1,y1,r,cov,ys)`, `enc.quad(...)`, `enc.goal(end)`, `enc.flag(fx,fy)`;
  hot casters write the 16 instance values into `enc.S` (Float64Array) and call `enc.emit(kind)` instead —
  double arguments through non-inlined calls are boxed (~16 B each; B2-fix-render, D-FR1);
  `cov` 0..1 is compared with bayer2 (1 = solid, 0.5 = checker). Built-in casters: `view.goals`, `view.flags`,
  `view.ball` (airborne disc, offset round(0.55·z·SX), round(0.21·z·SY) px) and `characterCaster(T)` (capsules over
  `c.joints` with the true sun; radii `render.shadow.character`). Sets `fc.lightCount`.
- `passes/props.js` (P1b): `view.goals [{end: 0|1}]`, `view.flags true | [[fx,fy],..]`; ramps `goal` [3,8,4], `flag`
  [`props.flagPennantIndex`]; writes gl_FragDepth from the depth key, discards net holes.
- `passes/ball.js`: `view.ball = { x,y,z,rot } | { groundWorldPx:[x,y], z, rot } | { pos_m }` (+ `hidden`); ramp `ball`.
- `game/view/ball.js`: `createBallView(T).update(stateBall, dt, alpha, prev)` → RenderView.ball with a rolling
  quaternion (ω = (−vy, vx)/rollRadius on the ground, spin about z). Presentation only.
- `createRenderer({ ..., props: false })` drops shadow/props/ball. Scene `?scene=pitch&props=1&ball=x,y,z|demo`.
- `gbuffer.js` exports `BAYER2` = [0.125, 0.875, 0.625, 0.375] (index `((y&1)<<1)|(x&1)`, phase fitted to the ref, D-S3-1).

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

## engine/anim/skeleton, characters pass, game/view/characters (S2, owner B2/S2-characters)

```js
import { createRig, createPose, fk, toWorld, rotFromFrame, yawStepOf } from './engine/anim/skeleton.js';
const rig = createRig(T.anim);                    // 16 joints, rest from anim.json rig.rest_rp, armReach, figureDepthScale 0.5
fk(rig, rotFromFrame(clip.frames[k]), frame.root, pose, heightClass);   // local XYZ Euler, R = Rx·Ry·Rz; 18 points (+ toes)
toWorld(rig, pose, face, joints54, axes27);       // char frame → world metres (face 0 = +x, π/2 = toward the viewer)

import { createCharacterView } from './game/view/characters.js';
const cv = createCharacterView({ T, palette: renderer.palette });
const d = cv.createDraw(); d.objId = 40;          // CharacterDraw (§4.3 render contract)
d.ramps = { ...cv.kitRamps(team.kits.home, 'BRA:home'), skin: cv.skinRamp(2), hair: cv.hairRamp('blond'), glove: cv.skinRamp(2) };
cv.pose(d, { x, y, face, rot, root, heightClass, hysteresis: true });   // 8-step facing (+6° hysteresis), allocation-free
view.characters.push(d);                          // characters pass: ONE instanced draw of SDF impostors (≤ 26 figures)
```
Kit patterns: plain, vstripes, hoops, sash, checks (render.json `characters.checkSize` 1|2), halves, sleeves.
Hair styles: short, long, bald, afro, ponytail (= long for now), curly. `cv.readable(rgb)` = the OKLab grass guard.
Dev scenes: `?scene=ref` (11 ref figures, `report()` bboxes), `?scene=chars` (turntable; `&mode=kits&page=N`).

Row budget (B3/sprite-refit, D-B3S-1/2): figures are drawn with the depth squash pivoting on the ankles
(`anim.json rig.figureDepthPivot_m`, `projection.figurePivotPx`; `rig.depthPivot`, also applied by
`animator.heldBall`), the head centre snapped to the pixel grid (`shape.headSnap` 1 = x+y, 2 = y), 1-row
boots with the sock above (`shape.bootH`), arms within `shape.armMaxX_px` of the spine column. Pass extras:
`pass.setDepthPivot(m)` (live), `pass.setShape({ debugPrim: 1 })` (QA: G-buffer objId = 200 + primitive id,
see `tools/qa/lib/charfit-core.mjs primGrid`). Fitting: `tools/qa/charfit.mjs gp|anneal …` then
`tools/qa/charfit-apply.mjs fit.json [--rig]`.

## engine/anim clip/animator/ik, `?scene=anim` (S4b, owner B2/S4b-anim-runtime)

```js
import { loadClipLibrary, createClipLibrary, sampleClip } from './engine/anim/clip.js';
const lib = await loadClipLibrary();              // fetch + validate + compile data/anim/*.json; dive_R, gk_shuffle_R mirrored at load
// (Node/tools: createClipLibrary({ name: json, … }); bad files land in lib.errors, never throw)
sampleClip(lib.get('run'), key, rot48, root3, stepped);   // fractional key, Euler-component interpolation (D-S4b-1), loops wrap

import { createAnimator, pickCelebration } from './engine/anim/animator.js';
const an = createAnimator({ lib, T });             // one per character; T.anim (+ T.gameplay.ball.radius_m)
an.play('shot', { contactIn_s });                 // contact key lands exactly contactIn_s from now (windup compressed ≤ 2.5×)
an.release(contactIn_s);                          // after windupHold (update({hold:true}) freezes the windup key)
an.play('gk_catch', { contactIn_s, holdEnd: true }); an.stop();
const f = cv.resolveFace(draw, face, true);        // the DRAWN facing (quantized + hysteresis) — the animator must use it
an.update(dt, { speed, face: f, x: snappedX, y: snappedY, ball, lookAt, accel, hold, heightClass, ikTargets });
cv.pose(draw, { x, y, face: f, faceResolved: true, pose: an.pose });
```
Layers per update: speed-blended locomotion (`anim.json locomotion.blend_mps`, shared phase by distance) or an action
clip (stepped at animFps) → rate-limited crossfade (≤ 30°/frame) → lean (≤ 12°, ×(cos² + 0.3 sin²) of the facing) and
head look-at (±60°) → FK → IK (foot plant < 2.4 m/s, kick foot on the ball around the contact key, keeper hands
around catch/apex, explicit targets). `x/y` should be the snapped render root (`round(SX·x)/SX`) so planted feet
stay on their pixel. Allocation ≈ 3 B/update (V8 boxes doubles passed to non-inlined calls: hot-path helpers take
`Float64Array` argument blocks — `ik.js` `solveLeg(pose, side, [tx,ty,tz,w])`, miss in `IK_MISS[0]`).
Dev scene `?scene=anim&clip=<name|loco>&speed=&face=0..7&rate=&pause=1&stepped=0&ik=0&accel=` — clip viewer with
a DOM panel, ×4 loupe, keys Space/./[ ]/−+/C/S/I/Z, QA API `set()`, `stepFrames(n)`, `state()`, `measure()`.

## S7 front end: HUD, menus, input (B3/S7-hud-menus)

| Module | API |
|---|---|
| `engine/render/font.js` | 5×7 font (embedded `font5x7.js`, generated from `docs/design/font5x7.txt` by `tools/qa/gen-font.mjs`) + the indexed HUD layer: `createLayer()` → `{ px: Uint8Array(320·256) (0 transparent, palette index + 1, 255 HOLE), dim, zoom, zoomN, used, version, clear() }`; `drawText(L, s, x, y, ink, { scale, outline, shadow, limit, dy })`, `drawTextC/drawTextR`, `textWidth(s, k)` = (6·len − 1)·k, `fillRect` (idx −1 = transparent), `strokeRect`, `panel`, `shape/drawShape/mirrorX/mirrorY/rotCCW/trim`. Shadow pass before ink (hud.md §0). |
| `engine/render/passes/hud.js` | P3 `hud` pass (after `resolve`, target `resolve`): composites `view.hudLayer` with the palette colour table; `layer.dim` = remap floor(c/2/16)·16; up to 2 zoom windows (the real render ×k, team-select kit figures). No-op without `view.hudLayer`. |
| `game/hud.js` | `createHud({ T, setup, palette })` → `update(state, events)` per tick; `draw(L, { state, prev, alpha, camPx, roots, replay, paused, radar, quickRestarts, net })`; `drawCard(L, 'half'|'full', state, tick)`; `stats`; QA helpers `markerAt/arrowAt/holderAt/clockAt`. Registers U1/U2 in the palette. Ticks, not wall time. |
| `game/menus.js` | `createMenus({ teams, options, env })` → `go(screen)`, `handle(navEvent)`, `tick()`, `draw(L)`; screens title, play, options, controls, create, join, teams, pause, half, full. `loadOptions/saveOptions` (localStorage `su.options`), `OPTION_DEFS`, `codeSymbols/formatCode/roomErrorText`. Talks to the scene through `env.actions(kind, data)`. |
| `engine/input/` | `index.js createInput({ getFrameRect, leftHanded })` → `poll()`, `drainNav(fn)` (up down left right fire back pause char paste tap), `player(slot, out)` ({dx, dy, fire, fire2}), `setMode('menu'|'play')`, `textEntry(on)`; `keyboard.js` (by `KeyboardEvent.code`), `gamepad.js` (standard mapping, nav auto-repeat), `touch.js` (`computeTouchLayout`, `quantizeStick` (16 sectors), DOM overlay canvas per hud.md §4). |
| `scenes/game.js` | **default scene**: title → menus → match → HT/FT → menus; online via `net/room.js`. `scene.onEvents(fn(events, state, 'match'|'demo'))` per tick for audio/director. Each match gets its own renderer (`scene.renderer` = the one on screen; `__SU.renderer` follows it). QA `__SU.game`. Params `?go=match|teams|play|options`, `?home=&away=`, `?p2=1`, `?broker=` (self-hosted broker). |
| `scenes/play.js` | `createPlay({ T, teams, renderer, input, lib, cfg | session })` → `step()` (events), `render(alpha, layer, hudOpts, extra)`; local sim or an online room session; figures from `game/view/match.js`. |
