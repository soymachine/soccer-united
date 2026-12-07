// viewport.js — fullscreen variable framebuffer + integer zoom (U2, D-U2-front-1).
//
// The game no longer letterboxes a fixed 320×256 frame: the logical
// framebuffer is fw × fh = ceil(cw / s) × ceil(ch / s) for an INTEGER pixel
// scale s (device px per game px), so it always covers the whole canvas
// (any aspect ratio) and every game pixel is exactly s × s device pixels.
// The at most s − 1 overflowing device px are split evenly on both sides
// (x / y ≤ 0: the edge game pixels are cropped by < 1 game px).
//
// Zoom = the choice of s. Zooming out (smaller s) shows more pitch with
// smaller on-screen pixels; the pixel-art look (1 game px = s × s) is the
// same at every level. Levels are the integer scales whose framebuffer
// "cover" k = min(fw / 320, fh / 256) lies in [minCover, maxCover] and whose
// pixel count is ≤ maxPixels (perf bound), see render.json `zoom`.
// Default level: k closest to 1 (log distance), i.e. for landscape screens
// the visible height closest to the old 256 rows. The menu (UI) level is a
// level whose framebuffer holds the whole 320×256 menu layout.
//
// Pure functions (tests/viewport.test.mjs); main.js owns the live state.

export const REF_W = 320, REF_H = 256;
export const ZOOM_DEFAULTS = Object.freeze({ minCover: 0.7, maxCover: 2.15, maxPixels: 960 * 544 });

/** Fill layout for an integer scale s on a cw × ch device-px canvas. */
export function fillLayout(cw, ch, s, out = {}) {
  s = Math.max(1, s | 0);
  const fw = Math.max(1, Math.ceil(cw / s)), fh = Math.max(1, Math.ceil(ch / s));
  const w = fw * s, h = fh * s;
  out.scale = s; out.fw = fw; out.fh = fh; out.w = w; out.h = h;
  out.x = Math.floor((cw - w) / 2); out.y = Math.floor((ch - h) / 2);
  out.cw = cw; out.ch = ch;
  return out;
}

/** Cover factor of a framebuffer relative to the 320×256 reference frame. */
export const coverOf = (fw, fh) => Math.min(fw / REF_W, fh / REF_H);

/**
 * Zoom levels for a canvas: { scales (ascending s = from FAR to NEAR), def (index),
 * ui (index of the menu level), fit (the old letterbox scale) }.
 */
export function zoomLevels(cw, ch, Z = ZOOM_DEFAULTS) {
  const minC = Z.minCover ?? ZOOM_DEFAULTS.minCover, maxC = Z.maxCover ?? ZOOM_DEFAULTS.maxCover;
  const maxP = Z.maxPixels ?? ZOOM_DEFAULTS.maxPixels;
  const fit = Math.max(1, Math.floor(Math.min(cw / REF_W, ch / REF_H)));
  const scales = [];
  const sMax = Math.max(1, Math.ceil(Math.max(cw, ch) / 64));
  for (let s = 1; s <= sMax; s++) {
    const fw = Math.ceil(cw / s), fh = Math.ceil(ch / s), k = coverOf(fw, fh);
    if (k >= minC && k <= maxC && fw * fh <= maxP) scales.push(s);
  }
  if (!scales.length) scales.push(fit);   // tiny / odd screens: the old fit scale only
  let def = 0, best = Infinity;
  for (let i = 0; i < scales.length; i++) {
    const s = scales[i], d = Math.abs(Math.log(coverOf(Math.ceil(cw / s), Math.ceil(ch / s))));   // lint-allow: presentation
    if (d < best - 1e-9) { best = d; def = i; }
  }
  // menu level: the nearest (largest s) level that still holds 320×256; else the fit scale
  let ui = -1;
  for (let i = scales.length - 1; i >= 0; i--) {
    const s = scales[i];
    if (Math.ceil(cw / s) >= REF_W && Math.ceil(ch / s) >= REF_H) { ui = i; break; }
  }
  return { scales, def, ui, fit };
}

/** Level index for a stored zoom offset (0 = default; + = nearer / bigger pixels), clamped. */
export function levelIndex(levels, zoom) {
  const i = levels.def + (zoom | 0);
  return i < 0 ? 0 : i >= levels.scales.length ? levels.scales.length - 1 : i;
}

/**
 * Scale for the menus while the play scale is `s`: s itself if its frame holds 320×256 but is
 * less than 2× it on some axis (the 320×256 panels still fill a good part of the screen);
 * otherwise (too small to hold the menus, or a far zoom where they would shrink to ≤ 1/2 of the
 * screen, U2-fix) the UI level = the nearest level that holds 320×256.
 */
export function menuScale(levels, cw, ch, s) {
  const fw = Math.ceil(cw / s), fh = Math.ceil(ch / s);
  if (fw >= REF_W && fh >= REF_H && (fw < 2 * REF_W || fh < 2 * REF_H)) return s;
  const ui = levels.ui >= 0 ? levels.scales[levels.ui] : levels.fit;
  return fw >= REF_W && fh >= REF_H ? Math.max(s, ui) : ui;
}
