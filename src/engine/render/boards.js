// boards.js — U65: the advertising boards behind both goal lines (owner request). Pure pixel data for passes/props.js:
// a wall BOARDS.height_m tall, BOARDS.dist_m beyond the line, drawn with the locked projection (vertical faces go
// straight up). One panel per text, the panels repeat along the line. Both walls show their printed side: the
// bottom one is printed on both sides (the camera looks from the south).
//
//   boardGeometry()               → { x0, w, rows, shadow, foot: [top, bottom] }   world px; rows = wall height in px
//   defineBoardRamps(palette)     → [ramp ids]: level 0 panel, 1 text, 2 lit top edge, 3 dark foot
//   boardTexels(geo, ads, ramps)  → { data, w, h }   per end: `rows` rows of levels, then one row of ramp ids
//   DEFAULT_ADS                   invented brands only

import { PX, SY, SZ, BOARDS } from '../../game/pitch.js';
import { FONT } from './font.js';

/** Invented brands (no real marks). */
export const DEFAULT_ADS = Object.freeze({
  top: Object.freeze(['BIZZELO COLA', 'VOLTARO', 'RADNOR TOOLS', 'KELVARDO', 'TAXI PLINTO', 'DUBROLUX', 'CAFE TURMAL']),
  bottom: Object.freeze(['FENWICKLE', 'AUTO GRANZO', 'STRYDELL', 'SARDINETTA', 'TELVEXA', 'PICKLOW PIES', 'MOLINERVA']),
});
/** Panel colours: [ground, text] as names of the base palette (render.json). No new colours are added. */
const STYLES = [['white', 'red'], ['red', 'white'], ['black', 'white'], ['shadow', 'white'], ['white', 'black'], ['skinLit', 'black'], ['white', 'shadow']];
const GAP = 7;            // px of ground each side of the text

export function boardGeometry(px = PX) {
  const d = Math.round(SY * BOARDS.dist_m), side = 480;
  return { x0: -side, w: px.width + 2 * side + 1, rows: Math.max(10, Math.round(SZ * BOARDS.height_m)), shadow: 2, foot: [-d, px.length + d] };
}
export function defineBoardRamps(palette) {
  const at = (n) => palette.names.indexOf(n), W = at('white'), K = at('black'), G = at('grey');
  return STYLES.map(([g, t], i) => (palette.hasRamp(`ad:${i}`) ? palette.ramp(`ad:${i}`) : palette.defineRamp(`ad:${i}`, [at(g), at(t), g === 'white' ? G : W, g === 'black' ? G : K])));
}
export function boardTexels(geo, ads, ramps) {
  const { w, rows } = geo, h = 2 * (rows + 1), data = new Uint8Array(w * h);
  const base = (rows - 7) >> 1;
  for (let e = 0; e < 2; e++) {
    const list = (e ? ads.bottom : ads.top) || [], y0 = e * (rows + 1);
    if (!list.length) continue;
    // the first panel starts at the left corner; the row repeats in both directions
    const wid = (s) => Math.max(40, 6 * s.length - 1 + 2 * GAP), total = list.reduce((a, s) => a + wid(s), 0);
    let x = -geo.x0; while (x > 0) x -= total;
    for (let i = 0; x < w; i++) {
      const s = String(list[i % list.length]).toUpperCase(), pw = wid(s), ramp = ramps[(i % list.length + e * 3) % ramps.length], tx = x + ((pw - (6 * s.length - 1)) >> 1);
      for (let c = Math.max(0, x); c < Math.min(w, x + pw); c++) {
        data[(y0 + rows) * w + c] = ramp;
        data[y0 * w + c] = 2;                                        // the lit top edge
        data[(y0 + rows - 1) * w + c] = 3;                           // the foot, in the shade
        if (c === x) for (let r = 1; r < rows - 1; r++) data[(y0 + r) * w + c] = 3;   // the joint between two panels
      }
      for (let k = 0; k < s.length; k++) {
        const g = FONT.get(s[k]); if (!g) continue;
        for (let r = 0; r < 7; r++) for (let q = 0; q < 5; q++) { const c = tx + 6 * k + q; if (g[r * 5 + q] && c >= 0 && c < w) data[(y0 + base + r) * w + c] = 1; }
      }
      x += pw;
    }
  }
  return { data, w, h };
}
