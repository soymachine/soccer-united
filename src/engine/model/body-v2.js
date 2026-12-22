// model/body-v2.js — character model v2: the shared body builder (opt-in `?model=v2`).
//
// ONE body definition (data/model/body-v2.json, documented there) turns a posed
// figure into a flat list of primitives that every v2 consumer draws:
//   - the pixel pass   engine/render/passes/characters-v2.js (screen-space SDF into the G-buffer)
//   - the 3D view      engine/render3d/match3d.js (instanced tapered capsules)
//   - the pose inspector's 3D reference  scenes/poses-ref3d.js (2D-canvas painter)
//
// Primitive = an ellipsoid-capped tapered capsule a → b: radius r0 at a / r1 at b
// across the part, scaled by sx along the part's side axis S and sy along its third
// axis F (flattening), end caps scaled by eA / eB along the axis (1 = hemisphere).
// Record layout (PF floats, input units = the joints' units):
//   0-2 a   3-5 b   6 r0  7 r1  8 sx  9 sy  10 eA  11 eB  12-14 S  15-17 F
//   18 mat (MAT)  19 prio  20 flags (PFLAG)  21 part index (def.parts order; hair volumes after)
//
//   const def = compileBodyDef(json);                  // once (json = parsed body-v2.json)
//   const B = createBodyBuilder(def);                   // per consumer (owns scratch)
//   const n = B.build(joints, axes, unit, look, TARGET.PIXEL, out);  // allocation-free
//     joints 18×3 + axes 27 (CharacterDraw), unit = length of 1 rp in the joints' units,
//     look = { keeper: bool, sleeves: bool (kit pattern 'sleeves'), hair: style id (HAIR_IDS) }
//     out = Float32Array(MAXP·PF); B.pose = the derived skeleton (skeleton-v2.js) of the last build
//
// Presentation only (Math.* fine); the sim never imports this.

import { createDeriver, createV2Pose, V2 } from '../anim/skeleton-v2.js';

export const PF = 24;
export const MAXP = 40;
export const MAXP_ANAT = 64;   // U69: the anatomical body in the pixel pass (model v3)
/** Resolved materials (the pixel pass maps them to the figure's ramps). */
export const MAT = Object.freeze({ torso: 0, shirt: 1, shirt2: 2, shorts: 3, socks: 4, skin: 5, boots: 6, glove: 7, hair: 8, head: 9, sole: 10 });
/** Primitive flags. */
export const PFLAG = Object.freeze({ LINE: 1, HEAD: 2, TOE: 4, ARM: 8, LEG: 16, HAIRVOL: 32, CAP3D: 64 });
export const TARGET = Object.freeze({ PIXEL: 1, D3: 2 });
/** Hair style order (= passes/characters.js HAIR_STYLES). */
export const HAIR_IDS = Object.freeze(['short', 'long', 'bald', 'afro', 'ponytail', 'curly']);

// definition material names → codes (negative = resolved per figure)
const MAT_IN = { torso: 0, shirt: 1, shirt2: 2, shorts: 3, socks: 4, skin: 5, boots: 6, glove: 7, hair: 8, head: 9, sole: 10, sleeve: -1, forearm: -2, hand: -3 };
const FRAMES = { pelvis: 0, waist: 1, chest: 2, head: 3, palmL: 4, palmR: 5, auto: 6, bone: 7 };
// U60 'bone' endpoints (the editor's anatomical 3D body, data/model/body-anat.json):
// { bone: [a, b], t, off: [side, front, along] rp, ref } = the point at t along a → b, offset in
// the bone's own frame. front = the bone's anatomical front, by ref:
//   knee   thigh: toward where the shin is NOT (perp(knee − ankle)) + the pelvis forward
//   foot   shin: the foot's forward
//   elbow  upper arm: toward the forearm (perp(hand − elbow)) + the chest forward
//   chest  any bone: the chest forward
// side = along × front. A part with frame 'bone' flattens (sx / sy) in that frame.
const BONE_REF = { knee: 1, foot: 2, elbow: 3, chest: 4 };

