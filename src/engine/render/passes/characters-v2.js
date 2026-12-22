// characters-v2.js — render pass P1c, character model v2 (opt-in `?model=v2`; the default
// game look is passes/characters.js, which this file does not change).
//
// Same contract as v1: reads view.characters (CharacterDraw: 18 posed joints + pelvis /
// spine / head axes, game/view/characters.js), ONE instanced draw for every figure, writes
// (ramp, level, objId, flags) + gl_FragDepth from the same depth key (SZ·dy + SY·dz) into the
// indexed G-buffer, so the pitch / shadow / resolve passes work unchanged. Ramps and the toon
// quantization (skin / hair levels, flat kits, kit patterns on the screen grid, face points,
// head snap, arm width clamp) are v1's, with the v1 shape constants (render.json
// characters.shape) where they apply.
//
// What is new is the BODY: engine/model/body-v2.js turns the posed joints into ~32
// ellipsoid-capped tapered capsules (data/model/body-v2.json: tapered limbs with a muscle
// profile, ribcage wider than the waist, deltoids, sleeves, flared shorts, socks over the calf,
// boots heel → ball → toe cap, mitts / keeper gloves, neck, jaw, hair volumes) on the v2 derived
// skeleton (engine/anim/skeleton-v2.js). The CPU projects each primitive to the screen: its two
// end points, the across radius at each end and the along-axis extent of each end cap are the
// support of the projected cross-section ellipse (so flattened / foreshortened parts keep their
// true screen size). The fragment shader evaluates the list per impostor pixel.
//
// Pixel-art rules for ~16×27 px figures (body-v2.json `pixel`):
//   - limbs flagged `line` are kept ≥ 1 px and 8-connected: the L1 distance to the limb
//     segment < minLineHalf_px covers one pixel per row / column (diamond rule)
//   - overlap priority by depth + class bonus (v1: point > head > hand > arm > torso > shorts > leg)
//   - keepFeet: the pixel holding each toe tip is boot unless another leg / boot wins it, so legs
//     and boots are never fully swallowed by the torso or head
//   - lying figures (head below uprightHigh_m) blend figureDepthScale toward lyingDepthScale: a
//     fallen / sliding body unfolds on screen instead of collapsing behind its head, and their
//     legs / boots gain lyingLegPrio priority steps (× the lying amount): a slide seen from behind
//     or a fall toward the camera shows its legs over the torso / head (90s sprite convention)
//   - contour: a dark 1-px seam where a shirt-coloured arm crosses the same-coloured torso
// Instance texture row (INST_W texels): header (H_*) then 3 texels per primitive:
//   (a.sx, a.sy, a.key, rA) (b.sx, b.sy, b.key, rB) (eA, eB, mat + 16·flags, prio)
// Presentation only; allocation-free per frame (D-ORC-5: hot helpers exchange doubles through
// typed scratch arrays).

import { createProgram } from '../../gl/program.js';
import { createDataTexture, createEmptyVAO, bindTexture } from '../../gl/target.js';
import { SX, SY, SZ, KEY_MIN, KEY_MAX } from '../projection.js';
import { WORLD_SCALE, PLAYER_SCALE } from '../../../game/pitch.js';
import { DEFAULT_SHAPE, PATTERNS, HAIR_STYLES, scaleShape, lightInView, viewFrame } from './characters.js';
import { createBodyBuilder, PF, MAXP, MAXP_ANAT, TARGET, PFLAG, MAT } from '../../model/body-v2.js';
import { V2 } from '../../anim/skeleton-v2.js';
import '../gbuffer.js';

const H_N = 16;                          // header texels
export const INST_W_V2 = H_N + 3 * MAXP; // texels per character row
// header texel indices
const H_ANC = 0, H_RK = 1, H_RS = 2, H_MISC = 3, H_RECT = 4, H_HEAD = 5, H_HF = 6, H_HU = 7, H_FEAT = 8, H_TORSO = 12, H_TOES = 13, H_HAIR = 14, H_POSE = 15;

const VS = `
uniform highp sampler2D uInst;
uniform vec2 uTarget;
flat out int vInst;
void main() {
  vInst = gl_InstanceID;
  vec4 r = texelFetch(uInst, ivec2(${H_RECT}, gl_InstanceID), 0);
  int v = gl_VertexID;
  vec2 c = vec2((v == 1 || v == 2 || v == 4) ? r.z : r.x, (v == 2 || v == 4 || v == 5) ? r.w : r.y);
  vec2 t = c + float(MARGIN);
  gl_Position = vec4(t.x / uTarget.x * 2.0 - 1.0, 1.0 - t.y / uTarget.y * 2.0, 0.0, 1.0);
}`;

