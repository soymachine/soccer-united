// collide.js — ball collisions (SYNTHESIS §4.8): posts/bar capsules, net
// volume with a sloped roof, player body capsules; plus stepBallTick(), the
// full 60 Hz ball update (aftertouch is applied by the caller first).
//
// All tests are SWEPT against the ball centre's path over one substep
// (p0 → p1), so a 32 m/s shot (0.27 m per 1/120 s substep) cannot tunnel
// through a 0.06 m post or a net panel. Resolution puts the ball at the first
// contact point and reflects the velocity; the rest of that substep's motion
// is dropped (≤ 8 ms, invisible).
//
// Geometry (built by createGoals from the locked pitch constants, D5):
//   posts:  vertical capsules at the post centres x = cx ± (halfWidth + postR),
//           on the goal line, z 0 .. crossbarZ + postR
//   bar:    horizontal capsule between the post tops at z = crossbarZ + postR
//           (its underside is the crossbar line z = crossbarZ)
//   net:    side panels at the post-centre x, back panel at depth `depth`,
//           roof sloping from crossbarZ (depth 0) to backBarZ (depth `depth`).
//           Panels are two-sided walls: an impact (normal speed ≥ RESTING_VN) keeps netAbsorb (0.1) of
//           the reflected velocity, from inside or outside.
//   mouth:  once the ball has fully crossed the goal line inside the goal
//           (IN_NET flag), the mouth plane also becomes a wall, so the ball
//           stays in the net until the rules move it (§4.8 "keeps the ball inside").
// Ball heights: b.z is the LOWEST point; the centre is at z + r (ball.js).
//
// Determinism: + − × ÷ and Math.sqrt only, prng for the ±spread angles and
// the crossbar-top nudge (consumed only on contacts, in fixed order).
//
// Allocation: none per step, including boxed doubles. Every geometric helper
// reads its inputs from and writes its results to the module register file
// W (a Float64Array) and returns only Smis/booleans, because a double passed
// to or returned from a call the JIT does not inline becomes a fresh
// HeapNumber (SYNTHESIS §4.1: 0 allocations per frame).

import { CONTACT, pushContact, stepBallP, rotateVelXYAt } from './ball.js';
import { rand } from '../math/prng.js';
import { BALL_FLAGS } from '../../game/state.js';

const sqrt = Math.sqrt;

/** Normal speed (m/s) below which a net contact is a resting/sliding one (no absorb, no event). */
export const RESTING_VN = 1.0;
/** Contacts slower than this are resolved but not reported (no event spam from resting contacts). */
export const MIN_REPORT_SPEED = 1.0;

/** ball.flags bits used here (aliases of state.js BALL_FLAGS, the single source). */
export const FLAG_IN_NET = BALL_FLAGS.IN_NET;
export const FLAG_HELD = BALL_FLAGS.HELD;

// ---------------------------------------------------------------------------
// Goals
// ---------------------------------------------------------------------------

/**
 * Build the two goals' collision data.
 * @param {object} GOAL  pitch.GOAL { halfWidth, postRadius, crossbarZ, depth, backBarZ }
 * @param {number} cx    pitch centre x (pitch.CX)
 * @param {number} length pitch length (pitch.LENGTH); end 0 at y = 0, end 1 at y = length
 * @returns {object[]} [goal0, goal1]
 */
export function createGoals(GOAL, cx, length) {
  const goals = [];
  for (let end = 0; end < 2; end++) {
    const postR = GOAL.postRadius;
    const off = GOAL.halfWidth + postR;
    const slope = (GOAL.backBarZ - GOAL.crossbarZ) / GOAL.depth;
    goals.push({
      end,
      lineY: end === 0 ? 0 : length,
      s: end === 0 ? -1 : 1,                  // sign of "depth" (behind the line) along y
      cx, xL: cx - off, xR: cx + off,
      halfWidth: GOAL.halfWidth,
      postR, barZ: GOAL.crossbarZ + postR,    // capsule axis height of the bar
      crossbarZ: GOAL.crossbarZ, backBarZ: GOAL.backBarZ, depth: GOAL.depth,
      slope, roofNorm: sqrt(1 + slope * slope),
    });
  }
  return goals;
}

