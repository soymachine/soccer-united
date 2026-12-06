// dmath.js — deterministic transcendental math for the simulation.
//
// Why: ECMAScript does not specify Math.sin/cos/atan2/exp/log/pow/hypot to be
// bit-exact, so two engines (V8 in Node vs. Chromium is usually fine, but
// SpiderMonkey/JavaScriptCore differ) can disagree in the last bit and a
// lockstep/replay/prediction sim would drift apart. IEEE-754 double + − × ÷
// and Math.sqrt ARE correctly rounded everywhere, and JS forbids fused
// multiply-add contraction, so every function here is built only from those
// operations (plus exact helpers: Math.abs/floor/round/trunc and DataView bit
// access). The results are therefore bit-identical in every conforming engine.
//
// Algorithms are ports of the public-domain fdlibm / FreeBSD msun kernels
// (Sun Microsystems, 1993): polynomial kernels with Cody–Waite argument
// reduction. Accuracy is ~1 ulp inside the documented ranges, far below the
// 1e-6 contract (SYNTHESIS §8 S0).
//
// Ranges: sin/cos/tan are accurate for |x| < 2^20·π/2 (≈1.6e6 rad); beyond
// that the 2-stage reduction loses bits (results stay deterministic). Sim
// angles are always small, so this is never an issue in practice.
//
// Rule: src/game and src/engine/physics MUST use this module instead of
// Math.sin/cos/tan/atan/atan2/exp/log/pow/hypot/cbrt (tests/lint.test.mjs).

// ---------------------------------------------------------------------------
// Bit helpers (big-endian DataView => explicit, platform-independent layout).
// ---------------------------------------------------------------------------
const _dv = new DataView(new ArrayBuffer(8));

/** High 32 bits of a double, as a signed int32. */
function highWord(x) { _dv.setFloat64(0, x); return _dv.getInt32(0); }
/** Low 32 bits of a double, as an unsigned int. */
function lowWord(x) { _dv.setFloat64(0, x); return _dv.getUint32(4); }
/** Replace the high 32 bits of x. */
function withHighWord(x, hi) { _dv.setFloat64(0, x); _dv.setInt32(0, hi | 0); return _dv.getFloat64(0); }

/** Exact 2^k for integer k in [-1022, 1023] (normal range). */
function pow2i(k) {
  _dv.setUint32(0, ((k + 1023) << 20) >>> 0);
  _dv.setUint32(4, 0);
  return _dv.getFloat64(0);
}

