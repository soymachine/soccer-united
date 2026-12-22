// boards.js — U65: the advertising boards behind both goal lines (owner request); U66: each brand has its own look
// (board-brands.js: mark, typeface, stripes). Pure pixel data for passes/props.js: a wall BOARDS.height_m tall,
// BOARDS.dist_m beyond the line, drawn with the locked projection (vertical faces go straight up). One panel per
// brand, the panels repeat along the line. Both walls show their printed side (the camera looks from the south).
//
//   boardGeometry()               → { x0, w, rows, shadow, foot: [top, bottom] }   world px; rows = wall height in px
//   defineBoardRamps(palette)     → { base, at: { colour: code } }   consecutive ramps holding the board colours, 4 each:
//                                   a texel code c = ramp base + (c >> 2), level c & 3
//   boardTexels(geo, ads, ramps)  → { data, w, h }   colour codes: `rows` rows of the top wall, then the bottom one
//   drawPanel(put, rows, x, name) → panel width; put(x, row, colour name)   (one panel; also the manager's preview)
//   DEFAULT_ADS                   invented brands only

import { PX, SY, SZ, BOARDS } from '../../game/pitch.js';
import { FONT } from './font.js';
import { COLOURS, LOGOS, brandStyle } from './board-brands.js';

/** Invented brands (no real marks). */
export const DEFAULT_ADS = Object.freeze({
  top: Object.freeze(['BIZZELO COLA', 'VOLTARO', 'RADNOR TOOLS', 'KELVARDO', 'TAXI PLINTO', 'DUBROLUX', 'CAFE TURMAL']),
  bottom: Object.freeze(['FENWICKLE', 'AUTO GRANZO', 'STRYDELL', 'SARDINETTA', 'TELVEXA', 'PICKLOW PIES', 'MOLINERVA']),
});
const GAP = 9;            // px of ground each side of the mark + text
const NAMES = Object.keys(COLOURS);

export function boardGeometry(px = PX) {
  const d = Math.round(SY * BOARDS.dist_m), side = 480;
  return { x0: -side, w: px.width + 2 * side + 1, rows: Math.max(16, Math.round(SZ * BOARDS.height_m)), shadow: 2, foot: [-d, px.length + d] };
}
export function defineBoardRamps(palette) {
  const idx = NAMES.map((n) => {
    const c = COLOURS[n];
    if (typeof c === 'string') return Math.max(0, palette.names.indexOf(c));
    return palette.size < 47 || palette.indexOf(c) >= 0 ? palette.add(`ad:${n}`, c) : palette.nearest(c);   // a full palette: the nearest colour there is
  });
  let base = -1;
  for (let r = 0; r * 4 < idx.length; r++) { const id = palette.defineRamp(`ad:${r}`, idx.slice(r * 4, r * 4 + 4)); if (!r) base = id; }
  return { base, at: Object.fromEntries(NAMES.map((n, i) => [n, i])) };
}

// ---- type: the 5x7 font drawn five more ways. → { w, h, cells: [[x, y, shade?]] }
function letters(s, face) {
  const tall = face === 'tall', big = face === 'big', fat = face === 'bold' || face === 'slant' || face === 'drop';
  const adv = big ? 12 : fat ? 7 : 6, h = big ? 14 : tall ? 11 : 7, cells = [], seen = new Set();
  const rows = tall ? [0, 1, 1, 2, 2, 3, 4, 4, 5, 5, 6] : [0, 1, 2, 3, 4, 5, 6];
  let x = 0;
  const dot = (cx, cy) => { const k = cx * 32 + cy; if (!seen.has(k)) { seen.add(k); cells.push([cx, cy]); } };
  for (const ch of s) {
    if (ch === ' ') { x += big ? 8 : 4; continue; }
    const g = FONT.get(ch); if (!g) continue;
    rows.forEach((r, y) => {
      for (let q = 0; q < 5; q++) if (g[r * 5 + q]) {
        if (big) { for (let k = 0; k < 4; k++) dot(x + 2 * q + (k & 1), 2 * y + (k >> 1)); continue; }
        const sh = face === 'slant' ? (6 - y) >> 1 : 0;
        dot(x + q + sh, y); if (fat) dot(x + q + 1 + sh, y);
      }
    });
    x += adv;
  }
  const w = Math.max(1, ...cells.map((c) => c[0] + 1));
  if (face === 'drop') { const n = cells.length; for (let i = 0; i < n; i++) { const [cx, cy] = cells[i], k = (cx + 1) * 32 + cy + 1; if (!seen.has(k)) { seen.add(k); cells.push([cx + 1, cy + 1, 1]); } } return { w: w + 1, h: 8, cells }; }
  return { w, h, cells };
}