const FS_HEAD = `
#include "gbuffer"
uniform highp sampler2D uInst;
uniform int uTargetH;
uniform vec3 uLight;
uniform vec4 uSkin;         // ambient, kd, t0, t1
uniform vec2 uKey;
uniform vec4 uPrio;         // weight (key px per priority step), line half-width px, depth per px, cover bias px
uniform vec4 uRule;         // keepFeet, contour, checks cell, head snap mode
uniform vec2 uHairL;
uniform float uDebug;
uniform vec2 uProj;         // SY, SZ (exact)
uniform float uLegLie;     // priority steps added to legs / boots of a lying figure (× lying amount)
flat in int vInst;
out uvec4 o;

vec4 T(int i) { return texelFetch(uInst, ivec2(i, vInst), 0); }

float segL1(vec2 q, vec2 a, vec2 b) {
  vec2 ab = b - a, d = q - a;
  float m = min(abs(d.x) + abs(d.y), abs(d.x - ab.x) + abs(d.y - ab.y));
  if (abs(ab.x) > 1e-6) { float t = clamp(d.x / ab.x, 0.0, 1.0); vec2 e = d - ab * t; m = min(m, abs(e.x) + abs(e.y)); }
  if (abs(ab.y) > 1e-6) { float t = clamp(d.y / ab.y, 0.0, 1.0); vec2 e = d - ab * t; m = min(m, abs(e.x) + abs(e.y)); }
  return m;
}

float bestScore, secScore; int bestPrim, bestMat, bestFlags, secMat; float bestT, bestDepth, bestEdge; vec3 bestN; vec2 bestUV;

uint litLevelT(vec3 n, float t0, float t1) {
  float i = uSkin.x + uSkin.y * max(dot(normalize(n), uLight), 0.0);
  return i >= t1 ? 0u : (i >= t0 ? 1u : 2u);
}

bool pattern2(int pat, vec2 uv, ivec2 ip, int wpx, float sideSign, float hw, int cell) {
  float u = sideSign > 0.0 ? uv.x : 2.0 * hw - uv.x;
  int iu = sideSign > 0.0 ? ip.x : wpx - 1 - ip.x, iv = ip.y;
  if (pat == 1) return (iu & 1) == 1;
  if (pat == 2) return (((iu / cell) + (iv / cell)) & 1) == 1;
  if (pat == 3) { float s = u - uv.y; return s > hw * 2.0 - 3.5 && s <= hw * 2.0 - 1.5; }
  if (pat == 5) return (iv & 1) == 1;
  if (pat == 6) return u > hw;
  return false;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x - float(MARGIN), float(uTargetH) - gl_FragCoord.y - float(MARGIN));
  vec4 anc = T(${H_ANC});
  vec2 q0 = p - anc.xy;
  vec4 misc = T(${H_MISC});
  int pat = int(misc.x), hairStyle = int(misc.y), n = int(misc.w);
  vec4 H = T(${H_HEAD});
  // head snap (v1 B3 row budget): upright heads land on (pixel-centre x, pixel-boundary y)
  vec2 hSnap = vec2(0.0);
  if (uRule.w > 0.5 && (int(misc.z) & 128) != 0) {
    vec2 ha = anc.xy + H.xy;
    hSnap = vec2(uRule.w > 1.5 ? ha.x : floor(ha.x) + 0.5, floor(ha.y + 0.5)) - ha;
  }
  bestScore = -1e9; secScore = -1e9; bestPrim = -1; bestMat = -1; secMat = -1; bestFlags = 0; bestT = 0.0; bestDepth = 0.0; bestEdge = 0.0;
  bestN = vec3(0.0, 0.0, 1.0); bestUV = vec2(0.0);
  float bias = uPrio.w;
  float legLie = T(${H_POSE}).x * uLegLie;
`;

const FS_LOOP = `  for (int i = 0; i < ${MAXP}; i++) {
    if (i >= n) break;
    int b0 = ${H_N} + i * 3;
    vec4 A = T(b0), B = T(b0 + 1), C = T(b0 + 2);
    int code = int(C.z), mat = code & 15, flags = code >> 4;
    vec2 q = (flags & ${PFLAG.HEAD}) != 0 ? q0 - hSnap : q0;
    vec2 ab = B.xy - A.xy; float L = length(ab);
    vec2 d = q - A.xy;
    bool hit; vec2 n2; float t, r, edge;
    if (L < 1e-3) {                              // sphere / end-on part: ellipse-free disc
      r = max(A.w, 1e-3); float l = length(d);
      hit = l < r + bias; n2 = d / r; t = 0.0; edge = l / r;
    } else {
      vec2 m = ab / L, pp = vec2(-m.y, m.x);
      float u = dot(d, m), v = dot(d, pp);
      t = clamp(u / L, 0.0, 1.0);
      if (u < 0.0) { r = max(A.w, 1e-3); vec2 k = vec2(v / (r + bias), u / max(C.x + bias, 1e-3)); hit = dot(k, k) < 1.0; n2 = pp * (v / r) + m * (u / max(C.x, 1e-3)); edge = length(k); }
      else if (u > L) { r = max(B.w, 1e-3); vec2 k = vec2(v / (r + bias), (u - L) / max(C.y + bias, 1e-3)); hit = dot(k, k) < 1.0; n2 = pp * (v / r) + m * ((u - L) / max(C.y, 1e-3)); edge = length(k); }
      else { r = max(mix(A.w, B.w, t), 1e-3); hit = abs(v) < r + bias; n2 = pp * (v / r); edge = abs(v) / (r + bias); }
    }
    if (!hit && (flags & ${PFLAG.LINE}) != 0) { hit = segL1(q, A.xy, B.xy) < uPrio.y; n2 = vec2(0.0); edge = 1.0; }
    if (!hit) continue;
    n2 = vec2(n2.x, -n2.y);
    float k2 = dot(n2, n2); if (k2 > 1.0) { n2 /= sqrt(k2); k2 = 1.0; }
    vec3 nn = vec3(n2, sqrt(1.0 - k2));
    float depth = mix(A.z, B.z, t) + nn.z * r * uPrio.z;
    float s = depth + (C.w + ((flags & ${PFLAG.LEG}) != 0 ? legLie : 0.0)) * uPrio.x;
    if (s > bestScore) {
      secScore = bestScore; secMat = bestMat;
      bestScore = s; bestPrim = i; bestMat = mat; bestFlags = flags; bestT = t; bestN = nn; bestDepth = depth; bestEdge = edge;
      if (mat == ${MAT.torso}) { vec2 m = L > 1e-3 ? ab / L : vec2(0.0, -1.0); vec2 pp = vec2(-m.y, m.x); bestUV = vec2(dot(d, pp), dot(d, m)); }
    } else if (s > secScore) { secScore = s; secMat = mat; }
  }
`;

