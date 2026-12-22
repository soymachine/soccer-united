// skeleton-v2.js — derived-joint layer of character model v2 (opt-in, `?model=v2`).
//
// The 16-joint rig (skeleton.js) stays the animation contract: every clip in
// data/anim/ is authored against it and nothing here changes FK, IK or the sim.
// After FK (+ IK) this module derives a richer point set from the posed 18
// points (16 joints + 2 toes) and the 3 exported bone frames (pelvis, spine,
// head) alone, so it works on anything that carries a CharacterDraw (match
// figures, pose-inspector specs, match captures):
//
//   waist / chest / chestTop    the spine split in two: the waist follows the
//                               pelvis↔spine mid frame, the chest the spine
//                               frame (bend and twist distributed)
//   neckTop                     a real neck segment (neck joint → under the jaw)
//   clavicles + shoulders       sternum ends; the shoulder point rises and moves
//                               forward with arm elevation (shrug)
//   hands                       mitt centre past the wrist along the forearm,
//                               palm normal from the elbow bend plane
//   feet                        heel / ball / toe tip from the ankle→toe line
//                               and the shin (foot pitch); every foot point is
//                               kept ≥ soleR above the ground (feet never sink)
//   hip sides, thigh hem, calf, sock top, sleeve hem, jaw, hair cap
//
// Frame-agnostic: the input may be the character frame (rp) or world axes in
// metres (CharacterDraw.joints, × PLAYER_SCALE); `unit` = the length of 1 rig
// px in the input's units. z is up and the ground is z = 0 in both.
// Offsets come from the body definition (data/model/body-v2.json `skeleton`).
//
//   const derive = createDeriver(def.skeleton);   // def = parsed body-v2.json (or null: defaults)
//   const out = createV2Pose();                    // { P: NV2×3, V: NVEC×3 }
//   derive(joints, axes, unit, out);               // allocation-free
//
// Presentation only (Math.* is fine): never imported by the sim.

/** Derived point indices (0..17 = the 18 posed points of skeleton.js, copied). */
export const V2 = Object.freeze({
  pelvis: 0, spine: 1, neck: 2, head: 3, shL: 4, elL: 5, haL: 6, shR: 7, elR: 8, haR: 9,
  hipL: 10, knL: 11, anL: 12, hipR: 13, knR: 14, anR: 15, toeL: 16, toeR: 17,
  waist: 18, chest: 19, chestTop: 20, neckTop: 21,
  clavL: 22, clavR: 23, shoulderL: 24, shoulderR: 25, handL: 26, handR: 27,
  hipSideL: 28, hipSideR: 29, hemL: 30, hemR: 31, calfL: 32, calfR: 33, sockL: 34, sockR: 35,
  sleeveL: 36, sleeveR: 37, jaw: 38, hairCap: 39,
  heelL: 40, ballL: 41, tipL: 42, heelR: 43, ballR: 44, tipR: 45,
  kneeCapL: 46, kneeCapR: 47,
});
export const NV2 = 48;
/** Derived unit vectors: palm normals, foot up / forward, waist + chest frame columns. */
export const V2VEC = Object.freeze({ palmL: 0, palmR: 1, footUpL: 2, footUpR: 3, footFwdL: 4, footFwdR: 5,
  waistR: 6, waistF: 7, waistU: 8, chestR: 9, chestF: 10, chestU: 11 });
export const NVEC = 12;
/** L/R counterpart of every derived point (mirror symmetry; −1 = self). */
export const V2_MIRROR = Object.freeze((() => {
  const names = Object.keys(V2), out = new Array(NV2).fill(-1);
  for (const n of names) {
    const i = V2[n];
    const m = n.endsWith('L') ? n.slice(0, -1) + 'R' : n.endsWith('R') ? n.slice(0, -1) + 'L' : n;
    out[i] = V2[m] ?? i;
  }
  return out;
})());

