// kit.js — U21 pixel widget primitives (UI-U21.md §4). Production port of the owner-approved
// mockup kit (tools/ui-proposals/kit.js; that copy stays as it is).
//
// Every function draws into an indexed layer (src/engine/render/font.js createLayer) with
// palette indices from palette.js UI. Hard pixels only: no alpha, no anti-aliasing;
// "transparency" is a 50 % checker dither. All text is the 5×7 font, uppercase.
// Pure drawing: no state, no time source (callers pass `phase` / `tick` for animations),
// no Math trig (tests/lint.test.mjs scans src/game): circles use the midpoint algorithm.
//
// Sizes worth knowing: text row 9 px (7 + shadow + gap); button h 13 (+1 px black outline
// outside); chip h 11; keycap h 10 (+1 drop); table row 9; tooltip line 9 + 4; menu item 11.

import { createLayer, drawText, drawTextR, textWidth, fillRect, strokeRect, plot } from '../../engine/render/font.js';
import { UI } from './palette.js';
import { FIG } from './icons.js';

export { drawText, drawTextR, textWidth, fillRect, strokeRect, plot };

const C = UI;
/** No-shadow text option (text on light fills: yellow, cyan, white). */
export const NS = Object.freeze({ shadow: -1 });
export const tw = (s, k = 1) => textWidth(s, k);
export const T = (L, s, x, y, ink = C.W, o) => drawText(L, s, x, y, ink, o);
export const TR = (L, s, xr, y, ink = C.W, o) => drawTextR(L, s, xr, y, ink, o);
export const TC = (L, s, cx, y, ink = C.W, o) => drawText(L, s, cx - (textWidth(s, (o && o.scale) || 1) >> 1), y, ink, o);
/** Lines: string or { s, ink }. */
export const lineS = (l) => (typeof l === 'string' ? l : l.s);
/** Cut a string to fit maxW px (adds '…'). */
export function fit(s, maxW) {
  if (textWidth(s) <= maxW) return s;
  const n = Math.max(0, Math.floor((maxW + 1) / 6) - 1);
  return n > 0 ? s.slice(0, n) + '…' : '';
}

// ---- shapes ----
/** Draw an icon (icons.js ICON: '#' = ink, 'o' = black, 'y' = yellow) at scale k. */
export function icon(L, ic, x, y, ink = C.W, k = 1) {
  const rows = ic.rows;
  for (let yy = 0; yy < rows.length; yy++) {
    const r = rows[yy];
    for (let xx = 0; xx < r.length; xx++) {
      const ch = r[xx];
      const c = ch === '#' ? ink : ch === 'o' ? C.K : ch === 'y' ? C.Y : -1;
      if (c >= 0) fillRect(L, x + xx * k, y + yy * k, x + xx * k + k - 1, y + yy * k + k - 1, c);
    }
  }
}
/** Draw a cursor shape (icons.js CURSORS: K black, W white) — node shots only; the game uses CSS cursors. */
export function cursorShape(L, cs, x, y) {
  const rows = cs.rows;
  for (let yy = 0; yy < rows.length; yy++) for (let xx = 0; xx < rows[yy].length; xx++) {
    const ch = rows[yy][xx];
    if (ch === 'K') plot(L, x - cs.hot[0] + xx, y - cs.hot[1] + yy, C.K);
    else if (ch === 'W') plot(L, x - cs.hot[0] + xx, y - cs.hot[1] + yy, C.W);
  }
}
/** 7×12 player figure in kit colours at scale k: { shirt, shorts, socks, skin, hair }. */
export function figure(L, x, y, k = 1, { shirt = C.W, shorts = C.W, socks = C.W, skin = C.OR, hair = C.K } = {}) {
  const rows = FIG.rows;
  for (let yy = 0; yy < rows.length; yy++) {
    const r = rows[yy];
    for (let xx = 0; xx < r.length; xx++) {
      const ch = r[xx];
      const c = ch === 'S' ? shirt : ch === 'P' ? shorts : ch === 'k' ? socks : ch === 's' ? skin : ch === 'H' ? hair : ch === 'b' ? C.K : -1;
      if (c >= 0) fillRect(L, x + xx * k, y + yy * k, x + xx * k + k - 1, y + yy * k + k - 1, c);
    }
  }
}
/** Midpoint circle outline (integer, no trig). */
export function circle(L, cx, cy, r, idx) {
  let x = r, y = 0, d = 1 - r;
  while (x >= y) {
    plot(L, cx + x, cy + y, idx); plot(L, cx + y, cy + x, idx); plot(L, cx - y, cy + x, idx); plot(L, cx - x, cy + y, idx);
    plot(L, cx - x, cy - y, idx); plot(L, cx - y, cy - x, idx); plot(L, cx + y, cy - x, idx); plot(L, cx + x, cy - y, idx);
    y++;
    if (d < 0) d += 2 * y + 1; else { x--; d += 2 * (y - x) + 1; }
  }
}
export function disc(L, cx, cy, r, idx) {
  for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) if (x * x + y * y <= r * r + r * 0.6) plot(L, cx + x, cy + y, idx);
}
/** Small solid triangle (dir -1 up, 1 down) centred at cx, cy (5 wide, 3 high). */
export function triangle(L, cx, cy, dir, idx) {
  for (let i = 0; i < 3; i++) { const h = dir < 0 ? i : 2 - i; fillRect(L, cx - h, cy - 1 + i, cx + h, cy - 1 + i, idx); }
}
/** Horizontal small triangle (dir -1 left, 1 right): 3 wide, 5 high. */
export function triangleH(L, cx, cy, dir, idx) {
  for (let i = 0; i < 3; i++) { const h = dir < 0 ? i : 2 - i; fillRect(L, cx - 1 + i, cy - h, cx - 1 + i, cy + h, idx); }
}

