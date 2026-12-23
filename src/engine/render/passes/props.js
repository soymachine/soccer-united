// props.js — render pass P1b (SYNTHESIS §2.4, §4.4; references.md §I2/§I3):
// the goals (posts, crossbar, net roof lattice, back panel) and the corner
// flags, written into the G-buffer as (ramp, level, objId, flags) with a
// per-pixel depth (gl_FragDepth from the surface's depth key), so characters
// and the ball interleave correctly with the frame and the net (a keeper
// stands in front of the bottom net; a player behind the top goal is hidden
// by the frame).
//
// Each prop is one instanced screen quad over its pixel bounding box; the
// fragment shader evaluates the analytic model of render/goal.js (GLSL twins
// goalSurface / flagSurface; the CPU twins goalPixel / flagPixel are what the
// tests compare with the ref). Net holes and empty pixels are discarded, so
// the pitch (and its shadows) show through.
//
// RenderView fields read:
//   view.goals  [{ end: 0|1 }]            goals to draw (the ref scene: [{ end: 1 }])
//   view.ads    { top: [text], bottom: [text] }   U65: advertising boards behind both goal lines (texts repeat)
//   view.flags  true | [[fx, fy], ...]    corner flags (true = the 4 pitch corners)
// Ramps (defined here): 'goal' [black, grey, white] (frame + net),
//                       'flag' [pennant colour] (render.json props.flagPennantIndex, red 9).
// Object ids: goal end e → PROP_IDS.GOAL0 + e, flag k → PROP_IDS.FLAG0 + k.

import { createProgram } from '../../gl/program.js';
import { createDataTexture, createEmptyVAO, bindTexture } from '../../gl/target.js';
import { KEY_MIN, KEY_MAX } from '../projection.js';
import { createSun } from '../../light/sun.js';
import { boardGeometry, boardTexels, defineBoardRamps } from '../boards.js';
import { goalGeometry, frameLevels, flagAnchors, FLAG, PROP_IDS } from '../goal.js';
import '../gbuffer.js';
import '../goal.js';

const MAX_PROPS = 16;
const KIND_GOAL = 0, KIND_FLAG = 1, KIND_BOARD = 2;

const VS = `
uniform highp sampler2D uInst;
uniform ivec2 uCam;
uniform vec2 uTarget;
flat out int vInst;
void main() {
  vInst = gl_InstanceID;
  vec4 r = texelFetch(uInst, ivec2(0, gl_InstanceID), 0);    // world px rect [x0, x1) × [y0, y1)
  int v = gl_VertexID;
  vec2 c = vec2((v == 1 || v == 2 || v == 4) ? r.z : r.x, (v == 2 || v == 4 || v == 5) ? r.w : r.y);
  vec2 t = c - vec2(uCam) + float(MARGIN);
  gl_Position = vec4(t.x / uTarget.x * 2.0 - 1.0, 1.0 - t.y / uTarget.y * 2.0, 0.0, 1.0);
}`;

