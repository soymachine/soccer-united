// pitch.js — render pass P1a (SYNTHESIS §2.3, §4.4): one fullscreen triangle
// into the G-buffer that writes, per low-res pixel,
//   grass   ramp 'grass:<type>', level = TILE64 index (0 grassA, 1 grassDark, 2 grassB)
//   lines   ramp 'line', level 0 (white) / 1 (grey spot corners)
//   shadow  ramp 'shadow' where mask > bayer2(worldPx)      (mask from pass P0)
//           Night-mode hook (§2.5): the mask has one channel per light
//           (fc.lightCount, set by the shadow pass); k = number of covered
//           channels picks ramp coverRamps[k − 1] (default: 'shadow' for any k;
//           setCoverRamps() installs per-count ramps, e.g. darker grass).
// The pitch is the far plane: depth is not written (cleared to 1.0).
//
// Everything is world-anchored on integer world px, so the camera scrolls
// the pitch as a rigid block (no swimming). All markings are analytic rules on
// integer pixel coordinates; ellipses (centre circle, D arc, corner arcs) use
// a per-row extent table computed here on the CPU (ellipseExtents) and read in
// the shader, which reproduces the ref's stepped arc runs exactly.
//
// Geometry is the locked world-px table in src/game/pitch.js (PX); the top
// half mirrors the bottom half with y' = 554 − y.
//
// U11 surfaces (game/conditions.js; view.pitch.type 'wet' | 'snow' | 'hard' | 'muddy'; 'normal'
// runs the exact pre-U11 path): world-anchored integer-hash value noise picks patches drawn
// with ramp 'patch:<type>' (puddles, trodden snow / grass showing through, bare dirt, mud),
// the base grass uses 'grass:<type>' (level 3 = gloss / straw speckles), lines 'line:<type>'
// when defined (snow: blue paint, partly covered), shadows 'shadow:<type>'. Mud patches follow
// view.pitch.mudPx (centre / goalmouth ellipses in world px, same as the sim's mud). Rain
// ripples (view.pitch.ripple > 0) use the presentation clock view.pitch.time (frames).
// Ramps come from game/view/weather.js (palette colours, so the frame stays indexed).

import { PX } from '../../../game/pitch.js';
import { createProgram } from '../../gl/program.js';
import { createDataTexture, bindTexture } from '../../gl/target.js';
import '../gbuffer.js';   // registers the "gbuffer" GLSL include (FLAG_*, bayer2, targetToWorld)

/**
 * The exact 16×64 grass index tile from the ref (docs/research/ref-crops/
 * analysis.json → grass.tile_16x64; '.'=0 grassA, ','=1 grassDark, ':'=2 grassB).
 * Rows 0..31 and 32..63 are the two 32-px mowing bands.
 * Lookup: idx = TILE64[(py + 5) & 63][(px + 7) & 15]   (world px, §2.3).
 */
export const TILE64 = [
  '.....,.,:.,:,...', ',.,.:.:....,.,:.', '...,....,,:..,..', '.,:..,.,.:.....,',
  '::.,..:...,::,.,', '..,:..,,..:,,...', ',,...,..,.:,:..:', ',..:..,.:...:.:.',
  '....,.:.,,:.,...', ',:,.:.:,:....,:.', '.:...,,..:,...,:', ',,:........,,...',
  '.,.:,.,:.,...,:.', ',..:.,:..:.:....', '.....,:.::..:,.,', ',.::,.,...,...,:',
  '.....,.,:.,:,...', ',.,.:.:....,.,:.', '...,....,,:..,..', '.,:..,.,.:.....,',
  '::.,..:...,::,.,', '..,:..,,..:,,...', ',,...,..,.:,:..:', ',..:..,.:...:.:.',
  '....,.:.,,:.,...', ',:,.:.:,:....,:.', '.:...,,..:,...,:', ',,:........,,...',
  '.,.:,.,:.,...,:.', ',..:.,:..:.:....', ':::::,.:..::.,:,', ',:..,:,:::,:::,.',
  ':::::,:,.:,.,:::', ',:,:.:.::::,:,.:', ':::,::::,,.::,::', ':,.::,:,:.:::::,',
  '..:,::.:::,:.,:,', '::,.::,,:::,,:::', ',,:::,::,:.,:::.', ',::.::,:.:::.:.:',
  '::::,:.:,,.:,:::', ',.,:.:.,.::::,.:', ':.:::,,::.,:::,.', ',,.::::::::,,:::',
  ':,:.,:,.:,:::,.:', '.:.,::.,,:,.::,:', ':::::,.:..::.,:,', ',:..,:,:::,:::,.',
  ':::::,:,.:,.,:::', ',:,:.:.::::,:,.:', ':::,::::,,.::,::', ':,.::,:,:.:::::,',
  '..:,::.:::,:.,:,', '::,.::,,:::,,:::', ',,:::,::,:.,:::.', ',::.::,:.:::.:.:',
  '::::,:.:,,.:,:::', ',.,:.:.,.::::,.:', ':.:::,,::.,:::,.', ',,.::::::::,,:::',
  ':,:.,:,.:,:::,.:', '.:.,::.,,:,.::,:', '.....,:.::..:,.,', ',.::,.,...,...,:',
];