// U69: the EXACT body (model v3, the anatomical parts): per pixel, the nearest hit of the view ray with every
// part (tapered elliptic cone + two half-ellipsoid caps, solved exactly in the part's own frame), so what is in
// front is what is really in front. No class priorities; only `line` limbs keep their 1-px minimum width.
// Record (6 texels): (a.sx, a.sy, a.key, L) (b.sx, b.sy, bound px, mat + 16·flags) then d(local)/d(sx, sy, key)
// with r0, r1, dr/dl in w, then (eA, eB, prio, b.key). Local = (side / sx, front / sy, along).
const FS_LOOP_EXACT = `
  vec4 pose = T(${H_POSE});
  float syk = pose.w;
  // the head keeps its upright size and shape whatever the figure's squash (a lying one would stretch it to an egg)
  vec2 qh = q0 - hSnap; qh.y = H.y + (qh.y - H.y) * pose.y;
  for (int i = 0; i < NPRIM; i++) {
    if (i >= n) break;
    int b0 = ${H_N} + i * 6;
    vec4 A = T(b0), B = T(b0 + 1);
    int code = int(B.w), mat = code & 15, flags = code >> 4;
    vec2 q = (flags & ${PFLAG.HEAD}) != 0 ? qh : q0;
    vec2 d = q - A.xy, ab = B.xy - A.xy;
    float l2 = dot(ab, ab), ts = l2 > 1e-6 ? clamp(dot(d, ab) / l2, 0.0, 1.0) : 0.0;
    if (length(d - ab * ts) > B.z) continue;
    vec4 M1 = T(b0 + 2), M2 = T(b0 + 3), M3 = T(b0 + 4), E = T(b0 + 5);
    float L = A.w, r0 = M1.w, r1 = M2.w, k = M3.w;
    vec3 o0 = d.x * M1.xyz + d.y * M2.xyz, v = M3.xyz, g = vec3(0.0);
    float best = -1e9;
    { // side
      float a = dot(v.xy, v.xy) - k * k * v.z * v.z, R0 = r0 + k * o0.z;
      float hb = dot(o0.xy, v.xy) - k * v.z * R0, c = dot(o0.xy, o0.xy) - R0 * R0, D = hb * hb - a * c;
      if (L > 1e-6 && D >= 0.0 && abs(a) > 1e-9) {
        float sq = sqrt(D);
        for (int e = 0; e < 2; e++) {
          float s = (-hb + (e == 0 ? sq : -sq)) / a; vec3 h = o0 + s * v; float R = r0 + k * h.z;
          if (h.z >= 0.0 && h.z <= L && R > 0.0 && s > best) { best = s; g = vec3(h.xy, -R * k); }
        }
      }
    }
    for (int e = 0; e < 2; e++) { // end caps
      float r = e == 0 ? r0 : r1, ra = max(r * (e == 0 ? E.x : E.y), 1e-5); vec3 iv = vec3(1.0 / r, 1.0 / r, 1.0 / ra);
      vec3 oc = o0 - vec3(0.0, 0.0, e == 0 ? 0.0 : L), u = oc * iv, w = v * iv;
      float a = dot(w, w), hb = dot(u, w), D = hb * hb - a * (dot(u, u) - 1.0);
      if (D < 0.0) continue;
      float s = (-hb + sqrt(D)) / a, z = oc.z + s * v.z;
      if ((e == 0 ? z <= 1e-5 : z >= -1e-5) && s > best) { best = s; g = (u + s * w) * iv; }
    }
    float depth, s;
    vec3 nn = vec3(0.0, 0.0, 1.0);
    if (best > -1e8) {
      depth = A.z + best;
      // normal: gradient · d(world) → world y / z → this figure's view frame (right, up, toward)
      float gx = dot(g, M1.xyz) * pose.z, g2 = dot(g, M2.xyz), g3 = dot(g, M3.xyz);
      float gy = syk * g2 + uProj.y * g3, gz = uProj.x * g3 - uProj.y * g2, vn = length(vec2(syk, uProj.y));
      nn = normalize(vec3(gx, (gz * uProj.y - gy * syk) / vn, (gy * uProj.y + gz * syk) / vn));
    } else if ((flags & ${PFLAG.LINE}) != 0 && segL1(q, A.xy, B.xy) < uPrio.y) depth = mix(A.z, E.w, ts);
    else continue;
    if (depth > bestScore) { bestScore = depth; bestDepth = depth; bestPrim = i; bestMat = mat; bestFlags = flags; bestN = nn; }
  }
  if (bestMat == ${MAT.torso} && pose.x >= 0.0) {   // kit pattern space: the chest's screen axis, for every torso part
    int b0 = ${H_N} + int(pose.x) * 6; vec4 A = T(b0), B = T(b0 + 1);
    vec2 ab = B.xy - A.xy, d = q0 - A.xy; float L = length(ab);
    vec2 m = L > 1e-3 ? ab / L : vec2(0.0, -1.0); bestUV = vec2(dot(d, vec2(-m.y, m.x)), dot(d, m));
  }
`;

