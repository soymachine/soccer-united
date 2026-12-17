// kit.js — U21 UI-overhaul MOCKUP toolkit (tools only, not game code).
// Pixel widgets drawn into the game's own indexed HUD layer (src/engine/render/font.js:
// createLayer / drawText / fillRect / panel) at any layer size, then shown with a small palette.
// Palette = the 11 reference colours (data/tuning/render.json base) + HUD U1/U2 + 3 proposed UI
// slots (PANEL_HI, PANEL_LO, dim pitch for the wallpaper). Everything is hard pixels: no alpha,
// no anti-aliasing; "transparency" is a 50 % checker dither.

import {
  createLayer, drawText, drawTextR, textWidth, fillRect, strokeRect, plot,
} from '../../src/engine/render/font.js';

export { createLayer, drawText, drawTextR, textWidth, fillRect, strokeRect, plot };

// ---- palette (index → rgb) ----
export const PAL = [
  [112, 144, 0], [96, 144, 0], [144, 144, 0], [0, 0, 0], [240, 240, 240], [240, 112, 16], [160, 64, 0],
  [0, 48, 0], [144, 144, 144], [240, 0, 0], [112, 32, 16],
  [240, 224, 64],  // 11 U1 yellow (HUD)
  [64, 192, 240],  // 12 U2 cyan (HUD)
  [16, 80, 16],    // 13 PANEL_HI  (new UI slot: header bands, hover rows, raised buttons)
  [0, 32, 0],      // 14 PANEL_LO  (new UI slot: wells, top/bottom bars, zebra rows)
  [48, 64, 0],     // 15 dim grass A (menu dim remap of 0)
  [64, 64, 0],     // 16 dim grass B (dim remap of 2)
  [112, 112, 112], // 17 dim white (dim remap of 4: pitch lines behind menus)
  [64, 64, 64],    // 18 dim grey (dim remap of 8 / 12, modal backdrop only)
];
export const C = {
  GA: 0, GD: 1, GB: 2, K: 3, W: 4, OR: 5, BR: 6, P: 7, GR: 8, R: 9, DK: 10, Y: 11, CY: 12, HI: 13, LO: 14,
  DA: 15, DB: 16, DL: 17,
};

/** Render layer → canvas 2D (nearest-neighbour ×scale). */
export function present(L, canvas, scale) {
  const w = L.w, h = L.h;
  const src = document.createElement('canvas'); src.width = w; src.height = h;
  const ctx = src.getContext('2d'); const img = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const v = L.px[i]; const c = v ? PAL[v - 1] || [255, 0, 255] : [0, 0, 0];
    img.data[i * 4] = c[0]; img.data[i * 4 + 1] = c[1]; img.data[i * 4 + 2] = c[2]; img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  canvas.width = w * scale; canvas.height = h * scale;
  const out = canvas.getContext('2d'); out.imageSmoothingEnabled = false;
  out.drawImage(src, 0, 0, w * scale, h * scale);
}

// ---- basics ----
export const T = (L, s, x, y, ink = C.W, o) => drawText(L, s, x, y, ink, o);
export const TR = (L, s, xr, y, ink = C.W, o) => drawTextR(L, s, xr, y, ink, o);
export const TC = (L, s, cx, y, ink = C.W, o) => drawText(L, s, cx - (textWidth(s, o?.scale || 1) >> 1), y, ink, o);
export const NS = { shadow: -1 };
export const tw = (s, k = 1) => textWidth(s, k);
export const rect = fillRect, box = strokeRect;