/** Net roof height at a depth behind the line (clamped to [0, depth]). */
function roofZ(g, depth) {
  const d = depth < 0 ? 0 : depth > g.depth ? g.depth : depth;
  return g.crossbarZ + g.slope * d;
}

/** True if the ball CENTRE (x, y, zc) is inside goal g's net volume, fully behind the line by ≥ m. */
export function centreInGoal(g, x, y, zc, m = 0) {
  const depth = g.s * (y - g.lineY);
  return depth >= m && depth <= g.depth && x >= g.xL && x <= g.xR && zc >= 0 && zc <= roofZ(g, depth);
}

/**
 * centreInGoal for ball b without double arguments (hot path): margin P.r
 * (fully over the line) when `inner`, else −0.5 m (near the goal).
 */
function ballInGoal(g, b, P, inner) {
  const m = inner ? P.r : -0.5;
  const x = b.x, zc = b.z + P.r, depth = g.s * (b.y - g.lineY);
  if (!(depth >= m && depth <= g.depth && x >= g.xL && x <= g.xR && zc >= 0)) return false;
  return zc <= g.crossbarZ + g.slope * (depth < 0 ? 0 : depth > g.depth ? g.depth : depth);
}

// ---------------------------------------------------------------------------
// Register file (module scratch; see "Allocation" above)
// ---------------------------------------------------------------------------
const W = new Float64Array(40);
// ball centre at the start of the substep, and its path vector this substep
const P0X = 0, P0Y = 1, P0Z = 2, DX = 3, DY = 4, DZ = 5;
// capsule: axis start a, axis vector e, radius R; body velocity (bvx, bvy)
const AX = 6, AY = 7, AZ = 8, EX = 9, EY = 10, EZ = 11, RR = 12, BVX = 13, BVY = 14;
// results: hit parameter t, closest axis point q, plane side, contact speed
const T = 15, QX = 16, QY = 17, QZ = 18, SIDE = 19, SP = 20;
// plane test: signed distances f0/f1 at p0/p1 and unit normal n
const F0 = 21, F1 = 22, NX = 23, NY = 24, NZ = 25;
// degenerate-contact fallback normal (horizontal), spread angle scratch (2 slots)
const FBX = 26, FBY = 27, ANG = 28;
// query point for distToAxis2
const QPX = 30, QPY = 31, QPZ = 32;

// ---------------------------------------------------------------------------
// Swept capsule test (segment p0→p1 of the ball centre vs capsule a0→a1, radius R)
// ---------------------------------------------------------------------------

/**
 * Squared distance from the point W[QP*] to the capsule axis segment
 * W[A*] + u·W[E*]; writes the closest axis point into W[Q*] and returns
 * nothing (the distance is left in W[SP] — callers read it immediately).
 */
function distToAxis2() {
  const px = W[QPX], py = W[QPY], pz = W[QPZ], ax = W[AX], ay = W[AY], az = W[AZ];
  const ex = W[EX], ey = W[EY], ez = W[EZ];
  const ee = ex * ex + ey * ey + ez * ez;
  let u = ee > 0 ? ((px - ax) * ex + (py - ay) * ey + (pz - az) * ez) / ee : 0;
  u = u < 0 ? 0 : u > 1 ? 1 : u;
  const qx = ax + ex * u, qy = ay + ey * u, qz = az + ez * u;
  W[QX] = qx; W[QY] = qy; W[QZ] = qz;
  const dx = px - qx, dy = py - qy, dz = pz - qz;
  W[SP] = dx * dx + dy * dy + dz * dz;
}
/** distToAxis2 for the point p0 + m·d (m in W[SP] on entry). */
function distAlongPath2() {
  const m = W[SP];
  W[QPX] = W[P0X] + W[DX] * m; W[QPY] = W[P0Y] + W[DY] * m; W[QPZ] = W[P0Z] + W[DZ] * m;
  distToAxis2();
}