const FS_SHADE = `  if (bestPrim < 0) discard;

  // keepFeet: the toe-tip pixels stay boot unless a leg / boot already owns them
  vec4 toes = T(${H_TOES});
  if (uRule.x > 0.5 && (bestFlags & ${PFLAG.LEG}) == 0) {
    ivec2 pix = ivec2(floor(p));
    if (ivec2(floor(anc.xy + toes.xy)) == pix || ivec2(floor(anc.xy + toes.zw)) == pix) {
      bestMat = ${MAT.boots}; bestFlags = ${PFLAG.LEG}; bestN = vec3(0.0, 0.0, 1.0);
    }
  }

  vec4 rk = T(${H_RK}), rs = T(${H_RS}), hr = T(${H_HAIR});
  uint ramp = 0u, level = 0u;
  int kind = int(hr.w);
  if (bestMat == ${MAT.head} || bestMat == ${MAT.hair}) {
    vec3 nv = bestN;
    bool hair = bestMat == ${MAT.hair};
    if (!hair && hairStyle != 2) {
      vec4 hf = T(${H_HF}), hu = T(${H_HU});
      float up = dot(nv, hu.xyz), fw = dot(nv, hf.xyz);
      hair = up > hr.x || fw < hr.y;
    }
    if (hair) {
      ramp = uint(rs.y); level = litLevelT(nv, uHairL.x, uHairL.y);
      if (hr.z > 0.5 && level < 2u) level = (((int(p.x) >> 1) + int(p.y)) & 1) == 0 ? level : 1u;
    } else { ramp = uint(rs.x); level = litLevelT(nv, uSkin.z, uSkin.w); }
    if (bestMat == ${MAT.head}) {
      ivec2 pix = ivec2(floor(p));
      for (int f = 0; f < 4; f++) {
        vec4 F = T(${H_FEAT} + f);
        if (F.z < 0.5) continue;
        if (ivec2(floor(anc.xy + F.xy + hSnap)) != pix) continue;
        if (hair && f < 3) continue;
        if (f < 2) { ramp = 254u; level = F.w > 0.5 ? 0u : 1u; }
        else if (f == 2) { ramp = uint(rs.x); level = 0u; }
        else { ramp = 254u; level = 2u; }
      }
    }
  } else if (bestMat == ${MAT.torso}) {
    ramp = uint(rk.x);
    vec4 tor = T(${H_TORSO});
    vec2 mc = anc.xy + tor.xy;
    int x0 = int(floor(mc.x - tor.z + 0.5)), y0 = int(floor(mc.y));
    ivec2 pix = ivec2(floor(p));
    ivec2 ip = ivec2(pix.x - x0, y0 - pix.y + 8);
    vec2 uv = vec2(bestUV.x + tor.z, bestUV.y);
    if (pattern2(pat, uv, ip, int(floor(2.0 * tor.z + 0.5)), tor.w, tor.z, int(uRule.z))) ramp = uint(rk.y);
  } else if (bestMat == ${MAT.shirt}) ramp = uint(rk.x);
  else if (bestMat == ${MAT.shirt2}) ramp = uint(rk.y);
  else if (bestMat == ${MAT.shorts}) ramp = uint(rk.z);
  else if (bestMat == ${MAT.socks}) ramp = uint(rk.w);
  else if (bestMat == ${MAT.skin}) { ramp = uint(rs.x); level = litLevelT(bestN, uSkin.z, uSkin.w); }
  else if (bestMat == ${MAT.glove}) ramp = uint(rs.w);
  else ramp = uint(rs.z);                                     // boots, soles
  // contour: a shirt-coloured arm over the same-coloured torso gets a dark seam on its rim
  if (uRule.y > 0.5 && (bestFlags & ${PFLAG.ARM}) != 0 && (bestMat == ${MAT.shirt} || bestMat == ${MAT.shirt2})
      && (secMat == ${MAT.torso} || secMat == ${MAT.shirt}) && bestEdge > 0.55 && ramp == uint(rk.x)) { ramp = 254u; level = 2u; }
  if (ramp == 254u) ramp = uint(misc.z) >> 8;
  uint flags = uint(misc.z) & 127u;
  o = uvec4(ramp, level, uDebug > 0.5 ? uint(200 + bestPrim) : uint(anc.w), flags);
  float key = anc.z + bestDepth;
  gl_FragDepth = clamp(1.0 - (key - uKey.x) / (uKey.y - uKey.x), 0.0, 1.0);
}`;

/**
 * @param glc GL context wrapper
 * @param o   { T, margin, maxCharacters, def (compiled body-v2 definition, engine/model/body-v2.js) }
 * Pass object: { name: 'characters', model: 'v2', draw(fc), shape, def, faceRamp(palette), count, data, caster }.
 */
