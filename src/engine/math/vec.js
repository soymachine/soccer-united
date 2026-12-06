// vec.js — tiny 2D/3D vector helpers on plain arrays (or typed arrays).
// Every function writes into an explicit `out` and returns it, so hot paths
// can reuse scratch vectors and stay allocation-free. Constructors (v2/v3)
// allocate and are meant for setup code only. Only + − × ÷ and Math.sqrt are
// used, so these are safe for the deterministic sim.

// ---- 2D ------------------------------------------------------------------
export const v2 = (x = 0, y = 0) => [x, y];
export function set2(out, x, y) { out[0] = x; out[1] = y; return out; }
export function copy2(out, a) { out[0] = a[0]; out[1] = a[1]; return out; }
export function add2(out, a, b) { out[0] = a[0] + b[0]; out[1] = a[1] + b[1]; return out; }
export function sub2(out, a, b) { out[0] = a[0] - b[0]; out[1] = a[1] - b[1]; return out; }
export function scale2(out, a, s) { out[0] = a[0] * s; out[1] = a[1] * s; return out; }
/** out = a + b·s */
export function madd2(out, a, b, s) { out[0] = a[0] + b[0] * s; out[1] = a[1] + b[1] * s; return out; }
export const dot2 = (a, b) => a[0] * b[0] + a[1] * b[1];
/** z of the 3D cross product (a.x·b.y − a.y·b.x). */
export const cross2 = (a, b) => a[0] * b[1] - a[1] * b[0];
export const len2 = (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1]);
export const lenSq2 = (a) => a[0] * a[0] + a[1] * a[1];
export function dist2(a, b) { const dx = a[0] - b[0], dy = a[1] - b[1]; return Math.sqrt(dx * dx + dy * dy); }
/** Normalise; a zero vector stays zero. */
export function norm2(out, a) {
  const l = Math.sqrt(a[0] * a[0] + a[1] * a[1]);
  if (l > 0) { out[0] = a[0] / l; out[1] = a[1] / l; } else { out[0] = 0; out[1] = 0; }
  return out;
}
/** Left normal (rotate +90° in a y-down screen frame: (x,y) → (y,−x)). */
export function perpL2(out, a) { const x = a[0]; out[0] = a[1]; out[1] = -x; return out; }
/** Clamp length to at most maxLen. */
export function clampLen2(out, a, maxLen) {
  const l = Math.sqrt(a[0] * a[0] + a[1] * a[1]);
  const s = l > maxLen && l > 0 ? maxLen / l : 1;
  out[0] = a[0] * s; out[1] = a[1] * s; return out;
}
export function lerp2(out, a, b, t) { out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; return out; }

// ---- 3D ------------------------------------------------------------------
export const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
export function set3(out, x, y, z) { out[0] = x; out[1] = y; out[2] = z; return out; }
export function copy3(out, a) { out[0] = a[0]; out[1] = a[1]; out[2] = a[2]; return out; }
export function add3(out, a, b) { out[0] = a[0] + b[0]; out[1] = a[1] + b[1]; out[2] = a[2] + b[2]; return out; }
export function sub3(out, a, b) { out[0] = a[0] - b[0]; out[1] = a[1] - b[1]; out[2] = a[2] - b[2]; return out; }
export function scale3(out, a, s) { out[0] = a[0] * s; out[1] = a[1] * s; out[2] = a[2] * s; return out; }
export function madd3(out, a, b, s) { out[0] = a[0] + b[0] * s; out[1] = a[1] + b[1] * s; out[2] = a[2] + b[2] * s; return out; }
export const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function cross3(out, a, b) {
  const ax = a[0], ay = a[1], az = a[2], bx = b[0], by = b[1], bz = b[2];
  out[0] = ay * bz - az * by; out[1] = az * bx - ax * bz; out[2] = ax * by - ay * bx; return out;
}
export const len3 = (a) => Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
export function norm3(out, a) {
  const l = Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
  if (l > 0) { out[0] = a[0] / l; out[1] = a[1] / l; out[2] = a[2] / l; } else { out[0] = 0; out[1] = 0; out[2] = 0; }
  return out;
}
export function lerp3(out, a, b, t) {
  out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = a[2] + (b[2] - a[2]) * t; return out;
}

// ---- scalars -------------------------------------------------------------
export const lerp = (a, b, t) => a + (b - a) * t;
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const sign = (v) => (v > 0 ? 1 : v < 0 ? -1 : 0);
/** Smoothstep-style ease in/out on [0,1] (cubic; no transcendental). */
export const easeInOut = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
