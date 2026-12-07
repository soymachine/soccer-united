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

void main() {
  ivec2 t = ivec2(gl_FragCoord.xy);                       // target texel (bottom-up)
  ivec2 w = targetToWorld(t, uTargetH, uCam);              // world px
  ivec2 wp = w + uTileOff + ivec2(1 << 20);                // keep & on positive ints
  uint level = texelFetch(uTile, ivec2(wp.x & 15, wp.y & 63), 0).r;
  uint ramp = uint(uRampGrass);
  if (uMarkings != 0) {
    int m = marking(w);
    if (m != 0) { ramp = uint(uRampLine); level = uint(m - 1); }
  }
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
  const ellTex = createDataTexture(glc, { name: 'ellipses', w: ELL_W, h: 2, format: 'r32i', data: new Int32Array(ELL_W * 2) });
  let geo = null;
  // Static uniforms (geometry, target height) are uploaded only when dirty:
  // after setGeometry() and after a context restore (new program object).
  let staticDirty = true;
  const offRestore = glc.onRestore(() => { staticDirty = true; grassType = null; });
  // Cached grass ramp id: recomputed only when view.pitch.type or the palette changes.
  let grassType = null, grassVersion = -1, rampGrass = 0, rampShadow = 0, rampLine = 0;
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
      bindTexture(gl, 0, tile.tex, u.uTile);
      bindTexture(gl, 1, ellTex.tex, u.uEll);
      bindTexture(gl, 2, targets.mask.color, u.uMask);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      fc.drawFullscreen();
      gl.depthMask(true);
    },
    dispose() { offRestore(); prog.dispose(); tile.dispose(); ellTex.dispose(); },
  };
}
