// resolve.js — render pass P2 (SYNTHESIS §4.4): G-buffer (ramp, level, objId,
// flags) → palette RGB through the ramp texture. Because every colour comes
// from a ramp entry, the output is 100% palette colours by construction.
//
// Level encoding (palette.js): stepped ramps store the step 0..3 in G. Ramps
// written with FLAG_DITHER store a continuous level 0..255 and are Bayer-4×4
// dithered between adjacent steps (world-anchored, so dithers do not swim).
//
// Debug views (RenderView.debugView) replace the palette output:
//   ramp  — false colour per ramp id        level — grey by level
//   mask  — shadow mask (P0)                 depth — depth buffer (near = bright)
//   ids   — false colour per object id       grid  — palette image + 16-px tile / 32-px band grid

import { createProgram } from '../../gl/program.js';
import { bindTexture } from '../../gl/target.js';
import { FLAGS } from '../gbuffer.js';   // also registers the "gbuffer" GLSL include
import { PX } from '../../../game/pitch.js';

/** Re-exported for older imports; the source of truth is render/gbuffer.js. */
export { FLAGS };
export const DEBUG_VIEWS = ['none', 'ramp', 'level', 'mask', 'depth', 'ids', 'grid'];

const FS = `
#include "gbuffer"
uniform highp usampler2D uG;    // G-buffer RGBA8UI
uniform sampler2D uRamps;       // 4 × N RGBA8 (RGB, A = palette index)
uniform sampler2D uMask;        // shadow mask
uniform sampler2D uDepth;       // depth texture
uniform int uDebug;             // index into DEBUG_VIEWS
uniform ivec2 uCam;             // world px of screen (0,0) (dither / grid anchoring)
uniform int uTargetH;
uniform ivec2 uTileOff;         // grass tile phase (grid view is drawn on tile/band edges)
out vec4 o;

vec3 hashColour(uint v) {
  uint h = v * 2654435761u; h ^= h >> 15; h *= 2246822519u; h ^= h >> 13;
  return vec3(float(h & 255u), float((h >> 8) & 255u), float((h >> 16) & 255u)) / 255.0 * 0.8 + 0.2;
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  uvec4 g = texelFetch(uG, t, 0);
  ivec2 w = targetToWorld(t, uTargetH, uCam) + ivec2(1 << 20);  // world px (positive)
  int lvl = int(g.g);
  if ((g.a & FLAG_DITHER) != 0u) {                 // continuous level, ordered dither
    float l = float(g.g) / 255.0 * 3.0;
    lvl = int(floor(l)) + (fract(l) > bayer4(w) ? 1 : 0);
  }
  vec4 c = texelFetch(uRamps, ivec2(clamp(lvl, 0, 3), int(g.r)), 0);
  o = vec4(c.rgb, 1.0);
  if (uDebug == 0) return;
  if (uDebug == 1) o.rgb = g.r == 0u ? vec3(0.0) : hashColour(g.r);
  else if (uDebug == 2) o.rgb = vec3(float(g.g) / ((g.a & FLAG_DITHER) != 0u ? 255.0 : 3.0));
  else if (uDebug == 3) o.rgb = vec3(texelFetch(uMask, t, 0).r);
  else if (uDebug == 4) o.rgb = vec3(1.0 - texelFetch(uDepth, t, 0).r);
  else if (uDebug == 5) o.rgb = g.b == 0u ? vec3(0.0) : hashColour(g.b + 977u);
  else if (uDebug == 6) {
    ivec2 q = w + uTileOff;
    bool tileEdge = (q.x & 15) == 0 || (q.y & 15) == 0;
    bool bandEdge = ((q.y + 2) & 31) == 0;   // TILE64 switches mowing band at tile rows 30 and 62
    if (bandEdge) o.rgb = vec3(1.0, 0.0, 1.0); else if (tileEdge) o.rgb = mix(o.rgb, vec3(0.0, 0.6, 1.0), 0.6);
  }
}`;

/** DEBUG_VIEWS index of a view name (0 = none for unknown names); no allocation. */
function debugIndex(name) {
  if (!name) return 0;
  for (let i = 1; i < DEBUG_VIEWS.length; i++) if (DEBUG_VIEWS[i] === name) return i;
  return 0;
}

export function createResolvePass(glc, { margin = 1 } = {}) {
  const gl = glc.gl;
  const prog = createProgram(glc, { name: 'resolve', fs: FS, defines: { MARGIN: margin } });
  return {
    name: 'resolve',
    draw(fc) {
      const { targets, view } = fc;
      targets.resolve.bind();
      gl.disable(gl.DEPTH_TEST);
      prog.use();
      const u = prog.u;
      bindTexture(gl, 0, targets.gbuf.color, u.uG);
      bindTexture(gl, 1, fc.rampTex.tex, u.uRamps);
      bindTexture(gl, 2, targets.mask.color, u.uMask);
      bindTexture(gl, 3, targets.gbuf.depth, u.uDepth);
      // fc.debugView = renderer.debugView override or view.debugView (never written back to view)
      gl.uniform1i(u.uDebug, debugIndex(fc.debugView));
      gl.uniform2i(u.uCam, view.camPx[0], view.camPx[1]);
      gl.uniform1i(u.uTargetH, targets.resolve.h);
      // Same default as the pitch pass, so the grid view lines up when the view omits it.
      const off = (view.pitch && view.pitch.tileOffset) || PX.grassTileOffset;
      gl.uniform2i(u.uTileOff, off[0], off[1]);
      fc.drawFullscreen();
      // Unbind the depth texture: it is attached to the G-buffer FBO (feedback rules).
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, null);
    },
    dispose() { prog.dispose(); },
  };
}
