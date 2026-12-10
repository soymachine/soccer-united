// characters.js — render pass P1c (SYNTHESIS §4.4/§4.5, DESIGN.md §3–4): every
// character is a 3D skeleton drawn as a screen-space SDF impostor. ONE
// instanced draw call covers all figures (≤ maxCharacters).
//
// CPU (per frame, allocation-free): each CharacterDraw's posed joints (world
// metres, root-relative, see game/view/characters.js) are projected with the
// locked oblique projection — depth offsets use figureDepthScale (D-DF3) —
// into a 32-texel row of an RGBA32F instance texture:
//
//   texel 0..17  projected points (pelvis..anR, toeL, toeR): (sx, sy, depthKey, 0)
//                sx/sy in screen px relative to the anchor (y down), depth in key px
//                (SZ·dy + SY·dz, nearer = larger)
//   18 torso bottom, 19 torso top, 20 shorts bottom, 21 shorts top  (box axis points)
//   22 (torso half-width px, torso front depth, shorts half-width px, shorts front depth)
//   23 head forward (view frame: x right, y up, z toward viewer), w = chin visible
//   24 head up (view frame), w = body-right sign on screen (+1: char's right is screen-right)
//   25..28 face features eyeL, eyeR, nose, mouth: (sx, sy, visible 0/1, lit 0/1)
//   29 anchor: (screen x, screen y, base depth key, objId)
//   30 ramps: (shirt, shirt2, shorts, socks)      31 ramps: (skin, hair, boots, glove)
//   32 (pattern, hairStyle, flags, kind)          33 quad rect (x0, y0, x1, y1) screen px
//
// GPU: the vertex shader expands instance i into its screen rect; the fragment
// shader evaluates the primitives (DESIGN.md §3 rig, _rig.json sizes):
//   head sphere, chin, torso + shorts rounded boxes, upper arm / forearm
//   capsules, hand points, thigh / shin capsules (shorts hem, socks), boots
// Coverage is `sd < bias` per primitive class; primitives thinner than
// diamondBelow_px use the diamond metric |dx|+|dy| (1-px, 8-connected limbs).
// Overlaps resolve by depth plus a fixed priority bonus (§4.5: point features
// > head > hands > arms > torso > shorts > legs). Skin and ginger hair are toon
// lit from the sun direction expressed in the screen frame, so the light always
// comes from the screen's upper-left whatever the facing (mirrored facings
// re-light, they never mirror the shading). Kits are flat (kitShade off).
// Output: (ramp, level, objId, flags) + gl_FragDepth from the depth key.
//
// Shape constants come from T.render.characters (radii, biases, priorities,
// hair and face rules) and are uploaded as uniforms; setShape() changes them
// live (fitter / dev overlay).

import { createProgram } from '../../gl/program.js';
import { createDataTexture, createEmptyVAO, bindTexture } from '../../gl/target.js';
import { SX, SY, SZ, KEY_MIN, KEY_MAX } from '../projection.js';
import { WORLD_SCALE, PLAYER_SCALE } from '../../../game/pitch.js';
import '../gbuffer.js';

export const INST_W = 34;            // texels per character row
export const PATTERNS = ['plain', 'vstripes', 'checks', 'sash', 'sleeves', 'hoops', 'halves'];
export const HAIR_STYLES = ['short', 'long', 'bald', 'afro', 'ponytail', 'curly'];
export const KINDS = { outfield: 0, keeper: 1 };
export const CHAR_FLAGS = Object.freeze({ HIGHLIGHT: 8, NO_SHADOW: 16 });

const VS = `
uniform highp sampler2D uInst;
uniform vec2 uTarget;               // target size (px)
flat out int vInst;
void main() {
  vInst = gl_InstanceID;
  vec4 r = texelFetch(uInst, ivec2(33, gl_InstanceID), 0);   // screen rect x0 y0 x1 y1
  int v = gl_VertexID;
  vec2 c = vec2((v == 1 || v == 2 || v == 4) ? r.z : r.x, (v == 2 || v == 4 || v == 5) ? r.w : r.y);
  vec2 t = c + float(MARGIN);                                  // target px, y down
  gl_Position = vec4(t.x / uTarget.x * 2.0 - 1.0, 1.0 - t.y / uTarget.y * 2.0, 0.0, 1.0);
}`;