/** Fetch (browser) or read (getJson) and compile data/model/body-v2.json; cached per base. */
let cached = null;
export function loadBodyDef({ url = 'data/model/body-v2.json', getJson = null } = {}) {
  if (cached) return cached;
  const get = getJson || (async (u) => { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); });
  cached = Promise.resolve(get(url)).then((j) => { const d = compileBodyDef(j); current = d; return d; });
  cached.catch(() => { cached = null; });
  return cached;
}
let current = null;
/** The compiled definition once loadBodyDef() resolved (null before). */
export function bodyDef() { return current; }
/** U70: how the figures are drawn, for createAnimator({ figure }): the ball goes in the drawn hands. */
export function animFigure(scale) { const s = current?.skeleton; return { scale, stature: s?.stature, shrug: s?.shrugUp_rp }; }
/**
 * U69: the anatomical definition (data/model/body-anat.json over body-v2.json: skeleton, stature, hair and face are
 * body-v2's). shape = a function applied to both JSONs first (the editor's FORMAS).
 */
export function compileAnatDef(bodyJson, anatJson, shape = (j) => j) {
  const b = shape(bodyJson), a = shape(anatJson);
  return compileBodyDef({ ...b, parts: a.parts, girth: a.girth, d3: { ...(b.d3 || {}), ...(anatJson.d3 || {}) }, pixel: { ...(b.pixel || {}), ...(anatJson.pixel || {}) } });
}
let anat = null, anatP = null;
/** Fetch and compile the anatomical body once (after loadBodyDef). */
export function loadAnatDef({ url = 'data/model/body-anat.json', getJson = null } = {}) {
  if (anatP) return anatP;
  const get = getJson || (async (u) => { const r = await fetch(u, { cache: 'no-store' }); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); });
  anatP = Promise.all([loadBodyDef({ getJson }), get(url)]).then(([d, j]) => { anat = compileAnatDef(d.json, j); return anat; });
  anatP.catch(() => { anatP = null; });
  return anatP;
}
/** The compiled anatomical definition (null before loadAnatDef resolved). */
export function anatDef() { return anat; }
export function setAnatDef(d) { anat = d; return anat; }
/** Install a compiled (or raw JSON) definition directly (tests / tools). */
export function setBodyDef(d) { current = d && d.compiled ? d : compileBodyDef(d); return current; }

