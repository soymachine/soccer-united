// font.js — the 5×7 HUD font (docs/design/font5x7.txt, embedded as
// font5x7.js) and the indexed HUD layer it rasterizes into (hud.md §0).
//
// The HUD is pixel art in the 320×256 frame. Everything the HUD/menus draw
// goes into ONE indexed layer: a Uint8Array(320·256) where 0 = transparent and
// v > 0 = palette index v − 1 (plus two special values, below). The GL pass
// render/passes/hud.js uploads the layer as an R8UI texture and composites it
// over the resolved frame with the palette colour table, so the HUD can only
// contain palette colours (and is pixel-exact vs ref/locked/hud_mock.png).
// Rasterizing on the CPU keeps the HUD deterministic and testable in Node
// (tests/hud.test.mjs composites it over ref/soccer_ref.png and diffs the mock).
//
//   import { createLayer, drawText, textWidth, panel } from './font.js';
//   const L = createLayer();             // 320×256
//   L.clear();
//   drawText(L, "37'", 315 - textWidth("37'"), 6, 4);          // ink index 4, black shadow
//   drawText(L, 'GOAL!', 117, 102, 4, { scale: 3 });            // big: outline 9, shadow +1
//   panel(L, 40, 60, 279, 199);                                  // fill 7, border 4, drop edge 3
//
// Rules (hud.md §0): advance 6 px, line pitch 9 px, text uppercase only
// (a–z map to A–Z; unknown characters advance like a space). Every glyph gets
// a 1-px black (3) shadow at (+1,+1), drawn as a full shadow pass BEFORE the
// ink pass, so a shadow never covers ink of the same string. Big text (×k):
// nearest-neighbour scaled ink, a 1-px outline (8-neighbour ring, index 9 by
// default) and a black shadow of ink+outline at +max(1, floor(k/2)).
//
// Special layer values (hud pass): HOLE (255) = show the undimmed frame
// (used for windows into the live render while the rest is dimmed).

import { GLYPHS5X7 } from './font5x7.js';

export const GLYPH_W = 5, GLYPH_H = 7, ADVANCE = 6, LINE = 9;
export const SHADOW = 3, INK = 4, OUTLINE = 9;
/** Layer value: undimmed frame (a window through the dim; see passes/hud.js). */
export const HOLE = 255;

/** char → Uint8Array(35) (1 = ink). */
export const FONT = new Map(GLYPHS5X7.map(([ch, rows]) => [ch, Uint8Array.from(rows, (c) => (c === '#' ? 1 : 0))]));

/** Glyph for one character (uppercased; null = blank cell). */
export function glyph(ch) {
  return FONT.get(ch) || FONT.get(ch.toUpperCase()) || null;
}

/** Text width in px: w(s, k) = (6·len − 1)·k (hud.md §0). */
export function textWidth(s, k = 1) { return s.length ? (ADVANCE * s.length - 1) * k : 0; }
/** x for text centred on column cx (default 160): cx − floor(w/2). */
export function centreX(s, k = 1, cx = 160) { return cx - Math.floor(textWidth(s, k) / 2); }

/**
 * The indexed HUD layer. px[i] = 0 transparent, else palette index + 1
 * (HOLE = 255). `version` bumps on every change so the pass uploads only when
 * needed; `used` is false after clear() until something is drawn.
 */
export function createLayer(w = 320, h = 256) {
  const L = {
    w, h, px: new Uint8Array(w * h), version: 0, used: false,
    /**
     * Drawing origin (U2): plot/fillRect add (ox, oy), so the 320×256 menu layouts
     * can be drawn centred in a larger variable frame (layer.origin(ox, oy)).
     * 0, 0 by default; the HUD draws in frame coordinates (L.w × L.h).
     */
    ox: 0, oy: 0,
    origin(x, y) { L.ox = x | 0; L.oy = y | 0; },
    /** U2: resize to the frame (clears the layer). No-op when unchanged. */
    resize(nw, nh) {
      if (nw === L.w && nh === L.h) return false;
      L.w = nw; L.h = nh;
      if (L.px.length < nw * nh) L.px = new Uint8Array(nw * nh);
      else L.px = L.px.subarray(0, nw * nh);
      L.px.fill(0); L.used = false; L.version++;
      return true;
    },
    /** Dim the frame under the HUD (hud.md §0 dim remap). Read by the hud pass. */
    dim: false,
    clear() { if (L.used) L.px.fill(0); L.used = false; L.dim = false; L.zoomN = 0; L.version++; },
    /** Zoom windows (passes/hud.js): Int32Array [dx, dy, dw, dh, sx, sy, k] × 2 and their count. */
    zoom: new Int32Array(14), zoomN: 0,
  };
  return L;
}

