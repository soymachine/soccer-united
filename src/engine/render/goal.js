// goal.js — the goal and corner-flag models shared by the props pass, the
// shadow pass and their CPU twins (SYNTHESIS §2.4, DESIGN.md §2,
// references.md §I2/§I3).
//
// The goal is a 3D object (posts, crossbar, sloping net roof, back panel,
// side nets) placed with the locked projection, but its surfaces are thin
// (posts 0.06 m, net planes), so it is modelled directly on the low-res pixel
// grid derived from the metric geometry in src/game/pitch.js:
//
//   L   goal-line row (world px): 0 (end 0, top) or PX.length (end 1, bottom)
//   P0  left post column, P1 right post column (PX.posts), W = P1 − P0 (71)
//   H   crossbar height in rows  = PX.crossbarHeight          (18 = 2.5 m·SZ)
//   Dp  net depth in rows        = round(SY·GOAL.depth)       (9  = 1.7 m)
//   Hb  back-bar height in rows  = round(SZ·GOAL.backBarZ)    (12 = 1.65 m)
//   b   direction "behind the line" on screen: +1 bottom goal, −1 top goal
//
// Goal-local pixel coordinates (anchored to the goal, so patterns never swim):
//   gx = wx − P0,  gy = wy − (L − H)      (gy 0 = crossbar row)
//
// Surfaces (each with a depth key; the nearest opaque one wins):
//   crossbar  rows gy 0 (top, lit) and 1 (underside), gx 0..W+1
//   posts     rows gy 2..H, columns gx 0 (face −x) and 1 (face +x), W and W+1;
//             the foot row (gy H) is one level darker (contact shade)
//   back net  rows H + b·Dp − Hb .. H + b·Dp, gx 1..W:
//             grey iff (gy odd) || (gx odd)                         (75 %)
//   roof net  rows between the crossbar and the back top row, gx 1..W:
//             white iff (gy odd) && ((gx + (gy >> 1)) odd == 0)     (25 %)
//   (side nets project to single columns behind the posts: shadow only)
// For the bottom goal the net is nearer the viewer than the frame (it sits
// at larger y), so it covers the post feet and the goal line, exactly as in
// the ref (rows 218–255). For the top goal the frame is in front and the net
// is seen through the mouth and as a thin band above the crossbar.
//
// Frame toon shading (§2.4): each face's level is N·L > light.frameThreshold
// ? lit (2, white) : shaded (0, black); a pixel where two faces meet (the
// inner post face under the bar) takes the mean level (grey). With the
// default sun this gives: −x post faces white, +x faces black, bar top white,
// underside black, the right post's inner joint grey — the ref's pixels.
//
// Ramp 'goal' (levels): 0 black, 1 grey, 2 white (frame and net share it).
//
// Ground shadow (passes/shadow.js): the frame, the back bar and the side nets
// are solid casters (coverage 1); the back panel casts 0.75 and the roof 0.25,
// and the pitch dithers coverage with bayer2, so the shadow shows the mesh
// pattern. The offset per metre of height is the sun's (sun.js) times
// light.goalShadowScale; light.goalNetShadowZScale stretches the net's shadow
// height. Both are calibrated on the ref (DECISIONS D-S3-2).
//
// Corner flags (references.md §I3): an 11-px pole (1.5 m) of two columns
// (face −x lit, face +x shaded, foot one level darker) and a 4×3 pennant on
// the +x side of the top 3 rows, flat colour (ramp 'flag'), at the 4 corners.
//
// Every function here has a GLSL twin in GOAL_GLSL (registered as the
// include "goal"); tests compare them pixel for pixel.

import { PX, GOAL, SX, SY, SZ, WORLD_SCALE, onProfile } from '../../game/pitch.js';
import { registerInclude } from '../gl/program.js';

/** Fixed object ids written to the G-buffer (characters use 1..63). */
export const PROP_IDS = Object.freeze({ GOAL0: 240, GOAL1: 241, FLAG0: 242, BALL: 250 });

/**
 * Default corner-flag shape (rows/columns) of the active scale profile:
 * legacy 11-row pole + 4×3 pennant; ×WORLD_SCALE otherwise (U1: 16 rows,
 * 6×4 pennant). Live binding, rebuilt by pitch.js setProfile.
 */
