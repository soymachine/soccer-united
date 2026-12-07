// ik.js — two-bone analytic IK on posed joint positions (SYNTHESIS §4.7,
// DESIGN.md §5 "Runtime rules for S4b").
//
// The characters pass draws capsules between joint POSITIONS (CharacterDraw
// .joints), so IK works directly on the FK output `pose.P` (char frame, rp):
// it moves the middle joint (knee/elbow) and the end joint (ankle/hand) and
// carries the end's children (the toe) along. Bone lengths are taken from the
// current pose, so height classes and the armReach stretch (D-DF4) survive.
//
// The bend plane comes from a pole point — by default the current middle
// joint, i.e. the clip's own knee/elbow direction — so the solved limb bends
// the same way the clip does. An unreachable target is approached as far as
// the limb allows (the remaining distance goes to IK_MISS[0]).
//
//   solveTwoBone(P, a, b, c, [tx,ty,tz, poleX,poleY,poleZ])     // generic, in place
//   solveLeg(pose, side, [tx,ty,tz, weight])                    // side 0 = L, 1 = R; target = ankle
//   solveArm(rig, pose, side, [tx,ty,tz, weight])               // target = hand; armReach-aware
//   (argument blocks are Float64Arrays: no boxed doubles; miss → IK_MISS[0])
//
// All functions are allocation-free and deterministic; Math.* is fine here
// (presentation only — the sim never reads poses).


import { J } from './skeleton.js';

/** Leg chains [hip, knee, ankle, toe] and arm chains [shoulder, elbow, hand] by side (0 = L, 1 = R). */
export const LEG = [[J.hipL, J.knL, J.anL, J.toeL], [J.hipR, J.knR, J.anR, J.toeR]];
export const ARM = [[J.shL, J.elL, J.haL], [J.shR, J.elR, J.haR]];

const EPS = 1e-6;

/**
 * IK_MISS[0] = the miss distance (rp) of the last solve: the distance from the
 * solved end joint to its target (0 when reachable). Written instead of
 * returned — a returned double is boxed on the heap by V8 (D-ORC-5 alloc budget).
 */
export const IK_MISS = new Float64Array(1);

/**
 * Two-bone IK in place on a flat point array P (x,y,z per point).
 * a = root joint (fixed), b = middle joint, c = end joint;
 * A = [tx, ty, tz, px, py, pz]: the target and a pole point the middle joint
 * bends toward. Arguments travel in a Float64Array because doubles passed to a
 * non-inlined call are heap-boxed by V8 (the animator must not allocate).
 * The distance from the solved end joint to the target goes to IK_MISS[0].
 */
export function solveTwoBone(P, a, b, c, A) {
  const tx = A[0], ty = A[1], tz = A[2], px = A[3], py = A[4], pz = A[5];
  const ax = P[a * 3], ay = P[a * 3 + 1], az = P[a * 3 + 2];
  // lengths inlined (no len3 calls): when TurboFan does not inline a helper, its
  // double arguments and result are heap-boxed (≈10 B/frame in the match view,
  // B3-fix-render heap sampling)
  const e1x = P[b * 3] - ax, e1y = P[b * 3 + 1] - ay, e1z = P[b * 3 + 2] - az;
  const l1 = Math.sqrt(e1x * e1x + e1y * e1y + e1z * e1z);
  const e2x = P[c * 3] - P[b * 3], e2y = P[c * 3 + 1] - P[b * 3 + 1], e2z = P[c * 3 + 2] - P[b * 3 + 2];
  const l2 = Math.sqrt(e2x * e2x + e2y * e2y + e2z * e2z);
  let dx = tx - ax, dy = ty - ay, dz = tz - az;
  const d0 = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d0 < EPS || l1 < EPS || l2 < EPS) { IK_MISS[0] = d0; return; }
  dx /= d0; dy /= d0; dz /= d0;
  const dMin = Math.abs(l1 - l2) + 1e-4, dMax = l1 + l2 - 1e-4;
  const d = d0 < dMin ? dMin : d0 > dMax ? dMax : d0;
  // Perpendicular toward the pole: (pole − a) minus its component along d.
  let qx = px - ax, qy = py - ay, qz = pz - az;
  const qd = qx * dx + qy * dy + qz * dz;
  qx -= qd * dx; qy -= qd * dy; qz -= qd * dz;
  let qn = Math.sqrt(qx * qx + qy * qy + qz * qz);
  if (qn < EPS) {             // pole on the line: bend toward +y (forward) or, if parallel, +x
    qx = 0; qy = 1; qz = 0;
    const k = qy * dy; qx -= k * dx; qy -= k * dy; qz -= k * dz;
    qn = Math.sqrt(qx * qx + qy * qy + qz * qz);
    if (qn < EPS) { qx = 1 - dx * dx; qy = -dx * dy; qz = -dx * dz; qn = Math.sqrt(qx * qx + qy * qy + qz * qz) || 1; }
  }
  qx /= qn; qy /= qn; qz /= qn;
  const ca = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
  const sa = Math.sqrt(Math.max(0, 1 - ca * ca));
  P[b * 3] = ax + l1 * (ca * dx + sa * qx);
  P[b * 3 + 1] = ay + l1 * (ca * dy + sa * qy);
  P[b * 3 + 2] = az + l1 * (ca * dz + sa * qz);
  P[c * 3] = ax + d * dx; P[c * 3 + 1] = ay + d * dy; P[c * 3 + 2] = az + d * dz;
  IK_MISS[0] = d0 - d < 0 ? d - d0 : d0 - d;
}

