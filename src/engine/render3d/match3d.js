// render3d/match3d.js — opt-in smooth 3D view of the match (`?view=3d`,
// exploration prototype). Draws the SAME RenderView the pixel renderer gets
// (view.characters = the animated CharacterDraws of view/match.js, view.ball,
// view.camPx) plus the live MatchState, at the canvas' native resolution with
// WebGL2: perspective camera, MSAA, sun + sky ambient, a 2048² shadow map.
//
//   const r3 = getMatch3D(glc, T);                 // one per GL context (shared by every match / demo)
//   r3.bind({ setup, mv });                         // per match: kit colours, looks
//   r3.frame(view, { state, prev, alpha, layer, palette, layout, replay });
//   r3.mode / r3.setMode('tv'|'top'|'low')          // key C cycles (window keydown)
//
// What is drawn (all procedural, "rendered, not stamped"):
//   pitch     one ground quad; stripes, line markings (pitch.js metres), run-off and
//             concourse computed in the fragment shader (analytic distances, fwidth AA)
//   stadium   advertising boards (plain colour blocks, no brands) and four sloped stands
//             with a hashed crowd; back faces culled so a near stand never blocks the view
//   goals     posts / bar / frame as capsules, the net as a blended procedural grid
//   figures   (model v1) ~23 capsules per CharacterDraw around the 16-joint skeleton (FK + IK already
//             done by the match view): torso, limbs, head, hair by look.hairStyle, eyes,
//             boots; colours from data/teams.json (kit hex, GK kit), skin / hair from look
//             (model v2, `&model=v2` or r3.setModel('v2')) the shared v2 body: ~38 ellipsoid-capped
//             tapered capsules per figure from engine/model/body-v2.js (data/model/body-v2.json, the
//             same definition the v2 pixel pass draws): shaped torso, deltoids, sleeves, flared shorts,
//             socks, boots with sole + toe cap, mitts / gloves, neck, jaw, hair volumes per style
//   ball      shaded sphere with a panel pattern turned by view.ball.rot
//   markers   P1 / P2 controlled player: ground ring + cone over the head (replaces the
//             pixel HUD markers, which are anchored to pixel projections)
//   HUD       the existing pixel HUD layer (indexed, palette) composited at the layout's
//             integer scale on top, so menus / pause / banners work unchanged
//
// Render space is right-handed: X = world x, Y = −world y, Z = up (gl3d.js).
// Presentation only: reads the view / state, never writes them; the sim is untouched.

import { createProgram } from '../gl/program.js';
import { createDataTexture, bindTexture } from '../gl/target.js';
import { perspective, ortho, lookAt, mul, capsuleMesh, meshBuilder, createMsaaTarget, createShadowMap } from './gl3d.js';
import { bodyDef, createBodyBuilder, PF as BPF, MAXP as BMAXP, TARGET as BTARGET, MAT as BMAT, HAIR_IDS } from '../model/body-v2.js';
import { SX, SY, WIDTH, LENGTH, CX, CY, GOAL, PENALTY_BOX, GOAL_AREA, PENALTY_SPOT_DIST, CENTRE_CIRCLE_R, PLAYER_SCALE } from '../../game/pitch.js';

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------
const CAPSULE_VS = `
layout(location = 0) in vec4 aOff;     // unit-sphere offset (z = along the axis), w = end (0 = A, 1 = B)
layout(location = 1) in vec3 iA;
layout(location = 2) in vec3 iB;
layout(location = 3) in vec4 iR;       // r0, r1, sx (across U), sy (across V)
layout(location = 4) in vec3 iU;       // side hint
layout(location = 5) in vec4 iCol;     // rgb (sRGB 0..1), material
layout(location = 6) in vec3 iC2;      // second kit colour (patterns)
layout(location = 7) in vec2 iE;       // end-cap scale along the axis at A / B (1 = hemisphere; model v2 flat hems)
uniform mat4 uVP;
out vec3 vP; out vec3 vN; out vec3 vCol; out vec3 vC2; out vec4 vLoc; flat out int vMat;
void main() {
  vec3 d = iB - iA; float L = length(d);
  vec3 W = L > 1e-5 ? d / L : vec3(0.0, 0.0, 1.0);
  vec3 h = iU - W * dot(iU, W);
  if (dot(h, h) < 1e-6) h = abs(W.z) < 0.9 ? cross(W, vec3(0.0, 0.0, 1.0)) : cross(W, vec3(0.0, 1.0, 0.0));
  vec3 U = normalize(h), V = cross(W, U);
  float r = mix(iR.x, iR.y, aOff.w);
  vec3 c = mix(iA, iB, aOff.w);
  float e = max(mix(iE.x, iE.y, aOff.w), 1e-3);
  vP = c + (U * aOff.x * iR.z + V * aOff.y * iR.w + W * aOff.z * e) * r;
  vN = normalize(U * aOff.x / iR.z + V * aOff.y / iR.w + W * aOff.z / e);
  vCol = iCol.rgb; vC2 = iC2; vMat = int(iCol.a + 0.5); vLoc = aOff;
  gl_Position = uVP * vec4(vP, 1.0);
}`;

const STATIC_VS = `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec3 aCol;
layout(location = 3) in float aMat;
uniform mat4 uVP;
out vec3 vP; out vec3 vN; out vec3 vCol; out vec3 vC2; out vec4 vLoc; flat out int vMat;
void main() {
  vP = aPos; vN = aNor; vCol = aCol; vC2 = aCol; vMat = int(aMat + 0.5); vLoc = vec4(0.0);
  gl_Position = uVP * vec4(aPos, 1.0);
}`;

const DEPTH_FS = `out vec4 o; void main() { o = vec4(1.0); }`;