export let FLAG = Object.freeze({ poleRows: 11, pennantW: 4, pennantH: 3, height_m: 1.5 });
onProfile(() => {
  const ws = WORLD_SCALE;
  FLAG = Object.freeze(ws === 1 ? { poleRows: 11, pennantW: 4, pennantH: 3, height_m: 1.5 }
    : { poleRows: Math.round(1.5 * SZ), pennantW: Math.round(4 * ws), pennantH: Math.floor(3 * ws), height_m: 1.5 });
});

/**
 * Pixel geometry of the goal at `end` (0 top, 1 bottom) from the locked
 * tables. `px`/`goal` default to src/game/pitch.js (PX, GOAL).
 */
export function goalGeometry(end, px = PX, goal = GOAL) {
  const b = end === 0 ? -1 : 1;
  const L = end === 0 ? 0 : px.length;
  const H = px.crossbarHeight;
  const Dp = Math.round(SY * goal.depth), Hb = Math.round(SZ * goal.backBarZ);
  const P0 = px.posts[0], P1 = px.posts[1];
  return {
    end, b, L, P0, P1, W: P1 - P0, H, Dp, Hb,
    crossRow: L - H,
    backTop: H + b * Dp - Hb,      // gy of the back panel's top row
    backFoot: H + b * Dp,          // gy of the back panel's foot row
    barZ: goal.crossbarZ, backZ: goal.backBarZ,
    // screen-space bounding box of the drawn goal (world px, inclusive)
    box: [P0 - 1, Math.min(L - H, L - H + (H + b * Dp - Hb)) - 1, P1 + 2, Math.max(L, L + b * Dp) + 1],
  };
}

/** Depth key (nearer = larger) of a point given in world px: ground row y, height z (px). */
export const keyPx = (yPx, zPx) => SZ * (yPx / SY) + SY * (zPx / SZ);

/**
 * Per-face frame levels from the sun (N·L vs threshold): [post face −x,
 * post face +x, bar top, bar underside]; 2 = lit (white), 0 = shaded (black).
 * Normals are the faces seen by the oblique camera (view (0, SZ, SY)).
 */
export function frameLevels(sun, threshold = 0.2, out = [0, 0, 0, 0]) {
  const v = Math.hypot(SZ, SY), vy = SZ / v * 0.5, vz = SY / v * 0.5;   // tilt toward the viewer
  const lv = (x, y, z) => { const n = Math.hypot(x, y, z); return sun.ndotl(x / n, y / n, z / n) > threshold ? 2 : 0; };
  out[0] = lv(-1, vy, 0);
  out[1] = lv(1, vy, 0);
  out[2] = lv(0, vy, 1);
  out[3] = lv(0, vy, -1);
  return out;
}

/**
 * CPU twin of the goal surface shader. Returns null (no goal surface: the
 * pitch shows) or { level, key } — level in ramp 'goal', key = depth key.
 * `lv` = frameLevels().
 */
export function goalPixel(geo, lv, wx, wy) {
  const { b, L, W, H, Dp, Hb } = geo;
  const gx = wx - geo.P0, gy = wy - (L - H);
  let best = null, bestKey = -Infinity;
  const take = (level, key) => { if (key > bestKey) { bestKey = key; best = { level, key }; } };
  // back panel
  if (gx >= 1 && gx <= W && gy >= geo.backTop && gy <= geo.backFoot && (((gy & 1) === 1) || ((gx & 1) === 1))) {
    const yg = L + b * Dp;
    take(1, keyPx(yg, yg - wy));
  }
  // roof (between the crossbar underside and the back top row)
  const inRoof = b > 0 ? gy >= 2 && gy < geo.backTop : gy > geo.backTop && gy < 0;
  if (gx >= 1 && gx <= W && inRoof && (gy & 1) === 1 && ((gx + (gy >> 1)) & 1) === 0) {
    const t = gy / geo.backTop;
    take(2, keyPx(L + b * Dp * t, H - (H - Hb) * t));
  }
  // frame
  const fl = frameLevel(lv, gx, gy, W, H);
  if (fl >= 0) take(fl, keyPx(L, gy <= 1 ? H : L - wy));
  return best;
}