export function createCharactersV2Pass(glc, { T, margin = 1, maxCharacters, def, exact = false } = {}) {
  const NP = exact ? MAXP_ANAT : MAXP, PT = exact ? 6 : 3, INST_W = H_N + PT * NP;   // U69: exact = model v3
  if (!def) throw new Error('characters-v2: body definition not loaded (engine/model/body-v2.js loadBodyDef)');
  const gl = glc.gl;
  const RC = T.render.characters || {};
  const maxN = maxCharacters ?? RC.maxCharacters ?? 26;
  const shape = JSON.parse(JSON.stringify(DEFAULT_SHAPE));
  Object.assign(shape, JSON.parse(JSON.stringify(RC.shape || {})));
  shape.skin = { ...DEFAULT_SHAPE.skin, ...(RC.shape?.skin || {}) };
  shape.checkSize = RC.checkSize ?? shape.checkSize;
  const pxS = WORLD_SCALE * PLAYER_SCALE;
  scaleShape(shape, pxS);
  const PXR = def.pixel;
  const depthScale = T.anim?.rig?.figureDepthScale ?? 0.5;
  const pivotZ = T.anim?.rig?.figureDepthPivot_m ?? 0;
  const pivotHeadZ = T.anim?.rig?.figureDepthPivotMinHeadZ_m ?? 0;
  const rpM = (T.anim?.rpMetres ?? 0.14) * PLAYER_SCALE;

  const prog = createProgram(glc, { name: exact ? 'characters-v3' : 'characters-v2', vs: VS, fs: FS_HEAD + (exact ? FS_LOOP_EXACT : FS_LOOP) + FS_SHADE, defines: { MARGIN: margin, NPRIM: NP } });
  const vao = createEmptyVAO(glc);
  const data = new Float32Array(INST_W * maxN * 4);
  const tex = createDataTexture(glc, { name: exact ? 'charInstV3' : 'charInstV2', w: INST_W, h: maxN, format: 'rgba32f', data });
  let light = lightInView(T.render.light.sunDir, depthScale, shape.frontFill);
  let lastSun = T.render.light.sunDir;
  const vf = viewFrame(depthScale);   // exact: rebuilt per figure from its own squash
  const builder = createBodyBuilder(def, { maxp: NP });
  const prims = new Float32Array(NP * PF);
  const look = { keeper: false, sleeves: false, hair: 0 };
  const hairRules = HAIR_STYLES.map((s) => builder.hairOf(HAIR_STYLES.indexOf(s)));
  const feat = new Float32Array(12);
  let faceRampId = -1, faceVersion = -1;
  (function features() {
    const r = def.headR, D = Math.PI / 180, F = def.face;
    const ey = F.eyeYaw_deg * D, ee = F.eyeElev_deg * D, ne = F.noseElev_deg * D;
    feat.set([-r * Math.sin(ey) * Math.cos(ee), r * Math.cos(ey) * Math.cos(ee), r * Math.sin(ee)], 0);
    feat.set([r * Math.sin(ey) * Math.cos(ee), r * Math.cos(ey) * Math.cos(ee), r * Math.sin(ee)], 3);
    feat.set([0, r * Math.cos(ne), r * Math.sin(ne)], 6);
    feat.set(F.mouth_rp, 9);
  })();
  let uniDirty = true, uniProg = null, uniW = -1, uniH = -1;

  function faceRamp(palette) {
    if (faceVersion !== palette.version || faceRampId < 0) {
      faceRampId = palette.hasRamp('char:face') ? palette.ramp('char:face') : palette.defineRamp('char:face', [4, 8, 3, 3]);
      faceVersion = palette.version;
    }
    return faceRampId;
  }
  function patternId(c) {
    if (c._patName !== c.pattern) { c._patName = c.pattern; c._patId = Math.max(0, PATTERNS.indexOf(c.pattern || 'plain')); }
    return c._patId;
  }
  function hairId(c) {
    const h = c.look ? c.look.hairStyle : undefined;
    if (c._hairName !== h) { c._hairName = h; c._hairId = Math.max(0, HAIR_STYLES.indexOf(h || 'short')); }
    return c._hairId;
  }

  // projection scratch: S[0] = SY·k of this figure, S[1] = pivot px
  const S = new Float64Array(2);
  const W = new Float64Array(12);
  const SXp = SX;
  // project world offset (x, y, z) → write (sx, sy, key) at data[o..o+2]
  function put(o, x, y, z) {
    data[o] = SXp * x; data[o + 1] = S[0] * y - SZ * z + S[1]; data[o + 2] = SZ * y + SY * z;
  }
  // screen support of the end-cap ellipsoid of primitive p (record offset po), end e (0 a, 1 b):
  // W[0..1] = screen axis unit m. Writes W[2] = across, W[3] = along.
  function support(po, e) {
    const r = prims[po + 6 + e], sx = prims[po + 8], sy = prims[po + 9], ee = prims[po + 10 + e];
    // 3D axis w
    let wx = prims[po + 3] - prims[po], wy = prims[po + 4] - prims[po + 1], wz = prims[po + 5] - prims[po + 2];
    let l = Math.sqrt(wx * wx + wy * wy + wz * wz);
    if (l < 1e-6) { wx = 0; wy = 0; wz = 1; } else { wx /= l; wy /= l; wz /= l; }
    // side axis made perpendicular to w
    let ax = prims[po + 12], ay = prims[po + 13], az = prims[po + 14];
    let d = ax * wx + ay * wy + az * wz; ax -= d * wx; ay -= d * wy; az -= d * wz;
    l = Math.sqrt(ax * ax + ay * ay + az * az);
    if (l < 1e-4) { ax = prims[po + 15]; ay = prims[po + 16]; az = prims[po + 17]; d = ax * wx + ay * wy + az * wz; ax -= d * wx; ay -= d * wy; az -= d * wz; l = Math.sqrt(ax * ax + ay * ay + az * az) || 1; }
    ax /= l; ay /= l; az /= l;
    const bx = wy * az - wz * ay, by = wz * ax - wx * az, bz = wx * ay - wy * ax;
    // projected semi-axes (screen px): S·r·sx, B·r·sy, w·r·e
    const k = S[0];
    const p1x = SXp * ax * r * sx, p1y = (k * ay - SZ * az) * r * sx;
    const p2x = SXp * bx * r * sy, p2y = (k * by - SZ * bz) * r * sy;
    const p3x = SXp * wx * r * ee, p3y = (k * wy - SZ * wz) * r * ee;
    const mx = W[0], my = W[1], nx = -my, ny = mx;
    const c1 = p1x * nx + p1y * ny, c2 = p2x * nx + p2y * ny, c3 = p3x * nx + p3y * ny;
    const g1 = p1x * mx + p1y * my, g2 = p2x * mx + p2y * my, g3 = p3x * mx + p3y * my;
    W[2] = Math.sqrt(c1 * c1 + c2 * c2 + c3 * c3);
    W[3] = Math.sqrt(g1 * g1 + g2 * g2 + g3 * g3);
  }
  const vR = new Float64Array(3), vF = new Float64Array(3), vU = new Float64Array(3);
  function toView(ax, o, col, out) {
    const x = ax[o + col], y = ax[o + 3 + col], z = ax[o + 6 + col];
    out[0] = x; out[1] = y * vf.U[1] + z * vf.U[2]; out[2] = y * vf.V[1] + z * vf.V[2];
  }
  // U69 exact record of primitive po at data offset o (the v2 writes of a / b are already there)
  function packExact(o, po, rA, rB, eA, eB, syk) {
    const ex = prims[po + 3] - prims[po], ey = prims[po + 4] - prims[po + 1], ez = prims[po + 5] - prims[po + 2];
    let wx = ex, wy = ey, wz = ez, L = Math.sqrt(ex * ex + ey * ey + ez * ez);
    if (L < 1e-6) {   // a ball: the part's frame (along = its up)
      L = 0; wx = prims[po + 13] * prims[po + 17] - prims[po + 14] * prims[po + 16]; wy = prims[po + 14] * prims[po + 15] - prims[po + 12] * prims[po + 17]; wz = prims[po + 12] * prims[po + 16] - prims[po + 13] * prims[po + 15];
    } else { wx /= L; wy /= L; wz /= L; }
    let ax = prims[po + 12], ay = prims[po + 13], az = prims[po + 14];
    let d = ax * wx + ay * wy + az * wz; ax -= d * wx; ay -= d * wy; az -= d * wz;
    let l = Math.sqrt(ax * ax + ay * ay + az * az);
    if (l < 1e-4) { ax = prims[po + 15]; ay = prims[po + 16]; az = prims[po + 17]; d = ax * wx + ay * wy + az * wz; ax -= d * wx; ay -= d * wy; az -= d * wz; l = Math.sqrt(ax * ax + ay * ay + az * az) || 1; }
    ax /= l; ay /= l; az /= l;
    const bx = wy * az - wz * ay, by = wz * ax - wx * az, bz = wx * ay - wy * ax;
    const isx = 1 / prims[po + 8], isy = 1 / prims[po + 9], r0 = prims[po + 6], r1 = prims[po + 7];
    const bsx = data[o + 4], bsy = data[o + 5], bk = data[o + 6], det = syk * SY + SZ * SZ;
    // world per px: d/dsx = (1/SX, 0, 0), d/dsy = (0, SY, −SZ)/det, d/dkey = (0, SZ, syk)/det
    const m2y = SY / det, m2z = -SZ / det, m3y = SZ / det, m3z = syk / det;
    const rm = Math.max(rA, rB, eA, eB) + 1;
    data[o + 3] = L;
    data[o + 4] = bsx; data[o + 5] = bsy; data[o + 6] = rm; data[o + 7] = prims[po + 18] + 16 * prims[po + 20];
    data[o + 8] = ax / SXp * isx; data[o + 9] = bx / SXp * isy; data[o + 10] = wx / SXp; data[o + 11] = r0;
    data[o + 12] = (ay * m2y + az * m2z) * isx; data[o + 13] = (by * m2y + bz * m2z) * isy; data[o + 14] = wy * m2y + wz * m2z; data[o + 15] = r1;
    data[o + 16] = (ay * m3y + az * m3z) * isx; data[o + 17] = (by * m3y + bz * m3z) * isy; data[o + 18] = wy * m3y + wz * m3z; data[o + 19] = L > 0 ? (r1 - r0) / L : 0;
    data[o + 20] = prims[po + 10]; data[o + 21] = prims[po + 11]; data[o + 22] = prims[po + 19]; data[o + 23] = bk;
  }
  const PAD = Math.ceil(2 * pxS);

  function packOne(i, c, cam) {
    const base = i * INST_W * 4, J = c.joints, A = c.axes;
    const headZ = J[11];
    // depth squash: the rig's figureDepthScale upright, lyingDepthScale lying (blend by head height)
    let up = (headZ - PXR.uprightLow_m) / (PXR.uprightHigh_m - PXR.uprightLow_m);
    up = up < 0 ? 0 : up > 1 ? 1 : up;
    // …or the pelvis (a slide sits up: head ~1 m, pelvis on the ground)
    let upP = (J[2] - PXR.pelvisLow_m) / (PXR.pelvisHigh_m - PXR.pelvisLow_m);
    upP = upP < 0 ? 0 : upP > 1 ? 1 : upP;
    if (upP < up) up = upP;
    const kY = PXR.lyingDepthScale + (depthScale - PXR.lyingDepthScale) * up;
    const syk = SY * kY;
    let pivotPx = 0;
    if (pivotZ > 0 && headZ >= pivotHeadZ) {
      const zL = J[38], zR = J[47], zm = zL < zR ? zL : zR;
      let wL = 1 - (zL - zm) / pivotZ, wR = 1 - (zR - zm) / pivotZ;
      if (wL < 0) wL = 0; if (wR < 0) wR = 0;
      const rx = A[0], ry = A[3], rn = rx * rx + ry * ry || 1;
      const yL = J[37] - (J[36] * rx + J[37] * ry) / rn * ry, yR = J[46] - (J[45] * rx + J[46] * ry) / rn * ry;
      pivotPx = (SY - syk) * (wL * yL + wR * yR) / (wL + wR);
    }
    S[0] = syk; S[1] = pivotPx;
    const headK = Math.sqrt((SZ * SZ + syk * syk) / (SZ * SZ + SY * SY * depthScale * depthScale));
    if (exact) { const vn = Math.sqrt(SZ * SZ + syk * syk); vf.U[1] = -syk / vn; vf.U[2] = SZ / vn; vf.V[1] = SZ / vn; vf.V[2] = syk / vn; }
    look.keeper = c.kind === 'keeper';
    const pat = patternId(c);
    look.sleeves = pat === 4;
    const hid = hairId(c);
    look.hair = hid;
    const n = builder.build(J, A, rpM, look, TARGET.PIXEL, prims);
    const JD = builder.pose.P;   // U56: the derived (stature-scaled) points; = J's 18 posed points at stature 1
    const upright = headZ >= shape.uprightMinZ_m;
    // arm width clamp (v1 armMaxX_px): arm parts at most am px from the spine column
    const am = shape.armMaxX_px;
    const clampArms = !exact && am < 50 && !c.armFree && upright;
    const cx = SXp * JD[3];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    let tor = -1, torR = 0, toeN = 0;
    for (let p = 0; p < n; p++) {
      const po = p * PF, o = base + (H_N + p * PT) * 4;
      put(o, prims[po], prims[po + 1], prims[po + 2]);
      put(o + 4, prims[po + 3], prims[po + 4], prims[po + 5]);
      const fl = prims[po + 20];
      if (clampArms && (fl & PFLAG.ARM)) {
        for (let e = 0; e < 2; e++) { const ox = o + e * 4; if (data[ox] > cx + am) data[ox] = cx + am; else if (data[ox] < cx - am) data[ox] = cx - am; }
      }
      // screen axis
      let mx = data[o + 4] - data[o], my = data[o + 5] - data[o + 1];
      const L = Math.sqrt(mx * mx + my * my);
      if (L > 1e-3) { mx /= L; my /= L; } else { mx = 0; my = -1; }
      W[0] = mx; W[1] = my;
      let rA, rB, eA, eB;
      if (L <= 1e-3) {
        // a sphere or an end-on part: a disc of the larger across / along support
        support(po, 0); rA = W[2] > W[3] ? W[2] : W[3];
        support(po, 1); rB = W[2] > W[3] ? W[2] : W[3];
        rA = rA > rB ? rA : rB; rB = rA; eA = rA; eB = rA;
      } else {
        support(po, 0); rA = W[2]; eA = W[3];
        support(po, 1); rB = W[2]; eB = W[3];
      }
      data[o + 3] = rA; data[o + 7] = rB;
      data[o + 8] = eA; data[o + 9] = eB; data[o + 10] = prims[po + 18] + 16 * fl; data[o + 11] = prims[po + 19];
      if (prims[po + 18] === MAT.torso && tor < 0) { tor = p; torR = rB; }
      if (fl & PFLAG.TOE) {   // toe tip = the toe cap's b end
        const t = base + H_TOES * 4 + toeN * 2;
        data[t] = data[o + 4]; data[t + 1] = data[o + 5];
        toeN = 1;
      }
      if (exact) packExact(o, po, rA, rB, eA, eB, syk);
      const R = (rA > eA ? rA : eA) > (rB > eB ? rB : eB) ? (rA > eA ? rA : eA) : (rB > eB ? rB : eB);
      for (let e = 0; e < 2; e++) {
        const px = data[o + e * 4], py = data[o + e * 4 + 1];
        if (px - R < x0) x0 = px - R; if (px + R > x1) x1 = px + R;
        if (py - R < y0) y0 = py - R; if (py + R > y1) y1 = py + R;
      }
    }
    // head (centre, radius) + frame in view space
    let o = base + H_HEAD * 4;
    put(o, JD[9], JD[10], JD[11]); data[o + 3] = def.headR * rpM * SXp;
    toView(A, 18, 1, vF); toView(A, 18, 2, vU); toView(A, 9, 0, vR);
    o = base + H_HF * 4;
    data[o] = vF[0]; data[o + 1] = vF[1]; data[o + 2] = vF[2]; data[o + 3] = vF[2] > shape.chinVis ? 1 : 0;
    o = base + H_HU * 4;
    data[o] = vU[0]; data[o + 1] = vU[1]; data[o + 2] = vU[2]; data[o + 3] = vR[0] >= 0 ? 1 : -1;
    // face features (v1 rule, v2 head radius / face definition)
    const hx = JD[9], hy = JD[10], hz = JD[11];
    for (let f = 0; f < 4; f++) {
      const lx = feat[f * 3], ly = feat[f * 3 + 1], lz = feat[f * 3 + 2];
      const wx = A[18] * lx + A[19] * ly + A[20] * lz, wy = A[21] * lx + A[22] * ly + A[23] * lz, wz = A[24] * lx + A[25] * ly + A[26] * lz;
      o = base + (H_FEAT + f) * 4;
      put(o, hx + wx * rpM, hy + wy * rpM, hz + wz * rpM);
      if (exact) { const cy = data[base + H_HEAD * 4 + 1]; data[o + 1] = cy + (data[o + 1] - cy) / headK; }
      const nl = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1;
      const nz = (wy * vf.V[1] + wz * vf.V[2]) / nl, ny = (wy * vf.U[1] + wz * vf.U[2]) / nl, nx = wx / nl;
      data[o + 2] = (f === 3 ? vF[2] > shape.chinVis : nz > shape.featureVis) ? 1 : 0;
      data[o + 3] = nx * light[0] + ny * light[1] + nz * light[2] > shape.eyeLit ? 1 : 0;
    }
    // torso pattern origin: midpoint of the chest axis, half-width = its top across radius
    o = base + H_TORSO * 4;
    if (tor >= 0) {
      const to = base + (H_N + tor * PT) * 4;
      data[o] = 0.5 * (data[to] + data[to + 4]); data[o + 1] = 0.5 * (data[to + 1] + data[to + 5]);
      data[o + 2] = exact ? torR : data[to + 7]; data[o + 3] = vR[0] >= 0 ? 1 : -1;
    }
    // hair rule of this style + kind
    const hr = hairRules[hid];
    o = base + H_HAIR * 4;
    data[o] = hr.up; data[o + 1] = hr.back; data[o + 2] = hr.dither ? 1 : 0; data[o + 3] = look.keeper ? 1 : 0;
    o = base + H_POSE * 4;
    if (exact) { data[o] = tor; data[o + 1] = headK; data[o + 2] = SXp; data[o + 3] = syk; }
    else { data[o] = 1 - up; data[o + 1] = kY; data[o + 2] = 0; data[o + 3] = 0; }
    // anchor, ramps, misc, rect
    const ax0 = c.rootPx[0] - cam[0] + shape.rootAnchor_px[0], ay0 = c.rootPx[1] - cam[1] + shape.rootAnchor_px[1];
    o = base + H_ANC * 4;
    data[o] = ax0; data[o + 1] = ay0; data[o + 2] = c.depthKey; data[o + 3] = c.objId ?? (32 + i);
    const Rm = c.ramps;
    o = base + H_RK * 4;
    data[o] = Rm.shirt; data[o + 1] = Rm.shirt2; data[o + 2] = Rm.shorts; data[o + 3] = Rm.socks;
    data[o + 4] = Rm.skin; data[o + 5] = Rm.hair; data[o + 6] = Rm.boots; data[o + 7] = Rm.glove ?? Rm.skin;
    o = base + H_MISC * 4;
    data[o] = pat; data[o + 1] = hid;
    data[o + 2] = ((c.flags || 0) & 127) + (upright ? 128 : 0) + faceRampId * 256;
    data[o + 3] = n;
    o = base + H_RECT * 4;
    data[o] = Math.floor(ax0 + x0 - PAD); data[o + 1] = Math.floor(ay0 + y0 - PAD);
    data[o + 2] = Math.ceil(ax0 + x1 + PAD); data[o + 3] = Math.ceil(ay0 + y1 + PAD);
  }

  const pass = {
    name: 'characters', model: exact ? 'v3' : 'v2', shape, def,
    get light() { return light; },
    count: 0, data, instW: INST_W,
    faceRamp,
    setShape(partial) { Object.assign(shape, scaleShape(JSON.parse(JSON.stringify(partial)), pxS)); uniDirty = true; },
    setDepthPivot() {},
    draw(fc) {
      const { view, palette, targets } = fc;
      const chars = view.characters;
      const nC = chars ? Math.min(chars.length, maxN) : 0;
      pass.count = nC;
      if (!nC) return;
      faceRamp(palette);
      for (let i = 0; i < nC; i++) packOne(i, chars[i], view.camPx);
      tex.update(data);
      prog.use();
      const u = prog.u;
      if (view.sun && view.sun !== lastSun) { lastSun = view.sun; light = lightInView(lastSun, depthScale, shape.frontFill); uniDirty = true; }
      if (uniDirty || uniProg !== prog.program || uniW !== targets.gbuf.w || uniH !== targets.gbuf.h) {
        uniDirty = false; uniProg = prog.program; uniW = targets.gbuf.w; uniH = targets.gbuf.h;
        const s = shape;
        gl.uniform2f(u.uTarget, targets.gbuf.w, targets.gbuf.h);
        gl.uniform1i(u.uTargetH, targets.gbuf.h);
        gl.uniform3f(u.uLight, light[0], light[1], light[2]);
        gl.uniform4f(u.uSkin, s.skin.ambient, s.skin.kd, s.skin.t0, s.skin.t1);
        gl.uniform2f(u.uKey, KEY_MIN, KEY_MAX);
        gl.uniform4f(u.uPrio, s.prioWeight, PXR.minLineHalf_px, s.depthPerPx, PXR.coverBias_px);
        gl.uniform4f(u.uRule, PXR.keepFeet ? 1 : 0, PXR.contour ? 1 : 0, s.checkSize === 2 ? 2 : 1, s.headSnap || 0);
        gl.uniform2f(u.uHairL, s.hairLit ? s.hairLit.t0 : s.skin.t0, s.hairLit ? s.hairLit.t1 : s.skin.t1);
        gl.uniform1f(u.uDebug, s.debugPrim ? 1 : 0);
        if (exact) gl.uniform2f(u.uProj, SY, SZ); else gl.uniform1f(u.uLegLie, PXR.lyingLegPrio ?? 0);
      }
      bindTexture(gl, 0, tex.tex, u.uInst);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(vao.value);
      fc.drawArraysInstanced(gl.TRIANGLES, 0, 6, nC);
      gl.disable(gl.DEPTH_TEST);
    },
    dispose() { prog.dispose(); tex.dispose(); vao.dispose(); },
  };
  return pass;
}