const SHADE_FS = `
precision highp sampler2DShadow;
in vec3 vP; in vec3 vN; in vec3 vCol; in vec3 vC2; in vec4 vLoc; flat in int vMat;
uniform vec3 uSun;            // toward the sun (render space)
uniform vec3 uEye;
uniform mat4 uLightVP;
uniform sampler2DShadow uShadow;
uniform float uShadowTexel;
uniform vec4 uPitch;          // WIDTH, LENGTH, CX, CY (world metres)
uniform vec4 uBox;            // penalty box half width, depth, goal area half width, depth
uniform vec4 uMisc;           // penalty spot distance, centre circle r, run-off x, run-off y
uniform vec4 uBallQ;          // ball orientation (body → world) w, x, y, z (world axes)
uniform vec3 uFog;
uniform int uSurf3;           // U11 surface (0 normal, 1 wet, 2 snow, 3 dry, 4 muddy)
out vec4 o;

vec3 lin(vec3 c) { return c * c * (0.3 + 0.7 * c); }            // cheap sRGB → linear
float hash(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float shadowAt(vec3 p, vec3 n) {
  vec4 q = uLightVP * vec4(p + n * 0.03, 1.0);
  vec3 s = q.xyz / q.w * 0.5 + 0.5;
  if (s.x < 0.0 || s.y < 0.0 || s.x > 1.0 || s.y > 1.0 || s.z > 1.0) return 1.0;
  float sum = 0.0;                                             // 4 bilinear-PCF taps
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i & 1), float(i >> 1)) - 0.5;
    sum += texture(uShadow, vec3(s.xy + o * 1.5 * uShadowTexel, s.z - 0.0008));
  }
  return sum * 0.25;
}
float seg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a; float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}
// distance to the nearest line marking (world metres; the two halves mirror)
float markings(vec2 p) {
  float W = uPitch.x, L = uPitch.y, cx = uPitch.z, cy = uPitch.w;
  vec2 q = vec2(p.x, min(p.y, L - p.y));
  float d = 1e9;
  d = min(d, seg(q, vec2(0.0, 0.0), vec2(W, 0.0)));            // goal line
  d = min(d, seg(q, vec2(0.0, 0.0), vec2(0.0, cy)));           // touchlines
  d = min(d, seg(q, vec2(W, 0.0), vec2(W, cy)));
  d = min(d, seg(p, vec2(0.0, cy), vec2(W, cy)));              // halfway
  d = min(d, abs(length(p - vec2(cx, cy)) - uMisc.y));         // centre circle
  float bw = uBox.x, bd = uBox.y, gw = uBox.z, gd = uBox.w;
  if (q.y > bd + uMisc.y + 1.0) return d;                      // nothing else this far from a goal line
  d = min(d, seg(q, vec2(cx - bw, 0.0), vec2(cx - bw, bd)));
  d = min(d, seg(q, vec2(cx - bw, bd), vec2(cx + bw, bd)));
  d = min(d, seg(q, vec2(cx + bw, bd), vec2(cx + bw, 0.0)));
  d = min(d, seg(q, vec2(cx - gw, 0.0), vec2(cx - gw, gd)));
  d = min(d, seg(q, vec2(cx - gw, gd), vec2(cx + gw, gd)));
  d = min(d, seg(q, vec2(cx + gw, gd), vec2(cx + gw, 0.0)));
  vec2 spot = vec2(cx, uMisc.x);
  if (q.y > bd) d = min(d, abs(length(q - spot) - uMisc.y));   // the D
  if (q.y >= 0.0 && q.x >= 0.0 && q.x <= W) {                  // corner arcs
    d = min(d, abs(length(q) - 1.0));
    d = min(d, abs(length(q - vec2(W, 0.0)) - 1.0));
  }
  d = min(d, max(length(q - spot) - 0.2, 0.0) + 0.0);          // penalty spot (disc)
  d = min(d, max(length(p - vec2(cx, cy)) - 0.25, 0.0));       // centre spot
  return d;
}
vec3 pitchColour(vec3 P, out float rough) {
  vec2 p = vec2(P.x, -P.y);
  float W = uPitch.x, L = uPitch.y;
  bool inRun = p.x > -uMisc.z && p.x < W + uMisc.z && p.y > -uMisc.w && p.y < L + uMisc.w;
  rough = 1.0;
  if (!inRun) {
    float n = noise(p * 0.7) * 0.06;
    return vec3(0.42, 0.42, 0.44) + n;                            // concourse
  }
  float n = noise(p * 0.35) * 0.5 + noise(p * 2.3) * 0.5;
  bool inPitch = p.x >= 0.0 && p.x <= W && p.y >= 0.0 && p.y <= L;
  float band = floor(p.y / (L / 18.0));
  float stripe = inPitch ? mod(band, 2.0) : 0.5;
  vec3 g = mix(vec3(0.33, 0.56, 0.19), vec3(0.28, 0.50, 0.16), stripe);
  if (!inPitch) g = vec3(0.27, 0.48, 0.17);
  g *= 0.93 + 0.12 * n;
  // U11 surface tint (pixel view: render/passes/pitch.js patches)
  vec3 lineC = vec3(0.93, 0.95, 0.92);
  if (uSurf3 == 1) { g *= vec3(0.7, 0.85, 0.8); if (noise(p * 0.12) > 0.72) g = vec3(0.16, 0.3, 0.33); rough = 0.35; }
  else if (uSurf3 == 2) { float m = noise(p * 0.3); g = m > 0.9 ? g : mix(vec3(0.82, 0.86, 0.94), vec3(0.62, 0.68, 0.78), smoothstep(0.6, 0.8, m)); lineC = vec3(0.15, 0.3, 0.75); }
  else if (uSurf3 == 3) { g = mix(g, vec3(0.62, 0.58, 0.25), 0.6); if (noise(p * 0.14) > 0.72) g = vec3(0.62, 0.46, 0.26); }
  else if (uSurf3 == 4) { vec2 dc = (p - vec2(uPitch.z, uPitch.w)) / 7.0; vec2 dg = vec2(p.x - uPitch.z, min(p.y, L - p.y) - 5.0) / vec2(11.0, 7.0);
    if (min(dot(dc, dc), dot(dg, dg)) + (noise(p * 0.6) - 0.5) * 0.6 < 1.0) g = vec3(0.36, 0.24, 0.12); else g *= vec3(0.85, 0.85, 0.7); }
  float d = markings(p);
  float aa = max(fwidth(p.x), fwidth(p.y)) * 0.9 + 1e-4;
  float line = 1.0 - smoothstep(0.065 - aa, 0.065 + aa, d);
  return mix(g, lineC, line * 0.95);
}
vec3 crowd(vec3 P) {
  // seats on a 0.55 m × 0.45 m grid along the stand (the axis with the larger extent)
  float along = abs(vN.x) > abs(vN.y) ? P.y : P.x;
  vec2 cell = floor(vec2(along / 0.55, P.z / 0.42));
  float h = hash(cell), h2 = hash(cell + 17.3);
  vec3 seat = vec3(0.16, 0.18, 0.24);
  if (h > 0.82) return seat;
  vec3 shirt = h2 < 0.25 ? vec3(0.85, 0.85, 0.85) : h2 < 0.45 ? vec3(0.75, 0.15, 0.12) : h2 < 0.6 ? vec3(0.15, 0.25, 0.65)
    : h2 < 0.75 ? vec3(0.9, 0.75, 0.2) : vec3(0.2 + 0.3 * h, 0.2 + 0.2 * h2, 0.2);
  vec2 f = fract(vec2(along / 0.55, P.z / 0.42));
  bool head = length((f - vec2(0.5, 0.78)) * vec2(1.0, 1.3)) < 0.22;
  vec3 skin = vec3(0.8, 0.6, 0.45) * (0.6 + 0.4 * h2);
  return head ? skin : (f.y < 0.62 && abs(f.x - 0.5) < 0.36 ? shirt : seat);
}
vec4 qmulv(vec4 q, vec3 v) { // rotate v by conj(q) (world → ball body)
  vec3 u = -q.yzw; float s = q.x;
  return vec4(2.0 * dot(u, v) * u + (s * s - dot(u, u)) * v + 2.0 * s * cross(u, v), 0.0);
}
float ballPattern(vec3 n) {
  vec3 w = vec3(n.x, -n.y, n.z);              // render → world axes
  vec3 b = qmulv(uBallQ, w).xyz;
  const float t = 0.5257311, s = 0.8506508;   // icosahedron vertices = pentagon centres
  vec3 v[6] = vec3[6](vec3(0.0, t, s), vec3(0.0, -t, s), vec3(t, s, 0.0), vec3(-t, s, 0.0), vec3(s, 0.0, t), vec3(s, 0.0, -t));
  float m = 0.0;
  for (int i = 0; i < 6; i++) m = max(m, abs(dot(b, v[i])));
  return smoothstep(0.90, 0.92, m);
}
void main() {
  vec3 N = normalize(vN);
  if (!gl_FrontFacing && vMat >= 10) N = -N;
  vec3 base = vCol; float spec = 0.08, shin = 24.0, alpha = 1.0, rough = 1.0;
  if (vMat == 2) { o = vec4(vCol, 1.0); return; }               // unlit marker
  if (vMat == 7) { if (length(vLoc.yz) < 0.72) discard; o = vec4(vCol, 1.0); return; }   // unlit ring
  if (vMat == 1) { base = mix(vec3(0.95), vec3(0.08), ballPattern(N)); spec = 0.35; shin = 40.0; }
  else if (vMat >= 4 && vMat <= 6) {                            // shirt patterns (local capsule coords)
    float ang = atan(vLoc.y, vLoc.x) / 6.2831853 + 0.5;
    float aa = fwidth(ang) + 1e-3;
    float st = smoothstep(0.5 - aa * 8.0, 0.5 + aa * 8.0, abs(fract(ang * 7.0) - 0.5) * 2.0);
    float t = 0.0;
    if (vMat == 4) t = st;
    else if (vMat == 5) t = abs(st - step(0.5, fract(vP.z / 0.16)));
    else t = 1.0 - smoothstep(0.18, 0.24, abs(vLoc.x * 0.8 + (vLoc.z + vLoc.w * 2.0 - 1.0) * 0.55));
    base = mix(vCol, vC2, t);
  }
  else if (vMat == 3) { spec = 0.5; shin = 50.0; }
  else if (vMat == 10) { base = pitchColour(vP, rough); spec = 0.03; }
  else if (vMat == 11) { base = crowd(vP); spec = 0.0; }
  else if (vMat == 12) {
    float k = floor((abs(vN.x) > 0.5 ? -vP.y : vP.x) / 7.0);
    float h = hash(vec2(k, 3.0));
    base = h < 0.33 ? vec3(0.1, 0.25, 0.7) : h < 0.66 ? vec3(0.85, 0.85, 0.85) : vec3(0.75, 0.1, 0.1);
    if (fract(vP.z / 0.9) > 0.45 && fract(vP.z / 0.9) < 0.6) base = mix(base, vec3(1.0), 0.6);
    spec = 0.2;
  } else if (vMat == 13) {
    vec3 a = abs(N);
    vec3 g = abs(fract(vP / 0.14) - 0.5) * 0.14;               // distance to the grid lines (m)
    vec3 fw = fwidth(vP) + 1e-4;
    vec3 c = 1.0 - smoothstep(vec3(0.008), vec3(0.008) + fw, g);
    float w0 = a.x > 0.5 ? max(c.y, c.z) : a.y > 0.5 ? max(c.x, c.z) : max(c.x, c.y);
    alpha = w0 * 0.85;
    if (alpha < 0.02) discard;
    base = vec3(0.95);
  }
  vec3 alb = lin(base);
  float ndl = max(dot(N, uSun), 0.0);
  float sh = ndl > 0.0 ? shadowAt(vP, N) : 0.0;
  if (vMat == 13) sh = 1.0;
  vec3 sky = vec3(0.55, 0.65, 0.85), grd = vec3(0.30, 0.35, 0.22);
  vec3 amb = mix(grd, sky, N.z * 0.5 + 0.5) * 0.55;
  vec3 V = normalize(uEye - vP), H = normalize(V + uSun);
  float sp = pow(max(dot(N, H), 0.0), shin) * spec * sh;
  vec3 c = alb * (amb + vec3(1.0, 0.95, 0.85) * 1.35 * ndl * sh) + sp;
  // rim light for figure readability against the grass
  if (vMat < 10) c += alb * 0.25 * pow(1.0 - max(dot(N, V), 0.0), 3.0);
  float fogD = length(uEye - vP);
  c = mix(c, lin(uFog), clamp((fogD - 120.0) / 400.0, 0.0, 0.6));
  c = c / (1.0 + c * 0.15);                                     // soft shoulder
  o = vec4(sqrt(c), alpha);
}`;

