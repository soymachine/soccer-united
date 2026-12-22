// ball.js — 3D ball integration (SYNTHESIS §3.2, §3.3, §4.8; mechanics.md §4.2).
//
// The ball is a point mass with a scalar side-spin ("curl"):
//   ball = { x, y, z, vx, vy, vz, spin, at: { t, dx, dy, kicker, mult }, flags, ... }  (state.js makeBall)
// Conventions (same as the rest of the sim, see src/README.md):
//   - metres / seconds; x across, y along (down-screen), z up.
//   - **ball.z is the height of the ball's LOWEST point** (z = 0 means resting
//     on the grass). The centre is at z + r. Collision code works on centres.
//   - the left normal of a 2D direction d = (dx, dy) is n = (dy, −dx)
//     (vec.perpL2). Positive spin curls the ball toward n (to the kicker's left).
//
// Model (all numbers from data/tuning/gameplay.json → makeBallParams):
//   air:     a = g·(−z) − airDrag·|v|·v + n̂(v_xy)·spin·curlAccel·(|v|/curlRefSpeed)
//   ground:  |v_xy| decelerates by (rollLinear·|v| + rollConst) (× pitch-type rollMul),
//            curl at groundSpinMul strength (direction rotates, speed kept)
//   spin:    decays exp(−dt/τ), τ = spinDecayAir_s / spinDecayGround_s
//   bounce:  impact |vz| ≥ stopBounceVz → vz = e·|vz|, vxy ×bounceXY, spin ×bounceSpinMul;
//            if the rebound is below stopBounceVz (or the impact was), the ball settles and rolls.
//   aftertouch (§3.3): applyAftertouch() once per 60 Hz tick while at.t < window.
//
// Determinism: only + − × ÷, Math.sqrt and dmath (exp, sincos). No allocation
// in any step function (scratch lives at module scope or in the params object),
// including no boxed doubles: hot calls pass objects/Smis, not computed
// doubles, because a double crossing a non-inlined call is heap-allocated
// (V8 HeapNumber). Measured by tests/helpers/critic-alloc.mjs.
//
// Non-finite inputs (NaN/±∞ kick velocity or stick) are treated as 0, and
// stepBallTick (collide.js) restores the last finite state if anything ever
// goes non-finite, so one bad value cannot poison the state hash for good.

import { exp, pow, sincosAt, DEG } from '../math/dmath.js';

const sqrt = Math.sqrt;
const EPS_V = 1e-6;          // m/s: below this a rolling ball is at rest
const NO_SURF = Object.freeze({ rollMul: 1, bounceMul: 1, mud: null });

/** Contact kinds reported by the physics step (index order is stable). */
export const CONTACT = Object.freeze({ BOUNCE: 1, POST: 2, BAR: 3, NET: 4, PLAYER: 5 });
export const CONTACT_NAMES = Object.freeze(['none', 'bounce', 'post', 'bar', 'net', 'player']);

// ---------------------------------------------------------------------------
// Parameters
// ---------------------------------------------------------------------------

/**
 * Flatten the ball-related tuning into one plain object (call once per match
 * and again whenever the tuning or options change). Pitch-type multipliers
 * (T.gameplay.surface) and the aftertouch option (T.gameplay.aftertouch.mul)
 * are resolved by src/game/tuning.js applyOptions and folded in here.
 * @param {object} T  tuning object (or { gameplay } with the same shape)
 * @param {object} [out]
 */