/**
 * Swept ball vs capsule (axis W[AX..EZ], radius W[RR], body velocity
 * W[BVX/BVY]) over this substep's path W[P0*] + t·W[D*]; on a hit, resolve it.
 * Returns true on a hit; W[SP] then holds the impact normal speed (0 if the
 * ball was already separating).
 *
 * Sweep: does the moving centre come within R of the axis? The
 * segment–segment closest approach (Ericson §5.1.9) brackets the entry, then
 * bisection finds it (the distance along a line to a convex set is convex,
 * so the bracket is exact).
 *
 * Resolve (written in the same function on purpose: hits are rare, and a
 * rarely called helper stays un-optimized and boxes every double it
 * touches): move the ball centre to the contact point (pushed out to exactly
 * R), reflect the velocity relative to the body with restitution e (postE or
 * playerE), then rotate the horizontal velocity by a random ±spread.
 *
 * Degenerate contact (centre exactly on the axis): the push direction is the
 * part of the motion perpendicular to the axis, reversed; if the motion is
 * parallel to the axis (e.g. a vertical fall onto a post axis) it is the
 * fallback normal W[FB*] (the goal's outward normal, or −y for players).
 * Pushing along −motion there would walk the ball up the post.
 *
 * Unstable top contact (normal within ~0.6° of vertical and almost no
 * horizontal relative speed, e.g. a ball dropped dead-centre on the
 * crossbar): a deterministic 0.1 m/s nudge (sign from the prng) is added
 * horizontally across the axis, so the ball cannot balance there forever.
 */