/** U11: view.pitch.type → uSurf3. */
const SURF3 = { normal: 0, wet: 1, snow: 2, hard: 3, muddy: 4 };

const COMPOSITE_FS = `
uniform sampler2D uScene;
uniform vec2 uSize;
uniform vec4 uWx;             // U11: grade (light multiplier), particle kind (1 rain, 2 snow), density, time (frames)
uniform vec2 uWxDrift;
out vec4 o;
float h1(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 c = texture(uScene, uv).rgb;
  vec2 d = uv - 0.5;
  c *= 1.0 - 0.22 * dot(d, d) * 1.6;                            // light vignette
  c *= uWx.x;
  if (uWx.y > 0.5) {                                             // screen-space rain streaks / snowflakes
    vec2 px = gl_FragCoord.xy / max(1.0, uSize.y / 360.0);
    if (uWx.y < 1.5) {
      float u = px.x + px.y * uWxDrift.x * 0.15, lane = floor(u / 4.0);
      float hh = h1(vec2(lane, 3.0));
      float y = px.y + uWx.w * 9.0 + hh * 300.0, m = mod(y, 70.0);
      if (hh < uWx.z && abs(fract(u / 4.0) - 0.5) < 0.2 && m < 10.0) c = mix(c, vec3(0.8, 0.86, 0.95), 0.55);
    } else {
      vec2 q = px + vec2(-uWxDrift.x * uWx.w, uWx.w * 0.8);
      vec2 cell = floor(q / 14.0), f = fract(q / 14.0) - vec2(h1(cell), h1(cell + 7.0)) * 0.6 - 0.2;
      if (h1(cell + 3.0) < uWx.z && dot(f, f) < 0.006) c = vec3(0.95);
    }
  }
  o = vec4(c, 1.0);
}`;

const HUD_FS = `
uniform highp usampler2D uLayer;
uniform sampler2D uPal;
uniform ivec4 uRect;          // layout x, y (top-left), scale, canvas h
uniform ivec2 uFrame;
uniform int uDim;
out vec4 o;
void main() {
  ivec2 f = ivec2(gl_FragCoord.xy);
  ivec2 s = ivec2((f.x - uRect.x) / uRect.z, (uRect.w - 1 - f.y - uRect.y) / uRect.z);
  bool inF = s.x >= 0 && s.y >= 0 && s.x < uFrame.x && s.y < uFrame.y && f.x >= uRect.x && (uRect.w - 1 - f.y) >= uRect.y;
  uint v = inF ? texelFetch(uLayer, s, 0).r : 0u;
  if (v == 255u) discard;
  if (v == 0u) { if (uDim == 0) discard; o = vec4(0.0, 0.0, 0.0, 0.5); return; }
  o = vec4(texelFetch(uPal, ivec2(int(v) - 1, 0), 0).rgb, 1.0);
}`;