export function makeBallParams(T, out = {}, opts = null) {
  const G = T.gameplay, B = G.ball, A = G.aftertouch, S = G.surface ?? NO_SURF;
  // U11 (game/conditions.js): the match's surface (gameplay.json pitchTypes row; null = normal)
  // on top of the T-wide one, and the wind (m/s² at the reference height; airborne ball only)
  const S2 = opts?.surf ?? NO_SURF;
  // U6 (D-U6-game-5): ball physics options (multipliers, OPTIONS → BALL PHYSICS; the match's
  // values live in state.aux bp*, the sim passes them here). null = all 1.
  const oS = opts?.speed ?? 1, oG = opts?.gravity ?? 1, oD = opts?.drag ?? 1, oF = opts?.friction ?? 1, oB = opts?.bounce ?? 1, oC = opts?.curl ?? 1;
  const rate = G.sim?.rate_hz ?? 60, sub = G.sim?.ballSubsteps ?? 2;
  out.tickDt = 1 / rate;
  out.substeps = sub;
  out.dt = 1 / (rate * sub);                       // 1/120 s
  out.r = B.radius_m;
  out.g = B.gravity_mps2 * oG;
  out.dipG = (B.dip_mps2 ?? 0) * oG;               // U73: extra fall of a free kick with top spin (flag DIP)
  out.drag = B.airDrag * oD;
  out.rollLin = B.rollLinear_hz * S.rollMul * oF * S2.rollMul;
  out.rollConst = B.rollConst_mps2 * S.rollMul * oF * S2.rollMul;
  // kick scaling (actions.kick): ground/driven speed × speedMul; a free lofted kick (vz ≥ loftVz_mps)
  // keeps its shape under a stronger gravity: v × loftK, loftK = √(g / gravityRef) (the kick tables'
  // gravity), so it lands where it did, sooner
  out.speedMul = oS;
  const gRef = B.gravityRef_mps2 ?? B.gravity_mps2;
  out.loftK = sqrt(out.g / gRef);
  out.loftVz = B.loftVz_mps ?? 5;
  // aimed lofts (CPU long balls, crosses, through balls; actions.loftTo / longBall / throughBall):
  // aimedLoft 'timing' keeps the gravityRef flight TIME (vz × g/gRef, vxy unchanged: higher apex, the
  // receivers' runs still fit); 'path' keeps the path (v × loftK, like the free lofts)
  // U6-fix-game (D-U6-fix-game-6): or a number a ∈ [0, 1] between them ('path' = 0, 'timing' = 1):
  // horizontal speed × s = loftK^(1−a), flight time ÷ s, vz × loftK² / s (lands on the same spot)
  const AL = B.aimedLoft ?? 'path';
  const a = AL === 'timing' ? 1 : AL === 'path' ? 0 : (+AL > 1 ? 1 : +AL > 0 ? +AL : 0);
  const s = a === 1 ? 1 : a === 0 ? out.loftK : pow(out.loftK, 1 - a);
  out.aimVK = s;
  out.aimVzK = (out.loftK * out.loftK) / s;
  // crosses may differ (aimedLoftCross; default = aimedLoft): crosses into the box keep their timing
  const ALc = B.aimedLoftCross ?? AL;
  const ac = ALc === 'timing' ? 1 : ALc === 'path' ? 0 : (+ALc > 1 ? 1 : +ALc > 0 ? +ALc : 0);
  const sc = ac === 1 ? 1 : ac === 0 ? out.loftK : pow(out.loftK, 1 - ac);
  out.aimVKc = sc;
  out.aimVzKc = (out.loftK * out.loftK) / sc;
  const e = B.bounceZ * S.bounceMul * oB * S2.bounceMul;
  out.bounceZ = e > 0.95 ? 0.95 : e;
  out.bounceXY = B.bounceXY;
  out.bounceSpinMul = B.bounceSpinMul;
  out.stopBounceVz = B.stopBounceVz_mps;
  out.spinTauAir = B.spinDecayAir_s;
  out.spinTauGround = B.spinDecayGround_s;
  out.groundSpinMul = B.groundSpinMul;
  out.curlAccel = B.curlAccel_mps2 * oC;
  out.curlRefSpeed = B.curlRefSpeed_mps;
  // collisions (collide.js)
  out.postE = B.postRestitution;
  out.postSpread = B.postSpread_deg * DEG;
  out.postR = B.postRadius_m;
  out.netAbsorb = B.netAbsorb;
  out.playerE = B.playerRestitution;
  out.playerSpread = B.playerSpread_deg * DEG;
  // Player body capsule for ball deflection. Not in the §3.2 table yet:
  // defaults chosen to match the rig (shoulder half-width ≈ 0.3 m, head top ≈ 1.85 m).
  out.bodyR = B.playerBodyRadius_m ?? 0.3;
  out.bodyH = B.playerBodyHeight_m ?? 1.85;
  out.skip = 0;                                    // U72: bit mask of bodies the ball passes this tick (actions.ballSkip)
  // aftertouch (§3.3)
  out.atWindow = A.window_s;
  out.atCurlRate = A.curlRate_hz;
  out.atSpinMax = A.spinMax;
  out.atLiftThresh = A.liftThresh;
  out.atLift = A.lift_mps2;
  out.atLiftSpeedLoss = A.liftSpeedLoss;
  out.atDipThresh = A.dipThresh;
  out.atDip = A.dip_mps2;
  out.atDipFloorVz = A.dipFloorVz_mps;
  out.atDipSpeedGain = A.dipSpeedGain;
  out.atMul = A.mul ?? 1;
  // U11 wind (airborne only): a = wind × (windLow + (1 − windLow)·min(1, z / windRefH)),
  // so a lofted ball drifts much more than a low drive; 0 = calm (the pre-U11 model)
  const W = G.conditions?.wind;
  out.windX = opts?.windX ?? 0; out.windY = opts?.windY ?? 0;
  out.windOn = out.windX !== 0 || out.windY !== 0 ? 1 : 0;
  out.windLow = W?.lowMul ?? 0.35;
  out.windInvH = 1 / (W?.refHeight_m ?? 3);
  // U11 mud patches (surface mud: { rollMul, centreR_m, goalRx_m, goalRy_m, goalDepth_m }): rolling
  // friction × mud.rollMul inside the centre circle patch and the two goalmouth ellipses
  const M = S2.mud;
  out.mud = M ? 1 : 0;
  out.mudMul = M?.rollMul ?? 1;
  out.mudCx = opts?.mudCx ?? 0; out.mudCy = opts?.mudCy ?? 0; out.mudLen = opts?.mudLen ?? 0;
  out.mudR2 = (M?.centreR_m ?? 0) * (M?.centreR_m ?? 0);
  out.mudIRx = 1 / (M?.goalRx_m ?? 1); out.mudIRy = 1 / (M?.goalRy_m ?? 1);
  out.mudGd = M?.goalDepth_m ?? 0;
  // cached decay factors for the fixed substep (recomputed lazily if dt changes)
  out._decayDt = -1; out._decayAir = 1; out._decayGround = 1;
  return out;
}