const PANELS = new Map();
function layoutOf(name) {
  let p = PANELS.get(name);
  if (!p) {
    const st = brandStyle(name), txt = letters(name, st.face), logo = LOGOS[st.logo] || null, lw = logo ? Math.max(...logo.map((r) => r.length)) : 0;
    const side = st.pat === 'ends' || st.pat === 'stripes' ? 14 : 0;
    p = { st, txt, logo, lw, side, w: Math.max(64, txt.w + (lw ? lw + 7 : 0) + 2 * (GAP + side)) };
    PANELS.set(name, p);
  }
  return p;
}

/** One panel at column x: put(col, row, colour); rows = the wall's height. → its width */
export function drawPanel(put, rows, x, name) {
  const s = String(name).toUpperCase(), { st, txt, logo, lw, side, w } = layoutOf(s), top = 1, foot = rows - 2, mid = (top + foot) / 2;
  const ink = { t: st.t, a: st.a, c: st.c, g: st.g };
  for (let c = 0; c < w; c++) for (let r = top; r < foot; r++) {
    let k = st.g;
    if (st.pat === 'bars' && (r === top + 1 || r === top + 2 || r === foot - 2 || r === foot - 3)) k = st.a === st.g ? st.t : st.a;
    else if (st.pat === 'checks' && (r < top + 4 || r >= foot - 4)) k = ((c >> 1) + ((r < top + 4 ? r - top : r - foot + 4) >> 1)) & 1 ? st.t : st.g;
    else if (st.pat === 'stripes' && (c < side || c >= w - side)) k = ((c + r) % 8) < 4 ? st.a : st.g;
    else if (st.pat === 'ends' && (c < side - 4 || c >= w - side + 4)) k = (c < 3 || c >= w - 3) ? st.a : (c < 6 || c >= w - 6) ? st.g : st.a;
    else if (st.pat === 'dots' && (r === top + 2 || r === foot - 3) && c % 6 === 3) k = st.a;
    else if (st.pat === 'gold') { const e = Math.min(c - 2, w - 3 - c, r - top - 1, foot - 2 - r); if (e === 0) k = st.a === 'white' || st.a === 'sky' ? st.a : 'yellow'; }
    else if (st.pat === 'block' && c < GAP + lw + 4) k = st.t;
    put(x + c, r, k);
  }
  const body = (lw ? lw + 7 : 0) + txt.w;
  let bx = x + ((w - body) >> 1);
  if (st.pat === 'block') bx = x + 6;
  if (logo) {
    const y0 = Math.round(mid - logo.length / 2);
    logo.forEach((row, r) => { for (let q = 0; q < row.length; q++) { const ch = row[q]; if (ch === '.') continue; let k = ink[ch]; if (st.pat === 'block') k = ch === 't' ? st.g : ch === 'g' ? st.t : k; put(bx + q, y0 + r, k); } });
    bx += lw + 7 + (st.pat === 'block' ? 3 : 0);
  }
  const ty = Math.round(mid - txt.h / 2);
  for (const [cx, cy, sh] of txt.cells) put(bx + cx, ty + cy, sh ? st.a : st.t);
  for (let c = 0; c < w; c++) { put(x + c, 0, st.g === 'white' ? 'grey' : 'white'); put(x + c, rows - 2, 'black'); put(x + c, rows - 1, 'black'); }   // lit top edge, frame foot
  for (let r = 1; r < rows - 1; r++) put(x, r, 'black');                                                                                    // the joint between two panels
  return w;
}
export const panelWidth = (name) => layoutOf(String(name).toUpperCase()).w;

export function boardTexels(geo, ads, ramps) {
  const { w, rows } = geo, h = 2 * rows, data = new Uint8Array(w * h);
  for (let e = 0; e < 2; e++) {
    const list = (e ? ads.bottom : ads.top) || [], y0 = e * rows;
    if (!list.length) continue;
    const put = (c, r, k) => { if (c >= 0 && c < w && r >= 0 && r < rows) data[(y0 + r) * w + c] = ramps.at[k]; };
    // the first panel starts at the left corner; the row repeats in both directions
    const total = list.reduce((a, s) => a + panelWidth(s), 0);
    let x = -geo.x0; while (x > 0) x -= total;
    for (let i = 0; x < w; i++) x += drawPanel(put, rows, x, list[i % list.length]);
  }
  return { data, w, h };
}