/** Frame level at goal-local (gx, gy), −1 if not on the frame. */
export function frameLevel(lv, gx, gy, W, H) {
  if (gx < 0 || gx > W + 1 || gy < 0 || gy > H) return -1;
  if (gy === 0) return lv[2];
  const faceA = gx === 0 || gx === W, faceB = gx === 1 || gx === W + 1;
  if (gy === 1) {
    if (gx === 0) return lv[0];                       // outer face of the left post
    if (gx === W + 1) return lv[1];                   // outer face of the right post
    if (gx === 1) return (lv[1] + lv[3]) >> 1;        // inner joints: mean of post face and underside
    if (gx === W) return (lv[0] + lv[3]) >> 1;
    return lv[3];
  }
  if (!faceA && !faceB) return -1;
  const l = faceA ? lv[0] : lv[1];
  return gy === H ? Math.max(0, l - 1) : l;           // contact shade at the foot
}

/**
 * Goal shadow parameters from the sun and render.json (see the file header).
 * Returns the flat parameter block used by the CPU twin and the shader.
 */
export function goalShadowParams(sun, shadowCfg = {}) {
  const k = sun.goalPerMetrePx();
  return {
    ax: k[0], ay: k[1],
    netZ: sun.goalNetShadowZScale,
    postW: shadowCfg.goalPostWidth_px ?? 2,
    barT: shadowCfg.goalBarThickness_m ?? 0.14,
    origin: shadowCfg.goalShadowOrigin_px ?? [-1, -0.5],
    cov: [shadowCfg.goalFrameCoverage ?? 1, shadowCfg.netBackCoverage ?? 0.75, shadowCfg.netRoofCoverage ?? 0.25, shadowCfg.netSideCoverage ?? 1],
  };
}

// interval test: a vertical extrusion of the footprint [x0,x1)×[y0,y1),
// heights [z0,z1] metres, shadows the ground point (cx, cy) (px) iff some
// height z satisfies both footprint constraints of (cx − ax·z, cy − ay·z).
function boxHit(cx, cy, ax, ay, x0, x1, y0, y1, z0, z1) {
  const lo = Math.max(z0, (cx - x1) / ax, (cy - y1) / ay);
  const hi = Math.min(z1, (cx - x0) / ax, (cy - y0) / ay);
  return lo <= hi;
}

/**
 * CPU twin of the goal shadow caster: coverage (0..1) at ground world px
 * (wx, wy). The pitch shades the pixel iff coverage > bayer2(wx, wy).
 */
export function goalShadowCoverage(geo, P, wx, wy) {
  const { b, W, Dp } = geo;
  const ax = P.ax, ay = P.ay;
  const cx = wx - geo.P0 + 0.5 + P.origin[0], cy = wy - geo.L + 0.5 + P.origin[1];
  const Hm = geo.barZ, Hbm = geo.backZ * P.netZ;
  const yb = b * Dp, y0 = Math.min(0, yb), y1 = Math.max(0, yb) + 1;
  let c = 0;
  // frame: posts and crossbar (solid). The back top edge belongs to the net
  // (its shadow carries the net pattern, as in the ref rows 249–254).
  if (boxHit(cx, cy, ax, ay, 0, P.postW, 0, 1, 0, Hm) || boxHit(cx, cy, ax, ay, W, W + P.postW, 0, 1, 0, Hm) ||
      boxHit(cx, cy, ax, ay, 0, W + 2, 0, 1, Hm - P.barT, Hm)) return P.cov[0];
  // side nets: x = 0 and x = W planes, under the sloping roof
  const k = (Hbm - Hm) / Dp;
  const zTop = (Hm + b * k * cy) / (1 + b * k * ay);
  if (boxHit(cx, cy, ax, ay, 0, 1, y0, y1, 0, Math.min(Hm, zTop)) || boxHit(cx, cy, ax, ay, W, W + 1, y0, y1, 0, Math.min(Hm, zTop))) c = Math.max(c, P.cov[3]);
  // back panel
  if (boxHit(cx, cy, ax, ay, 1, W + 1, yb, yb + 1, 0, Hbm)) c = Math.max(c, P.cov[1]);
  // roof: ruled surface from the bar (depth 0, Hm) to the back bar (depth Dp, Hbm)
  const ys = b > 0 ? 0 : 1;
  const d = (cy - ys - ay * Hm) / (b + ay * k);
  if (d >= 0 && d <= Dp + 1) {
    const x = cx - ax * (Hm + k * d);
    if (x >= 1 && x < W + 1) c = Math.max(c, P.cov[2]);
  }
  return c;
}