/** Dimmed pitch wallpaper (menus sit on the dimmed live pitch today). */
export function pitchBg(L) {
  for (let x = 0; x < L.w; x++) fillRect(L, x, 0, x, L.h - 1, ((x / 24) | 0) % 2 ? C.DA : C.DB);
  // grass grain
  for (let y = 0; y < L.h; y += 3) for (let x = (y * 7) % 5; x < L.w; x += 9) plot(L, x, y, C.DA + ((((x / 24) | 0) + 1) % 2));
  const cx = L.w >> 1, cy = L.h >> 1;
  fillRect(L, cx, 0, cx, L.h - 1, C.DL);
  circle(L, cx, cy, 40, C.DL);
}
export function circle(L, cx, cy, r, idx) {
  for (let a = 0; a < 360; a += 0.5) plot(L, Math.round(cx + r * Math.cos(a * Math.PI / 180)), Math.round(cy + r * Math.sin(a * Math.PI / 180)), idx);
}
export function disc(L, cx, cy, r, idx) {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) plot(L, cx + x, cy + y, idx);
}

/** 50 % checker dim (modal backdrop / disabled). */
export function checker(L, x0, y0, x1, y1, idx = C.K) {
  for (let y = y0; y <= y1; y++) for (let x = x0 + ((y + x0) & 1); x <= x1; x += 2) plot(L, x, y, idx);
}

/** Draw fn into a scratch layer and copy it dithered (drag ghost: "half transparent"). */
export function ghost(L, fn) {
  const G = createLayer(L.w, L.h); fn(G);
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const v = G.px[y * L.w + x]; if (v && ((x + y) & 1) === 0) L.px[y * L.w + x] = v;
  }
}

/** Panel: fill, 1-px border, black drop edge (hud.md §0), optional header band. */
export function pane(L, x0, y0, x1, y1, { fill = C.P, border = C.W, title = null, titleInk = C.W, band = C.HI, right = null, rightInk = C.GR, drop = true } = {}) {
  fillRect(L, x0, y0, x1, y1, fill);
  if (border >= 0) strokeRect(L, x0, y0, x1, y1, border);
  if (drop) { fillRect(L, x0 + 1, y1 + 1, x1 + 1, y1 + 1, C.K); fillRect(L, x1 + 1, y0 + 1, x1 + 1, y1 + 1, C.K); }
  if (title) {
    fillRect(L, x0 + 1, y0 + 1, x1 - 1, y0 + 10, band);
    const ns = band === C.Y || band === C.CY || band === C.W ? NS : undefined;
    T(L, title, x0 + 4, y0 + 3, titleInk, ns);
    if (right) TR(L, right, x1 - 4, y0 + 3, rightInk, ns);
  }
}

/** Bevelled button. state: normal | hover | pressed | primary | disabled | danger. Returns width. */
export function button(L, x, y, label, state = 'normal', { w = 0, icon = null } = {}) {
  const bw = w || tw(label) + 10 + (icon ? 9 : 0), h = 13, x1 = x + bw - 1, y1 = y + h - 1;
  const S = {
    normal: { f: C.HI, hi: C.GR, lo: C.K, ink: C.W },
    hover: { f: C.GA, hi: C.W, lo: C.K, ink: C.W },
    pressed: { f: C.LO, hi: C.K, lo: C.GR, ink: C.Y },
    primary: { f: C.Y, hi: C.W, lo: C.BR, ink: C.K, ns: 1 },
    danger: { f: C.R, hi: C.OR, lo: C.DK, ink: C.W },
    disabled: { f: C.P, hi: C.HI, lo: C.HI, ink: C.HI, ns: 1 },
  }[state];
  fillRect(L, x, y, x1, y1, S.f);
  fillRect(L, x, y, x1 - 1, y, S.hi); fillRect(L, x, y, x, y1 - 1, S.hi);
  fillRect(L, x + 1, y1, x1, y1, S.lo); fillRect(L, x1, y + 1, x1, y1, S.lo);
  // 1-px black outline outside: crisp on any background
  strokeRect(L, x - 1, y - 1, x1 + 1, y1 + 1, C.K);
  const off = state === 'pressed' ? 1 : 0;
  let tx = x + ((bw - tw(label) - (icon ? 9 : 0)) >> 1) + off;
  if (icon) { sprite(L, icon, tx, y + 3 + off); tx += 9; }
  T(L, label, tx, y + 3 + off, S.ink, S.ns ? NS : undefined);
  return bw;
}

