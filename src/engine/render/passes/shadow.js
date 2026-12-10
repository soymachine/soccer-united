// shadow.js — render pass P0 (SYNTHESIS §2.5, §4.4): rasterises every ground
// shadow into the mask target (RGBA8, one channel per light, R = sun) with a
// MAX blend, before the pitch pass reads it (`mask > bayer2(worldPx)` →
// shadow ramp). Shadows are projected silhouettes, never blobs: each caster
// projects its own 3D geometry onto the ground with the light and emits
// ground-space primitives.
//
// Caster interface (the contract S2 characters and any future prop use):
//
//   const caster = { castShadow(enc) { ... } };
//   shadowPass.addCaster(caster);            // or removeCaster(caster)
//
// castShadow(enc) runs once per active light per frame (enc.channel is that
// light's mask channel). It reads whatever it needs (enc.view = the
// RenderView) and emits primitives in WORLD PX on the ground (y down):
//
//   enc.project(x, y, z, out)            metres → ground world px of the shadow of that
//                                        point for the current light (true sun / floodlight)
//   enc.projectPx(px, py, zM, out)       same from a ground world px + height in metres
//   enc.disc(cx, cy, r, cov = 1, ys = 1)          pixel centres within r of (cx, cy)
//   enc.capsule(ax, ay, bx, by, r, cov = 1, ys = 1)   pixel centres within r of the segment
//       ys scales y distances (ys = SX/SY makes r a ground-metric radius:
//       a round limb of radius r·SX px across is r·SY px tall on the ground)
//   enc.quad(x0, y0, x1, y1, x2, y2, x3, y3, cov = 1)   convex quad (any winding)
//   enc.goal(end)                        the analytic goal caster (render/goal.js)
//   enc.flag(fx, fy)                     a corner flag whose pole foot is at world px (fx, fy)
//   all return false when the instance buffer is full (maxInstances).
//   enc.S / enc.emit(kind)               allocation-free form for hot casters: write the
//                                        16 instance values into the Float64Array enc.S
//                                        (layout: see emitS) and emit one primitive
//
// `cov` is the coverage written into the channel (0..1); the pitch dithers it
// with bayer2 (world-anchored 2×2), so 1 = solid, 0.75 / 0.25 = net mesh.
// Built-in casters (registered by createShadowPass): goals (view.goals),
// corner flags (view.flags), the ball (view.ball, airborne disc) and the
// characters (view.characters[i].joints: projected limb capsules, see
// characterCaster). They skip silently when their view field is absent.
//
// One instanced draw for everything: instance i = 4 RGBA32F texels in a data
// texture: (rect x0 y0 x1 y1 world px) (p0) (p1) (kind, channel, cov, aux).
// Per frame the encoder only writes into a preallocated Float32Array (no
// allocation); instances outside the camera rect are culled on the CPU.

import { createProgram } from '../../gl/program.js';
import { createDataTexture, createEmptyVAO, bindTexture } from '../../gl/target.js';
import { SX, SY, SZ } from '../projection.js';
import { WORLD_SCALE, PLAYER_SCALE } from '../../../game/pitch.js';
import { createSun, lights as lightList } from '../../light/sun.js';
import { goalGeometry, goalShadowParams, flagAnchors, FLAG } from '../goal.js';
import '../gbuffer.js';

export const SHADOW_KINDS = Object.freeze({ DISC: 0, CAPSULE: 1, QUAD: 2, GOAL: 3, FLAG: 4 });
const TEXELS = 4, FLOATS = TEXELS * 4;

const VS = `
uniform highp sampler2D uInst;
uniform ivec2 uCam;
uniform vec2 uTarget;
flat out int vInst;
void main() {
  vInst = gl_InstanceID;
  vec4 r = texelFetch(uInst, ivec2(0, gl_InstanceID), 0);     // world px rect [x0, x1) × [y0, y1)
  int v = gl_VertexID;
  vec2 c = vec2((v == 1 || v == 2 || v == 4) ? r.z : r.x, (v == 2 || v == 4 || v == 5) ? r.w : r.y);
  vec2 t = c - vec2(uCam) + float(MARGIN);                       // target px, y down
  gl_Position = vec4(t.x / uTarget.x * 2.0 - 1.0, 1.0 - t.y / uTarget.y * 2.0, 0.0, 1.0);
}`;