const FS = `
#include "gbuffer"
uniform highp sampler2D uInst;
uniform int uTargetH;
uniform vec3 uLight;        // sun in the figure view frame (x right, y up, z toward viewer)
uniform vec4 uSkin;         // ambient, kd, t0 (mid), t1 (lit)
uniform vec2 uKey;          // KEY_MIN, KEY_MAX
uniform vec4 uHeadS;        // head r px, head bias, chin r px, chin bias
uniform vec4 uArmS;         // upper-arm r, forearm r, arm bias, diamond bias
uniform vec4 uLegS;         // thigh r, shin r, leg bias, boot r
uniform vec4 uLegT;         // boot bias, thigh hem t, sock t, hand diamond threshold
uniform vec4 uBoxS;         // torso corner, shorts corner, torso bias, shorts bias
uniform vec4 uHairS;        // up threshold, back threshold, afro grow px, long back threshold
uniform vec4 uPrio;         // weight (key px per priority step), diamondBelow px, depth per px, glove
uniform int uCheck;         // checks cell size (1 | 2)
uniform vec2 uTaper;        // torso taper px, shorts taper px
uniform vec2 uHairL;        // hair toon thresholds (mid, lit)
uniform float uSock;        // extra priority of the shin's sock band (t > sockT) over the boots
uniform vec4 uHeadSnap;     // x: 1 = snap the head centre to (pixel-centre x, pixel-boundary y) — the ref's 3-5-5-3 head; 2 = y only
uniform vec4 uExtra;        // boot start (0 = ankle .. 1 = toe), boot height px (boot capsule px more than this above its lowest covered point are sock),
                            // sock height px (< 50: shin px within this many px above the ankle row are sock, else t > sockT), -
flat in int vInst;
out uvec4 o;

vec4 T(int i) { return texelFetch(uInst, ivec2(i, vInst), 0); }

// Closest-point parameter of q on segment a→b (2D).
float segT(vec2 q, vec2 a, vec2 b) {
  vec2 ab = b - a; float l2 = dot(ab, ab);
  return l2 > 1e-6 ? clamp(dot(q - a, ab) / l2, 0.0, 1.0) : 0.0;
}
// L1 (diamond) distance from q to segment a→b: the minimum of |dx|+|dy| is at an
// end point or where one component of (q − point) crosses zero.
float segL1(vec2 q, vec2 a, vec2 b) {
  vec2 ab = b - a, d = q - a;
  float m = min(abs(d.x) + abs(d.y), abs(d.x - ab.x) + abs(d.y - ab.y));
  if (abs(ab.x) > 1e-6) { float t = clamp(d.x / ab.x, 0.0, 1.0); vec2 e = d - ab * t; m = min(m, abs(e.x) + abs(e.y)); }
  if (abs(ab.y) > 1e-6) { float t = clamp(d.y / ab.y, 0.0, 1.0); vec2 e = d - ab * t; m = min(m, abs(e.x) + abs(e.y)); }
  return m;
}

// Winner state (one primitive per pixel).
float bestScore; int bestPrim; float bestT; vec3 bestN; float bestDepth; vec2 bestUV;

void consider(int prim, float depth, float prio, float t, vec3 n, vec2 uv) {
  float s = depth + prio * uPrio.x;
  if (s > bestScore) { bestScore = s; bestPrim = prim; bestT = t; bestN = n; bestDepth = depth; bestUV = uv; }
}

// Capsule a→b (points with xy screen offsets, z depth), radius r px, coverage bias.
// tSplit / prioHi: the part of the segment beyond t > tSplit gets prioHi extra
// priority (shins: the sock band wins over the boot capsule on the ankle row).
void capsuleS(int prim, vec2 q, vec4 a, vec4 b, float r, float bias, float prio, float tSplit, float prioHi) {
  float t = segT(q, a.xy, b.xy);
  vec2 c = mix(a.xy, b.xy, t);
  vec2 d = q - c;
  bool hit = r < uPrio.y ? segL1(q, a.xy, b.xy) < r + uArmS.w : length(d) < r + bias;
  if (!hit) return;
  vec2 n2 = d / max(r + bias, 1e-3);
  n2 = vec2(n2.x, -n2.y);                              // screen y down → view up
  float l = dot(n2, n2); if (l > 1.0) { n2 /= sqrt(l); l = 1.0; }
  vec3 n = vec3(n2, sqrt(1.0 - l));
  consider(prim, mix(a.z, b.z, t) + n.z * r * uPrio.z, prio + (t > tSplit ? prioHi : 0.0), t, n, vec2(0.0));
}
void capsule(int prim, vec2 q, vec4 a, vec4 b, float r, float bias, float prio) { capsuleS(prim, q, a, b, r, bias, prio, 2.0, 0.0); }

// Rounded box from bottom-centre a to top-centre b with half-width hw (px).
// taper: the half-width shrinks by taper px from the top edge to the bottom edge.
void box(int prim, vec2 q, vec4 a, vec4 b, float hw0, float front, float rc, float bias, float prio, float taper) {
  vec2 ax = b.xy - a.xy; float len = length(ax);
  vec2 up = len > 1e-4 ? ax / len : vec2(0.0, -1.0);
  vec2 perp = vec2(-up.y, up.x);                       // screen-right when upright
  vec2 m = 0.5 * (a.xy + b.xy), d = q - m;
  float u = dot(d, perp), v = dot(d, up);
  float hw = hw0 - taper * clamp(0.5 - v / max(len, 1e-3), 0.0, 1.0);
  vec2 e = vec2(abs(u), abs(v)) - vec2(hw, 0.5 * len) + rc;
  float sd = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - rc;
  if (sd >= bias) return;
  vec3 n = vec3(clamp(u / max(hw, 0.5), -1.0, 1.0) * 0.6, 0.0, 0.8);
  consider(prim, 0.5 * (a.z + b.z) + front, prio, 0.5 + v / max(len, 1e-3), n, vec2(u + hw, v + 0.5 * len));
}

// Toon level for a lit material: 0 lit, 1 mid, 2 dark (ramp order).
uint litLevelT(vec3 n, float t0, float t1) {
  float i = uSkin.x + uSkin.y * max(dot(normalize(n), uLight), 0.0);
  return i >= t1 ? 0u : (i >= t0 ? 1u : 2u);
}
uint litLevel(vec3 n) { return litLevelT(n, uSkin.z, uSkin.w); }

// Shirt pattern. Pixel patterns (vstripes, checks, hoops) are evaluated on the
// SCREEN pixel grid relative to the snapped torso origin ip (integer px from
// the torso's left edge, rows up from its centre row), so every column / cell
// is a whole pixel (rig-uv sampling aliased: ~20% white checks, 2 stripes).
// Sash / halves stay in body-local uv (u across from the left edge, v up).
bool pattern2(int pat, vec2 uv, ivec2 ip, int wpx, float sideSign, float hw) {
  float u = sideSign > 0.0 ? uv.x : 2.0 * hw - uv.x;  // u from the character's right side
  int iu = sideSign > 0.0 ? ip.x : wpx - 1 - ip.x, iv = ip.y;
  if (pat == 1) return (iu & 1) == 1;                                          // vstripes (1-px columns)
  if (pat == 2) return (((iu / uCheck) + (iv / uCheck)) & 1) == 1;             // checks
  if (pat == 3) { float s = u - (uv.y) * 1.0; return s > hw * 2.0 - 3.5 && s <= hw * 2.0 - 1.5; } // sash: char's left shoulder → right hip
  if (pat == 5) return (iv & 1) == 1;                                          // hoops
  if (pat == 6) return u > hw;                                                 // halves (char's left half)
  return false;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x - float(MARGIN), float(uTargetH) - gl_FragCoord.y - float(MARGIN)); // screen px (centre)
  vec4 anc = T(29);
  vec2 q = p - anc.xy;

  bestScore = -1e9; bestPrim = -1; bestT = 0.0; bestN = vec3(0.0, 0.0, 1.0); bestDepth = 0.0; bestUV = vec2(0.0);
  vec4 misc = T(32);
  int pat = int(misc.x), hairStyle = int(misc.y), kind = int(misc.w);
  vec4 hf = T(23), hu = T(24), bw = T(22);

  // ---- primitives (prim ids: 0 head, 1 chin, 2 torso, 3 shorts, 4/5 upper arm L/R,
  //      6/7 forearm L/R, 8/9 hand L/R, 10/11 thigh L/R, 12/13 shin L/R, 14/15 boot L/R)
  vec4 H = T(3);
  // Head snap (B3 row budget): a 2.4-px disc centred on a pixel-centre column and a
  // pixel-boundary row always rasterises as rows 3-5-5-3 (the ref's head), never a
  // 1-px crown nub (14-row figures) or a 4-px-wide row; face points move with it.
  vec2 hSnap = vec2(0.0);
  if (uHeadSnap.x > 0.5 && (int(T(32).z) & 128) != 0) {   // 1: x and y, 2: y only; bit 128 = upright figure (CPU: head z ≥ uprightMinZ_m)
    vec2 ha = anc.xy + H.xy;
    hSnap = vec2(uHeadSnap.x > 1.5 ? ha.x : floor(ha.x) + 0.5, floor(ha.y + 0.5)) - ha; H.xy += hSnap;
  }
  float hr = uHeadS.x + (hairStyle == 3 ? uHairS.z : 0.0);
  { vec2 d = q - H.xy; float l = length(d);
    if (l < hr + uHeadS.y) {
      vec2 n2 = vec2(d.x, -d.y) / max(hr, 1e-3); float k = dot(n2, n2); if (k > 1.0) { n2 /= sqrt(k); k = 1.0; }
      vec3 n = vec3(n2, sqrt(1.0 - k));
      consider(0, H.z + n.z * hr * uPrio.z, 6.0, 0.0, n, vec2(0.0));
    } }
  if (hf.w > 0.5) capsule(1, q, T(2), H, uHeadS.z, uHeadS.w, 6.0);      // chin / neck (front-ish views)
  box(2, q, T(18), T(19), bw.x, bw.y, uBoxS.x, uBoxS.z, 3.0, uTaper.x);            // torso
  box(3, q, T(20), T(21), bw.z, bw.w, uBoxS.y, uBoxS.w, 2.0, uTaper.y);            // shorts
  capsule(4, q, T(4), T(5), uArmS.x, uArmS.z, 4.0);                      // upper arms
  capsule(5, q, T(7), T(8), uArmS.x, uArmS.z, 4.0);
  capsule(6, q, T(5), T(6), uArmS.y, uArmS.z, 4.0);                      // forearms
  capsule(7, q, T(8), T(9), uArmS.y, uArmS.z, 4.0);
  for (int s = 0; s < 2; s++) {                                          // hands (points; keeper: 2-px glove)
    vec4 h = T(s == 0 ? 6 : 9), e = T(s == 0 ? 5 : 8);
    vec2 d = q - h.xy;
    bool hit = abs(d.x) + abs(d.y) < uLegT.w;
    if (!hit && kind == 1 && uPrio.w > 0.5) {
      vec2 dir = e.xy - h.xy; float l = length(dir);
      vec2 g = h.xy + (l > 1e-3 ? dir / l : vec2(0.0, -1.0));
      vec2 d2 = q - g; hit = abs(d2.x) + abs(d2.y) < uLegT.w;
    }
    if (hit) {
      vec2 side = h.xy - 0.5 * (T(18).xy + T(19).xy);
      vec3 n = vec3(clamp(side.x, -1.0, 1.0) * 0.7, 0.3, 0.6);
      consider(8 + s, h.z + 0.5, 5.0, 0.0, n, vec2(0.0));
    }
  }
  capsule(10, q, T(10), T(11), uLegS.x, uLegS.z, 1.0);                   // thighs
  capsule(11, q, T(13), T(14), uLegS.x, uLegS.z, 1.0);
  capsuleS(12, q, T(11), T(12), uLegS.y, uLegS.z, 1.0, uLegT.z, uSock);   // shins (sock band: +uSock)
  capsuleS(13, q, T(14), T(15), uLegS.y, uLegS.z, 1.0, uLegT.z, uSock);
  // boots: from mix(ankle, toe, bootStart) to the toe (bootStart > 0 leaves the ankle row to the sock)
  capsule(14, q, mix(T(12), T(16), uExtra.x), T(16), uLegS.w, uLegT.x, 1.5);
  capsule(15, q, mix(T(15), T(17), uExtra.x), T(17), uLegS.w, uLegT.x, 1.5);
  if (bestPrim < 0) discard;

  // ---- material
  vec4 rk = T(30), rs = T(31);
  uint ramp = 0u, level = 0u;
  bool skinLit = false;
  if (bestPrim == 0 || bestPrim == 1) {
    // Hair rule on the head sphere (character.md §5), in the view frame.
    vec3 n = bestN;
    float up = dot(n, hu.xyz), fw = dot(n, hf.xyz);
    bool hair = false;
    if (bestPrim == 0 && hairStyle != 2) {
      hair = up > uHairS.x || fw < uHairS.y;
      if (hairStyle == 1 || hairStyle == 4) hair = hair || fw < uHairS.w;      // long / ponytail: more back
      if (hairStyle == 3) hair = fw < 0.55 || up > uHairS.x;                  // afro: all but the face disc
      if (hairStyle == 5 && hair && up < uHairS.x + 0.25) hair = true;        // curly: same silhouette
    }
    if (hair) {
      // hair has its own (higher) thresholds: the lit level is only the rim
      ramp = uint(rs.y); level = litLevelT(n, uHairL.x, uHairL.y);
      // curly: a 2×2-cell dither between the lit and mid level (a 1×1 checker reads as a check cap)
      if (hairStyle == 5 && level < 2u) level = (((int(p.x) >> 1) + int(p.y)) & 1) == 0 ? level : 1u;
    }
    else { ramp = uint(rs.x); level = litLevel(n); }
    // 1-px face features (projected points): eyes, nose, mouth.
    ivec2 pix = ivec2(floor(p));
    for (int f = 0; f < 4; f++) {
      vec4 F = T(25 + f);
      if (F.z < 0.5) continue;
      if (ivec2(floor(anc.xy + F.xy + hSnap)) != pix) continue;
      if (hair && f < 3) continue;
      if (f < 2) { ramp = 254u; level = F.w > 0.5 ? 0u : 1u; }     // eyes: lit white / shaded grey
      else if (f == 2) { ramp = uint(rs.x); level = 0u; }           // nose: lit skin
      else { ramp = 254u; level = 2u; }                              // mouth: black
    }
  } else if (bestPrim == 2) {
    ramp = uint(rk.x);
    // torso origin snapped to the pixel grid: left edge column and centre row
    vec2 mc = anc.xy + 0.5 * (T(18).xy + T(19).xy);
    int x0 = int(floor(mc.x - bw.x + 0.5)), y0 = int(floor(mc.y));
    ivec2 pix = ivec2(floor(p));
    ivec2 ip = ivec2(pix.x - x0, y0 - pix.y + 8);                   // +8: keep iv >= 0 (parity unchanged)
    if (pattern2(pat, bestUV, ip, int(floor(2.0 * bw.x + 0.5)), hu.w, bw.x)) ramp = uint(rk.y);
  } else if (bestPrim == 3) {
    ramp = uint(rk.z);
  } else if (bestPrim == 4 || bestPrim == 5) {
    ramp = uint(pat == 4 ? rk.y : rk.x);
  } else if (bestPrim == 6 || bestPrim == 7) {
    if (kind == 1) ramp = uint(pat == 4 ? rk.y : rk.x); else { ramp = uint(rs.x); level = litLevel(bestN); }
  } else if (bestPrim == 8 || bestPrim == 9) {
    if (kind == 1 && uPrio.w > 0.5) ramp = uint(rs.w); else { ramp = uint(rs.x); level = litLevel(bestN); }
  } else if (bestPrim == 10 || bestPrim == 11) {
    if (bestT < uLegT.y) ramp = uint(rk.z); else { ramp = uint(rs.x); level = litLevel(bestN); }
  } else if (bestPrim == 12 || bestPrim == 13) {
    bool sock = uExtra.z < 50.0 ? (floor(p.y) >= floor(anc.y + T(bestPrim == 12 ? 12 : 15).y - uExtra.z)) : bestT > uLegT.z;
    if (sock) ramp = uint(rk.w); else { ramp = uint(rs.x); level = litLevel(bestN); }
  } else {
    // boots: only the px within bootH of the boot's lowest covered point are boot;
    // the boot capsule's upper px are the sock (row budget: socks r11, 1-row boots r12)
    vec4 ba = T(bestPrim == 14 ? 12 : 15), bb = T(bestPrim == 14 ? 16 : 17);
    float yLow = max(ba.y, bb.y) + uLegS.w + uLegT.x;
    ramp = q.y < yLow - uExtra.y ? uint(rk.w) : uint(rs.z);
  }
  if (ramp == 254u) ramp = uint(misc.z) >> 8;    // face ramp id travels in the high bits of the flags field
  uint flags = uint(misc.z) & 127u;   // bit 128 = head snap (internal)
  o = uvec4(ramp, level, uExtra.w > 0.5 ? uint(200 + bestPrim) : uint(anc.w), flags);   // debugPrim (QA): objId = 200 + primitive
  float key = anc.z + bestDepth;
  gl_FragDepth = clamp(1.0 - (key - uKey.x) / (uKey.y - uKey.x), 0.0, 1.0);
}`;

