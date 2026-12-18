// scale.js — the U21 UI layer size and scale (docs/design/UI-U21.md §1.1). Pure.
//
// The new manager / menu UI is drawn into its own indexed layer (font.js createLayer)
// with its own integer scale, independent of the 320×256 game frame and its zoom:
//   full     640×360 design size (desktop, large tablets)
//   compact  480×270 design size (phones, small tablets, small windows)
// 'auto' picks compact when 640×360 would get less than 1.5 CSS px per UI px:
//   devW / dpr < 960 || devH / dpr < 540.
// s = integer device px per UI px = max(1, floor(min(devW / dw, devH / dh))).
// The layer covers the whole canvas: uw × uh = floor(devW / s) × floor(devH / s)
// (≥ dw × dh except when s = 1 on a too small screen: layouts clip there), and the
// leftover device px (< s) are split evenly (x, y = the layer's top-left in device px).
//
//   const L = uiLayout(canvas.width, canvas.height, devicePixelRatio, { mode: 'auto' }, L);
//   uiPoint(L, clientX, clientY, out)   // client CSS px → UI px [ux, uy] (integers; may be outside)

export const UI_SIZES = Object.freeze({ full: Object.freeze([640, 360]), compact: Object.freeze([480, 270]) });
/** CSS px thresholds of the auto rule (1.5 CSS px per UI px at 640×360). */
export const UI_AUTO_MIN = Object.freeze([960, 540]);

/** 'full' | 'compact' for a canvas of devW × devH device px at dpr (mode 'auto' | 'full' | 'compact'). */
export function uiModeFor(devW, devH, dpr = 1, mode = 'auto') {
  if (mode === 'full' || mode === 'compact') return mode;
  const d = dpr > 0 ? dpr : 1;
  return devW / d < UI_AUTO_MIN[0] || devH / d < UI_AUTO_MIN[1] ? 'compact' : 'full';
}

/**
 * The UI layout for a devW × devH device-px canvas.
 * @returns out = { mode, dw, dh, s, uw, uh, x, y, cw, ch, dpr }
 */
export function uiLayout(devW, devH, dpr = 1, { mode = 'auto' } = {}, out = {}) {
  const cw = Math.max(1, devW | 0), ch = Math.max(1, devH | 0);
  const m = uiModeFor(cw, ch, dpr, mode);
  const [dw, dh] = UI_SIZES[m];
  const s = Math.max(1, Math.floor(Math.min(cw / dw, ch / dh)));
  const uw = Math.max(1, Math.floor(cw / s)), uh = Math.max(1, Math.floor(ch / s));
  out.mode = m; out.dw = dw; out.dh = dh; out.s = s; out.uw = uw; out.uh = uh;
  out.x = (cw - uw * s) >> 1; out.y = (ch - uh * s) >> 1;
  out.cw = cw; out.ch = ch; out.dpr = dpr > 0 ? dpr : 1;
  return out;
}

/** Client CSS px (relative to the canvas, which fills the window) → UI px [ux, uy] (floored). */
export function uiPoint(L, cx, cy, out = [0, 0]) {
  const d = L.dpr || 1;
  out[0] = Math.floor((cx * d - L.x) / L.s);
  out[1] = Math.floor((cy * d - L.y) / L.s);
  return out;
}

/** Same layout? (avoids re-allocating the layer on identical resizes). */
export function sameUiLayout(a, b) {
  return !!a && !!b && a.mode === b.mode && a.s === b.s && a.uw === b.uw && a.uh === b.uh && a.x === b.x && a.y === b.y;
}