function capsuleContact(b, P, isPlayer, rng) {
  const R = W[RR], R2 = R * R;
  const p0x = W[P0X], p0y = W[P0Y], p0z = W[P0Z], dx = W[DX], dy = W[DY], dz = W[DZ];
  const ax = W[AX], ay = W[AY], az = W[AZ], ex = W[EX], ey = W[EY], ez = W[EZ];
  // ---- sweep ----
  W[SP] = 0; distAlongPath2();
  if (W[SP] < R2) W[T] = 0;                        // already touching at the start
  else {
    // closest approach between the two segments
    const dd = dx * dx + dy * dy + dz * dz;        // |d|²
    if (dd <= 1e-18) return false;                 // not moving and not touching
    const ee = ex * ex + ey * ey + ez * ez;        // |e|²
    const rx = p0x - ax, ry = p0y - ay, rz = p0z - az;
    const f = ex * rx + ey * ry + ez * rz;
    const c = dx * rx + dy * ry + dz * rz;
    let s;
    if (ee <= 1e-18) { s = -c / dd; s = s < 0 ? 0 : s > 1 ? 1 : s; }
    else {
      const de = dx * ex + dy * ey + dz * ez;
      const den = dd * ee - de * de;
      s = den > 1e-18 ? (de * f - c * ee) / den : 0;
      s = s < 0 ? 0 : s > 1 ? 1 : s;
      const u = (de * s + f) / ee;
      if (u < 0) { s = -c / dd; s = s < 0 ? 0 : s > 1 ? 1 : s; }
      else if (u > 1) { s = (de - c) / dd; s = s < 0 ? 0 : s > 1 ? 1 : s; }
    }
    W[SP] = s; distAlongPath2();
    if (W[SP] >= R2) return false;
    // bisection on [0, s] for the entry point (lo = outside, hi = inside)
    let lo = 0, hi = s;
    for (let i = 0; i < 20; i++) {
      const m = 0.5 * (lo + hi);
      W[SP] = m; distAlongPath2();
      if (W[SP] < R2) hi = m; else lo = m;
    }
    W[SP] = lo; distAlongPath2();                  // leaves the closest axis point in W[Q*]
    W[T] = lo;
  }

  // ---- resolve ----
  // both loads unconditional: a post hit must not reach a property load that only player
  // contacts ever executed (no type feedback → deopt, B3/sim-alloc-balance)
  const ePl = P.playerE, ePo = P.postE, sPl = P.playerSpread, sPo = P.postSpread;
  const r = P.r, e = isPlayer ? ePl : ePo, spread = isPlayer ? sPl : sPo;
  const t = W[T];
  let cx = p0x + dx * t, cy = p0y + dy * t, cz = p0z + dz * t;
  let nx = cx - W[QX], ny = cy - W[QY], nz = cz - W[QZ];
  let l = sqrt(nx * nx + ny * ny + nz * nz);
  if (l < 1e-9) {
    // degenerate: −(motion ⊥ axis), else the fallback normal
    const ee = ex * ex + ey * ey + ez * ez;
    let px = dx, py = dy, pz = dz;
    if (ee > 0) { const k = (px * ex + py * ey + pz * ez) / ee; px -= k * ex; py -= k * ey; pz -= k * ez; }
    const pl = sqrt(px * px + py * py + pz * pz);
    if (pl > 1e-9) { nx = -px / pl; ny = -py / pl; nz = -pz / pl; }
    else { nx = W[FBX]; ny = W[FBY]; nz = 0; }
    l = 0;
  } else { nx /= l; ny /= l; nz /= l; }
  const push = R - l + 1e-6;
  if (push > 0) { cx += nx * push; cy += ny * push; cz += nz * push; }
  b.x = cx; b.y = cy; b.z = cz - r;
  if (b.z < 0) b.z = 0;
  W[SP] = 0;
  // velocity relative to the body
  const bvx = W[BVX], bvy = W[BVY];
  const rvx = b.vx - bvx, rvy = b.vy - bvy, rvz = b.vz;
  const vn = rvx * nx + rvy * ny + rvz * nz;
  if (vn >= 0) return true;                        // separating already
  const k = (1 + e) * vn;
  b.vx = rvx - k * nx + bvx; b.vy = rvy - k * ny + bvy; b.vz = rvz - k * nz;
  if (rng && nx * nx + ny * ny < 1e-4) {
    const hvx = b.vx - bvx, hvy = b.vy - bvy;
    if (hvx * hvx + hvy * hvy < 0.0025) {
      // unstable top contact: nudge across the axis in the horizontal plane
      // (any horizontal direction works for a vertical axis)
      let hx = -ey, hy = ex;
      const hl = sqrt(hx * hx + hy * hy);
      if (hl > 1e-9) { hx /= hl; hy /= hl; } else { hx = 0; hy = 1; }
      const sgn = rand(rng) < 0.5 ? -0.1 : 0.1;
      b.vx += hx * sgn; b.vy += hy * sgn;
    }
  }
  if (rng && spread > 0) { W[ANG] = (rand(rng) * 2 - 1) * spread; rotateVelXYAt(b, W, ANG); }
  W[SP] = -vn;
  return true;
}

// ---------------------------------------------------------------------------
// Swept plane test (net panels)
// ---------------------------------------------------------------------------

/**
 * Ball centre moving p0→p1 against a plane with signed distance W[F0] at p0
 * and W[F1] at p1. Contact when it comes within r on its start side while
 * approaching. Returns true on contact with W[T] = t and W[SIDE] = ±1.
 */
function sweepPlane(P) {
  const r = P.r;
  const f0 = W[F0], f1 = W[F1];
  const side = f0 >= 0 ? 1 : -1;
  const g0 = side * f0, g1 = side * f1;
  if (g1 >= r || g1 >= g0) return false;           // still clear, or moving away/parallel
  W[T] = g0 > r ? (g0 - r) / (g0 - g1) : 0;
  W[SIDE] = side;
  return true;
}