const FS = `
#include "gbuffer"
#include "goal"
uniform highp sampler2D uInst;
uniform ivec2 uCam;
uniform int uTargetH;
uniform ivec4 uG0a, uG1a, uG0b, uG1b;   // goal geometry end 0 / end 1
uniform ivec4 uLv;                      // frame levels (post −x, post +x, bar top, underside)
uniform ivec3 uFlagShape;
uniform int uRampGoal, uRampFlag;
uniform vec2 uKey;                      // KEY_MIN, KEY_MAX
uniform highp usampler2D uAds;          // U65 boards: one row of colour codes per pixel row; bottom end below the top one
uniform int uAdRamp;
uniform ivec4 uBoard;                   // x0, rows, shadow rows, ramp 'shadow'
flat in int vInst;
out uvec4 o;

void main() {
  ivec2 w = targetToWorld(ivec2(gl_FragCoord.xy), uTargetH, uCam);
  vec4 p = texelFetch(uInst, ivec2(1, vInst), 0);    // (kind, a, b, objId)
  int kind = int(p.x + 0.5);
  float key; int level; uint ramp;
  if (kind == 0) {
    bool top = p.y < 0.5;
    level = goalSurface(top ? uG0a : uG0b, top ? uG1a : uG1b, uLv, w, key);
    if (level < 0) discard;
    ramp = uint(uRampGoal);
  } else if (kind == 2) {                             // U65: p.y = end, p.z = world row of the foot
    int h = int(p.z) - w.y, x = w.x - uBoard.x, row = int(p.y) * uBoard.y;
    if (h >= 0) {
      int c = int(texelFetch(uAds, ivec2(x, row + uBoard.y - 1 - h), 0).r);   // U66: a colour code (boards.js defineBoardRamps)
      level = c & 3; ramp = uint(uAdRamp + (c >> 2));
      key = goalKeyPx(p.z, float(h));
    } else {                                          // its shadow on the grass
      if (bayer2(w + ivec2(1 << 20)) > 0.6) discard;
      level = 0; ramp = uint(uBoard.w); key = goalKeyPx(float(w.y), 0.0);
    }
  } else {
    int lvl;
    int s = flagSurface(uLv, ivec2(int(p.y), int(p.z)), w, uFlagShape, lvl, key);
    if (s == 0) discard;
    ramp = s == 2 ? uint(uRampFlag) : uint(uRampGoal);
    level = s == 2 ? 0 : lvl;
  }
  gl_FragDepth = clamp(1.0 - (key - uKey.x) / (uKey.y - uKey.x), 0.0, 1.0);
  o = uvec4(ramp, uint(level), uint(p.w + 0.5), 0u);
}`;

/**
 * @param {{ T:object, margin?:number, palette?:object }} o  pass the renderer's palette so the
 *   ramps exist before the first frame uploads the ramp table (else they are added lazily).
 */