const FS = `
#include "gbuffer"
#include "goal"
uniform highp sampler2D uInst;
uniform ivec2 uCam;
uniform int uTargetH;
uniform ivec4 uG0a, uG1a, uG0b, uG1b;   // goal geometry end 0 / end 1 (goalSurface layout)
uniform vec4 uGoalS;                    // (barZ m, backZ m · netZ, postW px, barT m)
uniform vec2 uGoalO;                    // goal shadow origin offset (px)
uniform vec4 uGoalCov;                  // frame, back, roof, side coverage
uniform ivec3 uFlagShape;               // pole rows, pennant w, pennant h
flat in int vInst;
out vec4 o;

float segDist(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a, ap = p - a;
  float t = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  return length(ap - ab * t);
}
float edge(vec2 p, vec2 a, vec2 b) { return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x); }

void main() {
  ivec2 w = targetToWorld(ivec2(gl_FragCoord.xy), uTargetH, uCam);
  vec2 pc = vec2(w) + 0.5;                                     // pixel centre, world px
  vec4 p0 = texelFetch(uInst, ivec2(1, vInst), 0);
  vec4 p1 = texelFetch(uInst, ivec2(2, vInst), 0);
  vec4 k = texelFetch(uInst, ivec2(3, vInst), 0);
  int kind = int(k.x + 0.5), ch = int(k.y + 0.5);
  float cov = 0.0;
  if (kind == 0) { vec2 d = pc - p0.xy; d.y *= max(p0.w, 1e-3); if (length(d) < p0.z) cov = k.z; }
  else if (kind == 1) { float ys = max(p1.y, 1e-3); vec2 s = vec2(1.0, ys); if (segDist(pc * s, p0.xy * s, p0.zw * s) < p1.x) cov = k.z; }
  else if (kind == 2) {
    float e0 = edge(pc, p0.xy, p0.zw), e1 = edge(pc, p0.zw, p1.xy), e2 = edge(pc, p1.xy, p1.zw), e3 = edge(pc, p1.zw, p0.xy);
    if ((e0 >= 0.0 && e1 >= 0.0 && e2 >= 0.0 && e3 >= 0.0) || (e0 <= 0.0 && e1 <= 0.0 && e2 <= 0.0 && e3 <= 0.0)) cov = k.z;
  }
  else if (kind == 3) {
    bool top = p0.x < 0.5;
    ivec4 g0 = top ? uG0a : uG0b, g1 = top ? uG1a : uG1b;
    cov = goalShadow(g0, g1, vec4(p1.xy, uGoalS.x, uGoalS.y), vec4(uGoalS.z, uGoalS.w, uGoalO), uGoalCov, w);
  }
  else if (kind == 4) { cov = flagShadow(p1.xy, ivec2(p0.xy), w, uFlagShape, p0.z) * k.z; }
  if (cov <= 0.0) discard;
  o = vec4(ch == 0 ? cov : 0.0, ch == 1 ? cov : 0.0, ch == 2 ? cov : 0.0, ch == 3 ? cov : 0.0);
}`;

/**
 * @param {object} glc
 * @param {{ T:object, margin?:number, maxInstances?:number }} o
 */