/** Keyboard / pad focus: marching-ants ring (yellow / black dashes) 2 px outside, plus the red ▶ of today's menus. */
export function focusRing(L, x0, y0, x1, y1, { arrow = true, phase = 0 } = {}) {
  x0 -= 2; y0 -= 2; x1 += 2; y1 += 2;
  const per = [];
  for (let x = x0; x <= x1; x++) per.push([x, y0]);
  for (let y = y0 + 1; y <= y1; y++) per.push([x1, y]);
  for (let x = x1 - 1; x >= x0; x--) per.push([x, y1]);
  for (let y = y1 - 1; y > y0; y--) per.push([x0, y]);
  per.forEach(([x, y], i) => plot(L, x, y, ((i + phase) >> 1) & 1 ? C.K : C.Y));
  if (arrow) T(L, '▶', x0 - 8, ((y0 + y1) >> 1) - 3, C.R);
}

/** Dashed rectangle (drop target). */
export function dashed(L, x0, y0, x1, y1, idx = C.Y, gap = 2) {
  for (let x = x0; x <= x1; x++) if (((x - x0) / gap | 0) % 2 === 0) { plot(L, x, y0, idx); plot(L, x, y1, idx); }
  for (let y = y0; y <= y1; y++) if (((y - y0) / gap | 0) % 2 === 0) { plot(L, x0, y, idx); plot(L, x1, y, idx); }
}

/** Pixel tooltip: yellow paper, black ink, black border, 1-px drop, a tail toward (ax, ay). lines: string[] or [{s, ink}] */
export function tooltip(L, x, y, lines, { tail = 'up', tx = null } = {}) {
  const ls = lines.map((l) => (typeof l === 'string' ? { s: l, ink: C.K } : l));
  const w = Math.max(...ls.map((l) => tw(l.s))) + 7, h = ls.length * 9 + 4;
  const x1 = x + w - 1, y1 = y + h - 1;
  fillRect(L, x + 1, y1 + 1, x1 + 1, y1 + 1, C.K); fillRect(L, x1 + 1, y + 1, x1 + 1, y1 + 1, C.K);
  fillRect(L, x, y, x1, y1, C.Y); strokeRect(L, x, y, x1, y1, C.K);
  const ax = tx ?? x + 6;
  if (tail === 'up') { for (let i = 0; i < 4; i++) { fillRect(L, ax - i, y - 4 + i, ax + i, y - 4 + i, C.Y); plot(L, ax - i - 1, y - 4 + i, C.K); plot(L, ax + i + 1, y - 4 + i, C.K); } plot(L, ax, y - 5, C.K); }
  if (tail === 'down') { for (let i = 0; i < 4; i++) { fillRect(L, ax - i, y1 + 4 - i, ax + i, y1 + 4 - i, C.Y); plot(L, ax - i - 1, y1 + 4 - i, C.K); plot(L, ax + i + 1, y1 + 4 - i, C.K); } plot(L, ax, y1 + 5, C.K); }
  ls.forEach((l, i) => T(L, l.s, x + 3, y + 3 + i * 9, l.ink, NS));
  return { w, h };
}