/** Light direction in the figure view frame (x right, y up-screen, z toward viewer). */
export function viewFrame(depthScale = 0.5) {
  const syk = SY * depthScale, n = Math.hypot(SZ, syk);
  return { U: [0, -syk / n, SZ / n], V: [0, SZ / n, syk / n] };
}
/**
 * Toon light for figures in the view frame. The sun's screen direction (x and
 * screen-up components of the locked sunDir) sets where the light comes from —
 * the screen's upper-left, whatever the facing — and `frontFill` replaces its
 * toward-viewer component: physically the high sun is slightly BEHIND a
 * south-facing figure (sunDir.y < 0), but the ref lights every face from the
 * front-left (lit eye/cheek on the left, shade on the right).
 */
export function lightInView(sunDir, depthScale = 0.5, frontFill = null) {
  const { U, V } = viewFrame(depthScale);
  const l = Math.hypot(sunDir[0], sunDir[1], sunDir[2]);
  const L = [sunDir[0] / l, sunDir[1] / l, sunDir[2] / l];
  const v = [L[0], L[1] * U[1] + L[2] * U[2], frontFill ?? (L[1] * V[1] + L[2] * V[2])];
  const n = Math.hypot(v[0], v[1], v[2]);
  return [v[0] / n, v[1] / n, v[2] / n];
}