export function createShadowPass(glc, { T, margin = 1, maxInstances = 512 } = {}) {
  const gl = glc.gl;
  const LC = T.render.light || {}, SC = T.render.shadow || {};
  const prog = createProgram(glc, { name: 'shadow', vs: VS, fs: FS, defines: { MARGIN: margin } });
  const vao = createEmptyVAO(glc);
  const data = new Float32Array(FLOATS * maxInstances);
  const tex = createDataTexture(glc, { name: 'shadowInst', w: TEXELS, h: maxInstances, format: 'rgba32f', data });

  let sun = createSun(LC);
  let lightsActive = lightList(LC, sun);
  let gp = goalShadowParams(sun, SC);
  const geos = [goalGeometry(0), goalGeometry(1)];
  const casters = [];
  const tmp = new Float64Array(2), tmpB = new Float64Array(2);
  const goalK = new Float64Array(2);
  const GU = new Float32Array(10), GS4 = GU.subarray(0, 4), GO2 = GU.subarray(4, 6), GC4 = GU.subarray(6, 10);

  /** Primitive encoder handed to the casters (reused; no per-frame allocation). */
  const enc = {
    view: null, light: null, lightIdx: 0, channel: 0, n: 0, sun,
    cam: [0, 0], viewW: T.render.frame.width_px, viewH: T.render.frame.height_px,
    /** Shadow of (x, y, z) metres on the ground, world px, for the current light. */
    project(x, y, z, out) {
      const L = enc.light;
      if (L.kind === 'sun') return sun.shadowPx(x, y, z, out);
      const P = L.pos, h = P[2] - z;
      const t = h > 1e-3 ? P[2] / h : 1e3;
      out[0] = SX * (P[0] + t * (x - P[0])); out[1] = SY * (P[1] + t * (y - P[1]));
      return out;
    },
    /** Same from a ground point in world px plus a height in metres. */
    projectPx(px, py, z, out) { return enc.project(px / SX, py / SY, z, out); },
    /** Ground offset per metre of height at world px (px, py) for the current light (px/m). */
    perMetrePx(px, py, out) {
      enc.projectPx(px, py, 1, out); out[0] -= px; out[1] -= py; return out;
    },
    /**
     * Scratch for allocation-free emission: write the 16 instance values
     * (x0 y0 x1 y1 | a b c d | e f g h | cov aux, see push) into enc.S and call
     * enc.emit(kind). Passing doubles through non-inlined calls boxes them
     * (~16 B each), so hot casters use this instead of disc/capsule/quad.
     */
    S: new Float64Array(16),
    emit(kind) { return emitS(kind); },
    disc(cx, cy, r, cov = 1, ys = 1) {
      const S = enc.S;
      S[0] = cx - r - 1; S[1] = cy - r - 1; S[2] = cx + r + 1; S[3] = cy + r + 1;
      S[4] = cx; S[5] = cy; S[6] = r; S[7] = ys; S[8] = 0; S[9] = 0; S[10] = 0; S[11] = 0; S[12] = cov; S[13] = 0;
      return emitS(SHADOW_KINDS.DISC);
    },
    capsule(ax, ay, bx, by, r, cov = 1, ys = 1) {
      const S = enc.S;
      S[0] = Math.min(ax, bx) - r - 1; S[1] = Math.min(ay, by) - r - 1; S[2] = Math.max(ax, bx) + r + 1; S[3] = Math.max(ay, by) + r + 1;
      S[4] = ax; S[5] = ay; S[6] = bx; S[7] = by; S[8] = r; S[9] = ys; S[10] = 0; S[11] = 0; S[12] = cov; S[13] = 0;
      return emitS(SHADOW_KINDS.CAPSULE);
    },
    quad(x0, y0, x1, y1, x2, y2, x3, y3, cov = 1) {
      const S = enc.S;
      S[0] = Math.min(x0, x1, x2, x3) - 1; S[1] = Math.min(y0, y1, y2, y3) - 1; S[2] = Math.max(x0, x1, x2, x3) + 1; S[3] = Math.max(y0, y1, y2, y3) + 1;
      S[4] = x0; S[5] = y0; S[6] = x1; S[7] = y1; S[8] = x2; S[9] = y2; S[10] = x3; S[11] = y3; S[12] = cov; S[13] = 0;
      return emitS(SHADOW_KINDS.QUAD);
    },
    goal(end) {
      const g = geos[end === 0 ? 0 : 1];
      if (enc.light.kind === 'sun') sun.goalPerMetrePx(goalK);
      else { enc.perMetrePx((g.P0 + g.P1) / 2, g.L, goalK); }
      const ax = goalK[0], ay = goalK[1], hz = g.barZ;
      const ex = Math.abs(ax) * hz + 4, ey = Math.abs(ay) * hz + 3;
      const y0 = Math.min(g.L, g.L + g.b * g.Dp) - 2, y1 = Math.max(g.L, g.L + g.b * g.Dp) + 2;
      const S = enc.S;
      S[0] = g.P0 - 2 - (ax < 0 ? ex : 0); S[1] = y0 - (ay < 0 ? ey : 0); S[2] = g.P1 + 4 + (ax > 0 ? ex : 0); S[3] = y1 + (ay > 0 ? ey : 0);
      S[4] = end === 0 ? 0 : 1; S[5] = 0; S[6] = 0; S[7] = 0; S[8] = ax; S[9] = ay; S[10] = 0; S[11] = 0; S[12] = 1; S[13] = 0;
      return emitS(SHADOW_KINDS.GOAL);
    },
    flag(fx, fy) {
      enc.perMetrePx(fx, fy, tmpB);
      FA[0] = fx; FA[1] = fy; FA[2] = tmpB[0]; FA[3] = tmpB[1];
      return flagS();
    },
    /**
     * Built-in corner flag i (goal.js flagAnchors) for the current light, from
     * the per-light offsets cached at create / reconfigure: only an int crosses
     * the call (flag(fx, fy) boxed its two doubles, plus perMetrePx's: ≈ 18–40
     * B/frame for the 4 flags, B3-fix-render).
     */
    flagAt(i) {
      const a = flagList[i], o = (enc.lightIdx * flagList.length + i) * 2;
      FA[0] = a[0]; FA[1] = a[1]; FA[2] = flagK[o]; FA[3] = flagK[o + 1];
      return flagS();
    },
  };

  /**
   * Flag shadow instance from FA = [base x, base y (world px), the light's ground
   * offset per metre kx, ky]: an argument block, not double arguments (boxed
   * when the call is not inlined).
   */
  const FA = new Float64Array(4);
  function flagS() {
    const fx = FA[0], fy = FA[1], kx = FA[2], ky = FA[3];
    const zt = FLAG.height_m, ex = Math.abs(kx) * zt + FLAG.pennantW + 3, ey = Math.abs(ky) * zt + 3;
    const S = enc.S;
    S[0] = fx - ex; S[1] = fy - ey; S[2] = fx + ex; S[3] = fy + ey;
    S[4] = fx; S[5] = fy; S[6] = zt; S[7] = 0; S[8] = kx; S[9] = ky; S[10] = 0; S[11] = 0; S[12] = 1; S[13] = 0;
    return emitS(SHADOW_KINDS.FLAG);
  }

  /**
   * Append one instance from enc.S: [x0 y0 x1 y1] world-px bounding rect,
   * [a..h] the kind's parameters (p0, p1 texels), S[12] coverage, S[13] aux.
   * Culls against the camera rect; false when the buffer is full.
   */
  function emitS(kind) {
    if (enc.n >= maxInstances) return false;
    const S = enc.S, cx = enc.cam[0], cy = enc.cam[1];
    if (S[2] < cx - 1 || S[3] < cy - 1 || S[0] > cx + enc.viewW + 1 || S[1] > cy + enc.viewH + 1) return true;
    const o = enc.n * FLOATS;
    data[o] = Math.floor(S[0]); data[o + 1] = Math.floor(S[1]); data[o + 2] = Math.ceil(S[2]) + 1; data[o + 3] = Math.ceil(S[3]) + 1;
    for (let k = 4; k < 12; k++) data[o + k] = S[k];
    data[o + 12] = kind; data[o + 13] = enc.channel; data[o + 14] = S[12]; data[o + 15] = S[13];
    enc.n++;
    return true;
  }

  // ---- built-in casters ---------------------------------------------------
  const goalCaster = {
    name: 'goals',
    castShadow(e) {
      const gs = e.view.goals;
      if (!gs) return;
      for (let i = 0; i < gs.length; i++) e.goal(gs[i].end);
    },
  };
  const flagCaster = {
    name: 'flags',
    castShadow(e) {
      const f = e.view.flags;
      if (!f) return;
      if (f === true) { for (let i = 0; i < flagList.length; i++) e.flagAt(i); return; }
      for (let i = 0; i < f.length; i++) e.flag(f[i][0], f[i][1]);
    },
  };
  let flagList = flagAnchors();
  // per-light ground offset per metre of height at each built-in flag (lights are fixed between reconfigures)
  let flagK = null;
  function cacheFlagK() {
    flagK = new Float64Array(lightsActive.length * flagList.length * 2);
    for (let l = 0; l < lightsActive.length; l++) {
      enc.light = lightsActive[l];
      for (let i = 0; i < flagList.length; i++) {
        enc.perMetrePx(flagList[i][0], flagList[i][1], tmpB);
        flagK[(l * flagList.length + i) * 2] = tmpB[0]; flagK[(l * flagList.length + i) * 2 + 1] = tmpB[1];
      }
    }
    enc.light = null;
  }
  cacheFlagK();
  // ball shadow radius px (×worldScale, U1), computed once: a fresh double per frame would be boxed
  const ballShadowR = Math.round((T.render.ball?.renderRadius_px ?? 2) * WORLD_SCALE * 1000) / 1000;
  const ballGroundShadow = SC.ballShadowOnGround === true;
  // height (m) added to the ball's lowest point: the sphere centre (r px / SZ) × ballShadowLift
  const ballLift = Math.round(((T.render.ball?.renderRadius_px ?? 2) * WORLD_SCALE / SZ) * (SC.ballShadowLift ?? 1) * 1e6) / 1e6;
  const ballCaster = {
    name: 'ball',
    castShadow(e) {
      const b = e.view.ball;
      if (!b || b.hidden) return;
      ballGround(b, tmp);
      const z = b.z || 0;
      // U3 (D-U3-front-2): on the ground the shadow is the sun projection of the sphere
      // CENTRE (height = render radius), so it peeks out ~2 px toward the shadow side
      // (+x, +y) as a crescent. The legacy ref profile keeps §2.5 (hidden under the ball).
      const ground = ballGroundShadow && (WORLD_SCALE !== 1 || SC.ballShadowOnGroundLegacy === true);
      if (z <= 0 && !ground) return;        // on the ground: hidden under the ball (§2.5)
      e.projectPx(tmp[0], tmp[1], ground ? z + ballLift : z, tmpB);
      const r = ballShadowR;
      // the shadow disc sits on the pixel corner of its rounded ground point, like the ball (§2.7)
      e.disc(Math.round(tmpB[0]), Math.round(tmpB[1]), r);
    },
  };
  const charCaster = characterCaster(T);
  casters.push(goalCaster, flagCaster, ballCaster, charCaster);

  const pass = {
    name: 'shadow',
    target: 'mask',
    encoder: enc,
    sun,
    /** Register a caster ({ castShadow(enc) }); returns it. */
    addCaster(c) { if (!casters.includes(c)) casters.push(c); return c; },
    removeCaster(c) { const i = casters.indexOf(c); if (i >= 0) casters.splice(i, 1); },
    get casters() { return casters; },
    /** Built-in casters by name (goals, flags, ball, characters), e.g. to disable one. */
    builtin: { goals: goalCaster, flags: flagCaster, ball: ballCaster, characters: charCaster },
    /** Re-read T.render.light / shadow (dev overlay sliders, night mode toggle). */
    reconfigure() {
      sun = createSun(LC); enc.sun = sun; pass.sun = sun;
      lightsActive = lightList(LC, sun); gp = goalShadowParams(sun, SC);
      flagList = flagAnchors();
      cacheFlagK();
    },
    /** Number of instances emitted last frame. */
    get count() { return enc.n; },
    draw(fc) {
      const { view, targets } = fc;
      enc.view = view; enc.n = 0;
      enc.cam[0] = view.camPx[0]; enc.cam[1] = view.camPx[1];
      enc.viewW = fc.frameSize[0]; enc.viewH = fc.frameSize[1];   // U2: variable frame (cull rect)
      fc.lightCount = lightsActive.length;
      for (let l = 0; l < lightsActive.length; l++) {
        enc.light = lightsActive[l]; enc.channel = lightsActive[l].channel; enc.lightIdx = l;
        for (let i = 0; i < casters.length; i++) casters[i].castShadow(enc);
      }
      if (enc.n === 0) return;
      tex.update(data);
      prog.use();
      const u = prog.u;
      gl.uniform2i(u.uCam, view.camPx[0], view.camPx[1]);
      gl.uniform2f(u.uTarget, targets.mask.w, targets.mask.h);
      gl.uniform1i(u.uTargetH, targets.mask.h);
      const a = geos[0], b = geos[1];
      gl.uniform4i(u.uG0a, a.P0, a.L, a.W, a.H); gl.uniform4i(u.uG1a, a.b, a.Dp, a.Hb, 0);
      gl.uniform4i(u.uG0b, b.P0, b.L, b.W, b.H); gl.uniform4i(u.uG1b, b.b, b.Dp, b.Hb, 0);
      // vector uniforms from Float32Array scratch: no boxed double arguments (D-ORC-5)
      GU[0] = a.barZ; GU[1] = a.backZ * gp.netZ; GU[2] = gp.postW; GU[3] = gp.barT;
      GU[4] = gp.origin[0]; GU[5] = gp.origin[1];
      GU[6] = gp.cov[0]; GU[7] = gp.cov[1]; GU[8] = gp.cov[2]; GU[9] = gp.cov[3];
      gl.uniform4fv(u.uGoalS, GS4); gl.uniform2fv(u.uGoalO, GO2); gl.uniform4fv(u.uGoalCov, GC4);
      gl.uniform3i(u.uFlagShape, FLAG.poleRows, FLAG.pennantW, FLAG.pennantH);
      bindTexture(gl, 0, tex.tex, u.uInst);
      gl.disable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND); gl.blendEquation(gl.MAX); gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindVertexArray(vao.value);
      fc.drawArraysInstanced(gl.TRIANGLES, 0, 6, enc.n);
      gl.disable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD);
    },
    dispose() { prog.dispose(); tex.dispose(); vao.dispose(); },
  };
  return pass;
}