/** Vertical scrollbar (w 7): ▲ box, dotted track, bevelled thumb with grip, ▼ box. */
export function vscroll(L, x, y0, y1, frac0, frac1, { hover = false } = {}) {
  const arrowBox = (yy, ch) => { fillRect(L, x, yy, x + 6, yy + 6, C.HI); strokeRect(L, x, yy, x + 6, yy + 6, C.K); triangle(L, x + 3, yy + 3, ch === 'u' ? -1 : 1, C.W); };
  arrowBox(y0, 'u'); arrowBox(y1 - 6, 'd');
  const t0 = y0 + 7, t1 = y1 - 7;
  fillRect(L, x, t0, x + 6, t1, C.LO);
  for (let yy = t0; yy <= t1; yy += 2) plot(L, x + 3, yy, C.HI);
  strokeRect(L, x, t0, x + 6, t1, C.K);
  const a = Math.round(t0 + 1 + (t1 - t0 - 2) * frac0), b = Math.max(a + 6, Math.round(t0 + 1 + (t1 - t0 - 2) * frac1));
  fillRect(L, x + 1, a, x + 5, b, hover ? C.W : C.GR);
  fillRect(L, x + 1, a, x + 4, a, C.W); fillRect(L, x + 1, a, x + 1, b - 1, C.W);
  fillRect(L, x + 2, b, x + 5, b, C.K); fillRect(L, x + 5, a + 1, x + 5, b, C.K);
  const m = (a + b) >> 1; for (const d of [-2, 0, 2]) fillRect(L, x + 2, m + d, x + 4, m + d, hover ? C.GR : C.HI);
}
/** Horizontal scroll strip (for card rows). */
export function hscroll(L, x0, x1, y, f0, f1) {
  fillRect(L, x0, y, x1, y + 4, C.LO); strokeRect(L, x0, y, x1, y + 4, C.K);
  const a = Math.round(x0 + 1 + (x1 - x0 - 2) * f0), b = Math.round(x0 + 1 + (x1 - x0 - 2) * f1);
  fillRect(L, a, y + 1, b, y + 3, C.GR); fillRect(L, a, y + 1, b, y + 1, C.W);
}
/** Small solid triangle (dir -1 up, 1 down) centred at cx, cy. */
export function triangle(L, cx, cy, dir, idx) {
  for (let i = 0; i < 3; i++) fillRect(L, cx - (dir < 0 ? i : 2 - i), cy - 1 + i, cx + (dir < 0 ? i : 2 - i), cy - 1 + i, idx);
}

/** Filter chip: active = cyan pill with ×, idle = dashed "+ ADD". Returns width. */
export function chip(L, x, y, label, state = 'on') {
  const w = tw(label) + (state === 'on' ? 16 : 8), x1 = x + w - 1, y1 = y + 10;
  if (state === 'on' || state === 'hover') {
    fillRect(L, x + 1, y, x1 - 1, y1, state === 'hover' ? C.W : C.CY); fillRect(L, x, y + 1, x1, y1 - 1, state === 'hover' ? C.W : C.CY);
    fillRect(L, x + 2, y1 + 1, x1, y1 + 1, C.K); plot(L, x1 + 1, y1, C.K);
    T(L, label, x + 4, y + 2, C.K, NS);
    if (state === 'on') T(L, '×', x1 - 8, y + 2, C.P, NS);
  } else {
    dashed(L, x, y, x1, y1, C.GR, 2);
    T(L, label, x + 4, y + 2, C.GR);
  }
  return w;
}

/** Keycap / pad button hint. kind: key | pad | mouse. */
export function keycap(L, x, y, label, kind = 'key') {
  const w = Math.max(9, tw(label) + 5), x1 = x + w - 1, y1 = y + 9;
  if (kind === 'pad') {
    fillRect(L, x + 1, y, x1 - 1, y1, C.GR); fillRect(L, x, y + 1, x1, y1 - 1, C.GR);
    fillRect(L, x + 1, y1 + 1, x1 - 1, y1 + 1, C.K);
  } else {
    fillRect(L, x, y, x1, y1, C.GR); fillRect(L, x, y, x1, y, C.W); fillRect(L, x, y, x, y1, C.W);
    fillRect(L, x, y1 + 1, x1, y1 + 1, C.K); fillRect(L, x1 + 1, y, x1 + 1, y1 + 1, C.K);
  }
  T(L, label, x + ((w - tw(label) + 1) >> 1), y + 2, C.K, NS);
  return w;
}
/** A row of hints: [[cap, text, kind?], ...] → total width; right-aligned when xr given. */
export function hints(L, items, x, y, { xr = null } = {}) {
  const width = items.reduce((a, [k, t]) => a + Math.max(9, tw(k) + 5) + 4 + tw(t) + 10, -10);
  let cx = xr != null ? xr - width : x;
  for (const [k, t, kind] of items) { cx += keycap(L, cx, y, k, kind || 'key') + 4; T(L, t, cx, y + 2, C.GR); cx += tw(t) + 10; }
  return width;
}