/** Default derived-joint offsets (rig px; body-v2.json `skeleton` overrides field by field). */
export const DEFAULT_SKELETON = Object.freeze({
  waistUp_rp: 1.0,        // waist point above the pelvis joint (mid frame)
  chestUp_rp: 0.55,       // ribcage centre above the spine joint (spine frame)
  chestTopUp_rp: 1.25,    // top of the ribcage (shoulder line) above the spine joint
  neckTopDown_rp: 1.25,   // neck top below the head centre (head frame)
  clavIn_rp: 0.7,         // sternum end of a clavicle: from the neck joint toward the shoulder
  clavDown_rp: 0.35,
  shrugUp_rp: 0.45,       // shoulder lift at full arm elevation (upper arm along the spine up)
  shrugFwd_rp: 0.35,      // shoulder forward shift with the arm reaching forward
  shoulderIn: 0.06,       // pull the shoulder point toward the clavicle (fraction)
  handFwd_rp: 0.45,       // mitt centre past the wrist (hand joint) along the forearm
  heelBack_rp: 0.45, heelDown_rp: 0.55,
  ballFwd_rp: 1.05, ballDown_rp: 0.6,
  tipFwd_rp: 1.55, tipDown_rp: 0.45,
  soleR_rp: 0.38,         // every foot point stays ≥ this above the ground
  hipSide_rp: 1.55, hipSideDown_rp: 0.35,
  hemT: 0.42,             // shorts hem along hip → knee
  calfT: 0.36, calfBack_rp: 0.22,   // calf bulge along knee → ankle, pushed behind the shin
  sockT: 0.2,             // sock top along knee → ankle
  sleeveT: 0.48,          // sleeve hem along shoulder → elbow
  jawFwd_rp: 0.75, jawDown_rp: 0.95,
  hairUp_rp: 0.3, hairBack_rp: 0.25,
  kneeFwd_rp: 0.25,
  // U56 (D-U56-1): stature = bone-length factors applied to the posed figure before the
  // derivation (presentation only; the clips, the rig and the sim are untouched). Each bone
  // keeps its direction and its length × the factor of its group; the figure is then moved
  // up / down so its lowest ankle / toe stays exactly where the clip put it (feet planted,
  // a jump keeps its clearance). All 1 = the identity (byte-identical figures).
  //   torso  pelvis→spine, spine→neck      neck   neck→head
  //   leg    hip→knee, knee→ankle          arm    shoulder→elbow, elbow→hand
  //   shoulderW  spine→shoulder (the shoulder span)   hipW  pelvis→hip (the hip span)
  stature: null,
});

export function createV2Pose() {
  return { P: new Float32Array(NV2 * 3), V: new Float32Array(NVEC * 3) };
}

/**
 * The stature layer alone: fn(J) → the 18 posed points with the drawn bone lengths (its own buffer, overwritten by
 * the next call), or null when every factor is 1. Also used by the animator, so the ball sits in the hands that are DRAWN (U70).
 */
export function createStature(St) {
  St = St || {};
  // U56 stature: factor per child joint (index 1..15; 0 = the pelvis, the chain root)
  const f = (k) => (Number.isFinite(+St[k]) && +St[k] > 0 ? +St[k] : 1);
  const BF = new Float64Array([1, f('torso'), f('torso'), f('neck'), f('shoulderW'), f('arm'), f('arm'),
    f('shoulderW'), f('arm'), f('arm'), f('hipW'), f('leg'), f('leg'), f('hipW'), f('leg'), f('leg')]);
  let on = false;
  for (let j = 1; j < 16; j++) if (BF[j] !== 1) on = true;
  if (!on) return null;
  const JS = new Float32Array(54);
  // parents of the 18 posed points (skeleton.js PARENTS + the toes on their ankles)
  const PAR = [-1, 0, 1, 2, 1, 4, 5, 1, 7, 8, 0, 10, 11, 0, 13, 14, 12, 15];
  return function stature(J) {
    JS[0] = J[0]; JS[1] = J[1]; JS[2] = J[2];
    for (let j = 1; j < 18; j++) {          // parents come before children in this order
      const q = PAR[j], k = j < 16 ? BF[j] : 1;
      JS[j * 3] = JS[q * 3] + (J[j * 3] - J[q * 3]) * k;
      JS[j * 3 + 1] = JS[q * 3 + 1] + (J[j * 3 + 1] - J[q * 3 + 1]) * k;
      JS[j * 3 + 2] = JS[q * 3 + 2] + (J[j * 3 + 2] - J[q * 3 + 2]) * k;
    }
    // keep the lowest foot point (ankles, toes) at its clip height
    const lo0 = Math.min(J[38], J[47], J[50], J[53]), lo1 = Math.min(JS[38], JS[47], JS[50], JS[53]);
    const dz = lo0 - lo1;
    for (let j = 0; j < 18; j++) JS[j * 3 + 2] += dz;
    return JS;
  };
}