/** Corner flag anchors (world px of the pole foot) for a pitch length. */
export function flagAnchors(px = PX) {
  return [[0, 0], [px.width, 0], [0, px.length], [px.width, px.length]];
}

/**
 * CPU twin of the corner-flag shader: null or { ramp: 'goal'|'flag', level, key }
 * for world px (wx, wy) and a flag whose pole foot is at (fx, fy).
 */
export function flagPixel(lv, fx, fy, wx, wy, f = FLAG) {
  const gx = wx - fx, h = fy - wy;                     // h: rows above the foot (0 = foot)
  if (h < 0 || h >= f.poleRows) return null;
  const top = f.poleRows - 1 - h;                      // rows below the pole top
  const key = keyPx(fy, h);
  if (top < f.pennantH && gx >= 1 && gx <= f.pennantW) return { ramp: 'flag', level: 0, key };
  if (gx === 0) return { ramp: 'goal', level: h === 0 ? Math.max(0, lv[0] - 1) : lv[0], key };
  if (gx === 1) return { ramp: 'goal', level: h === 0 ? Math.max(0, lv[1] - 1) : lv[1], key };
  return null;
}

/** Shadow coverage of a corner flag (true sun, pole 1 px + pennant) at ground px. */
export function flagShadowCoverage(ax, ay, fx, fy, wx, wy, f = FLAG) {
  const cx = wx - fx + 0.5 - 0.5, cy = wy - fy;
  const zt = f.height_m, zp = zt * (f.pennantH / f.poleRows);
  if (boxHit(cx, cy, ax, ay, 0, 1, 0, 1, 0, zt)) return 1;
  if (boxHit(cx, cy, ax, ay, 1, 1 + f.pennantW, 0, 1, zt - zp, zt)) return 1;
  return 0;
}