/** Toast (notification): panel with coloured edge, icon, 1–2 lines, timer bar. */
export function toast(L, x, y, w, lines, { edge = C.CY, icon = null, close = true, timer = 0.6 } = {}) {
  const h = lines.length * 9 + 9, x1 = x + w - 1, y1 = y + h - 1;
  fillRect(L, x + 2, y1 + 1, x1 + 2, y1 + 2, C.K); fillRect(L, x1 + 1, y + 2, x1 + 2, y1 + 2, C.K);
  fillRect(L, x, y, x1, y1, C.P); strokeRect(L, x, y, x1, y1, C.W);
  fillRect(L, x + 1, y + 1, x + 3, y1 - 1, edge);
  let tx = x + 7;
  if (icon) { sprite(L, icon, x + 7, y + 4); tx += 11; }
  lines.forEach((l, i) => { const o = typeof l === 'string' ? { s: l, ink: i ? C.GR : C.W } : l; T(L, o.s, tx, y + 4 + i * 9, o.ink); });
  if (close) T(L, '×', x1 - 8, y + 3, C.GR);
  fillRect(L, x + 4, y1 - 2, x + 4 + Math.round((w - 9) * timer), y1 - 2, edge);
}

/** Modal confirm: checker-dims the whole layer, centred panel, buttons. */
/** Dim = palette remap (like the game's menu dim), not alpha: every index → a darker index. */
const DIM = { 0: 15, 1: 15, 2: 16, 4: 17, 5: 10, 6: 10, 7: 14, 8: 18, 9: 10, 10: 3, 11: 16, 12: 18, 13: 14, 14: 3, 15: 14, 16: 15, 17: 18, 18: 14 };
export function dimAll(L) { for (let i = 0; i < L.px.length; i++) { const v = L.px[i]; if (v && DIM[v - 1] !== undefined) L.px[i] = DIM[v - 1] + 1; } }
export function modal(L, { w, title, lines, buttons, danger = false, focus = 0 }) {
  dimAll(L);
  const h = 30 + lines.length * 9 + 20, x0 = (L.w - w) >> 1, y0 = (L.h - h) >> 1, x1 = x0 + w - 1, y1 = y0 + h - 1;
  fillRect(L, x0 + 3, y0 + 3, x1 + 3, y1 + 3, C.K);
  pane(L, x0, y0, x1, y1, { border: danger ? C.R : C.W, title, titleInk: danger ? C.W : C.W, band: danger ? C.DK : C.HI, drop: false });
  strokeRect(L, x0 + 1, y0 + 1, x1 - 1, y1 - 1, C.K);
  lines.forEach((l, i) => { const o = typeof l === 'string' ? { s: l, ink: C.W } : l; TC(L, o.s, (x0 + x1) >> 1, y0 + 18 + i * 9, o.ink); });
  const bws = buttons.map(([lab]) => tw(lab) + 10), gap = 12, tot = bws.reduce((a, b) => a + b, 0) + gap * (bws.length - 1);
  let bx = ((x0 + x1) >> 1) - (tot >> 1); const by = y1 - 19;
  buttons.forEach(([lab, st], i) => { button(L, bx, by, lab, st); if (i === focus) focusRing(L, bx, by, bx + bws[i] - 1, by + 12, { arrow: false }); bx += bws[i] + gap; });
  return { x0, y0, x1, y1 };
}

