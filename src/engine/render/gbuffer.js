// gbuffer.js — the one shared definition of the G-buffer conventions
// (SYNTHESIS §4.4, DECISIONS D-S1-3) for JS and GLSL.
//
// The G-buffer is RGBA8UI (ramp, level, objId, flags). FLAGS below is the
// single source of truth for the flag bits; the GLSL include "gbuffer" is
// generated from it, so a pass never re-declares a flag constant:
//
//   import './gbuffer.js';                    // registers the include (side effect)
//   const FS = `#include "gbuffer"\n ... if ((g.a & FLAG_DITHER) != 0u) ...`;
//
// The include provides (all world-anchored, so dithers never swim):
//   const uint FLAG_GROUND, FLAG_SHADOW, FLAG_DITHER, FLAG_HIGHLIGHT
//   float bayer2(ivec2 p)   2×2 ordered thresholds 0.125/0.625/0.875/0.375 (partial shadow coverage)
//   float bayer4(ivec2 p)   4×4 ordered thresholds (k + 0.5) / 16 (FLAG_DITHER levels)
//   ivec2 targetToScreen(ivec2 t, int targetH)            target texel (bottom-up) → screen px (top-down)
//   ivec2 targetToWorld(ivec2 t, int targetH, ivec2 cam)   → world px
// Both helpers need the MARGIN define (every pass gets it from the renderer).
// Callers pass `p + ivec2(1 << 20)` to bayer*() for negative world px.

import { registerInclude } from '../gl/program.js';

/** G-buffer flag bits (alpha channel). */
export const FLAGS = Object.freeze({ GROUND: 1, SHADOW: 2, DITHER: 4, HIGHLIGHT: 8 });

/** GLSL source of the "gbuffer" include (generated from FLAGS). */
export const GBUFFER_GLSL = [
  ...Object.entries(FLAGS).map(([k, v]) => `const uint FLAG_${k} = ${v}u;`),
  `
// 2×2 ordered threshold for partial shadow coverage (net 0.25 / 0.75).
float bayer2(ivec2 p) {
  int b = ((p.y & 1) << 1 | (p.x & 1));
  return b == 0 ? 0.125 : b == 1 ? 0.625 : b == 2 ? 0.875 : 0.375;
}
// 4×4 ordered threshold in (0, 1) for continuous (FLAG_DITHER) levels.
const float GB_B4[16] = float[16](0.,8.,2.,10., 12.,4.,14.,6., 3.,11.,1.,9., 15.,7.,13.,5.);
float bayer4(ivec2 p) { return (GB_B4[(p.y & 3) * 4 + (p.x & 3)] + 0.5) / 16.0; }
// Target texel (GL bottom-up, with MARGIN) → screen px (top-down) → world px.
ivec2 targetToScreen(ivec2 t, int targetH) { return ivec2(t.x - MARGIN, (targetH - 1 - t.y) - MARGIN); }
ivec2 targetToWorld(ivec2 t, int targetH, ivec2 cam) { return targetToScreen(t, targetH) + cam; }`,
].join('\n');

registerInclude('gbuffer', GBUFFER_GLSL);