// ---------------------------------------------------------------------------
// GLSL twins (include "goal"). Uniform-free: callers pass the parameters.
// ---------------------------------------------------------------------------
export const GOAL_GLSL = `
// ---- goal.js twins ------------------------------------------------------
float goalKeyPx(float yPx, float zPx) { return ${SZ.toFixed(6)} * (yPx / ${SY.toFixed(9)}) + ${SY.toFixed(9)} * (zPx / ${SZ.toFixed(6)}); }

// frame level at goal-local (gx, gy); lv = (post −x, post +x, bar top, underside); −1 = none
int goalFrameLevel(ivec4 lv, int gx, int gy, int W, int H) {
  if (gx < 0 || gx > W + 1 || gy < 0 || gy > H) return -1;
  if (gy == 0) return lv.z;
  bool faceA = gx == 0 || gx == W, faceB = gx == 1 || gx == W + 1;
  if (gy == 1) {
    if (gx == 0) return lv.x;
    if (gx == W + 1) return lv.y;
    if (gx == 1) return (lv.y + lv.w) >> 1;
    if (gx == W) return (lv.x + lv.w) >> 1;
    return lv.w;
  }
  if (!faceA && !faceB) return -1;
  int l = faceA ? lv.x : lv.y;
  return gy == H ? max(0, l - 1) : l;
}

// goal surface at world px w. geo0 = (P0, L, W, H), geo1 = (b, Dp, Hb, unused).
// Returns level (−1 = none) and writes the depth key.
int goalSurface(ivec4 geo0, ivec4 geo1, ivec4 lv, ivec2 w, out float key) {
  int P0 = geo0.x, L = geo0.y, W = geo0.z, H = geo0.w, b = geo1.x, Dp = geo1.y, Hb = geo1.z;
  int gx = w.x - P0, gy = w.y - (L - H);
  int backTop = H + b * Dp - Hb, backFoot = H + b * Dp;
  int level = -1; key = -1e9;
  if (gx >= 1 && gx <= W && gy >= backTop && gy <= backFoot && (((gy & 1) == 1) || ((gx & 1) == 1))) {
    float yg = float(L + b * Dp);
    float k = goalKeyPx(yg, yg - float(w.y));
    if (k > key) { key = k; level = 1; }
  }
  bool inRoof = b > 0 ? (gy >= 2 && gy < backTop) : (gy > backTop && gy < 0);
  if (gx >= 1 && gx <= W && inRoof && (gy & 1) == 1 && ((gx + (gy >> 1)) & 1) == 0) {
    float t = float(gy) / float(backTop);
    float k = goalKeyPx(float(L) + float(b * Dp) * t, float(H) - float(H - Hb) * t);
    if (k > key) { key = k; level = 2; }
  }
  int fl = goalFrameLevel(lv, gx, gy, W, H);
  if (fl >= 0) {
    float k = goalKeyPx(float(L), gy <= 1 ? float(H) : float(L - w.y));
    if (k > key) { key = k; level = fl; }
  }
  return level;
}

bool goalBoxHit(vec2 c, vec2 a, float x0, float x1, float y0, float y1, float z0, float z1) {
  float lo = max(z0, max((c.x - x1) / a.x, (c.y - y1) / a.y));
  float hi = min(z1, min((c.x - x0) / a.x, (c.y - y0) / a.y));
  return lo <= hi;
}

// goal shadow coverage at ground world px w. geo0/geo1 as above;
// sp0 = (ax, ay, barZ m, backZ m · netZ); sp1 = (postW, barT, originX, originY);
// cov = (frame, back, roof, side)
float goalShadow(ivec4 geo0, ivec4 geo1, vec4 sp0, vec4 sp1, vec4 cov, ivec2 w) {
  float P0 = float(geo0.x), L = float(geo0.y), W = float(geo0.z), b = float(geo1.x), Dp = float(geo1.y);
  vec2 a = sp0.xy;
  float Hm = sp0.z, Hbm = sp0.w, pw = sp1.x, bt = sp1.y;
  vec2 c = vec2(float(w.x) - P0 + 0.5 + sp1.z, float(w.y) - L + 0.5 + sp1.w);
  float yb = b * Dp, y0 = min(0.0, yb), y1 = max(0.0, yb) + 1.0;
  if (goalBoxHit(c, a, 0.0, pw, 0.0, 1.0, 0.0, Hm) || goalBoxHit(c, a, W, W + pw, 0.0, 1.0, 0.0, Hm) ||
      goalBoxHit(c, a, 0.0, W + 2.0, 0.0, 1.0, Hm - bt, Hm)) return cov.x;
  float cv = 0.0;
  float k = (Hbm - Hm) / Dp;
  float zTop = min(Hm, (Hm + b * k * c.y) / (1.0 + b * k * a.y));
  if (goalBoxHit(c, a, 0.0, 1.0, y0, y1, 0.0, zTop) || goalBoxHit(c, a, W, W + 1.0, y0, y1, 0.0, zTop)) cv = max(cv, cov.w);
  if (goalBoxHit(c, a, 1.0, W + 1.0, yb, yb + 1.0, 0.0, Hbm)) cv = max(cv, cov.y);
  float ys = b > 0.0 ? 0.0 : 1.0;
  float d = (c.y - ys - a.y * Hm) / (b + a.y * k);
  if (d >= 0.0 && d <= Dp + 1.0) {
    float x = c.x - a.x * (Hm + k * d);
    if (x >= 1.0 && x < W + 1.0) cv = max(cv, cov.z);
  }
  return cv;
}

// corner flag at world px w, pole foot f. Returns 0 none, 1 frame (level in lvl), 2 pennant.
int flagSurface(ivec4 lv, ivec2 f, ivec2 w, ivec3 shape, out int lvl, out float key) {
  int gx = w.x - f.x, h = f.y - w.y;
  lvl = 0; key = -1e9;
  if (h < 0 || h >= shape.x) return 0;
  int top = shape.x - 1 - h;
  key = goalKeyPx(float(f.y), float(h));
  if (top < shape.z && gx >= 1 && gx <= shape.y) return 2;
  if (gx == 0) { lvl = h == 0 ? max(0, lv.x - 1) : lv.x; return 1; }
  if (gx == 1) { lvl = h == 0 ? max(0, lv.y - 1) : lv.y; return 1; }
  return 0;
}

float flagShadow(vec2 a, ivec2 f, ivec2 w, ivec3 shape, float zt) {
  vec2 c = vec2(float(w.x - f.x), float(w.y - f.y));
  float zp = zt * float(shape.z) / float(shape.x);
  if (goalBoxHit(c, a, 0.0, 1.0, 0.0, 1.0, 0.0, zt)) return 1.0;
  if (goalBoxHit(c, a, 1.0, 1.0 + float(shape.y), 0.0, 1.0, zt - zp, zt)) return 1.0;
  return 0.0;
}
`;

registerInclude('goal', GOAL_GLSL);