// ---- dither / dashes ----
/** 50 % checker of idx over x0..y1 (modal backdrop, disabled, ghosts). */
export function checker(L, x0, y0, x1, y1, idx = C.K) {
  for (let y = y0; y <= y1; y++) for (let x = x0 + ((y + x0) & 1); x <= x1; x += 2) plot(L, x, y, idx);
}
/** Dithered ("half transparent") filled rect: the drag ghost body. */
export function ghostRect(L, x0, y0, x1, y1, idx = C.P) {
  for (let y = y0; y <= y1; y++) for (let x = x0 + ((x0 + y) & 1); x <= x1; x += 2) plot(L, x, y, idx);
}
let scratch = null;
/** Draw fn(G) into a (reused) scratch layer and copy it dithered onto L. */
export function ghost(L, fn) {
  if (!scratch) scratch = createLayer(L.w, L.h);
  scratch.resize(L.w, L.h); scratch.px.fill(0);
  fn(scratch);
  const w = L.w, src = scratch.px, dst = L.px;
  for (let y = 0; y < L.h; y++) for (let x = (y & 1); x < w; x += 2) { const v = src[y * w + x]; if (v) dst[y * w + x] = v; }
  L.used = true;
}
/** Dashed rectangle outline (drop targets): `gap` px on / off, from the corners. */
export function dashed(L, x0, y0, x1, y1, idx = C.Y, gap = 2) {
  for (let x = x0; x <= x1; x++) if ((((x - x0) / gap) | 0) % 2 === 0) { plot(L, x, y0, idx); plot(L, x, y1, idx); }
  for (let y = y0; y <= y1; y++) if ((((y - y0) / gap) | 0) % 2 === 0) { plot(L, x0, y, idx); plot(L, x1, y, idx); }
}

// ---- panels ----
/** Panel: fill, 1-px border, black drop edge, optional title band (11 px). */
export function pane(L, x0, y0, x1, y1, { fill = C.P, border = C.W, title = null, titleInk = C.W, band = C.HI, right = null, rightInk = C.GR, drop = true } = {}) {
  fillRect(L, x0, y0, x1, y1, fill);
  if (border >= 0) strokeRect(L, x0, y0, x1, y1, border);
  if (drop) { fillRect(L, x0 + 1, y1 + 1, x1 + 1, y1 + 1, C.K); fillRect(L, x1 + 1, y0 + 1, x1 + 1, y1 + 1, C.K); }
  if (title != null) {
    fillRect(L, x0 + 1, y0 + 1, x1 - 1, y0 + 10, band);
    const ns = band === C.Y || band === C.CY || band === C.W ? NS : undefined;
    T(L, fit(title, x1 - x0 - 8 - (right ? tw(right) + 8 : 0)), x0 + 4, y0 + 3, titleInk, ns);
    if (right) TR(L, right, x1 - 4, y0 + 3, rightInk, ns);
  }
}