/**
 * Ground point of a RenderView ball in world px (integer). Accepts
 * { groundWorldPx: [x, y] } (fixtures), { x, y } metres (MatchState ball) or
 * { pos_m: [x, y] }. Writes out and returns it.
 */
export function ballGround(b, out) {
  if (b.groundWorldPx) { out[0] = b.groundWorldPx[0]; out[1] = b.groundWorldPx[1]; return out; }
  const x = b.x ?? (b.pos_m ? b.pos_m[0] : 0), y = b.y ?? (b.pos_m ? b.pos_m[1] : 0);
  out[0] = Math.round(SX * x); out[1] = Math.round(SY * y);
  return out;
}

/**
 * Character shadow caster (S2 contract): for every view.characters[i] with
 * posed `joints` (Float32Array(18·3), metres, root-relative, world axes; see
 * game/view/characters.js) and `rootPx` (world px of the ground point), the
 * joints are projected onto the ground with the light at their TRUE positions
 * (figureDepthScale is a drawing-only squash, DESIGN.md §3) and the limbs are
 * emitted as capsules with the rig radii (rp → px): legs, arms, torso, head.
 * Skips figures with flag NO_SHADOW (16) or `hidden`.
 */
export function characterCaster(T) {
  const rpM = (T.anim?.rpMetres ?? 0.14) * PLAYER_SCALE;   // U8: capsule radii of the scaled figure
  const CS = T.render.shadow?.character || {};
  // [jointA, jointB, radius (rp)]: thighs, shins, feet, arms, torso, neck
  const R = { thigh: CS.thigh_rp ?? 0.95, shin: CS.shin_rp ?? 0.9, foot: CS.foot_rp ?? 0.6, arm: CS.arm_rp ?? 0.5,
    torso: CS.torso_rp ?? 2.0, pelvis: CS.pelvis_rp ?? 1.6, head: CS.head_rp ?? 2.4 };
  // [jointA, jointB, radius (rp)]: thighs, shins, feet, arms, pelvis, torso, shoulders
  const LIMBS = [
    [10, 11, R.thigh], [11, 12, R.shin], [12, 16, R.foot],
    [13, 14, R.thigh], [14, 15, R.shin], [15, 17, R.foot],
    [4, 5, R.arm], [5, 6, R.arm], [7, 8, R.arm], [8, 9, R.arm],
    [0, 1, R.pelvis], [1, 2, R.torso], [4, 7, R.arm],
  ];
  const s = rpM * SX;            // rp → px on the ground (across)
  const kScale = CS.radiusScale ?? 1;
  const YS = CS.yScale ?? SX / SY;   // y-distance scale (SX/SY = ground-metric radii, anisotropic in px)
  const ox = CS.origin_px ? CS.origin_px[0] : 0.5, oy = CS.origin_px ? CS.origin_px[1] : 0.5;   // rootPx → pixel centre
  // Flattened limb table + radii in px, resolved once (hot loop reads typed arrays only).
  const NL = LIMBS.length;
  const LJ = new Int32Array(NL * 2), LR = new Float64Array(NL);
  for (let k = 0; k < NL; k++) { LJ[2 * k] = LIMBS[k][0]; LJ[2 * k + 1] = LIMBS[k][1]; LR[k] = LIMBS[k][2] * s * kScale; }
  const headR = R.head * s * kScale;
  const G = new Float64Array(18 * 2);   // projected joints (ground world px) of the current figure
  const KP = new Float64Array(2);       // sun: shadow offset in px per metre of height
  // Optional [sx, sy] multiplier of the height offset (the figures' analogue of
  // light.goalShadowScale; default 1 = the true sun). Point lights ignore it.
  const OS = CS.offsetScale || [1, 1], osx = OS[0], osy = OS[1];
  // yDepthScale: multiplier of the joints' root-relative ground y (toward the
  // viewer) before projection. 1 = true 3-D positions; figureDepthScale makes
  // the shadow's feet sit under the DRAWN feet (the drawing squashes y depth,
  // so a true-depth foot shadow pokes out ~1 row below a striding figure).
  const YD = CS.yDepthScale ?? 1;
  return {
    name: 'characters',
    radii: R,
    castShadow(e) {
      const cs = e.view.characters;
      if (!cs) return;
      // Allocation-free (D-ORC-5): projection and primitive writes are inlined
      // through Float64Array scratch (e.S + e.emit) instead of e.project /
      // e.capsule, whose double arguments are boxed when not inlined.
      const L = e.light, isSun = L.kind === 'sun', P = L.pos;
      if (isSun) { e.sun.offsetPx(1, KP); KP[0] *= osx; KP[1] *= osy; }
      const S = e.S;
      for (let i = 0; i < cs.length; i++) {
        const c = cs[i];
        if (!c || c.hidden || !c.joints || !c.rootPx || ((c.flags || 0) & 16)) continue;
        const J = c.joints, rx = (c.rootPx[0] + ox) / SX, ry = (c.rootPx[1] + oy) / SY;
        for (let j = 0; j < 18; j++) {
          const x = rx + J[3 * j], y = ry + YD * J[3 * j + 1], z = J[3 * j + 2];
          if (isSun) { G[2 * j] = SX * x + KP[0] * z; G[2 * j + 1] = SY * y + KP[1] * z; }
          else {
            const h = P[2] - z, t = h > 1e-3 ? P[2] / h : 1e3;
            G[2 * j] = SX * (P[0] + t * (x - P[0])); G[2 * j + 1] = SY * (P[1] + t * (y - P[1]));
          }
        }
        for (let k = 0; k < NL; k++) {
          const ja = 2 * LJ[2 * k], jb = 2 * LJ[2 * k + 1], r = LR[k];
          const ax = G[ja], ay = G[ja + 1], bx = G[jb], by = G[jb + 1];
          S[0] = (ax < bx ? ax : bx) - r - 1; S[1] = (ay < by ? ay : by) - r - 1;
          S[2] = (ax > bx ? ax : bx) + r + 1; S[3] = (ay > by ? ay : by) + r + 1;
          S[4] = ax; S[5] = ay; S[6] = bx; S[7] = by; S[8] = r; S[9] = YS; S[10] = 0; S[11] = 0; S[12] = 1; S[13] = 0;
          e.emit(1);   // SHADOW_KINDS.CAPSULE
        }
        const hx = G[6], hy = G[7];                          // head (joint 3)
        S[0] = hx - headR - 1; S[1] = hy - headR - 1; S[2] = hx + headR + 1; S[3] = hy + headR + 1;
        S[4] = hx; S[5] = hy; S[6] = headR; S[7] = YS; S[8] = 0; S[9] = 0; S[10] = 0; S[11] = 0; S[12] = 1; S[13] = 0;
        e.emit(0);     // SHADOW_KINDS.DISC
      }
    },
  };
}
