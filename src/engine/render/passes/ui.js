// ui.js — render pass P5 (U21, docs/design/UI-U21.md §1.3): the UI layer.
//
// Runs after `present`, onto the canvas (default framebuffer), viewport = the whole
// canvas. Composites the indexed UI layer (font.js createLayer, 640×360 / 480×270 or
// larger: engine/ui/scale.js uiLayout) at its own integer scale over the presented
// frame:
//   v 1..254  palette colour v − 1 (the renderer's palette; own 256×1 copy, uploaded on palette.version)
//   v = 0     transparent: discard, or with layer.dim the resolved frame at this device px
//             (sampled from targets.resolve with the present mapping) dimmed with the HUD
//             remap floor(c / 2 / 16) · 16 (stays on the 12-bit grid)
//   v = 255   HOLE: the undimmed frame (windows onto the live render)
// Outside the game frame (fixed-size letterbox mode) the "frame" is the letterbox colour.
//
// Inputs (all optional; the pass is a no-op without them, so the match never pays):
//   fc.view.uiLayer / fc.view.uiLayout, else the renderer binding fc.ui.layer / fc.ui.layout
//   (renderer.setUiLayer(layer, layout)). No draw call and no upload when the layer is
//   missing or `!layer.used && !layer.dim`.
// Cost: the layer upload (R8UI, 230 kB at 640×360) only when layer.version / size changed;
// one fullscreen draw. No per-frame allocation.

import { createProgram } from '../../gl/program.js';
import { bindTexture, createDataTexture } from '../../gl/target.js';

const FS = `
uniform highp usampler2D uLayer;   // uw×uh R8UI, row 0 = top
uniform sampler2D uScene;          // the resolve target (frame + margin)
uniform sampler2D uPal;            // 256×1 palette colours
uniform ivec2 uUiOrigin;           // UI layer top-left, device px (top-left origin)
uniform ivec2 uUiSize;             // uw, uh
uniform int uUiScale;
uniform int uCanvasH;
uniform int uDim;
uniform ivec2 uOrigin;             // present: frame viewport origin (GL bottom-left)
uniform ivec2 uFrameWH;            // present: frame viewport size (device px)
uniform int uScale;                // present: device px per frame px
uniform vec2 uShift;               // present: sub-pixel scroll
uniform vec3 uBox;                 // letterbox colour (0..1)
out vec4 o;

vec3 frameAt() {
  vec2 local = gl_FragCoord.xy - vec2(uOrigin);
  if (local.x < 0.0 || local.y < 0.0 || local.x >= float(uFrameWH.x) || local.y >= float(uFrameWH.y)) return uBox;
  ivec2 p = ivec2(floor((local - uShift) / float(uScale))) + MARGIN;
  return texelFetch(uScene, p, 0).rgb;
}

void main() {
  ivec2 d = ivec2(int(gl_FragCoord.x), uCanvasH - 1 - int(gl_FragCoord.y)) - uUiOrigin;
  ivec2 u = ivec2(floor(vec2(d) / float(uUiScale)));
  bool inside = u.x >= 0 && u.y >= 0 && u.x < uUiSize.x && u.y < uUiSize.y;
  uint v = inside ? texelFetch(uLayer, u, 0).r : 0u;
  if (v != 0u && v != 255u) { o = vec4(texelFetch(uPal, ivec2(int(v) - 1, 0), 0).rgb, 1.0); return; }
  if (v == 0u && uDim == 0) discard;
  vec3 c = frameAt();
  if (v == 255u) { o = vec4(c, 1.0); return; }
  c = floor(c * 255.0 + 0.5);
  o = vec4(floor(c / 32.0) * 16.0 / 255.0, 1.0);   // floor(c / 2 / 16) · 16
}`;

export function createUiPass(glc, { margin = 1 } = {}) {
  const gl = glc.gl;
  const prog = createProgram(glc, { name: 'ui', fs: FS, defines: { MARGIN: margin } });
  const layerTex = createDataTexture(glc, { name: 'uiLayer', w: 1, h: 1, format: 'r8ui', data: new Uint8Array(1) });
  const palData = new Uint8Array(256 * 4);
  const palTex = createDataTexture(glc, { name: 'uiPalette', w: 256, h: 1, format: 'rgba8', data: palData });
  let layerVersion = -1, layerRef = null, palVersion = -1;
  const stats = { draws: 0, uploads: 0, skipped: 0 };

  return {
    name: 'ui',
    target: null,          // the canvas
    stats,
    /** Nothing to draw (no layer bound, or unused and not dimming): the renderer skips the pass entirely. */
    idle(fc) {
      const v = fc.view, L = v.uiLayer || fc.ui.layer, U = v.uiLayout || fc.ui.layout;
      if (L && U && (L.used || L.dim)) return false;
      stats.skipped++;
      return true;
    },
    draw(fc) {
      const v = fc.view;
      const L = v.uiLayer || fc.ui?.layer, U = v.uiLayout || fc.ui?.layout;
      if (!L || !U || (!L.used && !L.dim)) { stats.skipped++; return; }
      if (fc.palette.version !== palVersion) {
        const cols = fc.palette.colours;
        for (let i = 0; i < cols.length && i < 255; i++) {
          palData[i * 4] = cols[i][0]; palData[i * 4 + 1] = cols[i][1]; palData[i * 4 + 2] = cols[i][2]; palData[i * 4 + 3] = 255;
        }
        palTex.update(palData);
        palVersion = fc.palette.version;
      }
      if (L.version !== layerVersion || L !== layerRef || layerTex.w !== L.w || layerTex.h !== L.h) {
        layerTex.update(L.px, L.w, L.h); layerVersion = L.version; layerRef = L; stats.uploads++;
      }
      const P = fc.layout, lb = fc.letterboxRGB;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, P.cw, P.ch);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      prog.use();
      const u = prog.u;
      bindTexture(gl, 0, layerTex.tex, u.uLayer);
      bindTexture(gl, 1, fc.targets.resolve.color, u.uScene);
      bindTexture(gl, 2, palTex.tex, u.uPal);
      gl.uniform2i(u.uUiOrigin, U.x | 0, U.y | 0);
      gl.uniform2i(u.uUiSize, L.w, L.h);
      gl.uniform1i(u.uUiScale, Math.max(1, U.s | 0));
      gl.uniform1i(u.uCanvasH, P.ch);
      gl.uniform1i(u.uDim, L.dim ? 1 : 0);
      gl.uniform2i(u.uOrigin, P.x, P.ch - P.y - P.h);
      gl.uniform2i(u.uFrameWH, P.w, P.h);
      gl.uniform1i(u.uScale, P.scale);
      const sh = v.subpixel || null;
      gl.uniform2f(u.uShift, sh ? -sh[0] * P.scale : 0, sh ? sh[1] * P.scale : 0);
      gl.uniform3f(u.uBox, lb[0] / 255, lb[1] / 255, lb[2] / 255);
      fc.drawFullscreen();
      stats.draws++;
    },
    dispose() { prog.dispose(); layerTex.dispose(); palTex.dispose(); },
  };
}