const TB = new Float64Array(6);     // solveTwoBone argument block (leg/arm wrappers)

/**
 * Leg IK on a pose (char frame rp): move the ankle of `side` toward the target
 * T = [tx, ty, tz, weight] (blended with the clip ankle by weight 0..1); the
 * toe keeps its offset from the ankle (the clip's foot orientation).
 * Miss distance (rp) → IK_MISS[0].
 */
export function solveLeg(pose, side, T) {
  IK_MISS[0] = 0;
  const w = T[3];
  if (!(w > 0)) return;
  const P = pose.P, L = LEG[side], h = L[0], k = L[1], an = L[2], toe = L[3];
  const cx = P[an * 3], cy = P[an * 3 + 1], cz = P[an * 3 + 2];
  const wk = w < 1 ? w : 1;
  TB[0] = cx + (T[0] - cx) * wk; TB[1] = cy + (T[1] - cy) * wk; TB[2] = cz + (T[2] - cz) * wk;
  // Pole: the clip knee pushed forward a little, so a straight clip leg still bends forward.
  TB[3] = P[k * 3]; TB[4] = P[k * 3 + 1] + 0.5; TB[5] = P[k * 3 + 2];
  solveTwoBone(P, h, k, an, TB);
  const ox = P[an * 3] - cx, oy = P[an * 3 + 1] - cy, oz = P[an * 3 + 2] - cz;
  P[toe * 3] += ox; P[toe * 3 + 1] += oy; P[toe * 3 + 2] += oz;
}

/**
 * Arm IK (char frame rp): the hand of `side` toward T = [tx, ty, tz, weight].
 * The forearm length follows the armReach rule of skeleton.fk
 * (rest forearm + extra·max(0, dir.z)), re-solved twice so the stretch matches
 * the new forearm direction. Pole: the clip elbow pushed backward/outward.
 */
export function solveArm(rig, pose, side, T) {
  IK_MISS[0] = 0;
  const w = T[3];
  if (!(w > 0)) return;
  const P = pose.P, A = ARM[side], s = A[0], e = A[1], h = A[2];
  const cx = P[h * 3], cy = P[h * 3 + 1], cz = P[h * 3 + 2];
  const wk = w < 1 ? w : 1;
  const R = rig.rest;
  const rx = R[h * 3] - R[e * 3], ry = R[h * 3 + 1] - R[e * 3 + 1], rz = R[h * 3 + 2] - R[e * 3 + 2];
  const base = Math.sqrt(rx * rx + ry * ry + rz * rz);
  for (let it = 0; it < 2; it++) {
    TB[0] = cx + (T[0] - cx) * wk; TB[1] = cy + (T[1] - cy) * wk; TB[2] = cz + (T[2] - cz) * wk;
    if (it === 0) { TB[3] = P[e * 3] + (side ? 0.4 : -0.4); TB[4] = P[e * 3 + 1] - 0.6; TB[5] = P[e * 3 + 2]; }
    solveTwoBone(P, s, e, h, TB);
    if (!rig.armExtra) break;
    // Re-stretch the forearm for its new direction (armReach, D-DF4).
    const vx = P[h * 3] - P[e * 3], vy = P[h * 3 + 1] - P[e * 3 + 1], vz = P[h * 3 + 2] - P[e * 3 + 2];
    const L = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
    const want = base + rig.armExtra * Math.max(0, vz / L);
    if (Math.abs(want - L) < 1e-3) break;
    P[h * 3] = P[e * 3] + vx * want / L; P[h * 3 + 1] = P[e * 3 + 1] + vy * want / L; P[h * 3 + 2] = P[e * 3 + 2] + vz * want / L;
  }
}
