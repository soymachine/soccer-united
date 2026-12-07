// projection.js — the locked oblique (cabinet) orthographic projection
// (SYNTHESIS §2.2, webgl.md §2.3) as render helpers and a clip-space matrix.
//
//   worldPx.x = SX·x            worldPx.y = SY·y − SZ·z        screen = worldPx − camPx
//
// World metres: x across (0..68), y along from the TOP goal line (down the
// screen), z up. Screen/target pixels: top-left origin, y down. The low-res
// target has a margin (1 px) around the 320×256 frame, so
//   targetPx = worldPx − camPx + margin.
//
// Depth: nearer = larger key = SZ·y + SY·z. In the depth buffer nearer must be
// SMALLER, so depth01 = 1 − (key − KEY_MIN)/(KEY_MAX − KEY_MIN). The pitch is
// the far plane (depth 1.0, cleared value); every object above the ground has
// a larger key than the ground under its pixel, so it always wins.
//
// Pure functions, no GL. Constants come from src/game/pitch.js (the lock).

import { SX, SY, SZ, LENGTH, onProfile } from '../../game/pitch.js';

export { SX, SY, SZ };

/**
 * Depth-key range mapped onto [0,1] depth (covers y −15..LENGTH + 10 m,
 * z −1..30 m; legacy 110 m → −15..120 m as locked). Live: recomputed when the
 * scale profile changes (pitch.js setProfile, U1).
 */
export let KEY_MIN = SZ * -15 + SY * -1;
export let KEY_MAX = SZ * 120 + SY * 30;
onProfile(() => { KEY_MIN = SZ * -15 + SY * -1; KEY_MAX = SZ * (LENGTH + 10) + SY * 30; });

/** World metres → world px (unsnapped). */
export function worldToPx(x, y, z, out = [0, 0]) { out[0] = SX * x; out[1] = SY * y - SZ * z; return out; }

/** World px on the ground (z = 0) → metres. */
export function groundPxToWorld(px, py, out = [0, 0]) { out[0] = px / SX; out[1] = py / SY; return out; }

/** Depth key (nearer = larger). */
export function depthKey(y, z) { return SZ * y + SY * z; }

/** Depth key → [0,1] window depth (nearer = smaller), for gl_FragDepth. */
export function depth01(key) { return 1 - (key - KEY_MIN) / (KEY_MAX - KEY_MIN); }

/**
 * Planar ground shadow of a point (§2.5): where the ray from the point AWAY
 * from the sun hits z = 0. L points toward the sun (default render.json
 * light.sunDir = (−0.55, −0.21, 1)), so the shadow is at (x − Lx/Lz·z, y − Ly/Lz·z).
 */
export function shadowGround(x, y, z, L, out = [0, 0]) {
  out[0] = x - (L[0] / L[2]) * z;
  out[1] = y - (L[1] / L[2]) * z;
  return out;
}

/** Integer screen position of a world point relative to an integer camera. */
export function worldToScreen(x, y, z, camPx, out = [0, 0]) {
  out[0] = Math.round(SX * x) - camPx[0];
  out[1] = Math.round(SY * y - SZ * z) - camPx[1];
  return out;
}

/**
 * Column-major mat4: world metres (x, y, z, 1) → clip space of a low-res
 * target of size w×h with `margin` px around the frame. A point lands on the
 * pixel whose CENTRE is at targetPx + 0.5, i.e. world px p covers [p, p+1).
 * @param {number[]} camPx integer camera (world px of screen (0,0))
 */
export function matrix(camPx, out = new Float32Array(16), { w = 322, h = 258, margin = 1 } = {}) {
  // clip.x = (SX·x − camX + margin)·2/w − 1
  // clip.y = 1 − (SY·y − SZ·z − camY + margin)·2/h        (y down on screen, up in clip)
  // clip.z = 2·depth01(SZ·y + SY·z) − 1
  const ax = 2 / w, ay = -2 / h, dz = -2 / (KEY_MAX - KEY_MIN);
  out[0] = SX * ax; out[1] = 0;        out[2] = 0;       out[3] = 0;
  out[4] = 0;       out[5] = SY * ay;  out[6] = SZ * dz; out[7] = 0;
  out[8] = 0;       out[9] = -SZ * ay; out[10] = SY * dz; out[11] = 0;
  out[12] = (margin - camPx[0]) * ax - 1;
  out[13] = (margin - camPx[1]) * ay + 1;
  out[14] = 1 + (2 * KEY_MIN) / (KEY_MAX - KEY_MIN);
  out[15] = 1;
  return out;
}

/**
 * Figure depth pivot (B3, extends D-DF3): figures are drawn with their depth
 * offsets squashed by figureDepthScale k around a PIVOT on the ground instead
 * of around the snapped root, i.e. every joint's screen y gets the constant
 * (1 − k)·SY·pivotY. The pivot is the weighted ground y (metres, root-relative)
 * of the two ankles, weight 1 for the lower ankle fading to 0 at zRange_m above
 * it, so a planted foot is drawn on its TRUE ground row (no drawn foot drift
 * while the root slides past it; the kicking boot's planted partner holds the
 * figure where the ball is) and the stride keeps its squashed 12–13 rows.
 * Callers pass FORWARD-only ankle y (the lateral hip offset removed), so a
 * stride across the screen does not bob the figure on alternate steps.
 * Returns the offset in screen px; zRange ≤ 0 → 0 (the B2 root pivot).
 */
export function figurePivotPx(yL, zL, yR, zR, scale, zRange) {
  if (!(zRange > 0)) return 0;
  const zm = zL < zR ? zL : zR;
  let wL = 1 - (zL - zm) / zRange, wR = 1 - (zR - zm) / zRange;
  if (wL < 0) wL = 0; if (wR < 0) wR = 0;
  return (1 - scale) * SY * (wL * yL + wR * yR) / (wL + wR);
}