const BTN = {
  normal: { f: C.HI, hi: C.GR, lo: C.K, ink: C.W, ns: 0 },
  hover: { f: C.GA, hi: C.W, lo: C.K, ink: C.W, ns: 0 },
  pressed: { f: C.LO, hi: C.K, lo: C.GR, ink: C.Y, ns: 0 },
  primary: { f: C.Y, hi: C.W, lo: C.BR, ink: C.K, ns: 1 },
  primaryHover: { f: C.W, hi: C.W, lo: C.BR, ink: C.K, ns: 1 },
  danger: { f: C.R, hi: C.OR, lo: C.DK, ink: C.W, ns: 0 },
  dangerHover: { f: C.OR, hi: C.Y, lo: C.DK, ink: C.W, ns: 0 },
  disabled: { f: C.P, hi: C.HI, lo: C.HI, ink: C.HI, ns: 1 },
};
export const BUTTON_H = 13;
/** Button width for a label (+ 9 px with an icon). */
export const buttonW = (label, iconOn = false) => tw(label) + 10 + (iconOn ? 9 : 0);
/**
 * Bevelled button, h 13, 1-px black outline outside. state: normal | hover | pressed | primary |
 * primaryHover | danger | dangerHover | disabled. Returns the width.
 */
export function button(L, x, y, label, state = 'normal', { w = 0, icon: ic = null } = {}) {
  const S = BTN[state] || BTN.normal;
  const bw = w || buttonW(label, !!ic), x1 = x + bw - 1, y1 = y + BUTTON_H - 1;
  fillRect(L, x, y, x1, y1, S.f);
  fillRect(L, x, y, x1 - 1, y, S.hi); fillRect(L, x, y, x, y1 - 1, S.hi);
  fillRect(L, x + 1, y1, x1, y1, S.lo); fillRect(L, x1, y + 1, x1, y1, S.lo);
  strokeRect(L, x - 1, y - 1, x1 + 1, y1 + 1, C.K);
  const off = state === 'pressed' ? 1 : 0;
  const lw = tw(label) + (ic ? 9 : 0);
  let tx = x + ((bw - lw) >> 1) + off;
  if (ic) { icon(L, ic, tx, y + 3 + off, S.ink); tx += 9; }
  T(L, label, tx, y + 3 + off, S.ink, S.ns ? NS : undefined);
  return bw;
}

/**
 * Keyboard / pad focus: marching ants (yellow / black, 2-px dashes) `out` px outside the rect,
 * plus the red ▶ of the legacy menus when `arrow`. phase animates (tick >> 3).
 */
export function focusRing(L, x0, y0, x1, y1, { arrow = false, phase = 0, out = 2 } = {}) {
  x0 -= out; y0 -= out; x1 += out; y1 += out;
  let i = 0;
  const p = (x, y) => { plot(L, x, y, ((i + phase) >> 1) & 1 ? C.K : C.Y); i++; };
  for (let x = x0; x <= x1; x++) p(x, y0);
  for (let y = y0 + 1; y <= y1; y++) p(x1, y);
  for (let x = x1 - 1; x >= x0; x--) p(x, y1);
  for (let y = y1 - 1; y > y0; y--) p(x0, y);
  if (arrow) T(L, '▶', x0 - 8, ((y0 + y1) >> 1) - 3, C.R);
}

// ---- tooltip ----
/** Tooltip size for lines → [w, h]. */
export function tooltipSize(lines) {
  let w = 0;
  for (let i = 0; i < lines.length; i++) { const t = tw(lineS(lines[i])); if (t > w) w = t; }
  return [w + 7, lines.length * 9 + 4];
}
/**
 * Pixel tooltip: yellow paper, black border + 1-px drop, tail ('up' | 'down' | null) at column tx.
 * lines: string (black ink) or { s, ink } (first line black, others e.g. BR / R).
 */
export function tooltip(L, x, y, lines, { tail = 'up', tx = null } = {}) {
  const [w, h] = tooltipSize(lines);
  const x1 = x + w - 1, y1 = y + h - 1;
  fillRect(L, x + 1, y1 + 1, x1 + 1, y1 + 1, C.K); fillRect(L, x1 + 1, y + 1, x1 + 1, y1 + 1, C.K);
  fillRect(L, x, y, x1, y1, C.Y); strokeRect(L, x, y, x1, y1, C.K);
  const ax = Math.max(x + 5, Math.min(x1 - 5, tx == null ? x + 6 : tx));
  if (tail === 'up') {
    for (let i = 0; i < 4; i++) { fillRect(L, ax - i, y - 4 + i, ax + i, y - 4 + i, C.Y); plot(L, ax - i - 1, y - 4 + i, C.K); plot(L, ax + i + 1, y - 4 + i, C.K); }
    plot(L, ax, y - 5, C.K);
  } else if (tail === 'down') {
    for (let i = 0; i < 4; i++) { fillRect(L, ax - i, y1 + 4 - i, ax + i, y1 + 4 - i, C.Y); plot(L, ax - i - 1, y1 + 4 - i, C.K); plot(L, ax + i + 1, y1 + 4 - i, C.K); }
    plot(L, ax, y1 + 5, C.K);
  }
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    T(L, lineS(l), x + 3, y + 3 + i * 9, typeof l === 'string' ? C.K : (l.ink ?? C.K), NS);
  }
  return [w, h];
}

