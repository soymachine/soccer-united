// hash.js — FNV-1a 32-bit hashing for state checksums (desync detection,
// golden determinism tests). Integer-only, identical in every engine.

const FNV_OFFSET = 0x811c9dc5;
const FNV_PRIME = 0x01000193;
const TWO_32 = 4294967296;

/** FNV-1a over a byte array (Uint8Array or array of 0..255). Returns u32. */
export function fnv1a(bytes, h = FNV_OFFSET) {
  for (let i = 0; i < bytes.length; i++) { h ^= bytes[i] & 0xff; h = Math.imul(h, FNV_PRIME); }
  return h >>> 0;
}

/** FNV-1a over a string's UTF-16 code units (low then high byte). */
export function fnv1aString(s, h = FNV_OFFSET) {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h ^= c & 0xff; h = Math.imul(h, FNV_PRIME);
    h ^= c >>> 8; h = Math.imul(h, FNV_PRIME);
  }
  return h >>> 0;
}

/**
 * Incremental hasher. Feed values in a fixed order; read .value (u32).
 * All numeric feeds are integer-exact; floats must be quantized first (q()).
 *   const h = createHasher(); h.u32(tick).q(x, 256).str('play'); h.value
 */
export function createHasher(seed = FNV_OFFSET) {
  let h = seed >>> 0;
  const byte = (b) => { h ^= b & 0xff; h = Math.imul(h, FNV_PRIME); };
  const hz = {
    /** Hash a 32-bit integer (signed or unsigned), little-endian bytes. */
    u32(v) { v |= 0; byte(v); byte(v >>> 8); byte(v >>> 16); byte(v >>> 24); return hz; },
    i32(v) { return hz.u32(v); },
    /** Hash an integer up to ±2^53 exactly (two 32-bit words). */
    int(v) {
      const neg = v < 0 ? 1 : 0; let a = neg ? -v : v;
      const hi = Math.floor(a / TWO_32), lo = a - hi * TWO_32;
      byte(neg); hz.u32(lo); hz.u32(hi); return hz;
    },
    /** Quantize a float to round(v·scale) and hash it exactly. NaN → marker. */
    q(v, scale) {
      if (v !== v) { byte(0xEE); return hz.u32(0x7fc00000); }
      if (v === Infinity || v === -Infinity) { byte(0xEF); return hz.u32(v > 0 ? 1 : -1); }
      return hz.int(Math.round(v * scale));
    },
    bool(b) { byte(b ? 1 : 0); return hz; },
    str(s) { h = fnv1aString(s, h); byte(0); return hz; },
    bytes(arr) { h = fnv1a(arr, h); return hz; },
    get value() { return h >>> 0; },
  };
  return hz;
}

/** Bit pattern of a float64 as a 16-char hex string (for exact comparisons). */
const _dv = new DataView(new ArrayBuffer(8));
export function f64hex(x) {
  _dv.setFloat64(0, x);
  return _dv.getUint32(0).toString(16).padStart(8, '0') + _dv.getUint32(4).toString(16).padStart(8, '0');
}
/** Hash the exact bit patterns of float64 values (for bit-stability checks). */
export function hashF64(values, h = FNV_OFFSET) {
  for (let i = 0; i < values.length; i++) {
    _dv.setFloat64(0, values[i]);
    for (let b = 0; b < 8; b++) { h ^= _dv.getUint8(b); h = Math.imul(h, FNV_PRIME); }
  }
  return h >>> 0;
}