/** Set one pixel to palette index idx (clipped). */
export function plot(L, x, y, idx) {
  x += L.ox; y += L.oy;
  if (x < 0 || y < 0 || x >= L.w || y >= L.h) return;
  L.px[y * L.w + x] = idx === HOLE ? HOLE : idx + 1;
  L.used = true;
}

/** Fill the inclusive rect x0..x1, y0..y1 with palette index idx (HOLE allowed; -1 = transparent). */
export function fillRect(L, x0, y0, x1, y1, idx) {
  if (L.ox || L.oy) { x0 += L.ox; x1 += L.ox; y0 += L.oy; y1 += L.oy; }
  if (x0 < 0) x0 = 0; if (y0 < 0) y0 = 0;
  if (x1 >= L.w) x1 = L.w - 1; if (y1 >= L.h) y1 = L.h - 1;
  if (x1 < x0 || y1 < y0) return;
  const v = idx === HOLE ? HOLE : idx + 1;
  for (let y = y0; y <= y1; y++) L.px.fill(v, y * L.w + x0, y * L.w + x1 + 1);
  L.used = true;
}

/** 1-px rectangle outline (inclusive). */
export function strokeRect(L, x0, y0, x1, y1, idx) {
  fillRect(L, x0, y0, x1, y0, idx); fillRect(L, x0, y1, x1, y1, idx);
  fillRect(L, x0, y0, x0, y1, idx); fillRect(L, x1, y0, x1, y1, idx);
}

/** Panel (hud.md §0): fill 7, 1-px border 4, black drop edge under and right. */
export function panel(L, x0, y0, x1, y1, { fill = 7, border = 4 } = {}) {
  fillRect(L, x0, y0, x1, y1, fill);
  if (border >= 0) strokeRect(L, x0, y0, x1, y1, border);
  fillRect(L, x0 + 1, y1 + 1, x1 + 1, y1 + 1, SHADOW);
  fillRect(L, x1 + 1, y0 + 1, x1 + 1, y1 + 1, SHADOW);
}

// Scratch mask for big text (ink = 1, outline = 2), reused: no per-call allocation
// beyond growth to the largest string drawn.
let scratch = new Uint8Array(0);

/**
 * Draw a string. ink: palette index. Options:
 *  scale   k ≥ 1 (default 1)
 *  shadow  shadow index (default 3; -1 = none)
 *  outline outline index for k > 1 (default 9; -1 = none). Ignored at k = 1.
 *  limit   draw only the first `limit` characters (letter-by-letter reveals)
 *  dy      per-character y offsets (array/typed array; drop-in animations)
 * Returns the text width (px, outline excluded).
 */
