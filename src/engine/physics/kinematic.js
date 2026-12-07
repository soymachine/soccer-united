// kinematic.js — 2D kinematic movers for players (SYNTHESIS §3.2, §4.8).
//
// Players are not rigid bodies: each tick the sim gives a mover a desired
// velocity (stick or AI intent × speed) and stepMover() moves toward it under
// arcade limits:
//   - facing turns toward the desired direction at most turnRate (900 °/s
//     without the ball, 540 °/s with it); a standing/slow player (< 1 m/s)
//     faces the new direction at once;
//   - a REVERSE (desired direction more than reverseTurn = 120° from the
//     facing while moving) snaps the facing round and keeps only
//     reverseSpeedMul (0.6) of the speed — the classic quick turn;
//   - speed (|v|, always along the facing while driven) rises at most
//     `accel` (28 m/s² → 0.30 s to 8.5 m/s) and falls at most `decel`
//     (42 m/s² → 0.20 s to stop);
//   - released stick: speed decays at `decel` along the current velocity.
// separateMovers() then resolves overlapping bodies (radius 0.45 m):
//   - contact: the approaching part of the pair's relative velocity along the
//     line of centres is removed (players do not run through each other);
//   - soft push: separationPush 20 m/s² × overlap fraction as a dt²
//     displacement (idle overlapping bodies drift apart over ~1 s);
//   - hard floor: centres never closer than minDistFrac (0.8) × diameter =
//     0.72 m, i.e. two bodies overlap by at most 20 % (shoulders brushing in a
//     tussle reads fine at 13-px sprites; DECISIONS D-S5-5).
//
// Mover objects are sim players: { x, y, vx, vy, face, sentOff? }. Angles use
// the sim convention atan2(dy, dx). Deterministic: dmath only, no allocation.

import { atan2To, sincosAt, DEG, PI, TAU } from '../math/dmath.js';

const sqrt = Math.sqrt;
// Scratch for dmath results: [0] sin, [1] cos, [2] desired heading. A typed
// array so no double result is ever boxed (§4.1: 0 allocations per tick).
const _k = new Float64Array(4);
/**
 * R[i] = atan2(R[i], R[i + 1]) (dmath). Only an object and a Smi cross this
 * call; atan2To's double arguments stay inside it (B3/sim-alloc-balance:
 * moverCore runs 22× per tick inlined into a large caller that may not inline
 * atan2To itself, which then boxed both arguments).
 */
function atan2K(R, i) { atan2To(R[i], R[i + 1], R, i); }
/** stepMover() result bits. */
export const MOVER = Object.freeze({ REVERSED: 1 });

/**
 * Mover parameters for one player (call when the attribute/ball/pitch state
 * changes; cheap). topSpeed = topSpeed_mps × (speedAttrBase + speedAttrPerPoint·speedAttr)
 * × (withBallMul if dribbling) × pitch-type speedMul × extraMul (jog 0.7, stamina…).
 * @param {object} T tuning
 * @param {number} [speedAttr=5] 1..10
 * @param {boolean} [withBall=false]
 * @param {number} [extraMul=1]
 * @param {object} [out]
 */
export function makeMoverParams(T, speedAttr = 5, withBall = false, extraMul = 1, out = {}) {
  const pl = T.gameplay.player, surf = T.gameplay.surface ?? { speedMul: 1 };
  out.topSpeed = pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * speedAttr)
    * (withBall ? pl.withBallMul : 1) * surf.speedMul * extraMul;
  out.accel = pl.accel_mps2;
  out.decel = pl.decel_mps2;
  out.turnRate = (withBall ? pl.turnRateBall_degps : pl.turnRateNoBall_degps) * DEG;
  out.reverseTurn = pl.reverseTurn_deg * DEG;
  out.reverseSpeedMul = pl.reverseSpeedMul;
  out.snapSpeed = 1.0;                              // m/s: below this the facing snaps (no turn limit)
  if (out.dt === undefined) out.dt = 1 / 60;        // stepMoverV time step (set by the caller)
  return out;
}

/** Separation parameters (shared by everyone). */
export function makeSeparationParams(T, out = {}) {
  const pl = T.gameplay.player;
  out.radius = pl.bodyRadius_m;
  out.push = pl.separationPush_mps2;
  out.minDistFrac = pl.separationMinDistFrac ?? 0.8; // hard floor: centres ≥ 0.8 × (2·radius) apart (D-S5-5; tuning since B2)
  out.iterations = 3;                               // hard-floor relaxation passes (crowds)
  return out;
}

/**
 * Advance one mover by dt toward the desired velocity (dvx, dvy) in m/s
 * (magnitude clamped to P.topSpeed). Integrates position. Returns MOVER bits.
 */
export function stepMover(p, dvx, dvy, P, dt) {
  _dv[0] = dvx; _dv[1] = dvy;
  const keep = P.dt;
  P.dt = dt;
  const f = moverCore(p, _dv, 0, _dv, 1, P);
  P.dt = keep;
  return f;
}
const _dv = new Float64Array(2);