// ---------------------------------------------------------------------------
// Collide the ball against one goal (posts, bar, net, mouth)
// ---------------------------------------------------------------------------

/** Load frame capsule k (0 left post, 1 right post, 2 bar) of goal g into W. */
function loadFrame(g, k, P) {
  const R = P.r + g.postR;
  if (k < 2) { W[AX] = k === 0 ? g.xL : g.xR; W[AZ] = 0; W[EX] = 0; W[EZ] = g.barZ; }
  else { W[AX] = g.xL; W[AZ] = g.barZ; W[EX] = g.xR - g.xL; W[EZ] = 0; }
  W[AY] = g.lineY; W[EY] = 0; W[RR] = R;
  W[BVX] = 0; W[BVY] = 0;
  W[FBX] = 0; W[FBY] = -g.s;                        // outward (in front of the goal line)
}

/** Path vector of this substep from W[P0*] to the ball's current centre. */
function loadPath(b, P) { W[DX] = b.x - W[P0X]; W[DY] = b.y - W[P0Y]; W[DZ] = b.z + P.r - W[P0Z]; }

/**
 * Swept collision of the ball against goal g. The substep's start centre must
 * be in W[P0X..P0Z] (setPathStart / stepBallTick). Returns the number of
 * contacts resolved.
 */
export function collideGoal(b, P, g, rng, contacts) {
  const r = P.r;
  // broad phase: segment AABB vs goal AABB (+ margins)
  const p0x = W[P0X], p0y = W[P0Y], p0z = W[P0Z];
  const x1 = b.x, y1 = b.y, z1 = b.z + r;
  const m = r + g.postR + 0.05;
  const yA = g.lineY, yB = g.lineY + g.s * g.depth;
  const gy0 = (yA < yB ? yA : yB) - m, gy1 = (yA > yB ? yA : yB) + m;
  if ((p0y < gy0 && y1 < gy0) || (p0y > gy1 && y1 > gy1)) return 0;
  if ((p0x < g.xL - m && x1 < g.xL - m) || (p0x > g.xR + m && x1 > g.xR + m)) return 0;
  if (p0z > g.barZ + m && z1 > g.barZ + m) return 0;
  return collideGoalNear(b, P, g, rng, contacts);
}

/**
 * Narrow phase of collideGoal (the ball's path overlaps the goal's box).
 * A separate function on purpose (B3/sim-alloc-balance): the broad phase above
 * runs 4× per tick and must stay optimized. V8 re-optimizes a function after a
 * deopt only once it has executed ~3000× its bytecode size, so a big function
 * that usually returns after the first few lines (as collideGoal did) ran
 * un-optimized — boxing every double — for minutes after any deopt.
 */
