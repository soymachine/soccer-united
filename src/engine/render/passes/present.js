// present.js — render pass P4 (SYNTHESIS §2.1, webgl.md §3.1): integer
// nearest upscale of the 320×256 frame onto the canvas with a black
// letterbox, using texelFetch (no sampler state, no filtering).
//
// layout (from main.js computeLayout): { scale, x, y, w, h, cw, ch } in device
// px with a top-left origin; GL's origin is bottom-left, so the viewport y is
// ch − y − h. The target is bottom-up as well, so no flip is needed:
//   texel = floor((fragCoord − viewportOrigin − shift) / scale) + margin
// `shift` is the optional sub-pixel scroll (device px, render.json
// frame.subpixelScroll); the 1-px margin hides the exposed edge.

import { createProgram } from '../../gl/program.js';
import { bindTexture } from '../../gl/target.js';

const FS = `
uniform sampler2D uScene;
uniform ivec2 uOrigin;   // viewport origin, device px (GL bottom-left)
uniform int uScale;
uniform vec2 uShift;     // sub-pixel scroll in device px (0 when off)
out vec4 o;
void main() {
  vec2 local = gl_FragCoord.xy - vec2(uOrigin) - uShift;
  ivec2 p = ivec2(floor(local / float(uScale))) + MARGIN;
  o = vec4(texelFetch(uScene, p, 0).rgb, 1.0);
}`;

export function createPresentPass(glc, { margin = 1 } = {}) {
  const gl = glc.gl;
  const prog = createProgram(glc, { name: 'present', fs: FS, defines: { MARGIN: margin } });
  return {
    name: 'present',
    draw(fc) {
      const L = fc.layout, lb = fc.letterboxRGB;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.disable(gl.DEPTH_TEST);
      gl.disable(gl.SCISSOR_TEST);
      gl.viewport(0, 0, L.cw, L.ch);
      gl.clearColor(lb[0] / 255, lb[1] / 255, lb[2] / 255, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const oy = L.ch - L.y - L.h;
      gl.viewport(L.x, oy, L.w, L.h);
      prog.use();
      const u = prog.u;
      bindTexture(gl, 0, fc.targets.resolve.color, u.uScene);
      gl.uniform2i(u.uOrigin, L.x, oy);
      gl.uniform1i(u.uScale, L.scale);
      const sh = fc.view.subpixel || null; // [fx, fy] in low-res px (0..1), screen y down
      gl.uniform2f(u.uShift, sh ? -sh[0] * L.scale : 0, sh ? sh[1] * L.scale : 0);
      fc.drawFullscreen();
    },
    dispose() { prog.dispose(); },
  };
}
