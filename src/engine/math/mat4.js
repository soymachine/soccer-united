// mat4.js — 4×4 matrices, column-major Float32Array (WebGL convention:
// m[col*4 + row]). Render-side helper; all functions write into `out`.

export function create() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }
export function identity(out) { out.fill(0); out[0] = out[5] = out[10] = out[15] = 1; return out; }
export function copy(out, a) { out.set(a); return out; }

/** out = a · b (apply b first, then a). Safe when out aliases a or b. */
const _t = new Float32Array(16);
export function multiply(out, a, b) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    _t[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    _t[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    _t[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    _t[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  out.set(_t); return out;
}

export function fromTranslation(out, x, y, z) { identity(out); out[12] = x; out[13] = y; out[14] = z; return out; }
export function fromScaling(out, x, y, z) { identity(out); out[0] = x; out[5] = y; out[10] = z; return out; }

/** Orthographic projection to clip space (like glOrtho). */
export function ortho(out, left, right, bottom, top, near, far) {
  out.fill(0);
  const lr = 1 / (left - right), bt = 1 / (bottom - top), nf = 1 / (near - far);
  out[0] = -2 * lr; out[5] = -2 * bt; out[10] = 2 * nf; out[15] = 1;
  out[12] = (left + right) * lr; out[13] = (top + bottom) * bt; out[14] = (far + near) * nf;
  return out;
}

/**
 * Generic affine map from 3 basis columns + translation:
 *   p' = ex·x + ey·y + ez·z + t      (each e* is [x,y,z])
 * Used by render/projection.js for the oblique (cabinet) world→pixel matrix.
 */
export function fromBasis(out, ex, ey, ez, t) {
  out[0] = ex[0]; out[1] = ex[1]; out[2] = ex[2]; out[3] = 0;
  out[4] = ey[0]; out[5] = ey[1]; out[6] = ey[2]; out[7] = 0;
  out[8] = ez[0]; out[9] = ez[1]; out[10] = ez[2]; out[11] = 0;
  out[12] = t[0]; out[13] = t[1]; out[14] = t[2]; out[15] = 1;
  return out;
}

/** Transform point [x,y,z] (w = 1) → out [x,y,z] (no perspective divide). */
export function transformPoint(out, m, p) {
  const x = p[0], y = p[1], z = p[2];
  out[0] = m[0] * x + m[4] * y + m[8] * z + m[12];
  out[1] = m[1] * x + m[5] * y + m[9] * z + m[13];
  out[2] = m[2] * x + m[6] * y + m[10] * z + m[14];
  return out;
}

/** General inverse; returns null if singular. */
export function invert(out, a) {
  const a00 = a[0], a01 = a[1], a02 = a[2], a03 = a[3], a10 = a[4], a11 = a[5], a12 = a[6], a13 = a[7];
  const a20 = a[8], a21 = a[9], a22 = a[10], a23 = a[11], a30 = a[12], a31 = a[13], a32 = a[14], a33 = a[15];
  const b00 = a00 * a11 - a01 * a10, b01 = a00 * a12 - a02 * a10, b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11, b04 = a01 * a13 - a03 * a11, b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30, b07 = a20 * a32 - a22 * a30, b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31, b10 = a21 * a33 - a23 * a31, b11 = a22 * a33 - a23 * a32;
  let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  if (!det) return null;
  det = 1 / det;
  out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det; out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
  out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det; out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
  out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det; out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
  out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det; out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
  out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det; out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
  out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det; out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
  out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det; out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
  out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det; out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
  return out;
}