/**
 * stepMover for hot loops: the desired velocity is read from typed arrays
 * (vx[i], vy[i]) and dt from P.dt, so no double crosses a call boundary
 * (V8 boxes double arguments of non-inlined calls: ~1 KB/tick for 22
 * players). Same behaviour as stepMover. P.dt must be set.
 */
export function stepMoverV(p, vx, vy, i, P) { return moverCore(p, vx, i, vy, i, P); }

function moverCore(p, ax, ia, ay, iy, P) {
  const dvx = ax[ia], dvy = ay[iy], dt = P.dt;
  let flags = 0;
  let ds = sqrt(dvx * dvx + dvy * dvy);
  let speed = sqrt(p.vx * p.vx + p.vy * p.vy);
  if (ds > 1e-6) {
    _k[2] = dvy; _k[3] = dvx; atan2K(_k, 2);
    const want = _k[2];
    if (ds > P.topSpeed) ds = P.topSpeed;
    if (speed < P.snapSpeed) {
      p.face = want;
    } else {
      let d = want - p.face;                        // wrapAngle inlined (no boxed return)
      if (!(d > -PI && d <= PI)) { d -= TAU * Math.floor((d + PI) / TAU); if (d <= -PI) d += TAU; }
      const ad = d < 0 ? -d : d;
      if (ad > P.reverseTurn) {
        p.face = want;
        speed *= P.reverseSpeedMul;
        flags |= MOVER.REVERSED;
      } else {
        const maxStep = P.turnRate * dt;
        if (ad <= maxStep) p.face = want;
        else {
          let f = p.face + (d > 0 ? maxStep : -maxStep);
          if (!(f > -PI && f <= PI)) { f -= TAU * Math.floor((f + PI) / TAU); if (f <= -PI) f += TAU; }
          p.face = f;
        }
      }
    }
    // speed toward the desired speed under accel/decel limits
    if (speed < ds) { speed += P.accel * dt; if (speed > ds) speed = ds; }
    else if (speed > ds) { speed -= P.decel * dt; if (speed < ds) speed = ds; }
    _k[0] = p.face; sincosAt(_k, 0);
    p.vx = _k[1] * speed; p.vy = _k[0] * speed;
  } else if (speed > 0) {
    // released: brake along the current velocity, keep facing
    const ns = speed - P.decel * dt;
    if (ns <= 0) { p.vx = 0; p.vy = 0; }
    else { const k = ns / speed; p.vx *= k; p.vy *= k; }
  }
  p.x += p.vx * dt; p.y += p.vy * dt;
  return flags;
}

/**
 * Circle–circle separation for all movers (index order, i < j), after every
 * stepMover of the tick. For each overlapping pair (first pass only):
 * remove the approaching normal component of the relative velocity (shared
 * equally), and move the centres apart by push·(overlap/diameter)·dt² each.
 * Every pass (S.iterations Gauss–Seidel passes, so crowds settle): move the
 * centres apart to at least minDistFrac × diameter. sentOff movers are
 * skipped. Coincident centres separate along ±x by index (deterministic).
 * Velocity changes only alter speed for the next stepMover (it re-aims the
 * velocity along the facing). Returns the number of overlapping pairs.
 * dt may be omitted: S.dt is used (set it once; no boxed double argument).
 */
export function separateMovers(movers, S, dt) {
  if (dt === undefined) dt = S.dt;                 // hot callers pass no double (S.dt; B3/sim-alloc-balance)
  const n = movers.length;
  const dia = 2 * S.radius, dia2 = dia * dia, minD = S.minDistFrac * dia;
  const iters = S.iterations ?? 1;
  let pairs = 0;
  for (let it = 0; it < iters; it++) {
    for (let i = 0; i < n; i++) {
      const a = movers[i];
      if (a.sentOff) continue;
      for (let j = i + 1; j < n; j++) {
        const b = movers[j];
        if (b.sentOff) continue;
        let dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= dia2) continue;
        let d = sqrt(d2);
        if (d < 1e-9) { dx = 1; dy = 0; d = 0; } else { dx /= d; dy /= d; }
        let move = 0;
        if (it === 0) {
          pairs++;
          // contact: kill the closing speed along the normal (inelastic, equal shares)
          const vn = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;     // < 0: closing
          if (vn < 0) { const dv = -0.5 * vn; a.vx -= dx * dv; a.vy -= dy * dv; b.vx += dx * dv; b.vy += dy * dv; }
          // soft push: a small positional drift apart (idle bodies settle)
          move = S.push * ((dia - d) / dia) * dt * dt;
        }
        if (d + 2 * move < minD) move = 0.5 * (minD - d);       // hard floor (every pass)
        if (move === 0) continue;
        a.x -= dx * move; a.y -= dy * move;
        b.x += dx * move; b.y += dy * move;
      }
    }
  }
  return pairs;
}