// ---------------------------------------------------------------------------
// Colours
// ---------------------------------------------------------------------------
const hex = (h, fb = [0.5, 0.5, 0.5]) => {
  if (typeof h !== 'string' || !/^#?[0-9a-f]{6}$/i.test(h)) return fb;
  const n = parseInt(h.replace('#', ''), 16);
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};
const rgb = (r, g, b) => [r / 255, g / 255, b / 255];
/** Natural skin tones for look.skin 0..4 (the pixel ramps are stylised for the 11-colour look). */
const SKIN = [rgb(236, 190, 156), rgb(214, 158, 116), rgb(178, 122, 82), rgb(128, 84, 54), rgb(90, 58, 38)];
const HAIR = { black: rgb(28, 22, 20), darkbrown: rgb(60, 38, 24), brown: rgb(104, 66, 36), ginger: rgb(176, 86, 34),
  red: rgb(150, 50, 25), blond: rgb(222, 190, 110), grey: rgb(160, 160, 160) };
const BOOTS = rgb(24, 24, 28), SOLE = rgb(70, 70, 74), WHITE = [0.96, 0.96, 0.96];
const MARK = [rgb(250, 230, 60), rgb(60, 230, 250)];     // P1 yellow, P2 cyan (hud.md slots)

/** Camera presets: elevation (deg), distance (m), vertical fov (deg), look-ahead along −y (m). */
export const CAMERAS = {
  tv: { el: 36, dist: 44, fov: 30, label: 'TV' },
  top: { el: 72, dist: 46, fov: 30, label: 'TOP' },
  low: { el: 17, dist: 30, fov: 40, label: 'LOW' },
};
const MODE_ORDER = ['tv', 'top', 'low'];
const PATTERN_MAT = { vstripes: 4, checks: 5, sash: 6 };

const FLOATS = 22;            // capsule instance stride (floats)
const MAX_CAPS = 1400;

const instances = new WeakMap();

/** The shared 3D renderer of a GL context (created on first use). */
export function getMatch3D(glc, T) {
  let r = instances.get(glc);
  if (!r) { r = createMatch3D(glc, T); instances.set(glc, r); }
  return r;
}

export function createMatch3D(glc, T, opts = {}) {
  const gl = glc.gl;
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  const resScale = Math.max(0.25, Math.min(2, Number(q.get('r3scale')) || opts.resScale || 1));
  const figScale = Number(q.get('r3fig')) || opts.figScale || 1.12;   // 3D figure height × the rig (1.79 m)
  const samples = q.has('r3msaa') ? Number(q.get('r3msaa')) | 0 : 4;
  const shadowSize = Number(q.get('r3shadow')) || 2048;
  // character model: v1 (default capsules) or v2 (the shared body definition, needs bodyDef() loaded)
  let model = (opts.model || q.get('model')) !== 'v1' && bodyDef() ? 'v2' : 'v1';
  let bodyB = null;
  const bPrims = new Float32Array(BMAXP * BPF);
  const bLook = { keeper: false, sleeves: false, hair: 0 };

  const progShade = createProgram(glc, { name: 'r3-capsule', vs: CAPSULE_VS, fs: SHADE_FS });
  const progStatic = createProgram(glc, { name: 'r3-static', vs: STATIC_VS, fs: SHADE_FS });
  const progDepth = createProgram(glc, { name: 'r3-capsule-depth', vs: CAPSULE_VS, fs: DEPTH_FS });
  const progComp = createProgram(glc, { name: 'r3-composite', fs: COMPOSITE_FS });
  const progHud = createProgram(glc, { name: 'r3-hud', fs: HUD_FS });
  const palData = new Uint8Array(256 * 4);
  const palTex = createDataTexture(glc, { name: 'r3-pal', w: 256, h: 1, format: 'rgba8', data: palData });
  let layerTex = null, layerVer = -1, layerRef = null, palVer = -1;

  const capMesh = capsuleMesh(12, 4);
  const inst = new Float32Array(MAX_CAPS * FLOATS);
  let nCaps = 0;
  const G = { capVao: null, capVbo: null, capIbo: null, instVbo: null, statVao: null, statVbo: null, statN: 0,
    netVao: null, netVbo: null, netN: 0, emptyVao: null, pitchKey: '' };
  const msaa = createMsaaTarget(gl, samples);
  const shadow = createShadowMap(gl, shadowSize);

  function buildCapsule() {
    G.capVao = gl.createVertexArray();
    gl.bindVertexArray(G.capVao);
    G.capVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, G.capVbo);
    gl.bufferData(gl.ARRAY_BUFFER, capMesh.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 16, 0);
    G.capIbo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, G.capIbo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, capMesh.idx, gl.STATIC_DRAW);
    G.instVbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, G.instVbo);
    gl.bufferData(gl.ARRAY_BUFFER, inst.byteLength, gl.DYNAMIC_DRAW);
    const st = FLOATS * 4;
    const attr = (loc, n, off) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, st, off * 4); gl.vertexAttribDivisor(loc, 1); };
    attr(1, 3, 0); attr(2, 3, 3); attr(3, 4, 6); attr(4, 3, 10); attr(5, 4, 13); attr(6, 3, 17); attr(7, 2, 20);
    gl.bindVertexArray(null);
    G.emptyVao = gl.createVertexArray();
  }
  function staticVao(data) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    const st = 40;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, st, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, st, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, st, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 1, gl.FLOAT, false, st, 36);
    gl.bindVertexArray(null);
    return { vao, vbo };
  }

  // ---- static stadium (rebuilt when the pitch size changes: pitch presets)
  const RUN_X = 7, RUN_Y = 9;
  function buildStatic() {
    const key = `${WIDTH}x${LENGTH}`;
    if (G.statVao && G.pitchKey === key) return;
    if (G.statVao) { gl.deleteVertexArray(G.statVao); gl.deleteBuffer(G.statVbo); gl.deleteVertexArray(G.netVao); gl.deleteBuffer(G.netVbo); }
    G.pitchKey = key;
    const W = WIDTH, L = LENGTH, E = 90;
    const mb = meshBuilder();
    // ground (render Y = −world y)
    mb.quad([-E, -(L + E), 0], [W + E, -(L + E), 0], [W + E, E, 0], [-E, E, 0], [0, 0, 0], 10);
    // boards: 0.9 m tall, 0.25 m thick, around the run-off
    const bx0 = -RUN_X, bx1 = W + RUN_X, by0 = -RUN_Y, by1 = L + RUN_Y, bh = 0.9, t = 0.25;
    mb.box(bx0 - t, -by1, 0, bx0, -by0, bh, [1, 1, 1], 12);
    mb.box(bx1, -by1, 0, bx1 + t, -by0, bh, [1, 1, 1], 12);
    mb.box(bx0, -by0, 0, bx1, -by0 + t, bh, [1, 1, 1], 12);   // top end (world y < 0)
    mb.box(bx0, -by1 - t, 0, bx1, -by1, bh, [1, 1, 1], 12);   // bottom end
    // stands: front wall + slope, facing the pitch (culled from behind)
    const centre = [W / 2, -L / 2, 0];
    const facing = (a, b, c, d, col, mat) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], wx = c[0] - a[0], wy = c[1] - a[1], wz = c[2] - a[2];
      const n = [uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx];
      const m = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
      const toC = [centre[0] - m[0], centre[1] - m[1], 12 - m[2]];
      if (n[0] * toC[0] + n[1] * toC[1] + n[2] * toC[2] < 0) mb.quad(d, c, b, a, col, mat); else mb.quad(a, b, c, d, col, mat);
    };
    const gap = 4, wallH = 2.2, depth = 32, topZ = 19;
    const grey = [0.55, 0.56, 0.6];
    // side stands (x < 0, x > W), run along y
    for (const side of [0, 1]) {
      const sgn = side ? 1 : -1, x0 = side ? bx1 + gap : bx0 - gap, x1 = x0 + sgn * depth;
      const ya = -(by0 - 6), yb = -(by1 + 6);
      facing([x0, ya, 0], [x0, yb, 0], [x0, yb, wallH], [x0, ya, wallH], grey, 14);
      facing([x0, ya, wallH], [x0, yb, wallH], [x1, yb, topZ], [x1, ya, topZ], [1, 1, 1], 11);
      facing([x1, ya, topZ], [x1, yb, topZ], [x1, yb, topZ + 4], [x1, ya, topZ + 4], grey, 14);
    }
    for (const end of [0, 1]) {
      const sgn = end ? -1 : 1, y0 = end ? -(by1 + gap) : -(by0 - gap), y1 = y0 + sgn * depth;
      const xa = bx0 - 6, xb = bx1 + 6;
      facing([xa, y0, 0], [xb, y0, 0], [xb, y0, wallH], [xa, y0, wallH], grey, 14);
      facing([xa, y0, wallH], [xb, y0, wallH], [xb, y1, topZ], [xa, y1, topZ], [1, 1, 1], 11);
      facing([xa, y1, topZ], [xb, y1, topZ], [xb, y1, topZ + 4], [xa, y1, topZ + 4], grey, 14);
    }
    const s = staticVao(mb.data());
    G.statVao = s.vao; G.statVbo = s.vbo; G.statN = mb.count;
    // nets
    const nb = meshBuilder();
    const gx0 = CX - GOAL.halfWidth - GOAL.postRadius, gx1 = CX + GOAL.halfWidth + GOAL.postRadius;
    const cz = GOAL.crossbarZ, bz = GOAL.backBarZ, gd = GOAL.depth;
    for (const end of [0, 1]) {
      const yl = end ? L : 0, yb = end ? L + gd : -gd;
      const Y = (y) => -y;
      nb.quad([gx0, Y(yb), 0], [gx1, Y(yb), 0], [gx1, Y(yb), bz], [gx0, Y(yb), bz], WHITE, 13);
      nb.quad([gx0, Y(yl), cz], [gx1, Y(yl), cz], [gx1, Y(yb), bz], [gx0, Y(yb), bz], WHITE, 13);
      for (const x of [gx0, gx1]) nb.quad([x, Y(yl), 0], [x, Y(yb), 0], [x, Y(yb), bz], [x, Y(yl), cz], WHITE, 13);
    }
    const n = staticVao(nb.data());
    G.netVao = n.vao; G.netVbo = n.vbo; G.netN = nb.count;
  }

  function build() {
    buildCapsule();
    G.statVao = null; G.pitchKey = '';
    buildStatic();
  }
  build();
  glc.onRestore?.(() => { msaa.invalidate(); shadow.build(); G.statVao = null; build(); });

  // ---- per-match data
  let bound = { setup: null, mv: null, kits: [] };
  const faceS = new Float64Array(24), faceInit = new Uint8Array(24);
  function bind({ setup, mv }) {
    const teams = setup?.teams || [];
    const kitNames = mv?.kits || setup?.kits || ['home', 'home'];
    const kits = [0, 1].map((t) => {
      const team = teams[t] || {};
      const k = team.kits?.[kitNames[t]] || team.kits?.home || {};
      const gk = team.gk || {};
      return {
        out: { pattern: k.pattern || 'plain', shirt: hex(k.shirt || k.q12?.shirt), shirt2: hex(k.shirt2 || k.q12?.shirt2), shorts: hex(k.shorts || k.q12?.shorts), socks: hex(k.socks || k.q12?.socks) },
        gk: { shirt: hex(gk.shirt || gk.q12, rgb(48, 160, 48)), shorts: hex(gk.shorts, [0.05, 0.05, 0.05]), socks: hex(gk.socks || gk.shirt, rgb(48, 160, 48)), glove: rgb(230, 230, 230) },
      };
    });
    bound = { setup, mv, kits };
    faceInit.fill(0);
  }

  // ---- camera
  let mode = CAMERAS[q.get('cam')] ? q.get('cam') : 'tv';
  const tgt = [0, 0], cam = { eye: [0, 0, 0], at: [0, 0, 0], init: false, last: 0 };
  const V = new Float32Array(16), P = new Float32Array(16), VP = new Float32Array(16);
  const LV = new Float32Array(16), LP = new Float32Array(16), LVP = new Float32Array(16);
  const UP = [0, 0, 1];
  const sunW = T?.render?.light?.sunDir || [-0.55, -0.21, 1];
  // a slightly lower sun than the pixel look's (longer, readable shadows), same azimuth
  const sun = (() => { const v = [sunW[0], -sunW[1], sunW[2] * 0.75]; const l = Math.hypot(...v); return v.map((c) => c / l); })();

  function setMode(m) { if (CAMERAS[m]) { mode = m; } return mode; }
  if (typeof window !== 'undefined') {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyC' && !e.repeat && !e.ctrlKey && !e.metaKey) setMode(MODE_ORDER[(MODE_ORDER.indexOf(mode) + 1) % MODE_ORDER.length]);
    });
  }

  // ---- instance writer
  function cap(ax, ay, az, bx, by, bz, r0, r1, sx, sy, ux, uy, uz, col, mat, col2 = null, ea = 1, eb = 1) {
    if (nCaps >= MAX_CAPS) return;
    const o = nCaps++ * FLOATS;
    inst[o] = ax; inst[o + 1] = -ay; inst[o + 2] = az;           // world → render (Y = −y)
    inst[o + 3] = bx; inst[o + 4] = -by; inst[o + 5] = bz;
    inst[o + 6] = r0; inst[o + 7] = r1; inst[o + 8] = sx; inst[o + 9] = sy;
    inst[o + 10] = ux; inst[o + 11] = -uy; inst[o + 12] = uz;
    inst[o + 13] = col[0]; inst[o + 14] = col[1]; inst[o + 15] = col[2]; inst[o + 16] = mat;
    const c2 = col2 || col;
    inst[o + 17] = c2[0]; inst[o + 18] = c2[1]; inst[o + 19] = c2[2];
    inst[o + 20] = ea; inst[o + 21] = eb;
  }
  const sphere = (x, y, z, r, col, mat = 0) => cap(x, y, z, x, y, z, r, r, 1, 1, 1, 0, 0, col, mat);

  // joints of the current figure in world metres (absolute)
  const JX = new Float64Array(18), JY = new Float64Array(18), JZ = new Float64Array(18);
  const lerp3 = (a, b, t, o) => { o[0] = JX[a] + (JX[b] - JX[a]) * t; o[1] = JY[a] + (JY[b] - JY[a]) * t; o[2] = JZ[a] + (JZ[b] - JZ[a]) * t; return o; };
  const TA = [0, 0, 0], TB = [0, 0, 0];
  const limb = (a, b, r0, r1, col, ta = 0, tb = 1) => {
    lerp3(a, b, ta, TA); lerp3(a, b, tb, TB);
    cap(TA[0], TA[1], TA[2], TB[0], TB[1], TB[2], r0, r1, 1, 1, 0, 0, 1, col, 0);
  };

  /** Emit one figure. d = CharacterDraw; (rx, ry) world root (m); dyaw extra yaw (rad). */
  function emitFigure(d, rx, ry, dyaw, cols, skin, hair, style) {
    const J = d.joints, A = d.axes;
    const k = figScale / (PLAYER_SCALE || 1);
    const c = Math.cos(dyaw), s = Math.sin(dyaw);
    for (let i = 0; i < 18; i++) {
      const x = J[i * 3] * k, y = J[i * 3 + 1] * k;
      JX[i] = rx + x * c - y * s; JY[i] = ry + x * s + y * c; JZ[i] = J[i * 3 + 2] * k;
    }
    const f = figScale;
    // rotate an axes column (world) by dyaw
    const col = (m, cI, out) => { const x = A[m * 9 + cI], y = A[m * 9 + 3 + cI]; out[0] = x * c - y * s; out[1] = x * s + y * c; out[2] = A[m * 9 + 6 + cI]; return out; };
    const R = col(1, 0, [0, 0, 0]);                    // spine right
    const HF = col(2, 1, [0, 0, 0]), HU = col(2, 2, [0, 0, 0]), HR = col(2, 0, [0, 0, 0]);
    // torso: pelvis → neck, flattened front-to-back
    lerp3(0, 2, 0.22, TA); lerp3(0, 2, 0.74, TB);
    cap(TA[0], TA[1], TA[2], TB[0], TB[1], TB[2], 0.15 * f, 0.175 * f, 1.3, 0.78, R[0], R[1], R[2], cols.shirt, PATTERN_MAT[cols.pattern] || 0, cols.shirt2);
    // shoulders (pulled in a little: the rig's shoulders are toy-wide)
    const mx = (JX[4] + JX[7]) / 2, my = (JY[4] + JY[7]) / 2, mz = (JZ[4] + JZ[7]) / 2;
    const pin = 0.82;
    const sLx = mx + (JX[4] - mx) * pin, sLy = my + (JY[4] - my) * pin, sRx = mx + (JX[7] - mx) * pin, sRy = my + (JY[7] - my) * pin;
    cap(sLx, sLy, mz - 0.02, sRx, sRy, mz - 0.02, 0.095 * f, 0.095 * f, 1, 0.9, 0, 0, 1, cols.shirt, 0);
    // arms (upper: sleeve; forearm: skin, keeper long sleeves)
    for (const [sh, el, ha, sx, sy] of [[4, 5, 6, sLx, sLy], [7, 8, 9, sRx, sRy]]) {
      cap(sx, sy, JZ[sh] - 0.02, JX[el], JY[el], JZ[el], 0.07 * f, 0.06 * f, 1, 1, 0, 0, 1, cols.pattern === 'sleeves' ? cols.shirt2 : cols.shirt, 0);
      cap(JX[el], JY[el], JZ[el], JX[ha], JY[ha], JZ[ha], 0.055 * f, 0.048 * f, 1, 1, 0, 0, 1, cols.keeper ? cols.shirt : skin, 0);
      sphere(JX[ha], JY[ha], JZ[ha], (cols.keeper ? 0.085 : 0.058) * f, cols.keeper ? cols.glove : skin);
    }
    // neck + head
    limb(2, 3, 0.06 * f, 0.06 * f, skin, 0, 0.55);
    const hr = 0.165 * f;
    const hx = JX[3], hy = JY[3], hz = JZ[3] - 0.03 * f;
    sphere(hx, hy, hz, hr, skin);
    // hair (by style)
    if (style !== 'bald') {
      const big = style === 'afro' ? 1.32 : style === 'curly' ? 1.12 : 1.06;
      const up = style === 'afro' ? 0.28 : 0.16, back = style === 'afro' ? 0.12 : 0.14;
      const cx = hx + HU[0] * hr * up - HF[0] * hr * back, cy = hy + HU[1] * hr * up - HF[1] * hr * back, cz = hz + HU[2] * hr * up - HF[2] * hr * back;
      cap(cx, cy, cz, cx, cy, cz, hr * big * 0.98, hr * big * 0.98, 1, 1, 1, 0, 0, hair, 0);
      if (style === 'long' || style === 'ponytail') {
        const bx = hx - HF[0] * hr * 0.75, by = hy - HF[1] * hr * 0.75, bz = hz - HF[2] * hr * 0.75;
        const r1 = style === 'long' ? hr * 0.7 : hr * 0.28;
        cap(bx, by, bz + hr * 0.1, bx - HF[0] * hr * 0.25, by - HF[1] * hr * 0.25, bz - hr * (style === 'long' ? 0.9 : 1.2), r1, r1 * 0.8, 1, 1, HR[0], HR[1], HR[2], hair, 0);
      }
    }
    // eyes
    for (const sd of [-1, 1]) {
      const ex = hx + HF[0] * hr * 0.9 + HR[0] * hr * 0.36 * sd + HU[0] * hr * 0.08;
      const ey = hy + HF[1] * hr * 0.9 + HR[1] * hr * 0.36 * sd + HU[1] * hr * 0.08;
      const ez = hz + HF[2] * hr * 0.9 + HR[2] * hr * 0.36 * sd + HU[2] * hr * 0.08;
      sphere(ex, ey, ez, hr * 0.13, [0.06, 0.05, 0.05]);
    }
    // shorts + legs
    cap(JX[10], JY[10], JZ[10] + 0.02, JX[13], JY[13], JZ[13] + 0.02, 0.15 * f, 0.15 * f, 1, 1, 0, 0, 1, cols.shorts, 0);
    for (const [hp, kn, an, toe] of [[10, 11, 12, 16], [13, 14, 15, 17]]) {
      limb(hp, kn, 0.115 * f, 0.1 * f, cols.shorts, 0, 0.5);
      limb(hp, kn, 0.085 * f, 0.075 * f, skin, 0.45, 1);
      limb(kn, an, 0.078 * f, 0.062 * f, cols.socks, 0, 1);
      lerp3(an, toe, -0.35, TA); lerp3(an, toe, 1.05, TB);
      cap(TA[0], TA[1], TA[2], TB[0], TB[1], Math.max(TB[2], 0.05), 0.058 * f, 0.055 * f, 1, 1, 0, 0, 1, BOOTS, 0);
    }
  }

  /** Model v2 figure: the shared body primitives (engine/model/body-v2.js), yawed by dyaw about the root. */
  function emitFigureV2(d, rx, ry, dyaw, cols, skin, hair, style) {
    if (!bodyB) bodyB = createBodyBuilder(bodyDef());
    const k = figScale / (PLAYER_SCALE || 1);
    const unit = 0.14 * (PLAYER_SCALE || 1);
    bLook.keeper = !!cols.keeper; bLook.sleeves = cols.pattern === 'sleeves'; bLook.hair = Math.max(0, HAIR_IDS.indexOf(style));
    const n = bodyB.build(d.joints, d.axes, unit, bLook, BTARGET.D3, bPrims);
    const c = Math.cos(dyaw), s = Math.sin(dyaw);
    const X = (x, y) => rx + (x * c - y * s) * k, Y = (x, y) => ry + (x * s + y * c) * k;
    const pmat = PATTERN_MAT[cols.pattern] || 0;
    for (let i = 0; i < n; i++) {
      const o = i * BPF, m = bPrims[o + 18];
      const col = m === BMAT.torso || m === BMAT.shirt ? cols.shirt : m === BMAT.shirt2 ? (cols.shirt2 || cols.shirt)
        : m === BMAT.shorts ? cols.shorts : m === BMAT.socks ? cols.socks : m === BMAT.boots ? BOOTS
        : m === BMAT.sole ? SOLE : m === BMAT.glove ? (cols.glove || WHITE) : m === BMAT.hair ? hair : skin;
      const ax = bPrims[o], ay = bPrims[o + 1], bx = bPrims[o + 3], by = bPrims[o + 4];
      const ux = bPrims[o + 12], uy = bPrims[o + 13];
      cap(X(ax, ay), Y(ax, ay), bPrims[o + 2] * k, X(bx, by), Y(bx, by), bPrims[o + 5] * k,
        bPrims[o + 6] * k, bPrims[o + 7] * k, bPrims[o + 8], bPrims[o + 9], ux * c - uy * s, ux * s + uy * c, bPrims[o + 14],
        col, m === BMAT.torso ? pmat : 0, m === BMAT.torso ? cols.shirt2 : null, bPrims[o + 10], bPrims[o + 11]);
    }
    // eyes on the head sphere (head frame from the draw's axes, yawed); U56: the derived (stature-scaled) head
    const J = bodyB.pose.P, A = d.axes;
    const hx = X(J[9], J[10]), hy = Y(J[9], J[10]), hz = J[11] * k, hr = bodyB.def.headR * bodyB.headScale * unit * k;
    const rot = (cI, out) => { const x = A[18 + cI], y = A[21 + cI]; out[0] = x * c - y * s; out[1] = x * s + y * c; out[2] = A[24 + cI]; return out; };
    const HF = rot(1, EV[0]), HU = rot(2, EV[1]), HR = rot(0, EV[2]);
    for (let sd = -1; sd <= 1; sd += 2) {
      const ex = hx + HF[0] * hr * 0.9 + HR[0] * hr * 0.36 * sd + HU[0] * hr * 0.05;
      const ey = hy + HF[1] * hr * 0.9 + HR[1] * hr * 0.36 * sd + HU[1] * hr * 0.05;
      const ez = hz + HF[2] * hr * 0.9 + HR[2] * hr * 0.36 * sd + HU[2] * hr * 0.05;
      sphere(ex, ey, ez, hr * 0.12, [0.06, 0.05, 0.05]);
    }
  }
  const EV = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];

  function emitGoals() {
    const r = GOAL.postRadius * 1.4, cz = GOAL.crossbarZ, bz = GOAL.backBarZ, gd = GOAL.depth;
    const x0 = CX - GOAL.halfWidth - GOAL.postRadius, x1 = CX + GOAL.halfWidth + GOAL.postRadius;
    for (const end of [0, 1]) {
      const y = end ? LENGTH : 0, yb = end ? LENGTH + gd : -gd;
      cap(x0, y, 0, x0, y, cz, r, r, 1, 1, 1, 0, 0, WHITE, 3);
      cap(x1, y, 0, x1, y, cz, r, r, 1, 1, 1, 0, 0, WHITE, 3);
      cap(x0, y, cz, x1, y, cz, r, r, 1, 1, 0, 0, 1, WHITE, 3);
      const rb = r * 0.45;
      for (const x of [x0, x1]) {
        cap(x, yb, 0, x, yb, bz, rb, rb, 1, 1, 1, 0, 0, WHITE, 3);
        cap(x, y, cz, x, yb, bz, rb, rb, 1, 1, 0, 0, 1, WHITE, 3);
        cap(x, y, 0.02, x, yb, 0.02, rb, rb, 1, 1, 0, 0, 1, WHITE, 3);
      }
      cap(x0, yb, bz, x1, yb, bz, rb, rb, 1, 1, 0, 0, 1, WHITE, 3);
      cap(x0, yb, 0.02, x1, yb, 0.02, rb, rb, 1, 1, 0, 0, 1, WHITE, 3);
    }
    // corner flags
    for (const [x, y] of [[0, 0], [WIDTH, 0], [0, LENGTH], [WIDTH, LENGTH]]) {
      cap(x, y, 0, x, y, 1.6, 0.025, 0.025, 1, 1, 1, 0, 0, WHITE, 3);
      const dx = x === 0 ? 0.3 : -0.3;
      cap(x + dx * 0.15, y, 1.45, x + dx, y, 1.45, 0.12, 0.12, 0.15, 1, 0, 0, 1, [0.95, 0.75, 0.1], 0);
    }
  }

  const stats = { frames: 0, caps: 0, cpuMs: 0, fps: 0, w: 0, h: 0, samples: msaa.samples };
  let fpsT = 0, fpsN = 0;
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

  /**
   * Draw one frame of the match.
   * o = { state, prev, alpha, layer (HUD layer or null), palette (renderer.palette), layout (main.js), replay (bool) }
   */
  function frame(view, o = {}) {
    if (glc.lost || glc.failed) return;
    const t0 = now();
    const L = o.layout;
    const cw = L?.cw || gl.drawingBufferWidth, ch = L?.ch || gl.drawingBufferHeight;
    const w = Math.max(1, Math.round(cw * resScale)), h = Math.max(1, Math.round(ch * resScale));
    msaa.resize(w, h);
    buildStatic();
    const dtw = cam.last ? Math.min(0.1, (t0 - cam.last) / 1000) : 0;
    cam.last = t0;
    if (dtw > 0) { fpsT += dtw; fpsN++; if (fpsT >= 0.5) { stats.fps = fpsN / fpsT; fpsT = 0; fpsN = 0; } }

    // ---- camera target: the game camera's view centre (director pans / focus included), smoothed
    const fw = view.frameW || L?.fw || 320, fh = view.frameH || L?.fh || 256;
    let gx = (view.camPx[0] + fw / 2) / SX, gy = (view.camPx[1] + fh / 2) / SY;
    const b = view.ball;
    if (b && !b.hidden) { gx = gx * 0.5 + b.x * 0.5; gy = gy * 0.5 + b.y * 0.5; }   // a little more ball-led than the pixel deadzone
    gx = Math.max(-2, Math.min(WIDTH + 2, gx)); gy = Math.max(-4, Math.min(LENGTH + 4, gy));
    if (!cam.init || o.snap) { tgt[0] = gx; tgt[1] = gy; cam.init = true; }
    else { const kf = 1 - Math.exp(-dtw * 4.5); tgt[0] += (gx - tgt[0]) * kf; tgt[1] += (gy - tgt[1]) * kf; }
    const C = CAMERAS[mode];
    const el = C.el * Math.PI / 180;
    // world: the eye is "below" the target on screen (larger y) and up; render Y = −y
    const ahead = mode === 'top' ? 0 : 2.5;
    cam.at[0] = tgt[0]; cam.at[1] = -(tgt[1] - ahead * 0); cam.at[2] = 0.8;
    cam.eye[0] = tgt[0]; cam.eye[1] = -(tgt[1] + C.dist * Math.cos(el)); cam.eye[2] = C.dist * Math.sin(el);
    lookAt(V, cam.eye, cam.at, UP);
    perspective(P, C.fov * Math.PI / 180, w / h, 1, 700);
    mul(VP, P, V);
    // sun shadow box around the target
    const SH = 62;
    const le = [cam.at[0] + sun[0] * 150, cam.at[1] + sun[1] * 150, sun[2] * 150];
    lookAt(LV, le, [cam.at[0], cam.at[1], 0], [0, 1, 0]);
    ortho(LP, -SH, SH, -SH, SH, 20, 320);
    mul(LVP, LP, LV);

    // ---- instances
    nCaps = 0;
    const state = o.replay ? null : o.state, prev = o.prev || state, a = o.alpha ?? 1;
    const chars = view.characters || [];
    const mvP = bound.mv?.players;
    for (let n = 0; n < chars.length; n++) {
      const d = chars[n];
      const id = d.id;
      let rx = d.rootPx[0] / SX, ry = d.rootPx[1] / SY, dyaw = 0;
      if (state && id < 22 && state.players[id]) {
        const p = state.players[id], pp = prev.players[id];
        const dx = p.x - pp.x, dy = p.y - pp.y;
        const lx = dx * dx + dy * dy > 9 ? p.x : pp.x + dx * a, ly = dx * dx + dy * dy > 9 ? p.y : pp.y + dy * a;
        if (Math.abs(lx - rx) < 0.4 && Math.abs(ly - ry) < 0.4) { rx = lx; ry = ly; }
        // smooth facing toward the sim facing (the pixel figures use 8 quantized steps)
        let ft = p.face;
        if (!faceInit[id]) { faceS[id] = ft; faceInit[id] = 1; }
        let df = ft - faceS[id]; df -= 2 * Math.PI * Math.round(df / (2 * Math.PI));
        const LOCO = p.act === 'idle' || p.act === 'run' || p.act === 'dribble';
        faceS[id] = LOCO ? faceS[id] + df * (1 - Math.exp(-Math.max(dtw, 1 / 60) * 14)) : faceS[id] + df;
        dyaw = faceS[id] - d.face;
        dyaw -= 2 * Math.PI * Math.round(dyaw / (2 * Math.PI));
        if (Math.abs(dyaw) > 0.7) dyaw = 0;   // never twist a pose more than ±40° off its drawn step
      }
      // colours
      let cols, skin, hair, style = d.look?.hairStyle || 'short';
      if (id < 22 && bound.kits.length) {
        const t = id < 11 ? 0 : 1, kk = bound.kits[t];
        const keeper = d.kind === 'keeper';
        cols = keeper ? { ...kk.gk, keeper: true } : kk.out;
        const look = mvP?.[id]?.look || {};
        skin = SKIN[look.skin ?? 1] || SKIN[1];
        hair = HAIR[look.hairColor] || HAIR.black;
        if (look.hairColor === 'none') style = 'bald';
      } else {
        const pc = (rid) => { const pal = o.palette; if (!pal) return [0.1, 0.1, 0.1]; const e = pal.rampEntries(rid); const c3 = e ? pal.colours[e[0]] : [24, 24, 24]; return [c3[0] / 255, c3[1] / 255, c3[2] / 255]; };
        cols = { shirt: pc(d.ramps.shirt), shorts: pc(d.ramps.shorts), socks: pc(d.ramps.socks) };
        skin = SKIN[1]; hair = HAIR.black;
      }
      if (model === 'v2') emitFigureV2(d, rx, ry, dyaw, cols, skin, hair, style);
      else emitFigure(d, rx, ry, dyaw, cols, skin, hair, style);
      // P1 / P2 marker
      if (state && state.ctrlOf && id < 22) {
        for (let s = 0; s < 2; s++) if (state.ctrlOf[s] === id) {
          const mc = MARK[s];
          cap(rx - 0.001, ry, 0.012, rx + 0.001, ry, 0.012, 0.62, 0.62, 0.05, 1, 0, 0, 1, mc, 7);
          const top = JZ[3] + 0.55;
          cap(rx, ry, top, rx, ry, top + 0.42, 0.02, 0.17, 1, 1, 1, 0, 0, mc, 2);
        }
      }
    }
    const nFig = nCaps;
    // ball
    let bq = null;
    if (b && !b.hidden) {
      const br = 0.17;
      sphere(b.x, b.y, (b.z || 0) + br, br, WHITE, 1);
      bq = b.rot;
    }
    emitGoals();
    const nShadow = nCaps;
    stats.caps = nCaps;

    // ---- upload
    gl.bindBuffer(gl.ARRAY_BUFFER, G.instVbo);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, inst, 0, nCaps * FLOATS);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    // ---- shadow pass
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadow.fbo);
    gl.viewport(0, 0, shadow.size, shadow.size);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.depthMask(true);
    gl.clearDepth(1); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.colorMask(false, false, false, false);
    gl.disable(gl.CULL_FACE);
    progDepth.use();
    gl.uniformMatrix4fv(progDepth.u.uVP, false, LVP);
    gl.bindVertexArray(G.capVao);
    gl.drawElementsInstanced(gl.TRIANGLES, capMesh.idx.length, gl.UNSIGNED_SHORT, 0, nShadow);
    gl.colorMask(true, true, true, true);

    // ---- main pass (MSAA)
    gl.bindFramebuffer(gl.FRAMEBUFFER, msaa.fbo);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.62, 0.72, 0.86, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const setCommon = (p) => {
      const u = p.u;
      gl.uniformMatrix4fv(u.uVP, false, VP);
      gl.uniformMatrix4fv(u.uLightVP, false, LVP);
      gl.uniform3fv(u.uSun, sun);
      gl.uniform3fv(u.uEye, cam.eye);
      gl.uniform1f(u.uShadowTexel, 1 / shadow.size);
      gl.uniform4f(u.uPitch, WIDTH, LENGTH, CX, CY);
      gl.uniform4f(u.uBox, PENALTY_BOX.width / 2, PENALTY_BOX.depth, GOAL_AREA.width / 2, GOAL_AREA.depth);
      gl.uniform4f(u.uMisc, PENALTY_SPOT_DIST, CENTRE_CIRCLE_R, RUN_X, RUN_Y);
      if (bq) gl.uniform4f(u.uBallQ, bq[0], bq[1], bq[2], bq[3]); else gl.uniform4f(u.uBallQ, 1, 0, 0, 0);
      gl.uniform3f(u.uFog, 0.62, 0.72, 0.86);
      gl.uniform1i(u.uSurf3, SURF3[view.pitch?.type] ?? 0);   // U11
      bindTexture(gl, 0, shadow.tex, u.uShadow);
    };
    // static (ground, boards, stands): back faces culled
    gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
    progStatic.use(); setCommon(progStatic);
    gl.bindVertexArray(G.statVao);
    gl.drawArrays(gl.TRIANGLES, 0, G.statN);
    gl.disable(gl.CULL_FACE);
    // capsules
    progShade.use(); setCommon(progShade);
    gl.bindVertexArray(G.capVao);
    gl.drawElementsInstanced(gl.TRIANGLES, capMesh.idx.length, gl.UNSIGNED_SHORT, 0, nCaps);
    // nets (blended, no depth write)
    progStatic.use();
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.bindVertexArray(G.netVao);
    gl.drawArrays(gl.TRIANGLES, 0, G.netN);
    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null);

    // ---- resolve + composite to the canvas
    msaa.resolve();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    progComp.use();
    bindTexture(gl, 0, msaa.tex, progComp.u.uScene);
    gl.uniform2f(progComp.u.uSize, cw, ch);
    // U11 weather: light (from the palette grade's green gain), rain / snow overlay
    const Wx = view.weather, gr = o.palette?.grade;
    gl.uniform4f(progComp.u.uWx, gr ? gr[1] : 1, Wx && Wx.kind <= 2 ? Wx.kind : 0, Wx ? Wx.density : 0, Wx ? Wx.time : 0);
    gl.uniform2f(progComp.u.uWxDrift, Wx?.drift ? Wx.drift[0] : 0, Wx?.drift ? Wx.drift[1] : 0);
    gl.bindVertexArray(G.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- pixel HUD layer on top (integer scale, like the pixel present)
    const Ly = o.layer;
    if (Ly && L && (Ly.used || Ly.dim)) {
      const pal = o.palette;
      if (pal && pal.version !== palVer) {
        const cs = pal.colours;
        for (let i = 0; i < cs.length && i < 255; i++) { palData[i * 4] = cs[i][0]; palData[i * 4 + 1] = cs[i][1]; palData[i * 4 + 2] = cs[i][2]; palData[i * 4 + 3] = 255; }
        palTex.update(palData); palVer = pal.version;
      }
      if (!layerTex) layerTex = createDataTexture(glc, { name: 'r3-hud', w: Ly.w, h: Ly.h, format: 'r8ui', data: Ly.px });
      if (Ly.version !== layerVer || Ly !== layerRef || layerTex.w !== Ly.w || layerTex.h !== Ly.h) { layerTex.update(Ly.px, Ly.w, Ly.h); layerVer = Ly.version; layerRef = Ly; }
      progHud.use();
      bindTexture(gl, 0, layerTex.tex, progHud.u.uLayer);
      bindTexture(gl, 1, palTex.tex, progHud.u.uPal);
      gl.uniform4i(progHud.u.uRect, L.x, L.y, L.scale, ch);
      gl.uniform2i(progHud.u.uFrame, Ly.w, Ly.h);
      gl.uniform1i(progHud.u.uDim, Ly.dim ? 1 : 0);
      gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.bindVertexArray(null);
    stats.frames++; stats.w = w; stats.h = h; stats.figCaps = nFig;
    stats.cpuMs = now() - t0;
  }

  const api = {
    bind, frame, setMode, stats, CAMERAS,
    get mode() { return mode; },
    /** Character model 'v1' | 'v2' (v2 needs engine/model/body-v2.js loadBodyDef() first). */
    get model() { return model; },
    setModel(m) { model = m === 'v2' && bodyDef() ? 'v2' : 'v1'; return model; },
    /** Jump the camera onto its target next frame (match start / replay seek). */
    snap() { cam.init = false; },
  };
  if (typeof window !== 'undefined' && window.__SU) window.__SU.view3d = api;
  return api;
}