/** Context / dropdown menu. items: [label, shortcut?, state?] or '-' separator. */
export function menu(L, x, y, items, { w = 0, hover = -1 } = {}) {
  const width = w || Math.max(...items.filter((i) => i !== '-').map(([a, b]) => tw(a) + (b ? tw(b) + 18 : 0))) + 12;
  const h = items.reduce((a, it) => a + (it === '-' ? 5 : 11), 4), x1 = x + width - 1, y1 = y + h - 1;
  fillRect(L, x + 2, y + 2, x1 + 2, y1 + 2, C.K);
  fillRect(L, x, y, x1, y1, C.P); strokeRect(L, x, y, x1, y1, C.W);
  let yy = y + 2;
  items.forEach((it, i) => {
    if (it === '-') { for (let xx = x + 3; xx < x1 - 2; xx += 2) plot(L, xx, yy + 2, C.GR); yy += 5; return; }
    const [lab, sc, st] = it;
    if (i === hover) fillRect(L, x + 2, yy, x1 - 2, yy + 10, C.Y);
    const ink = i === hover ? C.K : st === 'off' ? C.HI : st === 'warn' ? C.R : C.W;
    T(L, lab, x + 5, yy + 2, ink, i === hover || st === 'off' ? NS : undefined);
    if (sc) TR(L, sc, x1 - 5, yy + 2, i === hover ? C.K : C.GR, i === hover ? NS : undefined);
    yy += 11;
  });
  return { x1, y1 };
}

/** Progress / meter bar with ticks. */
export function meter(L, x, y, w, frac, ink = C.Y, h = 5) {
  fillRect(L, x, y, x + w - 1, y + h - 1, C.K);
  fillRect(L, x + 1, y + 1, x + w - 2, y + h - 2, C.LO);
  fillRect(L, x + 1, y + 1, x + 1 + Math.round((w - 3) * frac), y + h - 2, ink);
  for (let i = 1; i < 4; i++) plot(L, x + Math.round(w * i / 4), y + h, C.GR);
}
/** Attribute pips 1..10 as a 2-px-per-point bar (yellow ≥ 8). */
export function attrBar(L, x, y, v) {
  fillRect(L, x, y, x + 41, y + 4, C.K);
  for (let i = 0; i < 10; i++) fillRect(L, x + 1 + i * 4, y + 1, x + 3 + i * 4, y + 3, i < v ? (v >= 8 ? C.Y : C.W) : C.LO);
}

// ---- sprites: rows of chars → palette via map ----
export function sp(rows, map) { return { rows, map }; }
export function sprite(L, s, x, y, k = 1, override = null) {
  const map = override ? { ...s.map, ...override } : s.map;
  s.rows.forEach((r, yy) => { for (let xx = 0; xx < r.length; xx++) { const c = map[r[xx]]; if (c !== undefined && c >= 0) fillRect(L, x + xx * k, y + yy * k, x + xx * k + k - 1, y + yy * k + k - 1, c); } });
}

export const CURSOR = sp([
  'K.........', 'KK........', 'KWK.......', 'KWWK......', 'KWWWK.....', 'KWWWWK....', 'KWWWWWK...', 'KWWWWWWK..',
  'KWWWWWWWK.', 'KWWWWKKKKK', 'KWWKWK....', 'KWK.KWK...', 'KK..KWK...', 'K....KWK..', '.....KKK..',
], { K: C.K, W: C.W });
export const HAND = sp([      // pointing hand (hover over draggable / clickable)
  '...KK......', '..KWWK.....', '..KWWK.....', '..KWWKKK...', '..KWWKWWKK.', 'KKKWWKWWKWK', 'KWKWWWWWKWK',
  'KWWWWWWWWWK', '.KWWWWWWWWK', '..KWWWWWWK.', '...KWWWWWK.', '....KKKKK..',
], { K: C.K, W: C.W });
export const GRAB = sp([      // closed fist (dragging)
  '...KKKKK...', '..KWKWKWKK.', '.KWWWWWWKWK', '.KWWWWWWWWK', 'KWWWWWWWWWK', 'KWWWWWWWWWK',
  '.KWWWWWWWK.', '..KWWWWWWK.', '...KKKKKK..',
], { K: C.K, W: C.W });
export const FIG = sp([       // 7×12 player figure (kit colours via override: S shirt, P shorts, k socks)
  '..HHH..', '.HsssH.', '..sss..', '.SSSSS.', 'SSSSSSS', 'S.SSS.S', 's.SSS.s', '..PPP..', '..P.P..', '..k.k..', '..k.k..', '.bb.bb.',
], { H: C.K, s: C.OR, S: C.W, P: C.W, k: C.W, b: C.K });