// ---- scroll bars ----
/** Vertical scroll bar, w 7: ▲ box, dotted track, bevelled thumb with grip, ▼ box. Returns the thumb [a, b]. */
export function vscrollBar(L, x, y0, y1, frac0, frac1, { hover = false } = {}) {
  const arrowBox = (yy, dir) => { fillRect(L, x, yy, x + 6, yy + 6, C.HI); strokeRect(L, x, yy, x + 6, yy + 6, C.K); triangle(L, x + 3, yy + 3, dir, C.W); };
  arrowBox(y0, -1); arrowBox(y1 - 6, 1);
  const t0 = y0 + 7, t1 = y1 - 7;
  fillRect(L, x, t0, x + 6, t1, C.LO);
  for (let yy = t0; yy <= t1; yy += 2) plot(L, x + 3, yy, C.HI);
  strokeRect(L, x, t0, x + 6, t1, C.K);
  const span = t1 - t0 - 2;
  let a = Math.round(t0 + 1 + span * frac0), b = Math.max(a + 6, Math.round(t0 + 1 + span * frac1));
  if (b > t1 - 1) { b = t1 - 1; a = Math.min(a, b - 6); }
  fillRect(L, x + 1, a, x + 5, b, hover ? C.W : C.GR);
  fillRect(L, x + 1, a, x + 4, a, C.W); fillRect(L, x + 1, a, x + 1, b - 1, C.W);
  fillRect(L, x + 2, b, x + 5, b, C.K); fillRect(L, x + 5, a + 1, x + 5, b, C.K);
  const m = (a + b) >> 1;
  for (let d = -2; d <= 2; d += 2) fillRect(L, x + 2, m + d, x + 4, m + d, hover ? C.GR : C.HI);
  return [a, b];
}
/** Horizontal scroll strip, h 5 (card rows). Returns the thumb [a, b]. */
export function hscrollBar(L, x0, x1, y, f0, f1, { hover = false } = {}) {
  fillRect(L, x0, y, x1, y + 4, C.LO); strokeRect(L, x0, y, x1, y + 4, C.K);
  const span = x1 - x0 - 2;
  const a = Math.round(x0 + 1 + span * f0), b = Math.max(a + 6, Math.round(x0 + 1 + span * f1));
  fillRect(L, a, y + 1, b, y + 3, hover ? C.W : C.GR); fillRect(L, a, y + 1, b, y + 1, C.W);
  return [a, b];
}

