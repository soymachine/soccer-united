// hud.js — render pass P3 (SYNTHESIS §4.4, hud.md §0, D22: resolve → HUD →
// present). Composites the indexed HUD layer (render/font.js createLayer)
// over the resolved 320×256 palette frame, inside the low-res target, so HUD
// text and shapes are pixel-exact and scale with the frame.
//
// RenderView fields read (all optional; the pass is a no-op without them, so
// the ref scene and dev scenes are unaffected):
//   view.hudLayer  font.js layer { px: Uint8Array(320·256), version, used, dim, zoomN, zoom }
//                  px: 0 transparent, v = palette index + 1, 255 = HOLE (undimmed frame)
//   layer.dim      dim the frame under the HUD (hud.md §0: each channel → floor(c/2/16)·16,
//                  a palette remap, so the dimmed frame stays on the 12-bit grid)
//   layer.zoomN / layer.zoom  up to 2 zoom windows: Int32Array [dx, dy, dw, dh, sx, sy, k] × 2.
//                  Frame pixels inside dst show the (undimmed) frame at src + (p − dst) / k:
//                  the real renderer zoomed (team-select kit figures ×3, hud.md §3.3).
//
// Cost: the layer upload (80 KB R8UI) only when layer.version changed; one
// framebuffer blit (resolve → scratch) only when dim/zoom need to read the
// frame; one fullscreen draw. No per-frame allocation.

import { createProgram } from '../../gl/program.js';
import { bindTexture, createTarget, createDataTexture } from '../../gl/target.js';
import '../gbuffer.js';   // registers the "gbuffer" include (targetToScreen)

const FS = `
#include "gbuffer"
uniform highp usampler2D uLayer;   // 320×256 R8UI, row 0 = top screen row
uniform sampler2D uScene;          // scratch copy of the resolve target (dim / zoom)
uniform sampler2D uPal;            // 256×1 palette colours
uniform int uTargetH;
uniform int uDim;
uniform int uZoomN;
uniform ivec4 uZoomDst[2];         // x, y, w, h (screen px)
uniform ivec3 uZoomSrc[2];         // sx, sy, k
uniform ivec2 uFrame;              // layer size (= the frame: 320×256, or the U2 variable frame)
out vec4 o;

vec3 sceneAt(ivec2 s) {            // screen px → frame colour (undimmed)
  return texelFetch(uScene, ivec2(s.x + MARGIN, uTargetH - 1 - (s.y + MARGIN)), 0).rgb;
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);
  ivec2 s = targetToScreen(t, uTargetH);
  bool inFrame = s.x >= 0 && s.y >= 0 && s.x < uFrame.x && s.y < uFrame.y;
  uint v = inFrame ? texelFetch(uLayer, s, 0).r : 0u;
  if (v == 0u || v == 255u) {
    for (int i = 0; i < 2; i++) {
      if (i >= uZoomN) break;
      ivec4 d = uZoomDst[i];
      if (s.x >= d.x && s.y >= d.y && s.x < d.x + d.z && s.y < d.y + d.w) {
        ivec3 z = uZoomSrc[i];
        o = vec4(sceneAt(z.xy + (s - d.xy) / z.z), 1.0);
        return;
      }
    }
    if (v == 255u) { if (uDim == 0) discard; o = vec4(sceneAt(s), 1.0); return; }
    if (uDim == 0) discard;
    vec3 c = floor(sceneAt(s) * 255.0 + 0.5);
    o = vec4(floor(c / 32.0) * 16.0 / 255.0, 1.0);     // floor(c / 2 / 16) · 16
    return;
  }
  o = vec4(texelFetch(uPal, ivec2(int(v) - 1, 0), 0).rgb, 1.0);
}`;

export function createHudPass(glc, { margin = 1, width = 320, height = 256 } = {}) {
  const gl = glc.gl;
  const prog = createProgram(glc, { name: 'hud', fs: FS, defines: { MARGIN: margin } });
  let TW = width + 2 * margin, TH = height + 2 * margin;
  const layerTex = createDataTexture(glc, { name: 'hudLayer', w: width, h: height, format: 'r8ui', data: new Uint8Array(width * height) });
  const palData = new Uint8Array(256 * 4);
  const palTex = createDataTexture(glc, { name: 'hudPalette', w: 256, h: 1, format: 'rgba8', data: palData });
  let scratch = createTarget(glc, { name: 'hudScratch', w: TW, h: TH, color: 'rgba8' });
  let layerVersion = -1, layerRef = null, palVersion = -1;
  const zoomDst = new Int32Array(8), zoomSrc = new Int32Array(6);

  return {
    name: 'hud',
    target: 'resolve',
    /** U2: the frame size changed: re-allocate the scratch copy of the resolve target. */
    resize(w, h) {
      TW = w + 2 * margin; TH = h + 2 * margin;
      scratch.dispose();
      scratch = createTarget(glc, { name: 'hudScratch', w: TW, h: TH, color: 'rgba8' });
    },
    draw(fc) {
      const L = fc.view.hudLayer;
      if (!L || (!L.used && !L.dim && !L.zoomN)) return;
      // palette colours (the per-match palette grows when kits are added)
      if (fc.palette.version !== palVersion) {
        const cols = fc.palette.colours;
        for (let i = 0; i < cols.length && i < 255; i++) {
          palData[i * 4] = cols[i][0]; palData[i * 4 + 1] = cols[i][1]; palData[i * 4 + 2] = cols[i][2]; palData[i * 4 + 3] = 255;
        }
        palTex.update(palData);
        palVersion = fc.palette.version;
      }
      // (a layer of another size, e.g. after a zoom change, re-allocates the texture: update(data, w, h))
      if (L.version !== layerVersion || L !== layerRef || layerTex.w !== L.w || layerTex.h !== L.h) { layerTex.update(L.px, L.w, L.h); layerVersion = L.version; layerRef = L; }
      const zn = L.zoomN | 0;
      const target = fc.targets.resolve;
      if (L.dim || zn > 0) {
        // copy the resolved frame so the shader can read it while writing the target
        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.fbo);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, scratch.fbo);
        gl.blitFramebuffer(0, 0, TW, TH, 0, 0, TW, TH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        target.bind();
      }
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      prog.use();
      const u = prog.u;
      bindTexture(gl, 0, layerTex.tex, u.uLayer);
      bindTexture(gl, 1, scratch.color, u.uScene);
      bindTexture(gl, 2, palTex.tex, u.uPal);
      gl.uniform1i(u.uTargetH, TH);
      gl.uniform1i(u.uDim, L.dim ? 1 : 0);
      gl.uniform2i(u.uFrame, L.w, L.h);
      gl.uniform1i(u.uZoomN, Math.min(2, zn));
      if (zn > 0) {
        for (let i = 0; i < 2; i++) {
          const b = i * 7, z = L.zoom;
          zoomDst[i * 4] = z[b]; zoomDst[i * 4 + 1] = z[b + 1]; zoomDst[i * 4 + 2] = z[b + 2]; zoomDst[i * 4 + 3] = z[b + 3];
          zoomSrc[i * 3] = z[b + 4]; zoomSrc[i * 3 + 1] = z[b + 5]; zoomSrc[i * 3 + 2] = Math.max(1, z[b + 6]);
        }
        gl.uniform4iv(u['uZoomDst[0]'] ?? u.uZoomDst, zoomDst);
        gl.uniform3iv(u['uZoomSrc[0]'] ?? u.uZoomSrc, zoomSrc);
      }
      fc.drawFullscreen();
    },
    dispose() { prog.dispose(); layerTex.dispose(); palTex.dispose(); scratch.dispose(); },
  };
}