// 7×7 icons
const ic = (rows, ink = C.W) => sp(rows, { '#': ink, o: C.K });
export const ICON = {
  home: ic(['...#...', '..###..', '.#####.', '#######', '.#...#.', '.#.#.#.', '.#####.']),
  shirt: ic(['##.#.##', '#######', '.#####.', '.#####.', '.#####.', '.#####.', '.#####.']),
  board: ic(['#######', '#.....#', '#.#.#.#', '#.....#', '#..#..#', '#.....#', '#######']),
  swap: ic(['..#....', '.######', '..#....', '.......', '....#..', '######.', '....#..']),
  mail: ic(['#######', '##...##', '#.#.#.#', '#..#..#', '#.....#', '#######', '.......']),
  scroll: ic(['.#####.', '#.....#', '.#.##.#', '.#....#', '.#.##.#', '.#....#', '.#####.']),
  chart: ic(['......#', '....#.#', '....#.#', '..#.#.#', '..#.#.#', '#.#.#.#', '#######']),
  star: ic(['...#...', '...#...', '#######', '.#####.', '..###..', '.##.##.', '.#...#.']),
  list: ic(['#.#####', '.......', '#.#####', '.......', '#.#####', '.......', '#.#####']),
  ball: ic(['.#####.', '##.#.##', '#.###.#', '###.###', '#.###.#', '##.#.##', '.#####.']),
  news: ic(['######.', '#....##', '#.##.##', '#....##', '#.##.##', '#....##', '#######']),
  disk: ic(['######.', '#.##.##', '#.##..#', '#######', '#.....#', '#.....#', '#######']),
  money: ic(['..#....', '.####..', '#.#....', '.###...', '..#.#..', '####...', '..#....']),
  warn: ic(['...#...', '..#.#..', '..#o#..', '.#.o.#.', '.#...#.', '#..o..#', '#######'], C.Y),
  ok: ic(['......#', '.....##', '#...##.', '##.##..', '.###...', '..#....', '.......'], C.Y),
  tactic: ic(['#.....#', '.......', '..#.#..', '.......', '#..#..#', '.......', '...#...']),
};

/** Generic club badge (no crests): shield in two club colours + code. w 21, h 16 at k=1. */
export function badge(L, x, y, code, a, b, k = 1) {
  const rows = [
    'KKKKKKKKKKKKKKKKKKKKK', 'KAAAAAAAAAAAAAAAAAAAK', 'KAAAAAAAAAAAAAAAAAAAK', 'KBBBBBBBBBBBBBBBBBBBK', 'KBBBBBBBBBBBBBBBBBBBK',
    'KBBBBBBBBBBBBBBBBBBBK', 'KBBBBBBBBBBBBBBBBBBBK', 'KBBBBBBBBBBBBBBBBBBBK', 'KBBBBBBBBBBBBBBBBBBBK', 'KBBBBBBBBBBBBBBBBBBBK',
    '.KBBBBBBBBBBBBBBBBBK.', '..KBBBBBBBBBBBBBBBK..', '...KKBBBBBBBBBBBKK...', '.....KKBBBBBBBKK.....', '.......KKBBBKK.......', '.........KKK.........',
  ];
  sprite(L, sp(rows, { K: C.K, A: a, B: b }), x, y, k);
  const ink = b === C.W || b === C.Y || b === C.CY ? C.K : C.W;
  T(L, code, x + ((21 * k - tw(code, k)) >> 1), y + 4 * k, ink, k > 1 ? { scale: k, outline: -1, shadow: -1 } : NS);
}

