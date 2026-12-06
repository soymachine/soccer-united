// ball.js — the ball impostor model (SYNTHESIS §2.7 [LOCK], render.json ball).
//
// The ball is a sphere of render radius 2 px rasterised per pixel: the pixel
// centres of a 4×4 block within r = 2 of the sphere centre give the ref's
// 12-pixel disc. For each covered pixel the view-space normal is
//   n = (dx/r, dy/r, sqrt(1 − (dx² + dy²)/r²))      (x right, y down, z toward the viewer)
// and the colour is (in ramp 'ball': 0 white, 1 grey, 2 black):
//   black  if n (in the ball's body frame) lies within `panelCos` of one of
//          the 12 pentagon centres of a truncated icosahedron (the 6 axes ±),
//   grey   else if n·Lview < shadeThreshold (lit from the upper-left, §2.5),
//   white  otherwise.
// The panel axes rotate with the ball's orientation quaternion, so the
// pattern rolls. BALL_REST_AXES is the orientation (fitted once, see
// tools note in DECISIONS D-S3-3) at which the identity quaternion gives the
// ref pattern exactly (margin 0.092 in cos):
//
//     .WW.        W white, # black, g grey
//     #W#W
//     WWWg
//     .#g.
//
// Placement: the sphere centre sits on the pixel corner (gx, gy − round(SZ·z))
// where (gx, gy) = round(world px of the ground point) and z = height of the
// ball's lowest point (state.ball.z). At z = 0 the block covers columns
// gx−2..gx+1 and rows gy−2..gy+1 (§2.7). The ground shadow is the same disc at
// the sun-projected ground point (sun.js), drawn only into the shadow mask, so
// it hides under the ball at z = 0 and separates by 0.55·z·SX px in the air.
//
// Orientation: quaternions [w, x, y, z], body → world (world axes: x right,
// y down the pitch, z up). game/view/ball.js integrates it from the ball's
// velocity (rolling) and spin.

import { SY, SZ } from '../../game/pitch.js';
import { registerInclude } from '../gl/program.js';

/** The 6 icosahedron axes (pentagon centres ±) in the VIEW frame at rest. */
export const BALL_REST_AXES_VIEW = Object.freeze([
  [-0.901218, 0.433063, -0.016205], [0.189117, -0.666115, -0.721475], [-0.386108, 0.19544, -0.901512],
  [0.766097, 0.572526, 0.292078], [-0.029514, 0.960962, -0.275102], [-0.64435, -0.281633, 0.710983],
]);

// View frame rows in world coordinates (oblique camera looking along −(0, SZ, SY)).
const VN = Math.hypot(SY, SZ);
export const VIEW_FRAME = Object.freeze({
  x: [1, 0, 0],
  y: [0, SY / VN, -SZ / VN],     // screen down
  z: [0, SZ / VN, SY / VN],      // toward the viewer
});

/** view → world (V^T · v). */
export function viewToWorld(v, out = [0, 0, 0]) {
  const X = VIEW_FRAME.x, Y = VIEW_FRAME.y, Z = VIEW_FRAME.z;
  out[0] = X[0] * v[0] + Y[0] * v[1] + Z[0] * v[2];
  out[1] = X[1] * v[0] + Y[1] * v[1] + Z[1] * v[2];
  out[2] = X[2] * v[0] + Y[2] * v[1] + Z[2] * v[2];
  return out;
}
/** world → view (V · w). */
export function worldToView(w, out = [0, 0, 0]) {
  const X = VIEW_FRAME.x, Y = VIEW_FRAME.y, Z = VIEW_FRAME.z;
  const a = w[0], b = w[1], c = w[2];
  out[0] = X[0] * a + X[1] * b + X[2] * c;
  out[1] = Y[0] * a + Y[1] * b + Y[2] * c;
  out[2] = Z[0] * a + Z[1] * b + Z[2] * c;
  return out;
}

/** Panel axes in the ball BODY frame (= world frame at the identity orientation). */
export const BALL_BODY_AXES = Object.freeze(BALL_REST_AXES_VIEW.map((v) => Object.freeze(viewToWorld(v))));

/** Rotate v by unit quaternion q = [w, x, y, z] (body → world). */
export function quatRotate(q, v, out = [0, 0, 0]) {
  const w = q[0], x = q[1], y = q[2], z = q[3];
  const tx = 2 * (y * v[2] - z * v[1]), ty = 2 * (z * v[0] - x * v[2]), tz = 2 * (x * v[1] - y * v[0]);
  out[0] = v[0] + w * tx + (y * tz - z * ty);
  out[1] = v[1] + w * ty + (z * tx - x * tz);
  out[2] = v[2] + w * tz + (x * ty - y * tx);
  return out;
}

/**
 * The 6 panel axes in the view frame for orientation q, written as 18 floats
 * into out (Float32Array(18)); allocation-free.
 */
export function panelAxesView(q, out = new Float32Array(18)) {
  for (let i = 0; i < 6; i++) {
    quatRotate(q, BALL_BODY_AXES[i], tmpW);
    worldToView(tmpW, tmpV);
    out[i * 3] = tmpV[0]; out[i * 3 + 1] = tmpV[1]; out[i * 3 + 2] = tmpV[2];
  }
  return out;
}
const tmpW = [0, 0, 0], tmpV = [0, 0, 0];

/**
 * CPU twin of the ball fragment shader for block pixel (i, j) (0..3, the 4×4
 * block around the centre). Returns −1 (empty) or the 'ball' ramp level.
 * axes = panelAxesView(q); Lv = sun in the screen frame (sun.js sunInScreenFrame).
 */
export function ballPixel(i, j, axes, Lv, cfg) {
  const r = cfg.renderRadius_px ?? 2;
  const dx = (i - 1.5) / r, dy = (j - 1.5) / r, d2 = dx * dx + dy * dy;
  if (d2 >= 1) return -1;
  const nz = Math.sqrt(1 - d2);
  let m = 0;
  for (let k = 0; k < 6; k++) {
    const d = Math.abs(axes[k * 3] * dx + axes[k * 3 + 1] * dy + axes[k * 3 + 2] * nz);
    if (d > m) m = d;
  }
  if (m > cfg.panelCos) return 2;
  return dx * Lv[0] + dy * Lv[1] + nz * Lv[2] < cfg.shadeThreshold ? 1 : 0;
}

/** Ball defaults (render.json ball overrides). */
export const BALL_DEFAULTS = Object.freeze({ renderRadius_px: 2, panelCos: 0.9426, shadeThreshold: -0.16, rollRadius_m: 0.285, spinScale: 1 });

/** GLSL twin (include "ball"). */
export const BALL_GLSL = `
// ball.js twin: level in ramp 'ball' (−1 empty, 0 white, 1 grey, 2 black)
int ballLevel(vec2 d, float r, vec3 ax[6], vec3 Lv, float panelCos, float shadeT) {
  vec2 p = d / r;
  float d2 = dot(p, p);
  if (d2 >= 1.0) return -1;
  vec3 n = vec3(p, sqrt(1.0 - d2));
  float m = 0.0;
  for (int k = 0; k < 6; k++) m = max(m, abs(dot(ax[k], n)));
  if (m > panelCos) return 2;
  return dot(n, Lv) < shadeT ? 1 : 0;
}
`;
registerInclude('ball', BALL_GLSL);