/** TILE64 as a Uint8Array(16 × 64) of palette-ramp levels, row-major. */
export function tileIndices() {
  const out = new Uint8Array(16 * 64);
  const code = { '.': 0, ',': 1, ':': 2 };
  TILE64.forEach((row, y) => { for (let x = 0; x < 16; x++) out[y * 16 + x] = code[row[x]]; });
  return out;
}

/**
 * Per-row outer extent of a 1-px stepped ellipse (SYNTHESIS §2.3 D arc).
 * For row offset Y = |dy| (0..ry) the outermost lit column offset is
 *   X(Y) = floor(rx · sqrt(1 − ((max(Y − ½, 0)) / ry)²))
 * i.e. the ellipse's extent at the pixel row's inner edge, floored. A row's
 * run is X(Y+1)+1 .. X(Y) (at least the one pixel X(Y)), which makes the
 * curve 8-connected. With rx 63.5, ry 50 this reproduces all 21 ref D-arc
 * rows (ref rows 131–151) exactly. Returns Int32Array(ry + 2); the last
 * entry is −1 so the apex row's run starts at 0.
 */
export function ellipseExtents(rx, ry) {
  const t = new Int32Array(ry + 2);
  for (let Y = 0; Y <= ry; Y++) {
    const v = Math.max(Y - 0.5, 0) / ry;
    t[Y] = Math.floor(rx * Math.sqrt(Math.max(0, 1 - v * v)) + 1e-9);
  }
  t[ry + 1] = -1;
  return t;
}

/** True if column offset dx is lit on row offset dy for an extents table (CPU twin of the shader test). */
export function ellipseLit(ext, dx, dy) {
  dx = Math.abs(dx); dy = Math.abs(dy);
  const ry = ext.length - 2;
  if (dy > ry) return false;
  const hi = ext[dy], lo = Math.min(ext[dy + 1] + 1, hi);
  return dx >= lo && dx <= hi;
}

/** U11: view.pitch.type → shader surface id (game/conditions.js SURFACES; 'normal' = 0). */
const SURF_IDS = Object.freeze({ normal: 0, wet: 1, snow: 2, hard: 3, muddy: 4 });

/** Default for a RenderView without `pitch` (frozen: no per-frame allocation). */
const EMPTY_PITCH = Object.freeze({});

/** Rows of the ellipse table texture (R32I, 64 wide). */
const ELL_BIG = 0, ELL_CORNER = 1, ELL_W = 128;   // U1: ry up to 126 (default profile ry 75)

