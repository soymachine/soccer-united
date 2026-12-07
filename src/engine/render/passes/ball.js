// ball.js (pass) — the ball impostor (SYNTHESIS §2.7 [LOCK]); model and CPU
// twin in render/ball.js. One 6×6-px quad around the sphere centre; the
// fragment shader classifies each pixel (empty / white / grey / black panel)
// and writes (ramp 'ball', level, PROP_IDS.BALL, 0) with the depth of the
// ball centre, so players in front of it hide it and the goal net covers it
// once it is in the bottom goal.
//
// RenderView.ball (any of these forms; null/undefined or hidden = no ball):
//   { groundWorldPx: [x, y], z, rot }    fixture form (integer ground px)
//   { x, y, z, rot }                     metres (MatchState ball + view rotation)
//   { pos_m: [x, y, z], rot }
// z = height of the ball's lowest point (m); rot = orientation quaternion
// [w, x, y, z] (body → world; identity = the ref pattern). The airborne
// shadow is drawn by the shadow pass (built-in ball caster).
//
// Ramp 'ball' = [white 4, grey 8, black 3] (levels 0, 1, 2).

import { createProgram } from '../../gl/program.js';
import { createEmptyVAO } from '../../gl/target.js';
import { SZ, KEY_MIN, KEY_MAX } from '../projection.js';
import { SY, WORLD_SCALE } from '../../../game/pitch.js';
import { sunInScreenFrame, createSun } from '../../light/sun.js';
import { panelAxesView, BALL_DEFAULTS } from '../ball.js';
import { PROP_IDS } from '../goal.js';
import { ballGround } from './shadow.js';
import '../gbuffer.js';
import '../ball.js';

const VS = `
uniform ivec2 uCentre;      // sphere centre on a pixel corner, screen px (target-relative, y down)
uniform vec2 uTarget;
uniform float uHalf;        // quad half size px (radius + 1)
void main() {
  int v = gl_VertexID;
  vec2 c = vec2(uCentre) + vec2((v == 1 || v == 2 || v == 4) ? uHalf : -uHalf, (v == 2 || v == 4 || v == 5) ? uHalf : -uHalf);
  gl_Position = vec4(c.x / uTarget.x * 2.0 - 1.0, 1.0 - c.y / uTarget.y * 2.0, 0.0, 1.0);
}`;

const FS = `
#include "gbuffer"
#include "ball"
uniform ivec2 uCentre;
uniform int uTargetH;
uniform vec3 uAx[6];
uniform vec3 uLv;
uniform vec4 uBall;         // radius px, panelCos, shadeThreshold, depth01
uniform int uRamp, uId;
out uvec4 o;
void main() {
  vec2 t = vec2(gl_FragCoord.x, float(uTargetH) - gl_FragCoord.y);   // target px, y down (pixel centre)
  int lvl = ballLevel(t - vec2(uCentre), uBall.x, uAx, uLv, uBall.y, uBall.z);
  if (lvl < 0) discard;
  gl_FragDepth = uBall.w;
  o = uvec4(uint(uRamp), uint(lvl), uint(uId), 0u);
}`;

export function createBallPass(glc, { T, margin = 1, palette = null } = {}) {
  const gl = glc.gl;
  const cfg = { ...BALL_DEFAULTS, ...(T.render.ball || {}) };
  const prog = createProgram(glc, { name: 'ball', vs: VS, fs: FS, defines: { MARGIN: margin } });
  const vao = createEmptyVAO(glc);
  const axes = new Float32Array(18);
  const g = new Float64Array(2);
  const LV = new Float32Array(3), UB = new Float32Array(4);
  const IDENT = [1, 0, 0, 0];
  let Lv = sunInScreenFrame(createSun(T.render.light).dir);
  let rampVersion = -1, ramp = 0;
  function ballRamp(pal) {
    if (pal.version === rampVersion) return;
    ramp = pal.hasRamp('ball') ? pal.ramp('ball') : pal.defineRamp('ball', [4, 8, 3, 3]);
    rampVersion = pal.version;
  }
  if (palette) ballRamp(palette);   // before the first frame uploads the ramp table

  const pass = {
    name: 'ball',
    cfg,
    /** Screen px of the sphere centre last frame (QA). */
    centre: [0, 0],
    drawn: false,
    reconfigure() { Lv = sunInScreenFrame(createSun(T.render.light).dir); Object.assign(cfg, T.render.ball || {}); },
    draw(fc) {
      const { view, targets, palette } = fc;
      const b = view.ball;
      pass.drawn = false;
      if (!b || b.hidden) return;
      ballRamp(palette);
      ballGround(b, g);
      const z = b.z ?? (b.pos_m ? b.pos_m[2] || 0 : 0);
      const cx = g[0], cy = g[1] - Math.round(SZ * z);
      const sx = cx - view.camPx[0], sy = cy - view.camPx[1];
      if (sx < -4 || sy < -4 || sx > fc.frameSize[0] + 4 || sy > fc.frameSize[1] + 4) return;
      pass.centre[0] = sx; pass.centre[1] = sy;
      panelAxesView(b.rot || IDENT, axes);
      const r = cfg.renderRadius_px * WORLD_SCALE, rm = r / SZ;   // U1: radius ×worldScale (2 → 3 px)         // render radius in metres (centre height = z + rm)
      const key = SZ * (g[1] / SY) + SY * (z + rm);       // projection.depthKey, inlined (no boxed return)
      prog.use();
      const u = prog.u;
      gl.uniform2i(u.uCentre, sx + fc.margin, sy + fc.margin);
      gl.uniform2f(u.uTarget, targets.gbuf.w, targets.gbuf.h);
      gl.uniform1f(u.uHalf, Math.ceil(r) + 1);
      gl.uniform1i(u.uTargetH, targets.gbuf.h);
      gl.uniform3fv(u.uAx, axes);
      // vector uniforms from Float32Array scratch: no boxed double arguments (D-ORC-5)
      LV[0] = Lv[0]; LV[1] = Lv[1]; LV[2] = Lv[2];
      gl.uniform3fv(u.uLv, LV);
      const d01 = 1 - (key - KEY_MIN) / (KEY_MAX - KEY_MIN);
      UB[0] = r; UB[1] = cfg.panelCos; UB[2] = cfg.shadeThreshold; UB[3] = d01 < 0 ? 0 : (d01 > 1 ? 1 : d01);
      gl.uniform4fv(u.uBall, UB);
      gl.uniform1i(u.uRamp, ramp);
      gl.uniform1i(u.uId, PROP_IDS.BALL);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(vao.value);
      fc.drawArrays(gl.TRIANGLES, 0, 6);
      gl.disable(gl.DEPTH_TEST);
      pass.drawn = true;
    },
    dispose() { prog.dispose(); vao.dispose(); },
  };
  return pass;
}
