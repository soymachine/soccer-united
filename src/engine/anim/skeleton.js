// skeleton.js — the 16-joint character rig and its forward kinematics
// (SYNTHESIS §4.6 topology, DESIGN.md §3 / data/anim/_rig.json sizes).
//
// Clip convention (tools/anim/README.md "Clip convention", shared with
// tools/anim/validate.mjs fk() and tools/anim/rig.py):
//   - Character frame: +x = the character's right, +y = forward, +z = up, in
//     rig px (1 rp = 0.14 m). Ground = z 0; the character origin is the ground
//     point under the rest pelvis.
//   - rot[j] = [rx, ry, rz] degrees, local XYZ: R = Rx·Ry·Rz on column vectors.
//     G_j = G_parent·R_j and p_j = p_parent + G_parent·(rest_j − rest_parent).
//   - root = [dx, dy, dz] rp added to the pelvis rest position.
//   - armReach (D-DF4; 0 since U70, D-U70-1): after FK the forearm (elbow→hand) grows by
//     extra_rp·max(0, dir.z) — raised hands reach the top head row.
//   - Toe = ankle + G_ankle·(0, toeForward, 0).
//
// World axes (src/README.md): x right across the pitch, y DOWN the screen,
// z up — a left-handed frame, so a character facing `face` (0 = +x, π/2 =
// +y, toward the viewer) maps char → world with
//   forward F = (cos f, sin f, 0),  right R = (−sin f, cos f, 0),  up = z.
// (Facing the viewer, his right hand is on the screen's left.)
//
// Everything here is presentation code: Math.sin/cos are fine (not the sim).
// Hot-path functions take `out` buffers and allocate nothing.
//
//   const rig = createRig(T.anim);                     // rest pose, armReach, figureDepthScale
//   const pose = createPose();                         // { P: 18×3 rp, G: 16×9 }
//   rotFromFrame(clip.frames[k], rot);                 // Float32Array(48) degrees
//   fk(rig, rot, root, pose, heightClass);             // char-frame joints (+ toes)
//   toWorld(rig, pose, face, outJoints, outAxes);      // world-axes metres, root-relative

/** Joint order [LOCK] (§4.3). Points 16/17 are the toes (derived, not joints). */
export const JOINTS = ['pelvis', 'spine', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR',
  'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR'];
export const PARENTS = [-1, 0, 1, 2, 1, 4, 5, 1, 7, 8, 0, 10, 11, 0, 13, 14];
export const NJ = 16;
/** Number of posed points: 16 joints + toeL (16) + toeR (17). */
export const NP = 18;
export const J = Object.freeze(Object.fromEntries([...JOINTS.map((n, i) => [n, i]), ['toeL', 16], ['toeR', 17]]));
/** Axes exported per pose (rotation matrices, world axes): pelvis, spine, head. */
export const AXES = Object.freeze({ pelvis: 0, spine: 1, head: 2 });

const D2R = Math.PI / 180;
const AXIS_JOINTS = [0, 1, 3];   // pelvis, spine, head

/**
 * Build the rig from tuning (T.anim). `anim.rig.rest_rp` holds (x, z) per joint;
 * `armReach.extra_rp`, `figureDepthScale`, `toeForward_rp`, `heightClassLeg_rp`.
 * `override` (e.g. the parsed data/anim/_rig.json) wins field by field.
 */