// ---- chips, keycaps, hints ----
/** Chip width: 'on' / 'hover' chips carry a ×, 'add' chips do not. */
export const chipW = (label, state = 'on') => tw(label) + (state === 'on' || state === 'hover' ? 16 : 8);
/** Filter chip, h 11. state: on (cyan pill + ×) | hover (white pill, red ×) | add (dashed "+ ADD") | addHover. */
export function chip(L, x, y, label, state = 'on') {
  const w = chipW(label, state), x1 = x + w - 1, y1 = y + 10;
  if (state === 'on' || state === 'hover') {
    const f = state === 'hover' ? C.W : C.CY;
    fillRect(L, x + 1, y, x1 - 1, y1, f); fillRect(L, x, y + 1, x1, y1 - 1, f);
    fillRect(L, x + 2, y1 + 1, x1, y1 + 1, C.K); plot(L, x1 + 1, y1, C.K);
    T(L, label, x + 4, y + 2, C.K, NS);
    T(L, '×', x1 - 8, y + 2, state === 'hover' ? C.R : C.P, NS);
  } else {
    if (state === 'addHover') fillRect(L, x, y, x1, y1, C.HI);
    dashed(L, x, y, x1, y1, state === 'addHover' ? C.W : C.GR, 2);
    T(L, label, x + 4, y + 2, state === 'addHover' ? C.W : C.GR);
  }
  return w;
}
export const keycapW = (label) => Math.max(9, tw(label) + 5);
/** Keycap hint, h 10 (+1 drop). kind: key | mouse (square cap) | pad (rounded grey) | touch (rounded white). */
export function keycap(L, x, y, label, kind = 'key') {
  const w = keycapW(label), x1 = x + w - 1, y1 = y + 9;
  if (kind === 'pad' || kind === 'touch') {
    const f = kind === 'touch' ? C.W : C.GR;
    fillRect(L, x + 1, y, x1 - 1, y1, f); fillRect(L, x, y + 1, x1, y1 - 1, f);
    fillRect(L, x + 1, y1 + 1, x1 - 1, y1 + 1, C.K);
  } else {
    fillRect(L, x, y, x1, y1, C.GR); fillRect(L, x, y, x1, y, C.W); fillRect(L, x, y, x, y1, C.W);
    fillRect(L, x, y1 + 1, x1, y1 + 1, C.K); fillRect(L, x1 + 1, y, x1 + 1, y1 + 1, C.K);
  }
  T(L, label, x + ((w - tw(label) + 1) >> 1), y + 2, C.K, NS);
  return w;
}
/** Width of a hints row: items [[cap, text, kind?], ...]. */
export function hintsW(items) {
  let w = -10;
  for (let i = 0; i < items.length; i++) w += keycapW(items[i][0]) + 4 + tw(items[i][1]) + 10;
  return Math.max(0, w);
}
/** A row of hints (keycap + grey text); right-aligned to xr when given. Returns the width. */
export function hints(L, items, x, y, { xr = null, kind = null } = {}) {
  const width = hintsW(items);
  let cx = xr != null ? xr - width + 1 : x;
  for (let i = 0; i < items.length; i++) {
    const [k, t, kd] = items[i];
    cx += keycap(L, cx, y, k, kd || kind || 'key') + 4;
    T(L, t, cx, y + 2, C.GR); cx += tw(t) + 10;
  }
  return width;
}

// ---- toast, modal, menu ----
export const TOAST_EDGE = { info: C.CY, offer: C.Y, done: C.GA, bad: C.R };
/** Toast height for n lines. */
export const toastH = (n) => n * 9 + 9;
/** Toast: panel, coloured edge, icon, lines (first white, others grey), × and a timer bar (0..1). */
export function toast(L, x, y, w, lines, { edge = C.CY, icon: ic = null, iconInk = null, close = true, timer = 1, closeHover = false, hover = false } = {}) {
  const h = toastH(lines.length), x1 = x + w - 1, y1 = y + h - 1;
  fillRect(L, x + 2, y1 + 1, x1 + 2, y1 + 2, C.K); fillRect(L, x1 + 1, y + 2, x1 + 2, y1 + 2, C.K);
  fillRect(L, x, y, x1, y1, hover ? C.HI : C.P); strokeRect(L, x, y, x1, y1, C.W);
  fillRect(L, x + 1, y + 1, x + 3, y1 - 1, edge);
  let tx = x + 7;
  if (ic) { icon(L, ic, x + 7, y + 4, iconInk ?? (edge === C.GA ? C.Y : edge)); tx += 11; }
  const maxW = x1 - 12 - tx;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    T(L, fit(lineS(l), maxW), tx, y + 4 + i * 9, typeof l === 'string' ? (i ? C.GR : C.W) : l.ink);
  }
  if (close) T(L, '×', x1 - 8, y + 3, closeHover ? C.W : C.GR);
  if (timer > 0) fillRect(L, x + 4, y1 - 2, x + 4 + Math.round((w - 9) * Math.min(1, timer)), y1 - 2, edge);
  return h;
}

/** Menu layout: width and height for items ({ label, key } or '-'). */
export function menuSize(items, w = 0) {
  let mw = 0, h = 4;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it === '-') { h += 5; continue; }
    const iw = tw(it.label) + (it.key ? tw(it.key) + 18 : 0);
    if (iw > mw) mw = iw;
    h += 11;
  }
  return [w || mw + 12, h];
}
/**
 * Context / dropdown menu. items: { label, key?, disabled?, danger? } or '-' separator.
 * hover = highlighted item index (yellow bar). Returns [w, h].
 */