/** Spin decay factors for a given dt, cached on P (exp is evaluated once per dt value). */
function decayFactors(P, dt) {
  if (P._decayDt !== dt) {
    P._decayDt = dt;
    P._decayAir = exp(-dt / P.spinTauAir);
    P._decayGround = exp(-dt / P.spinTauGround);
  }
}

// ---------------------------------------------------------------------------
// Contacts (preallocated ring; the step fills it, the sim turns it into events)
// ---------------------------------------------------------------------------

/**
 * Fixed-capacity contact list. `list[i]` records are reused; read `n` of them.
 * Each: { kind (CONTACT.*), id (player index | post 0/1 | end), end, x, y, z, speed }.
 */
export function createContacts(capacity = 16) {
  const list = [];
  for (let i = 0; i < capacity; i++) list.push({ kind: 0, id: -1, end: -1, x: 0, y: 0, z: 0, speed: 0 });
  return { n: 0, list };
}
/**
 * Append a contact at the ball's current position (silently dropped when
 * full). The speed is read from buf[i] (a Float64Array) rather than passed
 * as a double, so recording a contact allocates nothing.
 */
export function pushContact(c, kind, id, end, b, buf, i) {
  if (!c || c.n >= c.list.length) return;
  const e = c.list[c.n++];
  e.kind = kind; e.id = id; e.end = end; e.x = b.x; e.y = b.y; e.z = b.z; e.speed = buf[i];
}