/** Compile the JSON definition (validates names; throws on errors). */
export function compileBodyDef(json) {
  if (!json || !Array.isArray(json.parts)) throw new Error('body-v2: parts missing');
  const prio = json.prio || {};
  // U56 (D-U56-1): girth = radius factors by class (body: torso / shorts parts incl. neck and
  // shoulders; limb: arms and legs). Head, hair, hands / gloves and boots keep their size.
  const G = json.girth || {}, gf = (k) => (Number.isFinite(+G[k]) && +G[k] > 0 ? +G[k] : 1);
  const girthOf = (cls) => (cls === 'torso' || cls === 'shorts' ? gf('body') : cls === 'arm' || cls === 'leg' ? gf('limb') : 1);
  const endpoint = (e, where) => {
    if (typeof e === 'string') { if (!(e in V2)) throw new Error(`body-v2 ${where}: unknown point ${e}`); return { t: 0, i: V2[e] }; }
    if (Array.isArray(e)) {
      for (const n of e.slice(0, 2)) if (!(n in V2)) throw new Error(`body-v2 ${where}: unknown point ${n}`);
      return { t: 1, i: V2[e[0]], j: V2[e[1]], k: +e[2] };
    }
    if (e && typeof e === 'object' && Array.isArray(e.bone)) {
      const [na, nb] = e.bone;
      for (const n of [na, nb]) if (!(n in V2)) throw new Error(`body-v2 ${where}: unknown point ${n}`);
      const ref = BONE_REF[e.ref || 'chest'];
      if (!ref) throw new Error(`body-v2 ${where}: unknown bone ref ${e.ref}`);
      const sd = /L$/.test(nb) ? 'L' : /R$/.test(nb) ? 'R' : /L$/.test(na) ? 'L' : 'R';
      const o = (e.off || [0, 0, 0]).map(Number);
      return { t: 3, i: V2[na], j: V2[nb], k: +(e.t ?? 0), off: [o[0] || 0, o[1] || 0, o[2] || 0], ref,
        rA: V2[(ref === 1 ? 'kn' : 'ha') + sd], rB: V2[(ref === 1 ? 'an' : 'el') + sd], rV: sd === 'L' ? 4 : 5 };
    }
    if (e && typeof e === 'object') {
      if (!(e.p in V2)) throw new Error(`body-v2 ${where}: unknown point ${e.p}`);
      const f = FRAMES[e.frame || 'pelvis'];
      if (f === undefined) throw new Error(`body-v2 ${where}: unknown frame ${e.frame}`);
      return { t: 2, i: V2[e.p], off: (e.off || [0, 0, 0]).map(Number), f };
    }
    throw new Error(`body-v2 ${where}: bad endpoint`);
  };
  const part = (p, idx, extraFlags = 0) => {
    const mat = MAT_IN[p.mat];
    if (mat === undefined) throw new Error(`body-v2 ${p.name}: unknown mat ${p.mat}`);
    const cls = p.cls || 'torso';
    if (!(cls in prio) && !['head', 'hand', 'arm', 'torso', 'shorts', 'boot', 'leg'].includes(cls)) throw new Error(`body-v2 ${p.name}: unknown cls ${cls}`);
    const frame = FRAMES[p.frame || 'auto'];
    if (frame === undefined) throw new Error(`body-v2 ${p.name}: unknown frame ${p.frame}`);
    if (frame === 7 && !(p.a && Array.isArray(p.a.bone)) && !(p.b && Array.isArray(p.b.bone))) throw new Error(`body-v2 ${p.name}: frame 'bone' needs a bone endpoint`);
    let flags = extraFlags;
    if (p.line) flags |= PFLAG.LINE;
    if (cls === 'head' || p.head) flags |= PFLAG.HEAD;
    if (cls === 'arm' || cls === 'hand') flags |= PFLAG.ARM;
    if (cls === 'leg' || cls === 'boot') flags |= PFLAG.LEG;
    if (/^toeCap/.test(p.name || '')) flags |= PFLAG.TOE;
    return {
      name: p.name || `part${idx}`, idx, a: endpoint(p.a, p.name), b: endpoint(p.b, p.name),
      r0: +p.r0 * girthOf(cls), r1: +(p.r1 ?? p.r0) * girthOf(cls), sx: +(p.sx ?? 1), sy: +(p.sy ?? 1), eA: +(p.eA ?? 1), eB: +(p.eB ?? 1),
      frame, mat, prio: +(prio[cls] ?? { head: 6, hand: 5, arm: 4, torso: 3, shorts: 2, boot: 1.5, leg: 1 }[cls]), flags,
      only: p.only === 'pixel' ? 1 : p.only === '3d' ? 2 : 3,
      when: p.when === 'keeper' ? 1 : p.when === 'outfield' ? 0 : -1,
      edge: p.edge == null ? undefined : +p.edge,   // U60: outline strength (the editor's anatomical 3D)
    };
  };
  const parts = json.parts.map((p, i) => part(p, i));
  for (const q of parts) if (q.frame === 7) q.boneE = q.a.t === 3 ? q.a : q.b;
  const hair = {};
  for (const style of HAIR_IDS) {
    const h = json.hair?.[style] || { up: 0.225, back: 0.6, volumes: [] };
    hair[style] = {
      up: h.up == null ? 9 : +h.up, back: h.back == null ? -9 : +h.back, dither: !!h.dither, bald: h.up == null,
      volumes: (h.volumes || []).map((v, k) => part({
        name: `hair:${style}:${k}`, a: { p: 'head', off: v.a, frame: 'head' }, b: { p: 'head', off: v.b, frame: 'head' },
        r0: v.r0, r1: v.r1, sx: v.sx, sy: v.sy, eA: v.eA, eB: v.eB, frame: 'head', mat: 'hair', cls: 'head', only: v.cap ? '3d' : undefined,
      }, parts.length + k, PFLAG.HAIRVOL | PFLAG.HEAD | (v.cap ? PFLAG.CAP3D : 0))),
    };
  }
  return {
    compiled: true, json, parts, hair, skeleton: json.skeleton || null,
    headR: +(json.head?.r ?? 2.2), face: { eyeYaw_deg: 28, eyeElev_deg: -25, noseElev_deg: -32, mouth_rp: [0, 1.75, -1.45], ...(json.face || {}) },
    pixel: { lyingDepthScale: 0.95, uprightLow_m: 0.55, uprightHigh_m: 1.15, pelvisLow_m: 0.35, pelvisHigh_m: 0.75, lyingLegPrio: 6, keepFeet: true, minLineHalf_px: 0.5, coverBias_px: 0, contour: 1, ...(json.pixel || {}) },
  };
}