const FS = `
#include "gbuffer"
uniform ivec2 uCam;          // world px of screen (0,0)
uniform int uTargetH;        // target height (for the y flip)
uniform ivec2 uTileOff;      // (7, 5)
uniform highp usampler2D uTile;   // 16×64 R8UI
uniform highp isampler2D uEll;    // 128×2 R32I ellipse extents
uniform sampler2D uMask;     // shadow mask RGBA8 (P0, one channel per light), same size as the target
uniform int uLights;         // active mask channels (1 = sun)
uniform ivec4 uCoverRamp;    // ramp id when 1..4 channels cover the pixel
uniform int uMarkings;
uniform int uRampGrass, uRampShadow, uRampLine;
// Locked geometry (bottom half, world px)
uniform ivec2 uPitch;        // (481, 554)
uniform int uHalfway;        // 277
uniform ivec3 uBox;          // x0, x1, y0     penalty box
uniform ivec3 uGA;           // x0, x1, y0     goal area
uniform ivec2 uSpot;         // penalty spot (bottom)
uniform ivec2 uCentre;       // centre spot / circle centre
uniform ivec2 uBigR;         // big ellipse radii row count: (ry, unused)
uniform ivec2 uCornerR;      // corner ellipse (ry, unused)
// U11 surface (0 normal: the pre-U11 path), patch / line ramps, mud zones, ripples
uniform int uSurf;
uniform int uRampPatch;
uniform vec4 uMudC;          // centre patch: cx, cy (world px), rx, ry (px)
uniform vec4 uMudG;          // goalmouths: rx, ry (px), depth from the goal line (px), unused
uniform vec2 uRipple;        // (density 0..1, time in frames)
// U84 the ground (game/stadiums.js): (0, 0, ..) = the grass of the reference with nothing round it
uniform ivec4 uStad;         // mowing pattern, kind, seed, time in frames
uniform ivec4 uStadD;        // first px of the surround beside / behind the lines, track width, unused
uniform vec2 uStadC;         // part of the places taken, part of the people jumping
uniform ivec4 uStadRamp;     // base (wall, step, dark, seat), home crowd, visitors, skin + hair
uniform int uStadTrack;      // track (red, dark red, line, kerb)
uniform highp usampler2D uCrowd;   // U96: the people's atlas (game/view/crowd.js)
uniform int uCrowdRamp[7];   // U96: 3 skins, 4 kinds of hair

out uvec4 oG;                // (ramp, level, objId, flags)

// 1-px stepped ellipse test with the CPU-built extents table.
bool ellipse(int row, int ry, int dx, int dy) {
  dx = abs(dx); dy = abs(dy);
  if (dy > ry) return false;
  int hi = texelFetch(uEll, ivec2(dy, row), 0).r;
  int lo = min(texelFetch(uEll, ivec2(dy + 1, row), 0).r + 1, hi);
  return dx >= lo && dx <= hi;
}

// 0 = no marking, 1 = white, 2 = grey (spot corner)
int marking(ivec2 w) {
  int x = w.x;
  if (x < 0 || x > uPitch.x || w.y < 0 || w.y > uPitch.y) return 0;
  int y = w.y >= uHalfway ? w.y : uPitch.y - w.y;   // fold the top half onto the bottom half
  if (x == 0 || x == uPitch.x) return 1;             // touchlines
  if (y == uPitch.y || w.y == uHalfway) return 1;    // goal lines, halfway line
  // penalty box and goal area
  if (y >= uBox.z && (x == uBox.x || x == uBox.y)) return 1;
  if (y == uBox.z && x >= uBox.x && x <= uBox.y) return 1;
  if (y >= uGA.z && (x == uGA.x || x == uGA.y)) return 1;
  if (y == uGA.z && x >= uGA.x && x <= uGA.y) return 1;
  // spots: 3×3 plus, white centre + N/S/E/W, grey corners
  ivec2 ds = abs(ivec2(x, y) - uSpot), dc = abs(ivec2(x, y) - uCentre);
  if (ds.x <= 1 && ds.y <= 1) return ds.x + ds.y <= 1 ? 1 : 2;
  if (dc.x <= 1 && dc.y <= 1) return dc.x + dc.y <= 1 ? 1 : 2;
  // D arc (outside the box only), centre circle
  if (y < uBox.z && ellipse(${ELL_BIG}, uBigR.x, x - uSpot.x, y - uSpot.y)) return 1;
  if (ellipse(${ELL_BIG}, uBigR.x, x - uCentre.x, y - uCentre.y)) return 1;
  // corner arcs (quarter ellipses inside the pitch)
  int cdy = uPitch.y - y;
  if (ellipse(${ELL_CORNER}, uCornerR.x, x, cdy) || ellipse(${ELL_CORNER}, uCornerR.x, uPitch.x - x, cdy)) return 1;
  return 0;
}

// ---- U11 surface helpers (integer hash: the same pattern on every GPU) ----
uint ihash(ivec2 q) {
  uvec2 p = uvec2(q + ivec2(1 << 20));
  uint h = p.x * 374761393u + p.y * 668265263u;
  h = (h ^ (h >> 13)) * 1274126177u;
  return h ^ (h >> 16);
}
float h01(ivec2 q) { return float(ihash(q) & 65535u) / 65535.0; }
// smooth value noise on a cell-px lattice (world anchored)
float vnoise(ivec2 w, int cell, int salt) {
  ivec2 q = w + ivec2(1 << 20);
  ivec2 c = q / cell;
  vec2 f = vec2(q - c * cell) / float(cell);
  f = f * f * (3.0 - 2.0 * f);
  ivec2 s = ivec2(salt * 7919, salt * 104729);
  float a = h01(c + s), b = h01(c + s + ivec2(1, 0)), d = h01(c + s + ivec2(0, 1)), e = h01(c + s + ivec2(1, 1));
  return mix(mix(a, b, f.x), mix(d, e, f.x), f.y);
}
// rain ripples: one per 22-px cell, an expanding 2:1 ellipse ring for the first half of its cycle
bool ripple(ivec2 w) {
  if (uRipple.x <= 0.0) return false;
  ivec2 q = w + ivec2(1 << 20), c = q / 22;
  float h = h01(c + ivec2(31, 77));
  if (h > uRipple.x) return false;
  float ph = fract(uRipple.y / 40.0 + h * 7.0);
  if (ph > 0.5) return false;
  vec2 ctr = vec2(c * 22) + vec2(4.0 + h01(c + ivec2(5, 9)) * 14.0, 4.0 + h01(c + ivec2(13, 3)) * 14.0);
  vec2 d = vec2(q) + 0.5 - ctr;
  float r = 1.0 + ph * 8.0;
  float e = length(d / vec2(1.0, 0.55));
  return abs(e - r) < 0.55;
}
// 0 = grass, else 1 + patch level (0..3) in ramp 'patch:<type>'; may also hide a line pixel (cover)
int surfacePatch(ivec2 w, uint tile, out bool cover) {
  cover = false;
  // U73: the slow noises are read through a small warp, or their square lattice shows as straight edges
  ivec2 wv = w + ivec2((vec2(vnoise(w, 17, 21), vnoise(w, 17, 22)) - 0.5) * 26.0);
  if (uSurf == 1) {                                   // WET: puddles
    float n = vnoise(wv, 44, 1) * 0.62 + vnoise(w, 13, 2) * 0.38;
    if (n > 0.76) {                                  // U14: fewer, smaller puddles (was 0.72)
      if (n < 0.775) return 2;                       // shallow rim
      bool glint = ((w.y + (1 << 20)) % 4) == 0 && h01(ivec2((w.x + (1 << 20)) >> 2, w.y)) > 0.85;
      return glint ? 3 : 1;                           // reflection streaks / dark water
    }
    return 0;
  }
  if (uSurf == 2) {                                   // SNOW: trodden tracks, grass showing through
    float cx = abs(float(w.x - uCentre.x)) / float(uPitch.x);
    int fy = w.y >= uHalfway ? w.y : uPitch.y - w.y;
    // U73 (owner: a straight vertical cut beside the goal): the worn goalmouth was a rectangle (cx < 0.16 of the
    // pitch). Now a soft ellipse about the goal, sized by the box, its edge pushed in and out by a slow noise
    vec2 gm = vec2(float(w.x - uCentre.x) / (float(uBox.y - uBox.x) * 0.62), float(uPitch.y - fy) / (float(uPitch.y - uBox.z) * 1.7));
    float worn = 1.0 - smoothstep(0.15, 1.0, length(gm) + (vnoise(wv, 70, 11) - 0.5) * 0.7);
    float bias = max(0.0, 0.22 - cx) * 1.1 + worn * 0.26;
    float n = vnoise(wv, 26, 3) * 0.7 + vnoise(w, 9, 4) * 0.3 + bias;
    cover = vnoise(w, 6, 5) > 0.72;
    if (n > 0.95) return 1;                           // grass through
    if (n > 0.8) return 2;                            // trodden slush
    if (n > 0.75) return 3;                           // footprints edge
    return 0;
  }
  if (uSurf == 3) {                                   // DRY: bare, sun-baked patches
    float n = vnoise(wv, 34, 6) * 0.65 + vnoise(w, 11, 7) * 0.35;
    if (n > 0.71) return n > 0.76 ? 1 : 2;
    return 0;
  }
  if (uSurf == 4) {                                   // MUDDY: centre + goalmouths (as the sim), a few splotches
    int fy = w.y >= uHalfway ? w.y : uPitch.y - w.y;
    vec2 dc = (vec2(w) - uMudC.xy) / uMudC.zw;
    vec2 dg = (vec2(float(w.x), float(fy)) - vec2(uMudC.x, float(uPitch.y) - uMudG.z)) / uMudG.xy;
    float d = min(dot(dc, dc), dot(dg, dg));
    float n = vnoise(w, 10, 8) - 0.5;
    d += n * 0.7;
    float s = vnoise(wv, 30, 9);
    if (d < 1.0 || s > 0.8) {
      cover = vnoise(w, 5, 10) > 0.6 && d < 0.8;
      if (h01(w) > 0.95) return 3;                    // wet shine
      return (d < 0.55 || s > 0.86) ? 2 : 1;          // deep / mud
    }
    return 0;
  }
  return 0;
}

// U84: which of the two tones of the mown grass (0 / 1) for patterns other than the reference's bands
int mowBand(ivec2 w) {
  ivec2 c = w - uCentre + ivec2(1 << 14);
  if (uStad.x == 1) return (c.y >> 6) & 1;
  if (uStad.x == 2) return (c.x >> 6) & 1;
  if (uStad.x == 3) return ((c.x >> 6) + (c.y >> 6)) & 1;
  if (uStad.x == 4) return ((c.x + c.y) / 72) & 1;
  if (uStad.x == 5) { vec2 d = vec2(w - uCentre) * vec2(1.0, 1.34); return int(length(d)) / 56 & 1; }
  return (c.y >> 7) & 1;
}
// U84 / U96: distance (px) of a point into the surround beside (x) and behind (y) the lines; the running track taken off
ivec2 around(ivec2 w) { return ivec2(max(-w.x, w.x - uPitch.x) - uStadD.x, max(-w.y, w.y - uPitch.y) - uStadD.y) - (uStad.y == 4 ? uStadD.z : 0); }
// U96: a place of the stands: how far its feet are inside; the first row stands behind the wall, in the near stand below it
bool place(ivec2 f, out int along) {
  ivec2 d = around(f);
  bool ends = d.y >= d.x, near = f.y > uPitch.y;
  int k = max(d.x, d.y), lo = ends ? (near ? 26 : 0) : 14;
  along = ends ? f.x : f.y;
  return k >= lo && (uStad.y != 1 || k < lo + 20) && (uStad.y == 1 || (along + (1 << 14)) % 150 >= 20);
}
// U96: the people: the game's own figures (view/crowd.js atlas), ROW px between rows, COL px between places, the nearest row in
// front. The sides look at the goal of their half, the far end at us, the near end has its back to us.
const int CW = 24, CH = 38, FOOT = 35, ROW = 13, COL = 15;
bool person(ivec2 w, float dens, out int ramp, out int level) {
  ivec2 q = w + ivec2(1 << 14);
  int r0 = q.y / ROW;
  for (int dr = 3; dr >= 0; dr--) {
    int row = r0 + dr, off = (row & 1) * 7, fy = row * ROW;
    int c0 = (q.x + off - CW / 2) / COL;
    for (int dc = 0; dc < 3; dc++) {
      ivec2 c = ivec2(c0 + dc, row);
      uint h = ihash(c + ivec2(uStad.z, 77));
      if (float(h & 1023u) / 1023.0 > dens) continue;
      int k = int(h >> 10) & 0xFFFFF, along;
      ivec2 f = ivec2(c.x * COL - off + COL / 2 + (k & 1), fy) - ivec2(1 << 14);
      if (!place(f, along)) continue;
      int beat = (uStad.w + (k & 127) * 3) >> 4;                                    // his own clock
      bool up = float((k >> 3) & 255) / 255.0 < uStadC.y;
      int pose = up ? ((beat & 1) == 0 ? 3 : 2) : ((beat >> 3) + k) % 7 == 0 ? 1 : (k >> 5) % 5 == 0 ? 1 : 0;
      if (up && (beat & 1) == 0) f.y -= 2;                                          // off the ground
      else if (((beat >> 2) + (k >> 4)) % 5 == 0) f.x += 1;                         // from one foot to the other
      // where he looks: the goal of his half
      ivec2 d = around(f);
      int face;
      if (d.y >= d.x) {
        bool l = f.x < uBox.x, r = f.x > uBox.y;
        face = f.y < 0 ? (l ? 1 : r ? 3 : 2) : (l ? 7 : r ? 5 : 6);
      } else {
        int s = abs(f.y - uCentre.y) < uPitch.y / 9 ? 0 : f.y > uCentre.y ? 1 : -1;
        face = f.x < 0 ? (s + 8) % 8 : 4 - s;
      }
      ivec2 l = ivec2(w.x - f.x + CW / 2, w.y - f.y + FOOT);
      if (l.x < 0 || l.x >= CW || l.y < 0 || l.y >= CH) continue;
      int hair = (k >> 6) % 8; hair = hair < 5 ? 0 : hair < 7 ? 1 : 2;
      int v = int(texelFetch(uCrowd, ivec2((hair * 8 + face) * CW + l.x, pose * CH + l.y), 0).r);
      if (v == 0) continue;
      int part = (v - 1) >> 2; level = (v - 1) & 3;
      if (part == 0) {
        int s = (k >> 9) % 10;
        bool vis = f.y < 0 && f.x > uPitch.x * 7 / 10;                              // the visitors have the top right corner
        ramp = vis ? uStadRamp.z : uStadRamp.y; level = s < 6 ? 0 : s < 8 ? 1 : s == 8 ? 2 : 3;
      } else if (part == 1) { ramp = uStadRamp.w; level = (k >> 12) % 3 == 0 ? 1 : 0; }
      else if (part == 2) ramp = uCrowdRamp[(k >> 13) % 8 < 5 ? 0 : (k >> 13) % 8 < 7 ? 1 : 2];
      else if (part == 3) ramp = uCrowdRamp[3 + (k >> 15) % 5 % 4];
      else { ramp = uStadRamp.w; level = 2; }
      return true;
    }
  }
  return false;
}
// U84: what is round the pitch. true = this pixel is not grass
bool stadium(ivec2 w, out int ramp, out int level) {
  ivec2 d = ivec2(max(-w.x, w.x - uPitch.x) - uStadD.x, max(-w.y, w.y - uPitch.y) - uStadD.y);
  if (d.x < 0 && d.y < 0) return false;
  int kind = uStad.y, r = int(length(max(vec2(d), 0.0)));
  if (kind == 4) {                                   // the running track, then the stand
    if (r < uStadD.z) {
      ramp = uStadTrack; level = r < 2 ? 3 : (r - 2) % 9 == 8 ? 2 : (ihash(w) & 7u) == 0u ? 1 : 0;
      return true;
    }
    d -= uStadD.z;
  }
  int k = max(d.x, d.y);                             // px into the surround (square corners)
  if (k < 0) return false;
  bool ends = d.y >= d.x, near = ends && w.y > uPitch.y;
  ivec2 q = w + ivec2(1 << 14);
  if (kind == 1) {                                   // village: a white rail, a few people, a hedge
    if ((k >= 2 || near) && k < 48 && person(w, uStadC.x * 0.7, ramp, level)) return true;
    if (k < 2) { ramp = uStadRamp.x; level = 0; bool post = ((d.x > d.y ? q.y : q.x) % 26) < 2; if (k == 1 && !post) level = 2; return true; }
    if (k < 38) return false;
    ramp = uStadRamp.x; level = 3; if (vnoise(w, 7, 3) > 0.62) level = 2; if ((ihash(w) & 3u) == 0u) return false; return true;
  }
  if (k < 7) { ramp = uStadRamp.x; level = k == 6 ? 2 : 0; if (k < 2 || k == 4) { ramp = uStadRamp.y; level = 0; } return true; }   // the front wall in the club's colour
  if (person(w, uStadC.x, ramp, level)) return true;
  int along = ends ? q.x : q.y;
  bool aisle = along % 150 < 12;
  ramp = uStadRamp.x;
  int row = (ends ? q.y : d.x + (1 << 14)) % 13;                               // the steps run along the pitch
  if (kind == 2 || aisle) level = row < 2 ? 2 : 1;                             // concrete steps
  else level = row >= 4 && row < 11 && along % 15 > 1 ? 3 : 2;                 // seats
  return true;
}

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);                       // target texel (bottom-up)
  ivec2 w = targetToWorld(t, uTargetH, uCam);              // world px
  ivec2 wp = w + uTileOff + ivec2(1 << 20);                // keep & on positive ints
  int ty = uStad.x == 0 ? wp.y & 63 : (wp.y & 15) + 32 * mowBand(w) + 8;   // U84: the inner rows of a band (its edges fade into the next one)
  uint level = texelFetch(uTile, ivec2(wp.x & 15, ty), 0).r;
  uint ramp = uint(uRampGrass);
  bool cover = false;
  if (uSurf != 0) {
    int sp = surfacePatch(w, level, cover);
    if (sp != 0) { ramp = uint(uRampPatch); level = uint(sp - 1); }
    else if ((uSurf == 1 || uSurf == 3) && level == 2u && h01(w + ivec2(3, 1)) > 0.988) level = 3u;   // gloss / straw
    if (ripple(w)) { ramp = uint(uRampPatch); level = 3u; }
  }
  if (uMarkings != 0) {
    int m = marking(w);
    if (m != 0 && !cover) { ramp = uint(uRampLine); level = uint(m - 1); }
  }
  int sr, sl;
  if (uStad.y != 0 && stadium(w, sr, sl)) { ramp = uint(sr); level = uint(sl); }   // U84
  uint flags = FLAG_GROUND;
  vec4 mask = texelFetch(uMask, t, 0);
  float th = bayer2(w + ivec2(1 << 20));
  int covered = 0;
  for (int c = 0; c < 4; c++) if (c < uLights && mask[c] > th) covered++;
  if (covered > 0) { ramp = uint(uCoverRamp[covered - 1]); level = 0u; flags |= FLAG_SHADOW; }
  oG = uvec4(ramp, level, 0u, flags);
}`;