export function createPropsPass(glc, { T, margin = 1, palette = null } = {}) {
  const gl = glc.gl;
  const LC = T.render.light || {}, PC = T.render.props || {};
  const prog = createProgram(glc, { name: 'props', vs: VS, fs: FS, defines: { MARGIN: margin } });
  const vao = createEmptyVAO(glc);
  const data = new Float32Array(8 * MAX_PROPS);
  const tex = createDataTexture(glc, { name: 'propsInst', w: 2, h: MAX_PROPS, format: 'rgba32f', data });
  let sun = createSun(LC);
  // U65: the boards' texture (texts on coloured panels), rebuilt when the texts, the pitch or the palette change
  let board = boardGeometry(), adsKey = null, adsRamps = null;
  const adsTex = createDataTexture(glc, { name: 'ads', w: 1, h: 1, format: 'r8ui', data: new Uint8Array(1) });
  function syncAds(ads, palette) {
    if (ads === adsKey) return;
    adsRamps = adsRamps || defineBoardRamps(palette);
    const t = boardTexels(board, ads, adsRamps);
    adsTex.update(t.data, t.w, t.h);
    adsKey = ads;
  }
  const lv = frameLevels(sun, LC.frameThreshold ?? 0.2);
  const geos = [goalGeometry(0), goalGeometry(1)];
  let flagList = flagAnchors();
  let rampVersion = -1, rampGoal = 0, rampFlag = 0, n = 0;

  function ramps(palette) {
    if (palette.version === rampVersion) return;
    const fi = PC.flagPennantIndex ?? 9;
    // [black, grey, white] — indices of the base palette (render.json palette.base)
    rampGoal = palette.hasRamp('goal') ? palette.ramp('goal') : palette.defineRamp('goal', [3, 8, 4, 4]);
    rampFlag = palette.hasRamp('flag') ? palette.ramp('flag') : palette.defineRamp('flag', [fi]);
    rampVersion = palette.version;
  }

  if (palette) ramps(palette);

  function put(x0, y0, x1, y1, kind, a, b, id) {
    if (n >= MAX_PROPS) return;
    const o = n * 8;
    data[o] = x0; data[o + 1] = y0; data[o + 2] = x1; data[o + 3] = y1;
    data[o + 4] = kind; data[o + 5] = a; data[o + 6] = b; data[o + 7] = id;
    n++;
  }

  const pass = {
    name: 'props',
    /** Frame levels in use (QA). */
    frameLevels: lv,
    geometry: geos,
    /** Re-read light / pitch geometry (after a tuning or pitch-size change). */
    reconfigure() {
      sun = createSun(LC); frameLevels(sun, LC.frameThreshold ?? 0.2, lv);
      geos[0] = goalGeometry(0); geos[1] = goalGeometry(1); flagList = flagAnchors(); board = boardGeometry(); adsKey = null;
    },
    get count() { return n; },
    draw(fc) {
      const { view, targets, palette } = fc;
      n = 0;
      const gs = view.goals;
      if (gs) for (let i = 0; i < gs.length; i++) {
        const e = gs[i].end === 0 ? 0 : 1, bx = geos[e].box;
        put(bx[0], bx[1], bx[2] + 1, bx[3] + 1, KIND_GOAL, e, 0, PROP_IDS.GOAL0 + e);
      }
      const ads = view.ads;
      if (ads) {
        syncAds(ads, palette);
        const sd = view.stadium && view.stadium.kind ? view.stadium.dx - 3 : 0, bx0 = sd ? -sd : board.x0, bx1 = sd ? board.w + 2 * board.x0 + sd : board.x0 + board.w;   // U84: the boards end where the stands begin
        for (let e = 0; e < 2; e++) put(bx0, board.foot[e] - board.rows + 1, bx1, board.foot[e] + 1 + board.shadow, KIND_BOARD, e, board.foot[e], 0);
      }
      const f = view.flags;
      if (f) {
        const list = f === true ? flagList : f;
        for (let i = 0; i < list.length; i++) {
          const fx = list[i][0], fy = list[i][1];
          put(fx - 1, fy - FLAG.poleRows, fx + FLAG.pennantW + 2, fy + 1, KIND_FLAG, fx, fy, PROP_IDS.FLAG0 + i);
        }
      }
      if (!n) return;
      ramps(palette);
      tex.update(data);
      prog.use();
      const u = prog.u;
      gl.uniform2i(u.uCam, view.camPx[0], view.camPx[1]);
      gl.uniform2f(u.uTarget, targets.gbuf.w, targets.gbuf.h);
      gl.uniform1i(u.uTargetH, targets.gbuf.h);
      const a = geos[0], b = geos[1];
      gl.uniform4i(u.uG0a, a.P0, a.L, a.W, a.H); gl.uniform4i(u.uG1a, a.b, a.Dp, a.Hb, 0);
      gl.uniform4i(u.uG0b, b.P0, b.L, b.W, b.H); gl.uniform4i(u.uG1b, b.b, b.Dp, b.Hb, 0);
      gl.uniform4i(u.uLv, lv[0], lv[1], lv[2], lv[3]);
      gl.uniform3i(u.uFlagShape, FLAG.poleRows, FLAG.pennantW, FLAG.pennantH);
      gl.uniform1i(u.uRampGoal, rampGoal);
      gl.uniform1i(u.uRampFlag, rampFlag);
      gl.uniform2f(u.uKey, KEY_MIN, KEY_MAX);
      gl.uniform1i(u.uAdRamp, adsRamps ? adsRamps.base : 0);
      gl.uniform4i(u.uBoard, board.x0, board.rows, board.shadow, palette.ramp('shadow'));
      bindTexture(gl, 0, tex.tex, u.uInst);
      bindTexture(gl, 1, adsTex.tex, u.uAds);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(vao.value);
      fc.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
      gl.disable(gl.DEPTH_TEST);
    },
    dispose() { prog.dispose(); tex.dispose(); adsTex.dispose(); vao.dispose(); },
  };
  return pass;
}