// ---------------------------------------------------------------------------
// Queries
// ---------------------------------------------------------------------------

/** True when the ball is on the ground and not moving up (rolling or at rest). */
export function isGrounded(b) { return b.z <= 0 && b.vz <= 0; }
/** Horizontal speed. */
export function speedXY(b) { return sqrt(b.vx * b.vx + b.vy * b.vy); }

// ---------------------------------------------------------------------------
// Kicks and aftertouch (§3.3)
// ---------------------------------------------------------------------------

/**
 * Launch the ball: set its velocity, clear spin and open the aftertouch window
 * along the horizontal kick direction. Ownership/lastTouch are the caller's
 * business (src/game/actions.js).
 * @param {number} [atMult=1] per-kick aftertouch multiplier (e.g. penaltyMul 0.5, 0 = none)
 * @param {number} [kicker=-1] player index stored in ball.at.kicker
 */
export function kickBall(b, vx, vy, vz, atMult = 1, kicker = -1) {
  // non-finite components (NaN, ±∞) are rejected as 0 (x − x is NaN for both)
  if (vx - vx !== 0) vx = 0;
  if (vy - vy !== 0) vy = 0;
  if (vz - vz !== 0) vz = 0;
  if (!(atMult >= 0)) atMult = 0;
  b.vx = vx; b.vy = vy; b.vz = vz; b.spin = 0; b.flags &= ~4;
  if (b.z < 0) b.z = 0;
  const at = b.at, l = sqrt(vx * vx + vy * vy);
  if (l > EPS_V && atMult > 0) {
    at.t = 0; at.dx = vx / l; at.dy = vy / l; at.kicker = kicker; at.mult = atMult;
  } else {
    at.t = 1e9; at.kicker = kicker; at.mult = atMult;
  }
}

/** True while the aftertouch window of the last kick is open. */
export function aftertouchActive(b, P) { return b.at.t < P.atWindow; }

/**
 * Apply one tick of aftertouch from the kicker's stick (sx, sy) (world axes;
 * |s| > 1 is scaled back to 1, so an unnormalised keyboard diagonal (1, 1)
 * is not 1.41× stronger; non-finite components count as 0; zero = no effect
 * but the window still runs). Call once per sim
 * tick, before the ball substeps (§4.8 order step 1). Advances at.t by dt.
 * Returns true if the window was open.
 *   w = 1 − t/window; fwd = s·d; side = s·n (n = left normal of d)
 *   curl: spin += side·w·curlRate·dt (clamped ±spinMax)
 *   lift (fwd < liftThresh): vz += −fwd·w·lift·dt; vxy ×= 1 − liftSpeedLoss·(−fwd)·w·dt
 *   dip  (fwd > dipThresh):  vz −= fwd·w·dip·dt (not below dipFloorVz); vxy ×= 1 + dipSpeedGain·fwd·w·dt
 * Every effect is scaled by at.mult × P.atMul (option 0.6/1.0/1.4).
 */