/** Default shape constants (px unless noted); T.render.characters.shape overrides them. */
export const DEFAULT_SHAPE = {
  rootAnchor_px: [0.5, 0.5], frontFill: 0.8,
  headR: 2.4, headBias: 0.0, chinR: 1.2, chinBias: 0.0,
  upperArmR: 0.5, foreArmR: 0.5, armBias: 0.0, diamondBias: 0.5,
  thighR: 0.95, shinR: 0.9, legBias: 0.0, bootR: 0.6, bootBias: 0.2,
  thighHemT: 0.45, sockT: 0.6, sockPrio: 0, handDiamond: 0.75, bootStart: 0, bootH: 9, sockH: 99, debugPrim: 0, headSnap: 0, uprightMinZ_m: 0, armMaxX_px: 99,
  torsoHalfW_rp: 3.0, torsoHalfD_rp: 1.3, torsoBot_rp: 6.0, torsoTop_rp: 8.6, torsoCorner: 0.8, torsoBias: 0.0, torsoTaper: 0.0,
  shortsHalfW_rp: 2.5, shortsHalfD_rp: 1.5, shortsBot_rp: 4.0, shortsTop_rp: 6.0, shortsCorner: 0.5, shortsBias: 0.0, shortsTaper: 0.0,
  hairUp: 0.35, hairBack: -0.2, afroGrow: 0.6, hairLongBack: 0.15,
  prioWeight: 2.0, diamondBelow: 0.75, depthPerPx: 1.0, glove: 1,
  chinVis: -0.1, featureVis: 0.2, eyeLit: 0.0,
  eyeYaw_deg: 25, eyeElev_deg: -30, noseElev_deg: -30, mouth_rp: [0, 1.6, -2.4],
  skin: { ambient: 0.35, kd: 0.75, t0: 0.55, t1: 0.85 },
  hairLit: null,          // { t0, t1 } hair toon thresholds; null = the skin ones
  checkSize: 1,
};