/** Mini pitch (portrait or landscape) in the real grass palette, with white lines. */
export function miniPitch(L, x0, y0, x1, y1, { portrait = true } = {}) {
  const band = 12;
  if (portrait) for (let y = y0; y <= y1; y++) fillRect(L, x0, y, x1, y, (((y - y0) / band) | 0) % 2 ? C.GA : C.GB);
  else for (let x = x0; x <= x1; x++) fillRect(L, x, y0, x, y1, (((x - x0) / band) | 0) % 2 ? C.GA : C.GB);
  const lx0 = x0 + 4, ly0 = y0 + 4, lx1 = x1 - 4, ly1 = y1 - 4, W = C.W;
  strokeRect(L, lx0, ly0, lx1, ly1, W);
  const cx = (lx0 + lx1) >> 1, cy = (ly0 + ly1) >> 1;
  if (portrait) {
    fillRect(L, lx0, cy, lx1, cy, W); circle(L, cx, cy, 14, W);
    const bw = Math.round((lx1 - lx0) * 0.55), bh = Math.round((ly1 - ly0) * 0.14);
    strokeRect(L, cx - (bw >> 1), ly0, cx + (bw >> 1), ly0 + bh, W); strokeRect(L, cx - (bw >> 1), ly1 - bh, cx + (bw >> 1), ly1, W);
    strokeRect(L, cx - 8, ly0 - 3, cx + 8, ly0, W); strokeRect(L, cx - 8, ly1, cx + 8, ly1 + 3, W);
  } else {
    fillRect(L, cx, ly0, cx, ly1, W); circle(L, cx, cy, 14, W);
    const bh = Math.round((ly1 - ly0) * 0.55), bw = Math.round((lx1 - lx0) * 0.12);
    strokeRect(L, lx0, cy - (bh >> 1), lx0 + bw, cy + (bh >> 1), W); strokeRect(L, lx1 - bw, cy - (bh >> 1), lx1, cy + (bh >> 1), W);
    strokeRect(L, lx0 - 3, cy - 8, lx0, cy + 8, W); strokeRect(L, lx1, cy - 8, lx1 + 3, cy + 8, W);
  }
}
/** Player token on a board: shirt disc + number + name label. */
export function token(L, cx, cy, num, name, { shirt = C.W, trim = C.BR, label = C.W, state = 'normal' } = {}) {
  if (state === 'target') { dashed(L, cx - 9, cy - 9, cx + 9, cy + 9, C.Y, 2); }
  if (state === 'empty') { disc(L, cx, cy, 5, C.LO); circle(L, cx, cy, 5, C.Y); return; }
  disc(L, cx + 1, cy + 1, 5, C.K); disc(L, cx, cy, 5, shirt); circle(L, cx, cy, 5, trim);
  const ns = String(num); T(L, ns, cx - (tw(ns) >> 1), cy - 3, shirt === C.W ? C.K : C.W, NS);
  if (name) { const w = tw(name); fillRect(L, cx - (w >> 1) - 2, cy + 7, cx + (w >> 1) + 2, cy + 15, C.K); T(L, name, cx - (w >> 1), cy + 8, label, NS); }
}

/** Standard header cell with sort arrow. */
export function th(L, s, x, y, { sorted = 0, right = false, hover = false } = {}) {
  const ink = sorted ? C.Y : hover ? C.W : C.GR;
  const arrow = sorted > 0 ? '▲' : sorted < 0 ? '▼' : '';
  if (right) { if (arrow) T(L, arrow, x - 5, y, C.Y); const xr = arrow ? x - 8 : x; TR(L, s, xr, y, ink); if (hover) fillRect(L, xr - tw(s) + 1, y + 8, xr, y + 8, C.W); }
  else { T(L, s, x, y, ink); if (arrow) T(L, arrow, x + tw(s) + 2, y, C.Y); if (hover) fillRect(L, x, y + 8, x + tw(s) - 1, y + 8, C.W); }
}