export function applyAftertouch(b, sx, sy, P, dt) {
  const at = b.at;
  if (!(at.t < P.atWindow)) return false;
  const w = (1 - at.t / P.atWindow) * at.mult * P.atMul;
  at.t += dt;
  if (w <= 0) return true;
  // non-finite → 0, then |s| ≤ 1 (fresh locals, not reassigned params: a
  // param/double merge would make the JIT box the double)
  const fx = sx - sx === 0 ? sx : 0, fy = sy - sy === 0 ? sy : 0;
  const s2 = fx * fx + fy * fy;
  const ks = s2 > 1 ? 1 / sqrt(s2) : 1;
  const ux = fx * ks, uy = fy * ks;
  const dx = at.dx, dy = at.dy;
  const fwd = ux * dx + uy * dy;
  const side = ux * dy - uy * dx;                  // s·n with n = (dy, −dx)
  // curl
  let spin = b.spin + side * w * P.atCurlRate * dt;
  const m = P.atSpinMax;
  b.spin = spin > m ? m : spin < -m ? -m : spin;
  // lift / dip
  if (fwd < P.atLiftThresh) {
    b.vz += -fwd * w * P.atLift * dt;
    const k = 1 - P.atLiftSpeedLoss * (-fwd) * w * dt;
    b.vx *= k; b.vy *= k;
  } else if (fwd > P.atDipThresh) {
    if (b.vz > P.atDipFloorVz) {
      const vz = b.vz - fwd * w * P.atDip * dt;
      b.vz = vz < P.atDipFloorVz ? P.atDipFloorVz : vz;
    }
    const k = 1 + P.atDipSpeedGain * fwd * w * dt;
    b.vx *= k; b.vy *= k;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Integration
// ---------------------------------------------------------------------------

/**
 * Integrate the ball over one substep dt (default/normally P.dt = 1/120 s):
 * gravity, quadratic drag, curl, spin decay, ground bounce, rolling friction.
 * Airborne: velocity first (explicit accel at the start of the substep), then
 * position with the AVERAGE of the old and new velocity (trapezoid), which is
 * exact under constant gravity; plain semi-implicit Euler landed every
 * flight ≈ one substep early (−2…−3 % carry on low hard shots, vs RK4).
 * Writes a BOUNCE contact on a real bounce. Does not test posts/net/players
 * (collide.js). Signature note (DECISIONS D-S5-4): §4.2's `stepBall(ball, dt,
 * env) → contacts` became (b, P, dt, contacts) → void to avoid allocation.
 * dt defaults to P.dt. Hot code (stepBallTick) calls stepBallSub instead.
 */
export function stepBall(b, P, dt, contacts) {
  _dt[0] = dt === undefined ? P.dt : dt;
  stepBallSub(b, P, contacts);
}
// the substep length travels in a typed array: a double argument to a
// non-inlined call would be boxed (one HeapNumber per substep)
const _dt = new Float64Array(2);                  // [0] dt, [1] bounce speed scratch

/** stepBall with dt = P.dt (allocation-free form used by collide.stepBallTick). */
export function stepBallP(b, P, contacts) {
  _dt[0] = P.dt;
  stepBallSub(b, P, contacts);
}

function stepBallSub(b, P, contacts) {
  const dt = _dt[0];
  decayFactors(P, dt);
  if (b.z > 0 || b.vz > 0) {
    // ---- airborne ----
    const vx = b.vx, vy = b.vy, vz = b.vz;
    const sp = sqrt(vx * vx + vy * vy + vz * vz);
    const kd = P.drag * sp;
    let ax = -kd * vx, ay = -kd * vy;
    const az = -((b.flags & 4) !== 0 ? P.g + P.dipG : P.g) - kd * vz;   // U73: BALL_FLAGS.DIP
    if (P.windOn !== 0) {
      // U11: wind, stronger with height (low drives barely move; lofted balls drift)
      const zh = b.z * P.windInvH, f = P.windLow + (1 - P.windLow) * (zh > 1 ? 1 : zh);
      ax += P.windX * f; ay += P.windY * f;
    }
    const hs = sqrt(vx * vx + vy * vy);
    if (b.spin !== 0 && hs > EPS_V) {
      // lateral accel along n̂(v) = (vy, −vx)/|v_xy|
      const k = (b.spin * P.curlAccel * (sp / P.curlRefSpeed)) / hs;
      ax += k * vy; ay -= k * vx;
    }
    const nvx = vx + ax * dt, nvy = vy + ay * dt, nvz = vz + az * dt;
    b.vx = nvx; b.vy = nvy; b.vz = nvz;
    const h = 0.5 * dt;
    b.x += (vx + nvx) * h; b.y += (vy + nvy) * h; b.z += (vz + nvz) * h;
    b.spin *= P._decayAir;
    if (b.z <= 0) {
      // ground impact: bounce or settle (inline: a rarely called helper stays
      // un-optimized and would box every double it touches)
      b.z = 0; b.flags &= ~4;
      const vin = -b.vz;
      if (vin < P.stopBounceVz) { b.vz = 0; return; }   // soft landing: just roll on
      const vout = P.bounceZ * vin;
      b.vx *= P.bounceXY; b.vy *= P.bounceXY;
      b.spin *= P.bounceSpinMul;
      b.vz = vout < P.stopBounceVz ? 0 : vout;
      _dt[1] = vin;
      pushContact(contacts, CONTACT.BOUNCE, -1, -1, b, _dt, 1);   // b.z is 0 here
    }
    return;
  }
  // ---- grounded: rolling / at rest ----
  b.z = 0; b.vz = 0;
  let vx = b.vx, vy = b.vy;
  const hs = sqrt(vx * vx + vy * vy);
  if (hs <= EPS_V) { b.vx = 0; b.vy = 0; b.spin *= P._decayGround; return; }
  if (b.spin !== 0) {
    // curl at ground strength: rotate the velocity, keep its speed
    const k = (b.spin * P.groundSpinMul * P.curlAccel * (hs / P.curlRefSpeed)) / hs * dt;
    const nx = vx + k * vy, ny = vy - k * vx;
    const s = hs / sqrt(nx * nx + ny * ny);
    vx = nx * s; vy = ny * s;
  }
  let rl = P.rollLin, rc = P.rollConst;
  if (P.mud !== 0) {
    // U11 mud patches: centre circle (radius² mudR2) and the goalmouth ellipses (mudGd from the line)
    const mx = b.x - P.mudCx, my = b.y - P.mudCy;
    const gy = b.y < P.mudCy ? b.y - P.mudGd : b.y - (P.mudLen - P.mudGd);
    const ex = mx * P.mudIRx, ey = gy * P.mudIRy;
    if (mx * mx + my * my < P.mudR2 || ex * ex + ey * ey < 1) { rl *= P.mudMul; rc *= P.mudMul; }
  }
  const ns = hs - (rl * hs + rc) * dt;
  if (ns <= 0) {
    // stops within this substep: move by the remaining distance (v²/2a style) and rest
    const a = rl * hs + rc;
    const d = (hs * hs) / (2 * a);
    b.x += (vx / hs) * d; b.y += (vy / hs) * d;
    b.vx = 0; b.vy = 0;
  } else {
    const s = ns / hs;
    b.vx = vx * s; b.vy = vy * s;
    b.x += b.vx * dt; b.y += b.vy * dt;
  }
  b.spin *= P._decayGround;
}

/**
 * Rotate the horizontal velocity of `b` by the angle in buf[i] (deterministic,
 * allocation-free: the angle travels in a Float64Array, not as a double
 * argument). Overwrites buf[i], buf[i + 1] with sin/cos.
 */
export function rotateVelXYAt(b, buf, i) {
  if (buf[i] === 0) return;
  sincosAt(buf, i);
  const s = buf[i], c = buf[i + 1], vx = b.vx, vy = b.vy;
  b.vx = vx * c - vy * s; b.vy = vx * s + vy * c;
}
const _rot = new Float64Array(2);
/** Rotate the horizontal velocity of `b` by angle a (convenience form of rotateVelXYAt). */
export function rotateVelXY(b, a) { _rot[0] = a; rotateVelXYAt(b, _rot, 0); }
