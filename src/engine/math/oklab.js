// oklab.js — sRGB ↔ OKLab (Björn Ottosson, 2020) and 12-bit palette helpers.
// Built on dmath (pow/cbrt) so kit-clash and readability decisions are
// identical on every peer. Colours are [r,g,b] with 0..255 channels.

import { pow, cbrt } from './dmath.js';

/** sRGB 0..255 channel → linear 0..1. */
export function srgbToLinear(c) {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4);
}
/** Linear 0..1 → sRGB 0..255 (float, unclamped rounding left to caller). */
export function linearToSrgb(v) {
  const s = v <= 0.0031308 ? 12.92 * v : 1.055 * pow(v, 1 / 2.4) - 0.055;
  return s * 255;
}

/** [r,g,b] 0..255 → [L, a, b]. */
export function rgbToOklab(rgb, out = [0, 0, 0]) {
  const r = srgbToLinear(rgb[0]), g = srgbToLinear(rgb[1]), b = srgbToLinear(rgb[2]);
  const l = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  out[0] = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
  out[1] = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
  out[2] = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return out;
}

/** [L, a, b] → [r,g,b] 0..255 (rounded, clamped). */
export function oklabToRgb(lab, out = [0, 0, 0]) {
  const l_ = lab[0] + 0.3963377774 * lab[1] + 0.2158037573 * lab[2];
  const m_ = lab[0] - 0.1055613458 * lab[1] - 0.0638541728 * lab[2];
  const s_ = lab[0] - 0.0894841775 * lab[1] - 1.2914855480 * lab[2];
  const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
  ];
  for (let i = 0; i < 3; i++) {
    const v = Math.round(linearToSrgb(Math.min(1, Math.max(0, lin[i]))));
    out[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  return out;
}

/** Euclidean OKLab distance between two RGB colours (teams.md §6 "dE"). */
const _a = [0, 0, 0], _b = [0, 0, 0];
export function deltaE(rgb1, rgb2) {
  rgbToOklab(rgb1, _a); rgbToOklab(rgb2, _b);
  const dl = _a[0] - _b[0], da = _a[1] - _b[1], db = _a[2] - _b[2];
  return Math.sqrt(dl * dl + da * da + db * db);
}

/** Snap one channel to the Amiga 12-bit grid: 16·clamp(round(c/16), 0, 15). */
export function q12(c) { const n = Math.round(c / 16); return 16 * (n < 0 ? 0 : n > 15 ? 15 : n); }
/** Snap an RGB colour to the 12-bit grid. */
export function q12rgb(rgb, out = [0, 0, 0]) { out[0] = q12(rgb[0]); out[1] = q12(rgb[1]); out[2] = q12(rgb[2]); return out; }
/** True if every channel is n·16 with n in 0..15. */
export function isQ12(rgb) { return rgb.every((c) => c % 16 === 0 && c >= 0 && c <= 240); }

/** '#RRGGBB' → [r,g,b]. */
export function hexToRgb(hex, out = [0, 0, 0]) {
  const v = parseInt(hex.replace('#', ''), 16);
  out[0] = (v >> 16) & 255; out[1] = (v >> 8) & 255; out[2] = v & 255; return out;
}
/** [r,g,b] → '#RRGGBB'. */
export function rgbToHex(rgb) {
  return '#' + rgb.map((c) => c.toString(16).padStart(2, '0').toUpperCase()).join('');
}