export function createRig(anim, override = null) {
  const r = anim.rig || anim;
  const restSrc = override?.rest_rp || r.rest_rp;
  const rest = new Float32Array(NJ * 3);
  for (let j = 0; j < NJ; j++) {
    const v = restSrc[JOINTS[j]];
    if (!v) throw new Error(`rig: missing rest pose for ${JOINTS[j]}`);
    rest[j * 3] = v[0]; rest[j * 3 + 1] = v.length === 3 ? v[1] : 0; rest[j * 3 + 2] = v.length === 3 ? v[2] : v[1];
  }
  return {
    rest,
    armExtra: override?.armReach?.extra_rp ?? r.armReach?.extra_rp ?? 0,
    armClipAdd: override?.armReach?.clipAdd_rp ?? r.armReach?.clipAdd_rp ?? 0,
    depthScale: override?.figureDepthScale ?? r.figureDepthScale ?? 1,
    /** Depth-squash pivot range between the ankles, metres (B3; 0 = root pivot). See projection.js figurePivotPx. */
    depthPivot: override?.figureDepthPivot_m ?? r.figureDepthPivot_m ?? 0,
    /** …applied only while the head is at least this high (m): lying figures keep the root pivot. */
    depthPivotMinHeadZ: r.figureDepthPivotMinHeadZ_m ?? 0,
    toeForward: r.toeForward_rp ?? 1.2,
    rpMetres: anim.rpMetres ?? 0.14,
    /** Leg length change per height class (0 short, 1 normal, 2 tall), rp. */
    heightClassLeg: r.heightClassLeg_rp || [-1, 0, 1],
  };
}

/** Allocate a pose buffer: P = 18 points × 3 (char frame, rp), G = 16 × 3×3 row-major rotations. */
export function createPose() {
  return { P: new Float32Array(NP * 3), G: new Float32Array(NJ * 9) };
}

/** Copy a clip frame's `rot` ([[rx,ry,rz] × 16]) into a flat Float32Array(48). */
export function rotFromFrame(frame, out = new Float32Array(NJ * 3)) {
  const rot = frame.rot;
  for (let j = 0; j < NJ; j++) { out[j * 3] = rot[j][0]; out[j * 3 + 1] = rot[j][1]; out[j * 3 + 2] = rot[j][2]; }
  return out;
}

// 3×3 row-major helpers on Float32Array slices (offset o).
function eulerInto(rx, ry, rz, m, o) {
  const a = rx * D2R, b = ry * D2R, c = rz * D2R;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cc = Math.cos(c), sc = Math.sin(c);
  // Rx·Ry·Rz
  m[o] = cb * cc;                 m[o + 1] = -cb * sc;                m[o + 2] = sb;
  m[o + 3] = sa * sb * cc + ca * sc; m[o + 4] = -sa * sb * sc + ca * cc; m[o + 5] = -sa * cb;
  m[o + 6] = -ca * sb * cc + sa * sc; m[o + 7] = ca * sb * sc + sa * cc; m[o + 8] = ca * cb;
}
const TMP = new Float32Array(9);
function mulInto(A, ao, B, bo, out, oo) {   // out = A·B (out may not alias A/B)
  for (let i = 0; i < 3; i++) for (let k = 0; k < 3; k++) {
    out[oo + i * 3 + k] = A[ao + i * 3] * B[bo + k] + A[ao + i * 3 + 1] * B[bo + 3 + k] + A[ao + i * 3 + 2] * B[bo + 6 + k];
  }
}

/**
 * Forward kinematics (allocation-free).
 * @param rig   createRig()
 * @param rot   Float32Array(48) local Euler degrees (rotFromFrame), or null = rest
 * @param root  [dx, dy, dz] rp (clip root offset), or null
 * @param pose  createPose() — receives P (18 points, char frame rp) and G (16 world rotations)
 * @param heightClass 0 short / 1 normal / 2 tall: thigh and shin each change by heightClassLeg/2
 */