/**
 * Create the pitch pass. `draw(fc)` expects fc.targets.gbuf bound by the
 * renderer and fc.view.pitch { markings, type }.
 */
export function createPitchPass(glc, { margin = 1, geometry = PX } = {}) {
  const gl = glc.gl;
  const prog = createProgram(glc, { name: 'pitch', fs: FS, defines: { MARGIN: margin } });
  const tile = createDataTexture(glc, { name: 'tile64', w: 16, h: 64, format: 'r8ui', data: tileIndices() });
  let crowd = null, crowdOf = null;   // U96: the texture of view.stadium.crowd
  const ellTex = createDataTexture(glc, { name: 'ellipses', w: ELL_W, h: 2, format: 'r32i', data: new Int32Array(ELL_W * 2) });
  let geo = null;
  // Static uniforms (geometry, target height) are uploaded only when dirty:
  // after setGeometry() and after a context restore (new program object).
  let staticDirty = true;
  const offRestore = glc.onRestore(() => { staticDirty = true; grassType = null; });
  // Cached grass ramp id: recomputed only when view.pitch.type or the palette changes.
  let grassType = null, grassVersion = -1, rampGrass = 0, rampShadow = 0, rampLine = 0, rampPatch = 0, surfId = 0;
  // Night-mode hook: ramp names per number of covered light channels (null = 'shadow').
  let coverNames = null;
  const coverIds = new Int32Array(4);

  /**
   * Set the marking geometry (world px, bottom-half table in the shape of
   * pitch.js PX: width, length, halfway, penaltyBox, goalArea, penaltySpot,
   * centreSpot, centreCircle {rx, ry}, cornerArc {rx, ry}). Default: the lock.
   */
  function setGeometry(g) {
    const big = ellipseExtents(g.centreCircle.rx, g.centreCircle.ry);
    const corner = ellipseExtents(g.cornerArc.rx, g.cornerArc.ry);
    if (big.length > ELL_W || corner.length > ELL_W) throw new Error('ellipse radius too large for the table');
    const ell = new Int32Array(ELL_W * 2).fill(-1);
    ell.set(big, ELL_BIG * ELL_W); ell.set(corner, ELL_CORNER * ELL_W);
    ellTex.update(ell);
    geo = g;
    staticDirty = true;
  }
  setGeometry(geometry);

  /** Upload the per-geometry uniforms (program must be in use). */
  function uploadStatic(u, targetH) {
    gl.uniform1i(u.uTargetH, targetH);
    gl.uniform2i(u.uPitch, geo.width, geo.length);
    gl.uniform1i(u.uHalfway, geo.halfway);
    gl.uniform3i(u.uBox, geo.penaltyBox.x0, geo.penaltyBox.x1, geo.penaltyBox.y0);
    gl.uniform3i(u.uGA, geo.goalArea.x0, geo.goalArea.x1, geo.goalArea.y0);
    gl.uniform2i(u.uSpot, geo.penaltySpot[0], geo.penaltySpot[1]);
    gl.uniform2i(u.uCentre, geo.centreSpot[0], geo.centreSpot[1]);
    gl.uniform2i(u.uBigR, geo.centreCircle.ry, 0);
    gl.uniform2i(u.uCornerR, geo.cornerArc.ry, 0);
    staticDirty = false;
  }

  /** Ramp ids for this frame's grass type; string work only when the type or palette changes. */
  function updateRamps(palette, type) {
    if (type === grassType && palette.version === grassVersion) return;
    const name = `grass:${type}`;
    rampGrass = palette.hasRamp(name) ? palette.ramp(name) : palette.ramp('grass:normal');
    rampShadow = palette.ramp('shadow');
    rampLine = palette.ramp('line');
    // U11: surface patches / lines / shadows (only with the surface's ramps defined)
    surfId = SURF_IDS[type] ?? 0;
    if (surfId && !palette.hasRamp(`patch:${type}`)) surfId = 0;
    rampPatch = surfId ? palette.ramp(`patch:${type}`) : 0;
    if (surfId && palette.hasRamp(`line:${type}`)) rampLine = palette.ramp(`line:${type}`);
    if (surfId && palette.hasRamp(`shadow:${type}`)) rampShadow = palette.ramp(`shadow:${type}`);
    for (let k = 0; k < 4; k++) {
      const n = coverNames && coverNames[Math.min(k, coverNames.length - 1)];
      coverIds[k] = n && palette.hasRamp(n) ? palette.ramp(n) : rampShadow;
    }
    grassType = type; grassVersion = palette.version;
  }

  return {
    name: 'pitch',
    setGeometry,
    /** Night-mode hook: ramp names used when 1..4 light channels cover a pixel (null = 'shadow'). */
    setCoverRamps(names) { coverNames = names ? names.slice(0, 4) : null; grassType = null; },
    get geometry() { return geo; },
    /** U2: the target height changed (variable frame): re-upload the static uniforms. */
    resize() { staticDirty = true; },
    draw(fc) {
      const { view, targets, palette } = fc;
      const p = view.pitch || EMPTY_PITCH;
      prog.use();
      const u = prog.u;
      if (staticDirty) uploadStatic(u, targets.gbuf.h);
      gl.uniform2i(u.uCam, view.camPx[0], view.camPx[1]);
      const off = p.tileOffset || geo.grassTileOffset || PX.grassTileOffset;
      gl.uniform2i(u.uTileOff, off[0], off[1]);
      gl.uniform1i(u.uMarkings, p.markings === false ? 0 : 1);
      updateRamps(palette, p.type || 'normal');
      gl.uniform1i(u.uRampGrass, rampGrass);
      gl.uniform1i(u.uRampShadow, rampShadow);
      gl.uniform1i(u.uRampLine, rampLine);
      gl.uniform1i(u.uLights, fc.lightCount || 1);
      gl.uniform4i(u.uCoverRamp, coverIds[0], coverIds[1], coverIds[2], coverIds[3]);
      // U11 surface (0 = normal: the shader takes the pre-U11 path)
      gl.uniform1i(u.uSurf, surfId);
      if (surfId) {
        gl.uniform1i(u.uRampPatch, rampPatch);
        const m = p.mudPx;
        if (m) { gl.uniform4f(u.uMudC, m[0], m[1], m[2], m[3]); gl.uniform4f(u.uMudG, m[4], m[5], m[6], 0); }
        gl.uniform2f(u.uRipple, p.ripple || 0, p.time || 0);
      }
      // U84: the home side's ground (view.stadium, set by game/view/stadium.js)
      const st = view.stadium;
      if (st) {
        gl.uniform4i(u.uStad, st.mow, st.kind, st.seed, st.time | 0);
        gl.uniform4i(u.uStadD, st.dx, st.dy, st.track, 0);
        gl.uniform2f(u.uStadC, st.crowd ? st.dens : -1, st.jump);
        gl.uniform4i(u.uStadRamp, st.ramps[0], st.ramps[1], st.ramps[2], st.ramps[3]);
        gl.uniform1i(u.uStadTrack, st.ramps[4]);
        gl.uniform1iv(u.uCrowdRamp, st.people);
        if (st.crowd && st.crowd !== crowdOf) { crowd?.dispose(); crowdOf = st.crowd; crowd = createDataTexture(glc, { name: 'crowd', w: crowdOf.w, h: crowdOf.h, format: 'r8ui', data: crowdOf.data }); }
      } else gl.uniform4i(u.uStad, 0, 0, 0, 0);
      bindTexture(gl, 0, tile.tex, u.uTile);
      bindTexture(gl, 1, ellTex.tex, u.uEll);
      bindTexture(gl, 2, targets.mask.color, u.uMask);
      bindTexture(gl, 3, (crowd || tile).tex, u.uCrowd);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      fc.drawFullscreen();
      gl.depthMask(true);
    },
    dispose() { offRestore(); prog.dispose(); tile.dispose(); ellTex.dispose(); crowd?.dispose(); },
  };
}