export function drawText(L, s, x, y, ink, o = undefined) {
  const k = o?.scale || 1;
  const sh = o?.shadow ?? SHADOW;
  const n = Math.min(s.length, o?.limit ?? s.length);
  const dy = o?.dy || null;
  if (k === 1) {
    // shadow pass, then ink pass (hud.md §0)
    if (sh >= 0) for (let i = 0; i < n; i++) blit1(L, s[i], x + ADVANCE * i + 1, y + 1 + (dy ? dy[i] : 0), sh);
    for (let i = 0; i < n; i++) blit1(L, s[i], x + ADVANCE * i, y + (dy ? dy[i] : 0), ink);
    return textWidth(s);
  }
  // Big text: build ink/outline in a padded mask, then shadow → outline → ink.
  const ol = o?.outline ?? OUTLINE;
  let maxDy = 0, minDy = 0;
  if (dy) for (let i = 0; i < n; i++) { if (dy[i] > maxDy) maxDy = dy[i]; if (dy[i] < minDy) minDy = dy[i]; }
  const W = ADVANCE * k * s.length + 2, H = GLYPH_H * k + 2 + (maxDy - minDy);
  if (scratch.length < W * H) scratch = new Uint8Array(W * H);
  const m = scratch; m.fill(0, 0, W * H);
  for (let i = 0; i < n; i++) {
    const g = glyph(s[i]); if (!g) continue;
    const ox = 1 + ADVANCE * k * i, oy = 1 + (dy ? dy[i] : 0) - minDy;
    for (let r = 0; r < GLYPH_H; r++) for (let c = 0; c < GLYPH_W; c++) {
      if (!g[r * GLYPH_W + c]) continue;
      for (let yy = 0; yy < k; yy++) m.fill(1, (oy + r * k + yy) * W + ox + c * k, (oy + r * k + yy) * W + ox + c * k + k);
    }
  }
  if (ol >= 0) {
    for (let yy = 0; yy < H; yy++) for (let xx = 0; xx < W; xx++) {
      if (m[yy * W + xx] !== 0) continue;
      let near = false;
      for (let a = -1; a <= 1 && !near; a++) for (let b = -1; b <= 1; b++) {
        const X = xx + b, Y = yy + a;
        if (X >= 0 && Y >= 0 && X < W && Y < H && m[Y * W + X] === 1) { near = true; break; }
      }
      if (near) m[yy * W + xx] = 2;
    }
  }
  const x0 = x - 1, y0 = y - 1 + minDy, so = Math.max(1, k >> 1);
  if (sh >= 0) for (let i = 0; i < W * H; i++) if (m[i]) plot(L, x0 + (i % W) + so, y0 + ((i / W) | 0) + so, sh);
  for (let i = 0; i < W * H; i++) if (m[i]) plot(L, x0 + (i % W), y0 + ((i / W) | 0), m[i] === 1 ? ink : ol);
  return textWidth(s, k);
}

function blit1(L, ch, x, y, idx) {
  const g = glyph(ch); if (!g) return;
  for (let r = 0; r < GLYPH_H; r++) for (let c = 0; c < GLYPH_W; c++) if (g[r * GLYPH_W + c]) plot(L, x + c, y + r, idx);
}

/** Text centred on cx (default 160). Returns the x used. */
export function drawTextC(L, s, y, ink, o = undefined, cx = 160) {
  const x = centreX(s, o?.scale || 1, cx);
  drawText(L, s, x, y, ink, o);
  return x;
}
/** Text right-aligned so its last ink column is xr (the shadow lands on xr + 1). */
export function drawTextR(L, s, xr, y, ink, o = undefined) {
  const x = xr - textWidth(s, o?.scale || 1) + 1;
  drawText(L, s, x, y, ink, o);
  return x;
}

/**
 * Parse a shape from rows of '#'/'.' (marker, arrows) → { w, h, cells }.
 * Shapes are built once at module load, never per frame.
 */
export function shape(rows) {
  const h = rows.length, w = rows[0].length, cells = new Uint8Array(w * h);
  rows.forEach((r, y) => { for (let x = 0; x < w; x++) cells[y * w + x] = r[x] === '#' ? 1 : 0; });
  return { w, h, cells };
}
/** Shape transforms (for the edge arrows): mirror x, rotate 90° counter-clockwise, trim empty border. */
export function mirrorX(s) { const c = new Uint8Array(s.w * s.h); for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) c[y * s.w + x] = s.cells[y * s.w + s.w - 1 - x]; return { w: s.w, h: s.h, cells: c }; }
export function mirrorY(s) { const c = new Uint8Array(s.w * s.h); for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) c[y * s.w + x] = s.cells[(s.h - 1 - y) * s.w + x]; return { w: s.w, h: s.h, cells: c }; }
export function rotCCW(s) { const w = s.h, h = s.w, c = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) c[y * w + x] = s.cells[x * s.w + (s.w - 1 - y)]; return { w, h, cells: c }; }
export function trim(s) {
  let x0 = s.w, y0 = s.h, x1 = -1, y1 = -1;
  for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) if (s.cells[y * s.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const w = x1 - x0 + 1, h = y1 - y0 + 1, c = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) c[y * w + x] = s.cells[(y + y0) * s.w + x + x0];
  return { w, h, cells: c };
}

/** Draw a shape with the standard HUD rule: full black shadow at (+1,+1), then ink. */
export function drawShape(L, s, x, y, ink, sh = SHADOW) {
  if (sh >= 0) for (let i = 0; i < s.cells.length; i++) if (s.cells[i]) plot(L, x + (i % s.w) + 1, y + ((i / s.w) | 0) + 1, sh);
  for (let i = 0; i < s.cells.length; i++) if (s.cells[i]) plot(L, x + (i % s.w), y + ((i / s.w) | 0), ink);
}