export function menu(L, x, y, items, { w = 0, hover = -1 } = {}) {
  const [mw, h] = menuSize(items, w);
  const x1 = x + mw - 1, y1 = y + h - 1;
  fillRect(L, x + 2, y + 2, x1 + 2, y1 + 2, C.K);
  fillRect(L, x, y, x1, y1, C.P); strokeRect(L, x, y, x1, y1, C.W);
  let yy = y + 2;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it === '-') { for (let xx = x + 3; xx < x1 - 2; xx += 2) plot(L, xx, yy + 2, C.GR); yy += 5; continue; }
    const on = i === hover && !it.disabled;
    if (on) fillRect(L, x + 2, yy, x1 - 2, yy + 10, C.Y);
    const ink = on ? C.K : it.disabled ? C.HI : it.danger ? C.R : C.W;
    T(L, it.label, x + 5, yy + 2, ink, on || it.disabled ? NS : undefined);
    if (it.key) TR(L, it.key, x1 - 5, yy + 2, on ? C.K : C.GR, on ? NS : undefined);
    yy += 11;
  }
  return [mw, h];
}

/** Modal panel (no backdrop: the runtime dithers it): title band, centred lines; returns rect. */
export function modalPanel(L, x0, y0, x1, y1, { title, lines = [], danger = false }) {
  fillRect(L, x0 + 3, y0 + 3, x1 + 3, y1 + 3, C.K);
  pane(L, x0, y0, x1, y1, { border: danger ? C.R : C.W, drop: false });
  strokeRect(L, x0 + 1, y0 + 1, x1 - 1, y1 - 1, C.K);
  if (title != null) { fillRect(L, x0 + 2, y0 + 2, x1 - 2, y0 + 11, danger ? C.DK : C.HI); T(L, fit(title, x1 - x0 - 10), x0 + 5, y0 + 4, C.W); }
  const cx = (x0 + x1) >> 1;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    TC(L, fit(lineS(l), x1 - x0 - 10), cx, y0 + 19 + i * 9, typeof l === 'string' ? C.W : l.ink);
  }
}

// ---- meters ----
/** Progress / meter bar with quarter ticks under it. */
export function meter(L, x, y, w, frac, ink = C.Y, h = 5) {
  fillRect(L, x, y, x + w - 1, y + h - 1, C.K);
  fillRect(L, x + 1, y + 1, x + w - 2, y + h - 2, C.LO);
  if (frac > 0) fillRect(L, x + 1, y + 1, x + 1 + Math.round((w - 3) * Math.min(1, frac)), y + h - 2, ink);
  for (let i = 1; i < 4; i++) plot(L, x + Math.round(w * i / 4), y + h, C.GR);
}
/** Attribute pips 1..10 as 3-px segments (yellow ≥ 8). w 42, h 5. */
export function attrBar(L, x, y, v) {
  fillRect(L, x, y, x + 41, y + 4, C.K);
  for (let i = 0; i < 10; i++) fillRect(L, x + 1 + i * 4, y + 1, x + 3 + i * 4, y + 3, i < Math.round(v) ? (v >= 8 ? C.Y : C.W) : C.LO);
}
/**
 * Tricolour bid bar: track x0..x1 (h 7 at y), zones [{ to: px, ink }] left to right, knob (7×13)
 * at kx. Mockup: red = refused, orange = counter, green = accepted.
 */
export function bidBar(L, x0, x1, y, zones, kx, { hover = false } = {}) {
  fillRect(L, x0 - 1, y, x1 + 1, y + 6, C.K);
  let a = x0;
  for (let i = 0; i < zones.length; i++) {
    const b = Math.min(x1, zones[i].to);
    if (b >= a) fillRect(L, a, y + 1, b, y + 5, zones[i].ink);
    a = b + 1;
  }
  fillRect(L, kx - 3, y - 3, kx + 3, y + 9, hover ? C.Y : C.W); strokeRect(L, kx - 3, y - 3, kx + 3, y + 9, C.K);
  fillRect(L, kx, y, kx, y + 6, C.GR);
}

