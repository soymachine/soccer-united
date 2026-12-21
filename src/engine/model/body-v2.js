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
/** Resolved materials (the pixel pass maps them to the figure's ramps). */
export const MAT = Object.freeze({ torso: 0, shirt: 1, shirt2: 2, shorts: 3, socks: 4, skin: 5, boots: 6, glove: 7, hair: 8, head: 9, sole: 10 });
/** Primitive flags. */
export const PFLAG = Object.freeze({ LINE: 1, HEAD: 2, TOE: 4, ARM: 8, LEG: 16, HAIRVOL: 32, CAP3D: 64 });
export const TARGET = Object.freeze({ PIXEL: 1, D3: 2 });
/** Hair style order (= passes/characters.js HAIR_STYLES). */
export const HAIR_IDS = Object.freeze(['short', 'long', 'bald', 'afro', 'ponytail', 'curly']);

// definition material names → codes (negative = resolved per figure)
const MAT_IN = { torso: 0, shirt: 1, shirt2: 2, shorts: 3, socks: 4, skin: 5, boots: 6, glove: 7, hair: 8, head: 9, sole: 10, sleeve: -1, forearm: -2, hand: -3 };
const FRAMES = { pelvis: 0, waist: 1, chest: 2, head: 3, palmL: 4, palmR: 5, auto: 6 };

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
    };
  };
  const parts = json.parts.map((p, i) => part(p, i));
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
export function createBodyBuilder(def) {
  const derive = createDeriver(def.skeleton);
  const pose = createV2Pose();
  const P = pose.P, V = pose.V;
  const E = new Float64Array(3);
  const AX = new Float64Array(9);   // frame columns R, F, U of the current part
  let A = null;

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
    frameAxes(p.frame);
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
    for (let k = 0; k < parts.length && n < MAXP; k++) {
      const p = parts[k];
      if (!(p.only & target)) continue;
      if (p.when >= 0 && p.when !== keeper) continue;
      emit(p, unit, look, out, n++);
    }
    const h = hairList[look.hair | 0] || hairList[0];
    for (let k = 0; k < h.volumes.length && n < MAXP; k++) {
      const p = h.volumes[k];
      if (!(p.only & target)) continue;
      emit(p, unit, look, out, n++);
    }
    return n;
  }
  return { build, pose, def, headScale, hairOf: (id) => hairList[id | 0] || hairList[0] };
}