/**
 * Shape keys measured in screen px (radii, biases, heights, tapers, corner
 * radii, priority weight in key px). The tuning (render.json characters.shape)
 * is fitted at the LEGACY scale; U1 (D-U1-1) multiplies these by WORLD_SCALE
 * so the whole figure scales with the projection (joints already scale with
 * SX/SY/SZ). Sentinels ≥ 50 (sockH 99, armMaxX_px 99 = off) stay ≥ 50.
 */
export const SHAPE_PX_KEYS = Object.freeze([
  'headR', 'headBias', 'chinR', 'chinBias', 'upperArmR', 'foreArmR', 'armBias', 'diamondBias',
  'thighR', 'shinR', 'legBias', 'bootR', 'bootBias', 'handDiamond', 'bootH', 'sockH', 'armMaxX_px',
  'torsoCorner', 'shortsCorner', 'torsoBias', 'shortsBias', 'torsoTaper', 'shortsTaper', 'afroGrow',
  'prioWeight', 'diamondBelow',
]);
/** Multiply the px keys of a (partial) shape by s in place. */
export function scaleShape(shape, s) {
  if (s === 1) return shape;
  for (const k of SHAPE_PX_KEYS) if (typeof shape[k] === 'number') shape[k] *= s;
  return shape;
}

/**
 * @param glc  GL context wrapper
 * @param o    { T, margin, maxCharacters }
 * Pass object: { name:'characters', draw(fc), setShape(partial), shape, faceRamp(palette) }.
 * Reads fc.view.characters (CharacterDraw[], see game/view/characters.js).
 */