function collideGoalNear(b, P, g, rng, contacts) {
  const r = P.r, p0x = W[P0X], p0y = W[P0Y], p0z = W[P0Z];
  let hits = 0;
  // posts (vertical) and bar (horizontal)
  for (let k = 0; k < 3; k++) {
    loadPath(b, P); loadFrame(g, k, P);
    if (!capsuleContact(b, P, false, rng)) continue;
    if (W[SP] >= MIN_REPORT_SPEED) pushContact(contacts, k < 2 ? CONTACT.POST : CONTACT.BAR, k, g.end, b, W, SP);
    hits++;
  }

  // net panels: 0 back, 1 left side, 2 right side, 3 roof, 4 mouth (only when IN_NET)
  const inNet = (b.flags & FLAG_IN_NET) !== 0;
  let netHits = 0;
  for (let k = 0; k < 5; k++) {
    if (k === 4 && !inNet) break;
    loadPath(b, P);
    const cx1 = b.x, cy1 = b.y, cz1 = b.z + r;
    const dep0 = g.s * (p0y - g.lineY), dep1 = g.s * (cy1 - g.lineY);
    W[NX] = 0; W[NY] = 0; W[NZ] = 0;
    if (k === 0) { W[F0] = dep0 - g.depth; W[F1] = dep1 - g.depth; W[NY] = g.s; }
    else if (k === 1) { W[F0] = g.xL - p0x; W[F1] = g.xL - cx1; W[NX] = -1; }
    else if (k === 2) { W[F0] = p0x - g.xR; W[F1] = cx1 - g.xR; W[NX] = 1; }
    else if (k === 3) {
      const inv = 1 / g.roofNorm;
      W[F0] = (p0z - g.crossbarZ - g.slope * dep0) * inv; W[F1] = (cz1 - g.crossbarZ - g.slope * dep1) * inv;
      W[NY] = -g.slope * g.s * inv; W[NZ] = inv;
    } else { W[F0] = -dep0; W[F1] = -dep1; W[NY] = -g.s; }
    if (!sweepPlane(P)) continue;
    // extent check at the contact point (margins r close the seams between panels)
    const t = W[T];
    const cx = p0x + W[DX] * t, cy = p0y + W[DY] * t, cz = p0z + W[DZ] * t;
    const dep = g.s * (cy - g.lineY);
    let inside;
    if (k === 0) inside = cx >= g.xL - r && cx <= g.xR + r && cz <= g.backBarZ + r;
    else if (k <= 2) inside = dep >= 0 && dep <= g.depth + r && cz <= g.crossbarZ + g.slope * (dep < 0 ? 0 : dep > g.depth ? g.depth : dep) + r;
    else if (k === 3) {
      // From below (inside the goal) the roof's r-thick contact zone starts r
      // in FRONT of the line: a rising ball just under the bar touches the
      // roof plane while its centre is still at dep ∈ [−r, 0). Rejecting that
      // contact let it leave the goal up through the roof (critic B1 repro).
      inside = cx >= g.xL - r && cx <= g.xR + r && dep >= (W[SIDE] < 0 ? -r : 0) && dep <= g.depth + r;
    } else inside = cx >= g.xL - r && cx <= g.xR + r && cz <= g.crossbarZ + r;
    if (!inside) continue;
    // ---- resolve the net-panel contact ----
    // (written inline, not as a helper: net hits are rare, and a rarely
    // called helper stays un-optimized and boxes every double it touches;
    // inline, it is compiled with collideGoal and allocates nothing)
    // Impact (normal speed ≥ RESTING_VN): place the ball at the contact point
    // on its side and keep netAbsorb of the reflected velocity. Resting or
    // sliding contact (slower): keep the substep's tangential motion (end
    // point projected back to distance r) and remove only the normal
    // velocity, so a ball lying on the sloped roof slides off, not sticks.
    {
      const side = W[SIDE], nx = W[NX], ny = W[NY], nz = W[NZ];
      const vn = b.vx * nx + b.vy * ny + b.vz * nz;
      const sp = vn < 0 ? -vn : vn;
      const resting = sp < RESTING_VN;
      const u = resting ? 1 : t;
      let rx = p0x + W[DX] * u, ry = p0y + W[DY] * u, rz = p0z + W[DZ] * u;
      // distance from the plane at u: side·f1 when resting; exactly r for an
      // impact at t > 0; side·f0 (< r) when already touching at the start
      const gt = resting ? side * W[F1] : t === 0 ? side * W[F0] : r;
      if (gt < r) { const push = (r - gt + 1e-6) * side; rx += nx * push; ry += ny * push; rz += nz * push; }
      b.x = rx; b.y = ry; b.z = rz - r < 0 ? 0 : rz - r;
      W[SP] = 0;
      if (vn * side < 0) {                          // approaching the panel
        if (resting) { b.vx -= vn * nx; b.vy -= vn * ny; b.vz -= vn * nz; }
        else {
          // impact: the net swallows the ball
          const ka = P.netAbsorb;
          b.vx = (b.vx - 2 * vn * nx) * ka; b.vy = (b.vy - 2 * vn * ny) * ka; b.vz = (b.vz - 2 * vn * nz) * ka;
        }
        if (b.z <= 0 && b.vz < 0) b.vz = 0;
        W[SP] = sp;
      }
    }
    if (W[SP] >= MIN_REPORT_SPEED) pushContact(contacts, CONTACT.NET, k, g.end, b, W, SP);
    hits++; netHits++;
  }

  // A net resolution can push the centre into a post/bar near the outer
  // post/bar/roof junction: re-check the frame statically once.
  // Static push-out (no sweep, spread or report; inline for the reason above);
  // the inward normal velocity is reflected with postE.
  if (netHits > 0) for (let k = 0; k < 3; k++) {
    loadFrame(g, k, P);
    W[QPX] = b.x; W[QPY] = b.y; W[QPZ] = b.z + r;
    distToAxis2();
    const R = W[RR];
    if (W[SP] >= R * R) continue;
    const l = sqrt(W[SP]);
    let nx = W[FBX], ny = W[FBY], nz = 0;
    if (l >= 1e-9) { nx = (W[QPX] - W[QX]) / l; ny = (W[QPY] - W[QY]) / l; nz = (W[QPZ] - W[QZ]) / l; }
    const push = R - l + 1e-6;
    b.x += nx * push; b.y += ny * push; b.z += nz * push;
    if (b.z < 0) b.z = 0;
    const vn = b.vx * nx + b.vy * ny + b.vz * nz;
    if (vn < 0) { const ke = (1 + P.postE) * vn; b.vx -= ke * nx; b.vy -= ke * ny; b.vz -= ke * nz; }
  }

  // IN_NET bookkeeping: fully behind the line inside the goal
  if (ballInGoal(g, b, P, true)) b.flags |= FLAG_IN_NET;
  return hits;
}