// ---- table bits ----
/** Header cell with the sort arrow (▲ ascending / ▼ descending); right = right-aligned at x. */
export function th(L, s, x, y, { sorted = 0, right = false, hover = false } = {}) {
  const ink = sorted ? C.Y : hover ? C.W : C.GR;
  const arrow = sorted > 0 ? '▲' : sorted < 0 ? '▼' : '';
  if (right) {
    if (arrow) T(L, arrow, x - 4, y, C.Y);
    const xr = arrow ? x - 7 : x;
    TR(L, s, xr, y, ink);
    if (hover) fillRect(L, xr - tw(s) + 1, y + 8, xr, y + 8, C.W);
  } else {
    T(L, s, x, y, ink);
    if (arrow) T(L, arrow, x + tw(s) + 1, y, C.Y);
    if (hover) fillRect(L, x, y + 8, x + tw(s) - 1, y + 8, C.W);
  }
}
/** Tab (segmented header): active = panel fill, white border, yellow text. Returns width. */
export function tab(L, x, y, label, { on = false, hover = false, h = 12 } = {}) {
  const w = tw(label) + 10, x1 = x + w, y1 = y + h;
  fillRect(L, x, y, x1, y1, on ? C.P : hover ? C.HI : C.LO);
  strokeRect(L, x, y, x1, y1, on ? C.W : C.HI);
  T(L, label, x + 5, y + ((h - 6) >> 1), on ? C.Y : hover ? C.W : C.GR);
  return w + 1;
}

// ---- club / pitch / cards ----
const BADGE_ROWS = [
  'KKKKKKKKKKKKKKKKKKKKK', 'KAAAAAAAAAAAAAAAAAAAK', 'KAAAAAAAAAAAAAAAAAAAK', 'KBBBBBBBBBBBBBBBBBBBK', 'KBBBBBBBBBBBBBBBBBBBK',
  'KBBBBBBBBBBBBBBBBBBBK', 'KBBBBBBBBBBBBBBBBBBBK', 'KBBBBBBBBBBBBBBBBBBBK', 'KBBBBBBBBBBBBBBBBBBBK', 'KBBBBBBBBBBBBBBBBBBBK',
  '.KBBBBBBBBBBBBBBBBBK.', '..KBBBBBBBBBBBBBBBK..', '...KKBBBBBBBBBBBKK...', '.....KKBBBBBBBKK.....', '.......KKBBBKK.......', '.........KKK.........',
];
const MINI_BADGE_ROWS = ['KKKKKKKKKKK', 'KAAAAAAAAAK', 'KAAAAAAAAAK', 'KBBBBBBBBBK', 'KBBBBBBBBBK', 'KBBBBBBBBBK', 'KBBBBBBBBBK', '.KBBBBBBBK.', '..KBBBBBK..', '...KKBKK...', '.....K.....'];
function shield(L, rows, x, y, a, b, k) {
  for (let yy = 0; yy < rows.length; yy++) for (let xx = 0; xx < rows[yy].length; xx++) {
    const ch = rows[yy][xx];
    const c = ch === 'K' ? C.K : ch === 'A' ? a : ch === 'B' ? b : -1;
    if (c >= 0) fillRect(L, x + xx * k, y + yy * k, x + xx * k + k - 1, y + yy * k + k - 1, c);
  }
}
/** Generic club badge (no crests): shield in two club colours + code. 21×16 at k = 1. */
export function badge(L, x, y, code, a, b, k = 1) {
  shield(L, BADGE_ROWS, x, y, a, b, k);
  const ink = b === C.W || b === C.Y || b === C.CY ? C.K : C.W;
  if (code) T(L, code, x + ((21 * k - tw(code, k)) >> 1), y + 4 * k, ink, k > 1 ? { scale: k, outline: -1, shadow: -1 } : NS);
}
/** 11×11 shield for the top bar. */
export function miniBadge(L, x, y, a, b) { shield(L, MINI_BADGE_ROWS, x, y, a, b, 1); }

/** Mini pitch (portrait or landscape) in the real grass palette, white lines. */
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
/** Player token on a board: shirt disc + number + name label. state: normal | target | empty. */
export function token(L, cx, cy, num, name, { shirt = C.W, trim = C.BR, label = C.W, state = 'normal' } = {}) {
  if (state === 'target') dashed(L, cx - 9, cy - 9, cx + 9, cy + 9, C.Y, 2);
  if (state === 'empty') { disc(L, cx, cy, 5, C.LO); circle(L, cx, cy, 5, C.Y); return; }
  disc(L, cx + 1, cy + 1, 5, C.K); disc(L, cx, cy, 5, shirt); circle(L, cx, cy, 5, trim);
  const ns = String(num); T(L, ns, cx - (tw(ns) >> 1), cy - 3, shirt === C.W || shirt === C.Y || shirt === C.CY ? C.K : C.W, NS);
  if (name) { const w = tw(name); fillRect(L, cx - (w >> 1) - 2, cy + 7, cx + (w >> 1) + 2, cy + 15, C.K); T(L, name, cx - (w >> 1), cy + 8, label, NS); }
}