export function createCharactersPass(glc, { T, margin = 1, maxCharacters } = {}) {
  const gl = glc.gl;
  const RC = T.render.characters || {};
  const maxN = maxCharacters ?? RC.maxCharacters ?? 26;
  const shape = JSON.parse(JSON.stringify(DEFAULT_SHAPE));
  deepAssign(shape, RC.shape || {});
  shape.checkSize = RC.checkSize ?? shape.checkSize;
  const pxS = WORLD_SCALE * PLAYER_SCALE;   // profile render scale at pass creation (U1; U8 × the figure scale)
  scaleShape(shape, pxS);
  const depthScale = T.anim?.rig?.figureDepthScale ?? 0.5;
  // depth pivot between the ankles (projection.js figurePivotPx, inlined allocation-free in packOne)
  let pivotZ = T.anim?.rig?.figureDepthPivot_m ?? 0;
  const pivotHeadZ = T.anim?.rig?.figureDepthPivotMinHeadZ_m ?? 0;   // upright figures only (head z ≥ this)
  const rpM = (T.anim?.rpMetres ?? 0.14) * PLAYER_SCALE;   // U8: rig px → metres of the scaled figure

  const prog = createProgram(glc, { name: 'characters', vs: VS, fs: FS, defines: { MARGIN: margin } });
  const vao = createEmptyVAO(glc);
  const data = new Float32Array(INST_W * maxN * 4);
  const tex = createDataTexture(glc, { name: 'charInst', w: INST_W, h: maxN, format: 'rgba32f', data });
  let light = lightInView(T.render.light.sunDir, depthScale, shape.frontFill);
  let lastSun = T.render.light.sunDir;
  const vf = viewFrame(depthScale);
  const feat = new Float32Array(4 * 3);   // head-local feature offsets (rp), rebuilt by setShape
  let faceRampId = -1, faceVersion = -1;
  rebuildFeatures();

  function rebuildFeatures() {
    const r = shape.headR / (SX * rpM) * 1.0;     // head radius back in rp
    const D = Math.PI / 180;
    const ey = shape.eyeYaw_deg * D, ee = shape.eyeElev_deg * D, ne = shape.noseElev_deg * D;
    // head frame: x right, y forward, z up
    feat.set([-r * Math.sin(ey) * Math.cos(ee), r * Math.cos(ey) * Math.cos(ee), r * Math.sin(ee)], 0);  // eye L (char's left = −x)
    feat.set([r * Math.sin(ey) * Math.cos(ee), r * Math.cos(ey) * Math.cos(ee), r * Math.sin(ee)], 3);   // eye R
    feat.set([0, r * Math.cos(ne), r * Math.sin(ne)], 6);                                                 // nose
    feat.set(shape.mouth_rp, 9);                                                                          // mouth
  }

  /** Change shape constants live (fitter / dev overlay). */
  /** Live figure depth pivot range (metres; 0 = pivot on the root, B2) — fitter / tests. */
  function setDepthPivot(z) { pivotZ = z || 0; }
  function setShape(partial) { deepAssign(shape, scaleShape(JSON.parse(JSON.stringify(partial)), pxS)); rebuildFeatures(); light = lightInView(lastSun, depthScale, shape.frontFill); uniDirty = true; }
  // The shape/light uniforms only change with setShape / the sun / a new GL program
  // (context restore), so they are uploaded on change: ~30 double arguments to
  // gl.uniform* every frame were each boxed (~0.4 kB/frame in Chrome, B3/match-view).
  let uniDirty = true, uniProg = null, uniW = -1, uniH = -1;

  /** The 'face' ramp: level 0 white eye, 1 grey eye, 2 black mouth. */
  function faceRamp(palette) {
    if (faceVersion !== palette.version || faceRampId < 0) {
      faceRampId = palette.hasRamp('char:face') ? palette.ramp('char:face') : palette.defineRamp('char:face', [4, 8, 3, 3]);
      faceVersion = palette.version;
    }
    return faceRampId;
  }

  const SXp = SX, SYk = SY * depthScale;
  // Allocation-free packing (D-ORC-5): doubles passed through non-inlined
  // calls are boxed (~16 B each), so the helpers below take only small-integer
  // arguments and exchange values through the Float64Array scratch W.
  const W = new Float64Array(3);   // [x, y, z] metres
  // project the world-metre offset (W[0], W[1], W[2]) → write (sx, sy, key, 0) at texel t of row base
  function putW(base, t) {
    const o = base + t * 4, x = W[0], y = W[1], z = W[2];
    data[o] = SXp * x; data[o + 1] = SYk * y - SZ * z + PIV[0]; data[o + 2] = SZ * y + SY * z; data[o + 3] = 0;
  }
  function toView(ax, o, col, out) {   // world column vector → view frame
    const x = ax[o + col], y = ax[o + 3 + col], z = ax[o + 6 + col];
    out[0] = x; out[1] = y * vf.U[1] + z * vf.U[2]; out[2] = y * vf.V[1] + z * vf.V[2];
    return out;
  }
  const vR = new Float64Array(3), vF = new Float64Array(3), vU = new Float64Array(3);

  // Box axis points (bottom/top centre) along a bone's up axis (axes column 2).
  // torso = 1: torso box on the spine (axes 9, joint 1); 0: shorts on the pelvis (axes 0, joint 0).
  function boxPoints(base, A, J, c, torso) {
    const ax = torso ? 9 : 0, jo = torso ? 1 : 0;
    const bot = torso ? shape.torsoBot_rp : shape.shortsBot_rp, top = torso ? shape.torsoTop_rp : shape.shortsTop_rp;
    const restZ = c.restZ ? c.restZ[jo] : (torso ? 7.2 : 5.0);
    const ux = A[ax + 2], uy = A[ax + 5], uz = A[ax + 8];
    const jx = J[jo * 3], jy = J[jo * 3 + 1], jz = J[jo * 3 + 2];
    const b = (bot - restZ) * rpM, t = (top - restZ) * rpM;
    W[0] = jx + ux * b; W[1] = jy + uy * b; W[2] = jz + uz * b; putW(base, torso ? 18 : 20);
    W[0] = jx + ux * t; W[1] = jy + uy * t; W[2] = jz + uz * t; putW(base, torso ? 19 : 21);
  }
  // Projected half-width (px) and front depth offset (key px) of the torso /
  // shorts box (half-extents hw along bone x, hd along bone y), written at data[o], data[o+1].
  function boxHalf(A, torso, o) {
    const ax = torso ? 9 : 0;
    const hw = torso ? shape.torsoHalfW_rp : shape.shortsHalfW_rp, hd = torso ? shape.torsoHalfD_rp : shape.shortsHalfD_rp;
    const rx = A[ax], ry = A[ax + 3], rz = A[ax + 6], fx = A[ax + 1], fy = A[ax + 4], fz = A[ax + 7];
    data[o] = SXp * rpM * (Math.abs(rx) * hw + Math.abs(fx) * hd);
    data[o + 1] = rpM * (Math.abs(SZ * ry + SY * rz) * hw + Math.abs(SZ * fy + SY * fz) * hd);
  }

  // pattern / hair style names → shader ids, resolved on change only (no per-frame indexOf)
  function patternId(c) {
    if (c._patName !== c.pattern) { c._patName = c.pattern; c._patId = Math.max(0, PATTERNS.indexOf(c.pattern || 'plain')); }
    return c._patId;
  }
  function hairId(c) {
    const h = c.look ? c.look.hairStyle : undefined;
    if (c._hairName !== h) { c._hairName = h; c._hairId = Math.max(0, HAIR_STYLES.indexOf(h || 'short')); }
    return c._hairId;
  }

  // (1 − k)·SY·pivotY of the figure being packed (figurePivotPx). Kept in a
  // Float64Array slot, not a closure `let`: a closure variable holding a fresh
  // non-Smi double boxes one 12 B HeapNumber per figure (264 B/frame, B3 critic).
  const PIV = new Float64Array(1);
  const PAD = new Float64Array([Math.ceil(4 * pxS), Math.ceil(5 * pxS)]);   // impostor rect padding px (legacy 4 / 5)
  function packOne(i, c, cam) {
    const base = i * INST_W * 4, J = c.joints, A = c.axes;
    let pivotPx = 0;   // local (register / unboxed); published to PIV[0] for putW
    if (pivotZ > 0 && J[11] >= pivotHeadZ) {   // figurePivotPx(J.anL.y, J.anL.z, J.anR.y, J.anR.z, k, pivotZ), inlined
      const zL = J[38], zR = J[47], zm = zL < zR ? zL : zR;
      let wL = 1 - (zL - zm) / pivotZ, wR = 1 - (zR - zm) / pivotZ;
      if (wL < 0) wL = 0; if (wR < 0) wR = 0;
      // forward-only ground y: drop the ankles' lateral (pelvis-right) offset so an E/W
      // stride does not bob the figure by ±(1 − k)·SY·hipX on alternate steps
      const rx = A[0], ry = A[3], rn = rx * rx + ry * ry || 1;
      const yL = J[37] - (J[36] * rx + J[37] * ry) / rn * ry, yR = J[46] - (J[45] * rx + J[46] * ry) / rn * ry;
      pivotPx = (SY - SYk) * (wL * yL + wR * yR) / (wL + wR);
    }
    PIV[0] = pivotPx;
    for (let k = 0; k < 18; k++) {
      const o = base + k * 4, x = J[k * 3], y = J[k * 3 + 1], z = J[k * 3 + 2];
      data[o] = SXp * x; data[o + 1] = SYk * y - SZ * z + pivotPx; data[o + 2] = SZ * y + SY * z; data[o + 3] = 0;
    }
    // width budget (B3): elbows / hands at most armMaxX_px from the spine column on screen
    // (swinging arms in the diagonal facings made run figures 10–11 px wide; spec 8–9)
    const am = shape.armMaxX_px;
    if (am < 50 && !c.armFree && J[11] >= shape.uprightMinZ_m) {   // upright figures only (a slide's arms reach out); U3: not the referee's signals
      const cx = data[base + 4];
      for (let q = 0; q < 4; q++) {
        const o = base + (q < 2 ? 5 + q : 6 + q) * 4;   // elL 5, haL 6, elR 8, haR 9
        if (data[o] > cx + am) data[o] = cx + am; else if (data[o] < cx - am) data[o] = cx - am;
      }
    }
    boxPoints(base, A, J, c, 1);
    boxPoints(base, A, J, c, 0);
    boxHalf(A, 1, base + 22 * 4);
    boxHalf(A, 0, base + 22 * 4 + 2);
    // head frame in view space
    toView(A, 18, 1, vF); toView(A, 18, 2, vU); toView(A, 9, 0, vR);
    let o = base + 23 * 4;
    data[o] = vF[0]; data[o + 1] = vF[1]; data[o + 2] = vF[2]; data[o + 3] = vF[2] > shape.chinVis ? 1 : 0;
    o = base + 24 * 4;
    data[o] = vU[0]; data[o + 1] = vU[1]; data[o + 2] = vU[2]; data[o + 3] = vR[0] >= 0 ? 1 : -1;
    // face features
    const hx = J[9], hy = J[10], hz = J[11];
    for (let f = 0; f < 4; f++) {
      const lx = feat[f * 3], ly = feat[f * 3 + 1], lz = feat[f * 3 + 2];
      const wx = A[18] * lx + A[19] * ly + A[20] * lz, wy = A[21] * lx + A[22] * ly + A[23] * lz, wz = A[24] * lx + A[25] * ly + A[26] * lz;
      W[0] = hx + wx * rpM; W[1] = hy + wy * rpM; W[2] = hz + wz * rpM; putW(base, 25 + f);
      const nl = Math.sqrt(wx * wx + wy * wy + wz * wz) || 1;
      const nz = (wy * vf.V[1] + wz * vf.V[2]) / nl, ny = (wy * vf.U[1] + wz * vf.U[2]) / nl, nx = wx / nl;
      o = base + (25 + f) * 4;
      data[o + 2] = (f === 3 ? vF[2] > shape.chinVis : nz > shape.featureVis) ? 1 : 0;
      data[o + 3] = nx * light[0] + ny * light[1] + nz * light[2] > shape.eyeLit ? 1 : 0;
    }
    // anchor, ramps, misc, rect
    const ax0 = c.rootPx[0] - cam[0] + shape.rootAnchor_px[0], ay0 = c.rootPx[1] - cam[1] + shape.rootAnchor_px[1];
    o = base + 29 * 4;
    data[o] = ax0; data[o + 1] = ay0; data[o + 2] = c.depthKey; data[o + 3] = c.objId ?? (32 + i);
    const R = c.ramps;
    o = base + 30 * 4;
    data[o] = R.shirt; data[o + 1] = R.shirt2; data[o + 2] = R.shorts; data[o + 3] = R.socks;
    data[o + 4] = R.skin; data[o + 5] = R.hair; data[o + 6] = R.boots; data[o + 7] = R.glove ?? R.skin;
    o = base + 32 * 4;
    data[o] = patternId(c);
    data[o + 1] = hairId(c);
    data[o + 2] = ((c.flags || 0) & 127) + (J[11] >= shape.uprightMinZ_m ? 128 : 0) + faceRampId * 256;   // 128: snap this head (upright)
    data[o + 3] = c.kind === 'keeper' ? 1 : 0;
    // screen rect: bbox of the projected points ± 4 px
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let k = 0; k < 18; k++) {
      const px = data[base + k * 4], py = data[base + k * 4 + 1];
      if (px < x0) x0 = px; if (px > x1) x1 = px; if (py < y0) y0 = py; if (py > y1) y1 = py;
    }
    o = base + 33 * 4;
    data[o] = Math.floor(ax0 + x0 - PAD[0]); data[o + 1] = Math.floor(ay0 + y0 - PAD[1]);
    data[o + 2] = Math.ceil(ax0 + x1 + PAD[0]); data[o + 3] = Math.ceil(ay0 + y1 + PAD[0]);
  }

  const pass = {
    name: 'characters',
    shape,
    setShape,
    setDepthPivot,
    faceRamp,
    /** Light in the figure view frame (for tests / the shadow pass). */
    get light() { return light; },
    /** Number of figures drawn last frame. */
    count: 0,
    /** CPU instance data (QA / shadow pass reuse): INST_W texels × count rows. */
    data,
    draw(fc) {
      const { view, palette, targets } = fc;
      const chars = view.characters;
      const n = chars ? Math.min(chars.length, maxN) : 0;
      pass.count = n;
      if (!n) return;
      faceRamp(palette);
      for (let i = 0; i < n; i++) packOne(i, chars[i], view.camPx);
      tex.update(data);
      prog.use();
      const u = prog.u, s = shape;
      if (view.sun && view.sun !== lastSun) { lastSun = view.sun; light = lightInView(lastSun, depthScale, shape.frontFill); uniDirty = true; }
      if (uniDirty || uniProg !== prog.program || uniW !== targets.gbuf.w || uniH !== targets.gbuf.h) {
        uniDirty = false; uniProg = prog.program; uniW = targets.gbuf.w; uniH = targets.gbuf.h;
        uploadUniforms(u, s, targets);
      }
      bindTexture(gl, 0, tex.tex, u.uInst);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS); gl.depthMask(true);
      gl.disable(gl.BLEND);
      gl.bindVertexArray(vao.value);
      fc.drawArraysInstanced(gl.TRIANGLES, 0, 6, n);
      gl.disable(gl.DEPTH_TEST);
    },
    dispose() { prog.dispose(); tex.dispose(); vao.dispose(); },
  };

  /** Static uniforms (program must be in use). */
  function uploadUniforms(u, s, targets) {
    gl.uniform2f(u.uTarget, targets.gbuf.w, targets.gbuf.h);
    gl.uniform1i(u.uTargetH, targets.gbuf.h);
    gl.uniform3f(u.uLight, light[0], light[1], light[2]);
    gl.uniform4f(u.uSkin, s.skin.ambient, s.skin.kd, s.skin.t0, s.skin.t1);
    gl.uniform2f(u.uKey, KEY_MIN, KEY_MAX);
    gl.uniform4f(u.uHeadS, s.headR, s.headBias, s.chinR, s.chinBias);
    gl.uniform4f(u.uArmS, s.upperArmR, s.foreArmR, s.armBias, s.diamondBias);
    gl.uniform4f(u.uLegS, s.thighR, s.shinR, s.legBias, s.bootR);
    gl.uniform4f(u.uLegT, s.bootBias, s.thighHemT, s.sockT, s.handDiamond);
    gl.uniform4f(u.uBoxS, s.torsoCorner, s.shortsCorner, s.torsoBias, s.shortsBias);
    gl.uniform4f(u.uHairS, s.hairUp, s.hairBack, s.afroGrow, s.hairLongBack);
    gl.uniform4f(u.uPrio, s.prioWeight, s.diamondBelow, s.depthPerPx, s.glove);
    gl.uniform1i(u.uCheck, s.checkSize === 2 ? 2 : 1);
    gl.uniform2f(u.uTaper, s.torsoTaper, s.shortsTaper);
    gl.uniform1f(u.uSock, s.sockPrio);
    gl.uniform4f(u.uHeadSnap, s.headSnap || 0, 0, 0, 0);
    gl.uniform4f(u.uExtra, s.bootStart, s.bootH, s.sockH, s.debugPrim ? 1 : 0);
    gl.uniform2f(u.uHairL, s.hairLit ? s.hairLit.t0 : s.skin.t0, s.hairLit ? s.hairLit.t1 : s.skin.t1);
  }
  return pass;
}

function deepAssign(dst, src) {
  for (const k of Object.keys(src)) {
    if (k.startsWith('_')) continue;
    const v = src[k];
    if (v && typeof v === 'object' && !Array.isArray(v) && dst[k] && typeof dst[k] === 'object') deepAssign(dst[k], v);
    else dst[k] = Array.isArray(v) ? v.slice() : v;
  }
  return dst;
}