/**
 * Shadow caster of model v2 (replaces the v1 characterCaster while v2 is on): the same ground
 * projection (true joint positions, sun offset, ground-metric radii) over the v2 derived points —
 * whole limbs heel → toe tip feet, a ribcage-wide torso, flared shorts, the head (+ afro volume).
 * About 14 capsules + 1 disc per figure (the shadow pass holds 512 instances).
 */
export function characterCasterV2(T, def) {
  const rpM = (T.anim?.rpMetres ?? 0.14) * PLAYER_SCALE;
  const CS = T.render.shadow?.character || {};
  const s = rpM * SX, kScale = CS.radiusScale ?? 1;
  const YS = CS.yScale ?? SX / SY;
  const ox = CS.origin_px ? CS.origin_px[0] : 0.5, oy = CS.origin_px ? CS.origin_px[1] : 0.5;
  const OS = CS.offsetScale || [1, 1], osx = OS[0], osy = OS[1];
  const YD = CS.yDepthScale ?? 1;
  const LIMBS = [
    [V2.hipL, V2.knL, 1.05], [V2.knL, V2.anL, 0.88], [V2.heelL, V2.tipL, 0.6],
    [V2.hipR, V2.knR, 1.05], [V2.knR, V2.anR, 0.88], [V2.heelR, V2.tipR, 0.6],
    [V2.shoulderL, V2.elL, 0.7], [V2.elL, V2.handL, 0.55], [V2.shoulderR, V2.elR, 0.7], [V2.elR, V2.handR, 0.55],
    [V2.hipSideL, V2.hipSideR, 1.3], [V2.waist, V2.chestTop, 2.2], [V2.shoulderL, V2.shoulderR, 0.95], [V2.neck, V2.neckTop, 0.7],
  ];
  const NL = LIMBS.length;
  const LJ = new Int32Array(NL * 2), LR = new Float64Array(NL);
  for (let k = 0; k < NL; k++) { LJ[2 * k] = LIMBS[k][0]; LJ[2 * k + 1] = LIMBS[k][1]; LR[k] = LIMBS[k][2] * s * kScale; }
  const headR = def.headR * s * kScale, afroR = (def.hair.afro.volumes[0]?.r0 ?? def.headR) * s * kScale;
  const builder = createBodyBuilder(def);
  const pose = builder.pose;
  const prims = new Float32Array(MAXP * PF);
  const look = { keeper: false, sleeves: false, hair: 0 };
  const G = new Float64Array(64 * 2);
  const KP = new Float64Array(2);
  const NPT = pose.P.length / 3;
  return {
    name: 'characters',
    castShadow(e) {
      const cs = e.view.characters;
      if (!cs) return;
      const L = e.light, isSun = L.kind === 'sun', P = L.pos;
      if (isSun) { e.sun.offsetPx(1, KP); KP[0] *= osx; KP[1] *= osy; }
      const Sx = e.S;
      for (let i = 0; i < cs.length; i++) {
        const c = cs[i];
        if (!c || c.hidden || !c.joints || !c.rootPx || ((c.flags || 0) & 16)) continue;
        builder.build(c.joints, c.axes, rpM, look, TARGET.PIXEL, prims);   // derives pose (prims unused)
        const Q = pose.P, rx = (c.rootPx[0] + ox) / SX, ry = (c.rootPx[1] + oy) / SY;
        for (let j = 0; j < NPT; j++) {
          const x = rx + Q[3 * j], y = ry + YD * Q[3 * j + 1], z = Q[3 * j + 2];
          if (isSun) { G[2 * j] = SX * x + KP[0] * z; G[2 * j + 1] = SY * y + KP[1] * z; }
          else {
            const h = P[2] - z, t = h > 1e-3 ? P[2] / h : 1e3;
            G[2 * j] = SX * (P[0] + t * (x - P[0])); G[2 * j + 1] = SY * (P[1] + t * (y - P[1]));
          }
        }
        for (let k = 0; k < NL; k++) {
          const ja = 2 * LJ[2 * k], jb = 2 * LJ[2 * k + 1], r = LR[k];
          const ax = G[ja], ay = G[ja + 1], bx = G[jb], by = G[jb + 1];
          Sx[0] = (ax < bx ? ax : bx) - r - 1; Sx[1] = (ay < by ? ay : by) - r - 1;
          Sx[2] = (ax > bx ? ax : bx) + r + 1; Sx[3] = (ay > by ? ay : by) + r + 1;
          Sx[4] = ax; Sx[5] = ay; Sx[6] = bx; Sx[7] = by; Sx[8] = r; Sx[9] = YS; Sx[10] = 0; Sx[11] = 0; Sx[12] = 1; Sx[13] = 0;
          e.emit(1);
        }
        const hr = c.look && c.look.hairStyle === 'afro' ? afroR : headR;
        const hx = G[6], hy = G[7];
        Sx[0] = hx - hr - 1; Sx[1] = hy - hr - 1; Sx[2] = hx + hr + 1; Sx[3] = hy + hr + 1;
        Sx[4] = hx; Sx[5] = hy; Sx[6] = hr; Sx[7] = YS; Sx[8] = 0; Sx[9] = 0; Sx[10] = 0; Sx[11] = 0; Sx[12] = 1; Sx[13] = 0;
        e.emit(0);
      }
    },
  };
}