/** Position stripe colours of the C-style cards. */
export const POS_INK = Object.freeze({ GK: C.OR, DF: C.CY, MF: C.GA, FW: C.R });
export const CARD_SIZE = Object.freeze({ big: [70, 104], small: [60, 46] });
/**
 * C-style player card (cromo). c = { pos, ovr (string), age?, name, club, price?, priceInk?, flag?, flagInk?, shirt?, shorts?, socks? }.
 * size big (70×104: stripe, big OVR, figure ×2, name, club, price) | small (60×46: stripe with
 * pos + OVR, figure, name). state: normal | lifted (hover: up-left, deeper drop, white rim) | hole
 * (the dragged card's dashed slot) | selected (yellow rim).
 */
export function card(L, x, y, c, { size = 'big', state = 'normal' } = {}) {
  const [w, h] = CARD_SIZE[size] || CARD_SIZE.big;
  if (state === 'hole') {
    fillRect(L, x, y, x + w - 1, y + h - 1, C.LO); dashed(L, x, y, x + w - 1, y + h - 1, C.GR, 3);
    TC(L, fit(c.name || '', w - 4), x + (w >> 1), y + (h >> 1) - 3, C.HI, NS);
    return [w, h];
  }
  if (state === 'lifted') { x -= 1; y -= 2; fillRect(L, x + 3, y + h, x + w + 2, y + h + 2, C.K); fillRect(L, x + w, y + 3, x + w + 2, y + h + 2, C.K); }
  else { fillRect(L, x + 1, y + h, x + w, y + h, C.K); fillRect(L, x + w, y + 1, x + w, y + h, C.K); }
  fillRect(L, x, y, x + w - 1, y + h - 1, C.P);
  strokeRect(L, x, y, x + w - 1, y + h - 1, state === 'lifted' ? C.W : state === 'selected' ? C.Y : C.GR);
  const stripe = POS_INK[c.pos] ?? C.GR;
  const kit = { shirt: c.shirt ?? C.W, shorts: c.shorts ?? C.W, socks: c.socks ?? C.K };
  if (size === 'small') {
    fillRect(L, x + 1, y + 1, x + w - 2, y + 9, stripe);
    T(L, c.pos || '', x + 3, y + 2, C.K, NS); T(L, c.ovr || '', x + 8 + tw(c.pos || ''), y + 2, C.K, NS);
    figure(L, x + 4, y + 13, 2, kit);
    if (c.age != null) T(L, String(c.age), x + 22, y + 14, C.GR);
    if (c.price) T(L, fit(c.price, w - 25), x + 22, y + 24, c.priceInk ?? C.Y);
    T(L, fit(c.name || '', w - 6), x + 3, y + 35, C.W);
  } else {
    fillRect(L, x + 1, y + 1, x + w - 2, y + 18, stripe);
    T(L, c.pos || '', x + 4, y + 2, C.K, NS);
    if (c.age != null) T(L, String(c.age), x + 4, y + 10, C.K, NS);
    TR(L, c.ovr || '', x + w - 4, y + 4, C.W, { scale: 2, outline: C.K, shadow: -1 });
    fillRect(L, x + 4, y + 21, x + w - 5, y + 53, C.LO);
    figure(L, x + (w >> 1) - 7, y + 24, 2, kit);
    const nm = fit(c.name || '', w - 4);
    T(L, nm, x + ((w - tw(nm)) >> 1), y + 57, C.W);
    const cl = c.club || '';
    T(L, cl, x + ((w - tw(cl)) >> 1), y + 67, cl === 'FREE' ? C.CY : C.GR);
    fillRect(L, x + 1, y + h - 16, x + w - 2, y + h - 2, C.K);
    if (c.price) TC(L, c.price, x + (w >> 1), y + h - 13, c.priceInk ?? C.Y, NS);
    if (c.flag) { const fi = c.flagInk ?? C.OR; fillRect(L, x + 2, y + 77, x + 4 + tw(c.flag), y + 85, fi); T(L, c.flag, x + 3, y + 78, C.K, NS); }
  }
  return [w, h];
}

/** Section label (cyan, underlined) — sheets and screen captions. */
export function caption(L, s, x, y, ink = C.CY) { T(L, s, x, y, ink); fillRect(L, x, y + 8, x + tw(s) - 1, y + 8, ink); }