/** Set the substep start centre (x, y, zc) used by collideGoal/collidePlayers. */
export function setPathStart(x, y, zc) { W[P0X] = x; W[P0Y] = y; W[P0Z] = zc; }

// ---------------------------------------------------------------------------
// Ball vs player bodies
// ---------------------------------------------------------------------------

/**
 * Swept ball vs vertical player body capsules (radius P.bodyR, from the
 * ground to P.bodyH). `bodies` are sim players ({ x, y, vx, vy, sentOff }).
 * Players ignoreA/ignoreB (e.g. the owner and the kicker during its no-touch
 * time) are skipped; so is anyone sentOff. Restitution P.playerE relative to
 * the body velocity, ±P.playerSpread. Index order → deterministic. The
 * substep start centre is read from W[P0*] (setPathStart).
 * Returns the index of the first player hit, or −1.
 */
export function collidePlayers(b, P, bodies, ignoreA, ignoreB, rng, contacts) {
  if (!bodies) return -1;
  const r = P.r, R = r + P.bodyR;
  const p0x = W[P0X], p0y = W[P0Y], p0z = W[P0Z];
  let first = -1;
  for (let i = 0; i < bodies.length; i++) {
    if (i === ignoreA || i === ignoreB || (P.skip >> i) & 1) continue;
    const p = bodies[i];
    if (p.sentOff) continue;
    const x1 = b.x, y1 = b.y, z1 = b.z + r;
    // cheap reject: path box vs body circle
    const lo = R + 0.01;
    if ((p0x < p.x - lo && x1 < p.x - lo) || (p0x > p.x + lo && x1 > p.x + lo)) continue;
    if ((p0y < p.y - lo && y1 < p.y - lo) || (p0y > p.y + lo && y1 > p.y + lo)) continue;
    if (p0z > P.bodyH + r && z1 > P.bodyH + r) continue;
    loadPath(b, P);
    // capsule axis from the ground (feet: a rolling ball meets a vertical wall,
    // not a rounded cap that would spike it into the grass) to bodyH − bodyR
    W[AX] = p.x; W[AY] = p.y; W[AZ] = 0; W[EX] = 0; W[EY] = 0; W[EZ] = P.bodyH - P.bodyR; W[RR] = R;
    W[BVX] = p.vx; W[BVY] = p.vy; W[FBX] = 0; W[FBY] = -1;
    if (!capsuleContact(b, P, true, rng)) continue;
    if (W[SP] > 0 && first < 0) first = i;
    if (W[SP] >= MIN_REPORT_SPEED) pushContact(contacts, CONTACT.PLAYER, i, -1, b, W, SP);
  }
  return first;
}