/** x · 2^k (scalbn) for any integer k; deterministic two-step scaling. */
export function ldexp(x, k) {
  if (k > 1023) { x *= pow2i(1023); k -= 1023; if (k > 1023) { x *= pow2i(1023); k -= 1023; if (k > 1023) k = 1023; } }
  else if (k < -1022) { x *= pow2i(-1022 + 53); k += 1022 - 53; if (k < -1022) { x *= pow2i(-1022 + 53); k += 1022 - 53; if (k < -1022) k = -1022; } }
  return x * pow2i(k);
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
export const PI = 3.141592653589793;          // == Math.PI (exact literal)
export const TAU = 6.283185307179586;         // 2π
export const HALF_PI = 1.5707963267948966;    // π/2
export const DEG = PI / 180;                  // degrees → radians
export const RAD = 180 / PI;                  // radians → degrees
const PI_LO = 1.2246467991473531772e-16;      // π − PI (tail)

// ---------------------------------------------------------------------------
// sin / cos (fdlibm k_sin.c, k_cos.c, e_rem_pio2.c medium path)
// ---------------------------------------------------------------------------
const S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03,
  S3 = -1.98412698298579493134e-04, S4 = 2.75573137070700676789e-06,
  S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;
const C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03,
  C3 = 2.48015872894767294178e-05, C4 = -2.75573143513906633035e-07,
  C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;

/** sin on [-π/4, π/4]; y is the tail of the reduced argument. */
function kSin(x, y) {
  const z = x * x, v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}
/** cos on [-π/4, π/4]; y is the tail of the reduced argument. */
function kCos(x, y) {
  const z = x * x, w = z * z;
  const r = z * (C1 + z * (C2 + z * C3)) + w * w * (C4 + z * (C5 + z * C6));
  const hz = 0.5 * z, ww = 1 - hz;
  return ww + (((1 - ww) - hz) + (z * r - x * y));
}

const INV_PIO2 = 6.36619772367581382433e-01;
const PIO2_1 = 1.57079632673412561417e+00;   // first 33 bits of π/2
const PIO2_2 = 6.07710050630396597660e-11;   // next 33 bits
const PIO2_2T = 2.02226624879595063154e-21;  // π/2 − (PIO2_1 + PIO2_2)

// Reduction output. A Float64Array, not module `let`s: a double stored into a
// context slot is boxed (a fresh HeapNumber per write in V8), a typed-array
// element is not. => zero allocations per call.
const _red = new Float64Array(2);
/** Reduce x to r = x − n·π/2 with |r| ≲ π/4; returns n, sets _red = [hi, lo]. */
function remPio2(x) {
  const n = Math.round(x * INV_PIO2);
  const r0 = x - n * PIO2_1;                 // exact for |n| < 2^20
  const w0 = n * PIO2_2;
  const r = r0 - w0;
  const w = n * PIO2_2T - ((r0 - r) - w0);
  const hi = r - w;
  _red[0] = hi;
  _red[1] = (r - hi) - w;
  return n;
}

/** Deterministic sine. */
export function sin(x) {
  if (x !== x || x === Infinity || x === -Infinity) return NaN;
  if (Math.abs(x) < 0.7853981633974483) {
    if (Math.abs(x) < 7.450580596923828e-9) return x; // 2^-27
    return kSin(x, 0);
  }
  const n = remPio2(x) & 3;
  if (n === 0) return kSin(_red[0], _red[1]);
  if (n === 1) return kCos(_red[0], _red[1]);
  if (n === 2) return -kSin(_red[0], _red[1]);
  return -kCos(_red[0], _red[1]);
}

/** Deterministic cosine. */
export function cos(x) {
  if (x !== x || x === Infinity || x === -Infinity) return NaN;
  if (Math.abs(x) < 0.7853981633974483) {
    if (Math.abs(x) < 7.450580596923828e-9) return 1;
    return kCos(x, 0);
  }
  const n = remPio2(x) & 3;
  if (n === 0) return kCos(_red[0], _red[1]);
  if (n === 1) return -kSin(_red[0], _red[1]);
  if (n === 2) return -kCos(_red[0], _red[1]);
  return kSin(_red[0], _red[1]);
}

/**
 * sincos kernel: x = buf[i] → out[o] = sin x, out[o + 1] = cos x (same bits
 * as sin(x)/cos(x)). No double crosses a call boundary, and there is exactly
 * one kSin and one kCos call site: with several sites the JIT stops inlining
 * some and boxes their double returns (an allocation per call in hot loops).
 */
function sincosCore(buf, i, out, o) {
  const x = buf[i];
  if (x !== x || x === Infinity || x === -Infinity) { out[o] = NaN; out[o + 1] = NaN; return; }
  let n = 0;
  if (Math.abs(x) < 0.7853981633974483) {
    if (Math.abs(x) < 7.450580596923828e-9) { out[o] = x; out[o + 1] = 1; return; }
    _red[0] = x; _red[1] = 0;
  } else n = remPio2(x) & 3;
  const s = kSin(_red[0], _red[1]), c = kCos(_red[0], _red[1]);
  if (n === 0) { out[o] = s; out[o + 1] = c; }
  else if (n === 1) { out[o] = c; out[o + 1] = -s; }
  else if (n === 2) { out[o] = -s; out[o + 1] = -c; }
  else { out[o] = -c; out[o + 1] = s; }
}

/**
 * sin and cos together (one reduction). Writes [sin, cos] into `out`
 * (default: a shared scratch array — copy the values out before the next call).
 */
const _sc = [0, 0];
const _scx = new Float64Array(1);
export function sincos(x, out = _sc) { _scx[0] = x; sincosCore(_scx, 0, out, 0); return out; }

/**
 * In-place sincos on a Float64Array: x = buf[i] → buf[i] = sin x,
 * buf[i + 1] = cos x. Allocation-free entry for per-tick sim code.
 */
export function sincosAt(buf, i) { sincosCore(buf, i, buf, i); }

/** Deterministic tangent (sin/cos; ~2 ulp). */
export function tan(x) { sincos(x, _sc); return _sc[0] / _sc[1]; }

// ---------------------------------------------------------------------------
// atan / atan2 (fdlibm s_atan.c, e_atan2.c)
// ---------------------------------------------------------------------------
const ATANHI = [4.63647609000806093515e-01, 7.85398163397448278999e-01,
  9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATANLO = [2.26987774529616870924e-17, 3.06161699786838301793e-17,
  1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT0 = 3.33333333333329318027e-01, AT1 = -1.99999999998764832476e-01,
  AT2 = 1.42857142725034663711e-01, AT3 = -1.11111104054623557880e-01,
  AT4 = 9.09088713343650656196e-02, AT5 = -7.69187620504482999495e-02,
  AT6 = 6.66107313738753120669e-02, AT7 = -5.83357013379057348645e-02,
  AT8 = 4.97687799461593236017e-02, AT9 = -3.65315727442169155270e-02,
  AT10 = 1.62858201153657823623e-02;

// The kernels work on Float64Array "registers" (argument in, result out) and
// take/return no doubles: a double passed to or returned from a call that the
// JIT does not inline is boxed into a fresh HeapNumber, so a hot caller
// (stepMover) would allocate on every call. atan/atan2 are thin wrappers;
// atan2To() is the allocation-free entry for hot loops (§4.1 0-alloc budget).
const _at = new Float64Array(2);
// Negated constants as literals: `-HALF_PI` on a module const was seen to box
// a fresh HeapNumber per evaluation in optimized code.
const NEG_PI = -3.141592653589793, NEG_HALF_PI = -1.5707963267948966;

/** atan kernel: _at[0] = atan(_at[0]). */
function atanReg() {
  const x = _at[0];
  if (x !== x) { _at[0] = NaN; return; }
  let ax = Math.abs(x);
  if (ax >= 7.378697629483821e19) { _at[0] = x > 0 ? ATANHI[3] + ATANLO[3] : -(ATANHI[3] + ATANLO[3]); return; } // 2^66
  let id;
  if (ax < 0.4375) {
    if (ax < 3.725290298461914e-9) return; // 2^-28: atan(x) = x
    id = -1;
  } else if (ax < 1.1875) {
    if (ax < 0.6875) { id = 0; ax = (2 * ax - 1) / (2 + ax); }
    else { id = 1; ax = (ax - 1) / (ax + 1); }
  } else if (ax < 2.4375) { id = 2; ax = (ax - 1.5) / (1 + 1.5 * ax); }
  else { id = 3; ax = -1 / ax; }
  const xx = id < 0 ? x : ax;
  const z = xx * xx, w = z * z;
  const s1 = z * (AT0 + w * (AT2 + w * (AT4 + w * (AT6 + w * (AT8 + w * AT10)))));
  const s2 = w * (AT1 + w * (AT3 + w * (AT5 + w * (AT7 + w * AT9))));
  if (id < 0) { _at[0] = x - x * (s1 + s2); return; }
  const r = ATANHI[id] - ((ax * (s1 + s2) - ATANLO[id]) - ax);
  _at[0] = x < 0 ? -r : r;
}

/** atan2 kernel: _at[0] = atan2(_at[0], _at[1]). */
function atan2Reg() {
  const y = _at[0], x = _at[1];
  if (x !== x || y !== y) { _at[0] = NaN; return; }
  if (x === 1) { atanReg(); return; }
  const yNeg = y < 0 || (y === 0 && 1 / y < 0);
  const xNeg = x < 0 || (x === 0 && 1 / x < 0);
  if (y === 0) { _at[0] = xNeg ? (yNeg ? NEG_PI : PI) : y; return; }   // ±0 or ±π
  if (x === 0) { _at[0] = yNeg ? NEG_HALF_PI : HALF_PI; return; }
  if (x === Infinity || x === -Infinity) {
    if (y === Infinity || y === -Infinity) {
      const a = x > 0 ? PI / 4 : 3 * PI / 4;
      _at[0] = yNeg ? -a : a; return;
    }
    _at[0] = x > 0 ? (yNeg ? -0 : 0) : (yNeg ? NEG_PI : PI); return;
  }
  if (y === Infinity || y === -Infinity) { _at[0] = yNeg ? NEG_HALF_PI : HALF_PI; return; }
  const q = Math.abs(y / x);
  let z;
  if (q > 1.152921504606847e18) z = HALF_PI + 0.5 * PI_LO;        // 2^60
  else if (xNeg && q < 8.673617379884035e-19) z = 0;              // 2^-60
  else { _at[0] = q; atanReg(); z = _at[0]; }
  if (!xNeg) { _at[0] = yNeg ? -z : z; return; }
  _at[0] = yNeg ? (z - PI_LO) - PI : PI - (z - PI_LO);
}

/** Deterministic arctangent, result in [-π/2, π/2]. */
export function atan(x) { _at[0] = x; atanReg(); return _at[0]; }

/** Deterministic atan2(y, x), result in [-π, π]; IEEE signed-zero semantics. */
export function atan2(y, x) { _at[0] = y; _at[1] = x; atan2Reg(); return _at[0]; }

/**
 * atan2(y, x) written to out[i] (out: Float64Array). Same bits as atan2();
 * returns nothing, so it never boxes a result (use in per-tick sim code).
 */
export function atan2To(y, x, out, i) { _at[0] = y; _at[1] = x; atan2Reg(); out[i] = _at[0]; }

/** Deterministic arcsine via atan2 (input clamped to [-1, 1]). */
export function asin(x) { if (x > 1) x = 1; else if (x < -1) x = -1; return atan2(x, Math.sqrt((1 - x) * (1 + x))); }
/** Deterministic arccosine via atan2 (input clamped to [-1, 1]). */
export function acos(x) { if (x > 1) x = 1; else if (x < -1) x = -1; return atan2(Math.sqrt((1 - x) * (1 + x)), x); }

// ---------------------------------------------------------------------------
// exp (fdlibm e_exp.c)
// ---------------------------------------------------------------------------
const LN2_HI = 6.93147180369123816490e-01, LN2_LO = 1.90821492927058770002e-10;
const INV_LN2 = 1.44269504088896338700e+00;
const P1 = 1.66666666666666019037e-01, P2 = -2.77777777770155933842e-03,
  P3 = 6.61375632143793436117e-05, P4 = -1.65339022054652515390e-06,
  P5 = 4.13813679705723846039e-08;

/** Deterministic e^x. */
export function exp(x) {
  if (x !== x) return NaN;
  if (x > 7.09782712893383973096e+02) return Infinity;
  if (x < -7.45133219101941108420e+02) return 0;
  const ax = Math.abs(x);
  let k = 0, hi = x, lo = 0;
  if (ax > 0.34657359027997264) {                // 0.5·ln2
    k = Math.round(INV_LN2 * x);
    hi = x - k * LN2_HI;
    lo = k * LN2_LO;
    x = hi - lo;
  } else if (ax < 3.725290298461914e-9) {        // 2^-28
    return 1 + x;
  }
  const t = x * x;
  const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  const y = 1 - ((lo - (x * c) / (2 - c)) - hi);
  return ldexp(y, k);
}

// ---------------------------------------------------------------------------
// log (fdlibm e_log.c)
// ---------------------------------------------------------------------------
const LG1 = 6.666666666666735130e-01, LG2 = 3.999999999940941908e-01,
  LG3 = 2.857142874366239149e-01, LG4 = 2.222219843214978396e-01,
  LG5 = 1.818357216161805012e-01, LG6 = 1.531383769920937332e-01,
  LG7 = 1.479819860511658591e-01;

/** Deterministic natural logarithm. */
export function log(x) {
  if (x !== x || x < 0) return NaN;
  if (x === 0) return -Infinity;
  if (x === Infinity) return Infinity;
  let k = 0;
  let hx = highWord(x);
  if (hx < 0x00100000) {                          // subnormal
    k -= 54; x *= 18014398509481984;              // 2^54
    hx = highWord(x);
  }
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  const i0 = (hx + 0x95f64) & 0x100000;
  x = withHighWord(x, hx | (i0 ^ 0x3ff00000));   // normalise x or x/2 into [√2/2, √2)
  k += i0 >> 20;
  const f = x - 1;
  const dk = k;
  if ((0x000fffff & (2 + hx)) < 3) {              // |f| < 2^-20
    if (f === 0) return k === 0 ? 0 : dk * LN2_HI + dk * LN2_LO;
    const R = f * f * (0.5 - 0.33333333333333333 * f);
    return k === 0 ? f - R : dk * LN2_HI - ((R - dk * LN2_LO) - f);
  }
  const s = f / (2 + f), z = s * s, w = z * z;
  let i = hx - 0x6147a;
  const j = 0x6b851 - hx;
  const t1 = w * (LG2 + w * (LG4 + w * LG6));
  const t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
  i |= j;
  const R = t2 + t1;
  if (i > 0) {
    const hfsq = 0.5 * f * f;
    return k === 0 ? f - (hfsq - s * (hfsq + R)) : dk * LN2_HI - ((hfsq - (s * (hfsq + R) + dk * LN2_LO)) - f);
  }
  return k === 0 ? f - s * (f - R) : dk * LN2_HI - ((s * (f - R) - dk * LN2_LO) - f);
}

// ---------------------------------------------------------------------------
// pow / cbrt / sqrt / hypot
// ---------------------------------------------------------------------------
/**
 * Deterministic x^y. Integer exponents |y| ≤ 64 use exact-order repeated
 * squaring; other exponents use exp(y·log x) (relative error ≈ |y·ln x|·2^-53,
 * i.e. < 1e-13 for game-range inputs). Negative x with non-integer y → NaN.
 */
export function pow(x, y) {
  if (y === 0) return 1;
  if (x !== x || y !== y) return NaN;
  if (x === 1) return 1;
  const yi = Math.trunc(y);
  if (yi === y && Math.abs(y) <= 64) {
    let n = Math.abs(yi), b = x, r = 1;
    while (n > 0) { if (n & 1) r *= b; b *= b; n >>= 1; }
    return y < 0 ? 1 / r : r;
  }
  if (x === 0) return y > 0 ? 0 : Infinity;
  if (x < 0) {
    if (yi !== y) return NaN;
    const m = exp(y * log(-x));
    return (yi % 2 !== 0) ? -m : m;
  }
  return exp(y * log(x));
}

/** Deterministic cube root (exp/log estimate + one Newton step). */
export function cbrt(x) {
  if (x === 0 || x !== x || x === Infinity || x === -Infinity) return x;
  const ax = Math.abs(x);
  let r = exp(log(ax) / 3);
  r = r - (r * r * r - ax) / (3 * r * r);
  return x < 0 ? -r : r;
}

/** Correctly rounded square root (IEEE-754 guarantees this is deterministic). */
export const sqrt = Math.sqrt;

/** √(x² + y²) without scaling (fine for game-range magnitudes). */
export function hypot(x, y) { return Math.sqrt(x * x + y * y); }

// ---------------------------------------------------------------------------
// Angle helpers (deterministic, allocation-free)
// ---------------------------------------------------------------------------
/** Wrap an angle to (-π, π]. */
export function wrapAngle(a) {
  if (a > -PI && a <= PI) return a;
  a = a - TAU * Math.floor((a + PI) / TAU);       // → [-π, π)
  return a <= -PI ? a + TAU : a;
}
/** Shortest signed difference b − a, in (-π, π]. */
export function angleDiff(a, b) { return wrapAngle(b - a); }
/** Rotate angle `from` toward `to` by at most `maxStep` radians. */
export function approachAngle(from, to, maxStep) {
  const d = wrapAngle(to - from);
  if (d > maxStep) return wrapAngle(from + maxStep);
  if (d < -maxStep) return wrapAngle(from - maxStep);
  return to;
}
/** Clamp helper. */
export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