/** Builder: derives the v2 skeleton and writes the primitive list (allocation-free). */
export function createBodyBuilder(def, { maxp = MAXP } = {}) {
  const derive = createDeriver(def.skeleton);
  const pose = createV2Pose();
  const P = pose.P, V = pose.V;
  const E = new Float64Array(3);
  const AX = new Float64Array(9);   // frame columns R, F, U of the current part
  let A = null;
  const BF = new Float64Array(9);   // bone frame: side, front, along
  /** The bone frame of a 'bone' endpoint into BF (unit vectors). */
  function boneFrame(e) {
    const i = e.i * 3, j = e.j * 3;
    let wx = P[j] - P[i], wy = P[j + 1] - P[i + 1], wz = P[j + 2] - P[i + 2];
    const L = Math.hypot(wx, wy, wz) || 1e-9; wx /= L; wy /= L; wz /= L;
    let fx = 0, fy = 0, fz = 0, bx = 0, by = 0, bz = 0;
    if (e.ref === 1 || e.ref === 3) {
      const a = e.rA * 3, b = e.rB * 3;
      fx = P[a] - P[b]; fy = P[a + 1] - P[b + 1]; fz = P[a + 2] - P[b + 2];
      if (e.ref === 3) { fx = -fx; fy = -fy; fz = -fz; }   // elbow: toward the hand
      const h = 0.5 * L;
      if (e.ref === 1) { bx = A[1] * h; by = A[4] * h; bz = A[7] * h; } else { bx = V[30] * h; by = V[31] * h; bz = V[32] * h; }
    } else if (e.ref === 2) { const v = e.rV * 3; fx = V[v]; fy = V[v + 1]; fz = V[v + 2]; }
    else { fx = V[30]; fy = V[31]; fz = V[32]; }
    fx += bx; fy += by; fz += bz;
    const d = fx * wx + fy * wy + fz * wz; fx -= d * wx; fy -= d * wy; fz -= d * wz;
    let fl = Math.hypot(fx, fy, fz);
    if (fl < 1e-6) {   // degenerate: the chest forward, then any perpendicular
      fx = V[30]; fy = V[31]; fz = V[32];
      const d2 = fx * wx + fy * wy + fz * wz; fx -= d2 * wx; fy -= d2 * wy; fz -= d2 * wz;
      fl = Math.hypot(fx, fy, fz);
      if (fl < 1e-6) { fx = -wy; fy = wx; fz = 0; fl = Math.hypot(fx, fy) || 1; }
    }
    fx /= fl; fy /= fl; fz /= fl;
    BF[0] = wy * fz - wz * fy; BF[1] = wz * fx - wx * fz; BF[2] = wx * fy - wy * fx;
    BF[3] = fx; BF[4] = fy; BF[5] = fz; BF[6] = wx; BF[7] = wy; BF[8] = wz;
  }

  function frameAxes(f) {
    if (f === 1) { for (let k = 0; k < 9; k++) AX[k] = V[18 + k]; return; }   // waist: R, F, U consecutive
    if (f === 4 || f === 5) {                                                   // palm: F = palm normal
      const o = f === 4 ? 0 : 3;
      AX[0] = A[0]; AX[1] = A[3]; AX[2] = A[6];
      AX[3] = V[o]; AX[4] = V[o + 1]; AX[5] = V[o + 2];
      AX[6] = A[2]; AX[7] = A[5]; AX[8] = A[8];
      return;
    }
    const m = f === 2 ? 1 : f === 3 ? 2 : 0;   // chest = spine, head, pelvis (also 'auto')
    const b = m * 9;
    AX[0] = A[b]; AX[1] = A[b + 3]; AX[2] = A[b + 6];
    AX[3] = A[b + 1]; AX[4] = A[b + 4]; AX[5] = A[b + 7];
    AX[6] = A[b + 2]; AX[7] = A[b + 5]; AX[8] = A[b + 8];
  }
  function endpoint(e, unit) {
    const i = e.i * 3;
    if (e.t === 0) { E[0] = P[i]; E[1] = P[i + 1]; E[2] = P[i + 2]; return; }
    if (e.t === 1) {
      const j = e.j * 3, k = e.k;
      E[0] = P[i] + (P[j] - P[i]) * k; E[1] = P[i + 1] + (P[j + 1] - P[i + 1]) * k; E[2] = P[i + 2] + (P[j + 2] - P[i + 2]) * k;
      return;
    }
    if (e.t === 3) {
      const j = e.j * 3, k = e.k;
      boneFrame(e);
      const o = e.off, x = o[0] * unit, y = o[1] * unit, z = o[2] * unit;
      E[0] = P[i] + (P[j] - P[i]) * k + BF[0] * x + BF[3] * y + BF[6] * z;
      E[1] = P[i + 1] + (P[j + 1] - P[i + 1]) * k + BF[1] * x + BF[4] * y + BF[7] * z;
      E[2] = P[i + 2] + (P[j + 2] - P[i + 2]) * k + BF[2] * x + BF[5] * y + BF[8] * z;
      return;
    }
    frameAxes(e.f);
    const o = e.off, x = o[0] * unit, y = o[1] * unit, z = o[2] * unit;
    E[0] = P[i] + AX[0] * x + AX[3] * y + AX[6] * z;
    E[1] = P[i + 1] + AX[1] * x + AX[4] * y + AX[7] * z;
    E[2] = P[i + 2] + AX[2] * x + AX[5] * y + AX[8] * z;
  }
  function emit(p, unit, look, out, n) {
    const o = n * PF;
    endpoint(p.a, unit); out[o] = E[0]; out[o + 1] = E[1]; out[o + 2] = E[2];
    endpoint(p.b, unit); out[o + 3] = E[0]; out[o + 4] = E[1]; out[o + 5] = E[2];
    const keeper = look.keeper;
    let r0 = p.r0, r1 = p.r1, mat = p.mat;
    if (mat < 0) {
      if (mat === -1) mat = keeper ? (look.sleeves ? 2 : 1) : (look.sleeves ? 2 : 1);
      else if (mat === -2) mat = keeper ? (look.sleeves ? 2 : 1) : 5;
      else mat = keeper ? 7 : 5;
    }
    out[o + 6] = r0 * unit; out[o + 7] = r1 * unit; out[o + 8] = p.sx; out[o + 9] = p.sy; out[o + 10] = p.eA; out[o + 11] = p.eB;
    if (p.frame === 7) { boneFrame(p.boneE); for (let q = 0; q < 6; q++) AX[q] = BF[q]; }
    else frameAxes(p.frame);
    out[o + 12] = AX[0]; out[o + 13] = AX[1]; out[o + 14] = AX[2];
    out[o + 15] = AX[3]; out[o + 16] = AX[4]; out[o + 17] = AX[5];
    out[o + 18] = mat; out[o + 19] = p.prio; out[o + 20] = p.flags; out[o + 21] = p.idx;
    out[o + 22] = 0; out[o + 23] = 0;
    // 3D target: the head group (head, jaw, hair) scaled about the head centre (def.d3.headScale:
    // the pixel figure's big readable head looks like a bobble-head at smooth 3D resolution)
    if (target === TARGET.D3 && (p.flags & PFLAG.HEAD) && headScale !== 1) {
      const hx = P[9], hy = P[10], hz = P[11];
      for (let e = 0; e < 2; e++) {
        const q = o + e * 3;
        out[q] = hx + (out[q] - hx) * headScale; out[q + 1] = hy + (out[q + 1] - hy) * headScale; out[q + 2] = hz + (out[q + 2] - hz) * headScale;
      }
      out[o + 6] *= headScale; out[o + 7] *= headScale;
    }
  }
  const headScale = +(def.json?.d3?.headScale ?? 1);
  let target = 0;
  const hairList = HAIR_IDS.map((s) => def.hair[s]);
  /**
   * Derive + emit. look = { keeper, sleeves, hair (HAIR_IDS index) }; target TARGET.PIXEL | TARGET.D3.
   * Returns the number of primitives written into out.
   */
  function build(J, axes, unit, look, tgt, out) {
    A = axes; target = tgt;
    derive(J, axes, unit, pose);
    let n = 0;
    const parts = def.parts, keeper = look.keeper ? 1 : 0;
    for (let k = 0; k < parts.length && n < maxp; k++) {
      const p = parts[k];
      if (!(p.only & target)) continue;
      if (p.when >= 0 && p.when !== keeper) continue;
      emit(p, unit, look, out, n++);
    }
    const h = hairList[look.hair | 0] || hairList[0];
    for (let k = 0; k < h.volumes.length && n < maxp; k++) {
      const p = h.volumes[k];
      if (!(p.only & target)) continue;
      emit(p, unit, look, out, n++);
    }
    return n;
  }
  return { build, pose, def, headScale, hairOf: (id) => hairList[id | 0] || hairList[0] };
}