// ---------------------------------------------------------------------------
// Full ball tick
// ---------------------------------------------------------------------------

// last finite ball state (x, y, z, vx, vy, vz, spin), restored on NaN/∞
const LAST = new Float64Array(7);
let lastValid = false;

/**
 * One 60 Hz ball update (§4.8 step 5): P.substeps × (stepBall at P.dt, then
 * swept collisions with both goals and the player bodies). Aftertouch is
 * applied by the caller beforehand (ball.applyAftertouch). Held balls
 * (FLAG_HELD) are not simulated. `contacts.n` is reset first. Safety net: if
 * the ball state is ever non-finite after the tick (a bad value from outside
 * physics), it is restored to the last finite state, at rest.
 * @param {object} b       state.ball
 * @param {object} P       makeBallParams(T)
 * @param {object[]} goals createGoals(...)
 * @param {object[]|null} bodies state.players (or null for none)
 * @param {number} ignoreA player index not collided (owner), −1 for none
 * @param {number} ignoreB second ignored player (recent kicker), −1 for none
 * @param {object|null} rng  holder with rngState (MatchState) for spread angles
 * @param {object|null} contacts createContacts()
 */
export function stepBallTick(b, P, goals, bodies, ignoreA, ignoreB, rng, contacts) {
  if (contacts) contacts.n = 0;
  if (b.flags & FLAG_HELD) return;
  const r = P.r;
  for (let s = 0; s < P.substeps; s++) {
    W[P0X] = b.x; W[P0Y] = b.y; W[P0Z] = b.z + r;
    stepBallP(b, P, contacts);                     // one substep of P.dt
    // both goals (broad phase rejects the far one immediately)
    if (goals) for (let g = 0; g < goals.length; g++) collideGoal(b, P, goals[g], rng, contacts);
    // players: sweep from the same p0 (a goal hit already shortened the path)
    collidePlayers(b, P, bodies, ignoreA, ignoreB, rng, contacts);
    // IN_NET is cleared once the ball is clear of every goal (e.g. after the rules moved it)
    if ((b.flags & FLAG_IN_NET) && goals) {
      let near = false;
      for (let g = 0; g < goals.length; g++) if (ballInGoal(goals[g], b, P, false)) near = true;
      if (!near) b.flags &= ~FLAG_IN_NET;
    }
  }
  guardFinite(b);
}

/** Restore the last finite ball state if any field went NaN/∞ (x − x !== 0 for both). */
function guardFinite(b) {
  if (b.x - b.x === 0 && b.y - b.y === 0 && b.z - b.z === 0 && b.vx - b.vx === 0 && b.vy - b.vy === 0 &&
      b.vz - b.vz === 0 && b.spin - b.spin === 0) {
    LAST[0] = b.x; LAST[1] = b.y; LAST[2] = b.z; LAST[3] = b.vx; LAST[4] = b.vy; LAST[5] = b.vz; LAST[6] = b.spin;
    lastValid = true;
    return;
  }
  if (lastValid) { b.x = LAST[0]; b.y = LAST[1]; b.z = LAST[2]; }
  else { if (b.x - b.x !== 0) b.x = 0; if (b.y - b.y !== 0) b.y = 0; if (b.z - b.z !== 0) b.z = 0; }
  b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0;
}