export function fk(rig, rot, root, pose, heightClass = 1) {
  const { rest } = rig;
  const P = pose.P, G = pose.G;
  const dLeg = rig.heightClassLeg[heightClass] ?? 0;
  for (let j = 0; j < NJ; j++) {
    const p = PARENTS[j];
    if (rot) eulerInto(rot[j * 3], rot[j * 3 + 1], rot[j * 3 + 2], TMP, 0);
    else { TMP.fill(0); TMP[0] = TMP[4] = TMP[8] = 1; }
    if (p < 0) {
      for (let k = 0; k < 9; k++) G[k] = TMP[k];
      P[0] = rest[0] + (root ? root[0] : 0);
      P[1] = rest[1] + (root ? root[1] : 0);
      P[2] = rest[2] + (root ? root[2] : 0) + dLeg;     // taller legs lift the pelvis
    } else {
      mulInto(G, p * 9, TMP, 0, G, j * 9);
      let ox = rest[j * 3] - rest[p * 3], oy = rest[j * 3 + 1] - rest[p * 3 + 1], oz = rest[j * 3 + 2] - rest[p * 3 + 2];
      if (j === 11 || j === 12 || j === 14 || j === 15) oz -= dLeg * 0.5;   // knee/ankle: longer thigh/shin
      const g = p * 9;
      P[j * 3] = P[p * 3] + G[g] * ox + G[g + 1] * oy + G[g + 2] * oz;
      P[j * 3 + 1] = P[p * 3 + 1] + G[g + 3] * ox + G[g + 4] * oy + G[g + 5] * oz;
      P[j * 3 + 2] = P[p * 3 + 2] + G[g + 6] * ox + G[g + 7] * oy + G[g + 8] * oz;
      if ((j === 6 || j === 9) && rig.armExtra) {      // armReach (D-DF4)
        const vx = P[j * 3] - P[p * 3], vy = P[j * 3 + 1] - P[p * 3 + 1], vz = P[j * 3 + 2] - P[p * 3 + 2];
        const L = Math.sqrt(vx * vx + vy * vy + vz * vz);
        if (L > 1e-9) {
          const s = (L + rig.armExtra * Math.max(0, vz / L)) / L;
          P[j * 3] = P[p * 3] + vx * s; P[j * 3 + 1] = P[p * 3 + 1] + vy * s; P[j * 3 + 2] = P[p * 3 + 2] + vz * s;
        }
      }
    }
  }
  // Toes: ankle + G_ankle·(0, toeForward, 0)
  for (let s = 0; s < 2; s++) {
    const a = s ? 15 : 12, t = 16 + s, g = a * 9, f = rig.toeForward;
    P[t * 3] = P[a * 3] + G[g + 1] * f;
    P[t * 3 + 1] = P[a * 3 + 1] + G[g + 4] * f;
    P[t * 3 + 2] = P[a * 3 + 2] + G[g + 7] * f;
  }
  return pose;
}

/**
 * Character frame (rp) → world axes (metres), relative to the character origin
 * (ground point under the rest pelvis), for a facing angle `face` (rad, state.js
 * convention). Writes 18 points into outJoints (Float32Array(54)) and, when
 * given, the pelvis/spine/head rotation matrices in world axes into outAxes
 * (Float32Array(27), row-major 3×3 each, columns = the bone's x/y/z axes).
 */
export function toWorld(rig, pose, face, outJoints, outAxes = null) {
  const c = Math.cos(face), s = Math.sin(face), m = rig.rpMetres;
  // char (x right, y fwd, z up) → world: X = −s·x + c·y, Y = c·x + s·y, Z = z
  const P = pose.P;
  for (let i = 0; i < NP; i++) {
    const x = P[i * 3], y = P[i * 3 + 1], z = P[i * 3 + 2];
    outJoints[i * 3] = (-s * x + c * y) * m;
    outJoints[i * 3 + 1] = (c * x + s * y) * m;
    outJoints[i * 3 + 2] = z * m;
  }
  if (outAxes) {
    const G = pose.G, src = AXIS_JOINTS;
    for (let a = 0; a < 3; a++) {
      const g = src[a] * 9, o = a * 9;
      for (let col = 0; col < 3; col++) {
        const x = G[g + col], y = G[g + 3 + col], z = G[g + 6 + col];
        outAxes[o + col] = -s * x + c * y;
        outAxes[o + 3 + col] = c * x + s * y;
        outAxes[o + 6 + col] = z;
      }
    }
  }
  return outJoints;
}

/** Quantize a facing angle to `steps` directions: returns the step index 0..steps−1 (0 = +x). */
export function yawStepOf(face, steps = 8) {
  const k = Math.round(face / (2 * Math.PI / steps));
  return ((k % steps) + steps) % steps;
}
/** Angle of a facing step. */
export function yawOfStep(step, steps = 8) { return step * (2 * Math.PI / steps); }