/**
 * Build the deriver. `cfg` = body-v2.json `skeleton` (or null). Returns
 * derive(J, A, unit, out): J = 18×3 posed points, A = 27 (pelvis / spine / head
 * 3×3 row-major, columns = bone right / forward / up), unit = input length of 1 rp,
 * out = createV2Pose(). Allocation-free; deterministic.
 */
export function createDeriver(cfg = null) {
  const C = { ...DEFAULT_SKELETON, ...(cfg || {}) };
  // numeric config in a typed array (hot path reads no object properties of doubles)
  const K = new Float64Array([
    C.waistUp_rp, C.chestUp_rp, C.chestTopUp_rp, C.neckTopDown_rp, C.clavIn_rp, C.clavDown_rp,   // 0-5
    C.shrugUp_rp, C.shrugFwd_rp, C.shoulderIn, C.handFwd_rp,                                     // 6-9
    C.heelBack_rp, C.heelDown_rp, C.ballFwd_rp, C.ballDown_rp, C.tipFwd_rp, C.tipDown_rp, C.soleR_rp, // 10-16
    C.hipSide_rp, C.hipSideDown_rp, C.hemT, C.calfT, C.calfBack_rp, C.sockT, C.sleeveT,           // 17-23
    C.jawFwd_rp, C.jawDown_rp, C.hairUp_rp, C.hairBack_rp, C.kneeFwd_rp,                          // 24-28
  ]);
  const T3 = new Float64Array(12);   // scratch vectors
  const stature = createStature(C.stature), statOn = !!stature;
  return function derive(J, A, unit, out) {
    if (statOn) J = stature(J);
    const P = out.P, V = out.V, u = unit;
    for (let k = 0; k < 54; k++) P[k] = J[k];
    // bone frame columns: A[m*9 + row*3 + col]
    // waist frame: normalized mean of the pelvis and spine frames (Gram–Schmidt on up, then right)
    let ux = A[2] + A[11], uy = A[5] + A[14], uz = A[8] + A[17];
    let l = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1; ux /= l; uy /= l; uz /= l;
    let rx = A[0] + A[9], ry = A[3] + A[12], rz = A[6] + A[15];
    let d = rx * ux + ry * uy + rz * uz; rx -= d * ux; ry -= d * uy; rz -= d * uz;
    l = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1; rx /= l; ry /= l; rz /= l;
    // forward: mean of the two forward columns, orthogonalized (no cross product: world
    // axes are a left-handed frame, character axes right-handed — this works in both)
    let fx = A[1] + A[10], fy = A[4] + A[13], fz = A[7] + A[16];
    d = fx * ux + fy * uy + fz * uz; fx -= d * ux; fy -= d * uy; fz -= d * uz;
    d = fx * rx + fy * ry + fz * rz; fx -= d * rx; fy -= d * ry; fz -= d * rz;
    l = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1; fx /= l; fy /= l; fz /= l;
    V[18] = rx; V[19] = ry; V[20] = rz; V[21] = fx; V[22] = fy; V[23] = fz; V[24] = ux; V[25] = uy; V[26] = uz;
    V[27] = A[9]; V[28] = A[12]; V[29] = A[15]; V[30] = A[10]; V[31] = A[13]; V[32] = A[16]; V[33] = A[11]; V[34] = A[14]; V[35] = A[17];
    // waist / chest / chestTop
    setP(P, 18, J[0] + ux * K[0] * u, J[1] + uy * K[0] * u, J[2] + uz * K[0] * u);
    const sUx = A[11], sUy = A[14], sUz = A[17], sRx = A[9], sRy = A[12], sRz = A[15], sFx = A[10], sFy = A[13], sFz = A[16];
    setP(P, 19, J[3] + sUx * K[1] * u, J[4] + sUy * K[1] * u, J[5] + sUz * K[1] * u);
    setP(P, 20, J[3] + sUx * K[2] * u, J[4] + sUy * K[2] * u, J[5] + sUz * K[2] * u);
    // neck top (head frame up = column 2 of axes 2)
    const hRx = A[18], hRy = A[21], hRz = A[24], hFx = A[19], hFy = A[22], hFz = A[25], hUx = A[20], hUy = A[23], hUz = A[26];
    setP(P, 21, J[9] - hUx * K[3] * u, J[10] - hUy * K[3] * u, J[11] - hUz * K[3] * u);
    // jaw, hair cap
    setP(P, 38, J[9] + (hFx * K[24] - hUx * K[25]) * u, J[10] + (hFy * K[24] - hUy * K[25]) * u, J[11] + (hFz * K[24] - hUz * K[25]) * u);
    setP(P, 39, J[9] + (hUx * K[26] - hFx * K[27]) * u, J[10] + (hUy * K[26] - hFy * K[27]) * u, J[11] + (hUz * K[26] - hFz * K[27]) * u);
    // arms: clavicles, shrugged shoulders, sleeve hems, hands, palm normals
    for (let s = 0; s < 2; s++) {
      const sh = s ? 7 : 4, el = sh + 1, ha = sh + 2;
      const sx = J[sh * 3], sy = J[sh * 3 + 1], sz = J[sh * 3 + 2];
      // clavicle sternum end: from the neck joint toward the shoulder, a little down
      let cx = sx - J[6], cy = sy - J[7], cz = sz - J[8];
      l = Math.sqrt(cx * cx + cy * cy + cz * cz) || 1;
      const cl = K[4] * u / l;
      setP(P, 22 + s, J[6] + cx * cl - sUx * K[5] * u, J[7] + cy * cl - sUy * K[5] * u, J[8] + cz * cl - sUz * K[5] * u);
      // upper-arm direction
      let ax = J[el * 3] - sx, ay = J[el * 3 + 1] - sy, az = J[el * 3 + 2] - sz;
      l = Math.sqrt(ax * ax + ay * ay + az * az) || 1; ax /= l; ay /= l; az /= l;
      const elev = ax * sUx + ay * sUy + az * sUz;                 // −1 hanging .. 1 overhead
      const lift = (elev + 1) * 0.5;                                // 0 hanging, 0.5 horizontal, 1 overhead
      const fwd = ax * sFx + ay * sFy + az * sFz;
      const up = K[6] * lift * lift * u, fw = K[7] * (fwd > 0 ? fwd : 0) * u;
      const pin = K[8], ox = (P[(22 + s) * 3] - sx) * pin, oy = (P[(22 + s) * 3 + 1] - sy) * pin, oz = (P[(22 + s) * 3 + 2] - sz) * pin;
      const qx = sx + ox + sUx * up + sFx * fw, qy = sy + oy + sUy * up + sFy * fw, qz = sz + oz + sUz * up + sFz * fw;
      setP(P, 24 + s, qx, qy, qz);
      // U70: the whole arm goes with the shrug (it used to eat into the upper arm: a raised arm looked shorter)
      const mx = qx - sx - ox, my = qy - sy - oy, mz = qz - sz - oz;
      const ex = J[el * 3] + mx, ey = J[el * 3 + 1] + my, ez = J[el * 3 + 2] + mz, hx = J[ha * 3] + mx, hy = J[ha * 3 + 1] + my, hz = J[ha * 3 + 2] + mz;
      setP(P, el, ex, ey, ez); setP(P, ha, hx, hy, hz);
      const t = K[23];
      setP(P, 36 + s, qx + (ex - qx) * t, qy + (ey - qy) * t, qz + (ez - qz) * t);
      // forearm direction → mitt centre
      let bx = J[ha * 3] - J[el * 3], by = J[ha * 3 + 1] - J[el * 3 + 1], bz = J[ha * 3 + 2] - J[el * 3 + 2];
      l = Math.sqrt(bx * bx + by * by + bz * bz) || 1; bx /= l; by /= l; bz /= l;
      setP(P, 26 + s, hx + bx * K[9] * u, hy + by * K[9] * u, hz + bz * K[9] * u);
      // palm normal: bend-plane normal (upper × fore); a straight arm → the body's forward
      let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      l = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (l < 0.05) { nx = sFx; ny = sFy; nz = sFz; } else { nx /= l; ny /= l; nz /= l; }
      // (an axis: its sign depends on the frame's handedness; only used as a flatten axis)
      V[s * 3] = nx; V[s * 3 + 1] = ny; V[s * 3 + 2] = nz;
    }
    // legs: hip sides, hem, knee cap, calf, sock top, feet
    for (let s = 0; s < 2; s++) {
      const hp = s ? 13 : 10, kn = hp + 1, an = hp + 2, toe = 16 + s;
      const sg = s ? 1 : -1;
      setP(P, 28 + s, J[0] + A[0] * sg * K[17] * u - A[2] * K[18] * u, J[1] + A[3] * sg * K[17] * u - A[5] * K[18] * u, J[2] + A[6] * sg * K[17] * u - A[8] * K[18] * u);
      let t = K[19];
      setP(P, 30 + s, J[hp * 3] + (J[kn * 3] - J[hp * 3]) * t, J[hp * 3 + 1] + (J[kn * 3 + 1] - J[hp * 3 + 1]) * t, J[hp * 3 + 2] + (J[kn * 3 + 2] - J[hp * 3 + 2]) * t);
      // foot forward (ankle → toe) and foot up (the shin direction made perpendicular to it)
      let fx2 = J[toe * 3] - J[an * 3], fy2 = J[toe * 3 + 1] - J[an * 3 + 1], fz2 = J[toe * 3 + 2] - J[an * 3 + 2];
      l = Math.sqrt(fx2 * fx2 + fy2 * fy2 + fz2 * fz2) || 1; fx2 /= l; fy2 /= l; fz2 /= l;
      let sx = J[kn * 3] - J[an * 3], sy = J[kn * 3 + 1] - J[an * 3 + 1], sz = J[kn * 3 + 2] - J[an * 3 + 2];
      l = Math.sqrt(sx * sx + sy * sy + sz * sz) || 1; sx /= l; sy /= l; sz /= l;
      d = sx * fx2 + sy * fy2 + sz * fz2;
      let px = sx - d * fx2, py = sy - d * fy2, pz = sz - d * fz2;
      l = Math.sqrt(px * px + py * py + pz * pz);
      if (l < 0.2) { px = 0; py = 0; pz = 1; d = pz * fz2; px -= d * fx2; py -= d * fy2; pz -= d * fz2; l = Math.sqrt(px * px + py * py + pz * pz) || 1; }
      px /= l; py /= l; pz /= l;
      V[6 + s * 3] = px; V[7 + s * 3] = py; V[8 + s * 3] = pz;
      V[12 + s * 3] = fx2; V[13 + s * 3] = fy2; V[14 + s * 3] = fz2;
      // knee cap: knee pushed toward the foot's forward (made perpendicular to the shin)
      d = fx2 * sx + fy2 * sy + fz2 * sz;
      let kx = fx2 - d * sx, ky = fy2 - d * sy, kz = fz2 - d * sz;
      l = Math.sqrt(kx * kx + ky * ky + kz * kz) || 1; kx /= l; ky /= l; kz /= l;
      setP(P, 46 + s, J[kn * 3] + kx * K[28] * u, J[kn * 3 + 1] + ky * K[28] * u, J[kn * 3 + 2] + kz * K[28] * u);
      // calf: along knee → ankle, pushed behind the shin
      t = K[20];
      setP(P, 32 + s, J[kn * 3] + (J[an * 3] - J[kn * 3]) * t - kx * K[21] * u,
        J[kn * 3 + 1] + (J[an * 3 + 1] - J[kn * 3 + 1]) * t - ky * K[21] * u,
        J[kn * 3 + 2] + (J[an * 3 + 2] - J[kn * 3 + 2]) * t - kz * K[21] * u);
      t = K[22];
      setP(P, 34 + s, J[kn * 3] + (J[an * 3] - J[kn * 3]) * t, J[kn * 3 + 1] + (J[an * 3 + 1] - J[kn * 3 + 1]) * t, J[kn * 3 + 2] + (J[an * 3 + 2] - J[kn * 3 + 2]) * t);
      // feet: heel, ball, toe tip (ankle + fwd·a − up·b), each kept ≥ soleR above the ground
      const ax = J[an * 3], ay = J[an * 3 + 1], az = J[an * 3 + 2], floor = K[16] * u;
      const b0 = 40 + s * 3;
      T3[0] = -K[10]; T3[1] = K[11]; T3[2] = K[12]; T3[3] = K[13]; T3[4] = K[14]; T3[5] = K[15];
      for (let q = 0; q < 3; q++) {
        const a = T3[q * 2] * u, b = T3[q * 2 + 1] * u;
        const z = az + fz2 * a - pz * b;
        setP(P, b0 + q, ax + fx2 * a - px * b, ay + fy2 * a - py * b, z < floor ? floor : z);
      }
    }
    return out;
  };
}

function setP(P, i, x, y, z) { P[i * 3] = x; P[i * 3 + 1] = y; P[i * 3 + 2] = z; }
