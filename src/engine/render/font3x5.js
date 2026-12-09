// font3x5.js — a tiny 3×5 pixel font for labels that must fit in a few pixels (U6-front,
// D-U6-front-2): the shirt numbers, names and roles on the SQUAD / TACTIC pitch boards.
// Same layer and conventions as font.js (uppercase, 1-px black shadow at +1,+1 drawn first,
// palette ink); advance 4 px, line 6 px. Original glyphs (drawn for this game).
//
//   import { drawSmall, drawSmallC, smallWidth } from './font3x5.js';
//   drawSmallC(L, 'TAVARES', cx, y, 4);       // centred on cx

import { plot, SHADOW } from './font.js';

export const SMALL_W = 3, SMALL_H = 5, SMALL_ADV = 4, SMALL_LINE = 6;

// rows top→bottom, 3 chars each ('#' = ink)
const G = {
  A: ['.#.', '#.#', '###', '#.#', '#.#'], B: ['##.', '#.#', '##.', '#.#', '##.'], C: ['.##', '#..', '#..', '#..', '.##'],
  D: ['##.', '#.#', '#.#', '#.#', '##.'], E: ['###', '#..', '##.', '#..', '###'], F: ['###', '#..', '##.', '#..', '#..'],
  G: ['.##', '#..', '#.#', '#.#', '.##'], H: ['#.#', '#.#', '###', '#.#', '#.#'], I: ['###', '.#.', '.#.', '.#.', '###'],
  J: ['..#', '..#', '..#', '#.#', '.#.'], K: ['#.#', '#.#', '##.', '#.#', '#.#'], L: ['#..', '#..', '#..', '#..', '###'],
  M: ['#.#', '###', '###', '#.#', '#.#'], N: ['##.', '#.#', '#.#', '#.#', '#.#'], O: ['.#.', '#.#', '#.#', '#.#', '.#.'],
  P: ['##.', '#.#', '##.', '#..', '#..'], Q: ['.#.', '#.#', '#.#', '##.', '.##'], R: ['##.', '#.#', '##.', '#.#', '#.#'],
  S: ['.##', '#..', '.#.', '..#', '##.'], T: ['###', '.#.', '.#.', '.#.', '.#.'], U: ['#.#', '#.#', '#.#', '#.#', '###'],
  V: ['#.#', '#.#', '#.#', '#.#', '.#.'], W: ['#.#', '#.#', '###', '###', '#.#'], X: ['#.#', '#.#', '.#.', '#.#', '#.#'],
  Y: ['#.#', '#.#', '.#.', '.#.', '.#.'], Z: ['###', '..#', '.#.', '#..', '###'],
  0: ['###', '#.#', '#.#', '#.#', '###'], 1: ['.#.', '##.', '.#.', '.#.', '###'], 2: ['##.', '..#', '.#.', '#..', '###'],
  3: ['##.', '..#', '.#.', '..#', '##.'], 4: ['#.#', '#.#', '###', '..#', '..#'], 5: ['###', '#..', '##.', '..#', '##.'],
  6: ['.##', '#..', '###', '#.#', '###'], 7: ['###', '..#', '.#.', '.#.', '.#.'], 8: ['###', '#.#', '###', '#.#', '###'],
  9: ['###', '#.#', '###', '..#', '##.'],
  '-': ['...', '...', '###', '...', '...'], '.': ['...', '...', '...', '...', '.#.'], "'": ['.#.', '.#.', '...', '...', '...'],
  '+': ['...', '.#.', '###', '.#.', '...'], '/': ['..#', '..#', '.#.', '#..', '#..'], ':': ['...', '.#.', '...', '.#.', '...'],
  '%': ['#.#', '..#', '.#.', '#..', '#.#'], '?': ['##.', '..#', '.#.', '...', '.#.'], '!': ['.#.', '.#.', '.#.', '...', '.#.'],
  '#': ['#.#', '###', '#.#', '###', '#.#'], '(': ['.#.', '#..', '#..', '#..', '.#.'], ')': ['.#.', '..#', '..#', '..#', '.#.'],
  '<': ['..#', '.#.', '#..', '.#.', '..#'], '>': ['#..', '.#.', '..#', '.#.', '#..'], '=': ['...', '###', '...', '###', '...'],
  '×': ['...', '#.#', '.#.', '#.#', '...'],
};
/** char → Uint8Array(15). */
export const FONT3 = new Map(Object.entries(G).map(([ch, rows]) => [ch, Uint8Array.from(rows.join(''), (c) => (c === '#' ? 1 : 0))]));

/** Accent folding so imported names (Ñ, É, Ü …) draw as their base letter. */
export function foldAscii(s) {
  return String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[ßẞ]/g, 'SS').replace(/[æÆ]/g, 'AE').replace(/[øØ]/g, 'O')
    .replace(/[łŁ]/g, 'L').replace(/[đĐ]/g, 'D').replace(/[ıİ]/g, 'I');
}

/** Width in px of s (no shadow). */
export function smallWidth(s) { return s.length ? SMALL_ADV * s.length - 1 : 0; }

function blit(L, g, x, y, idx) {
  for (let r = 0; r < SMALL_H; r++) for (let c = 0; c < SMALL_W; c++) if (g[r * SMALL_W + c]) plot(L, x + c, y + r, idx);
}
/** Draw s at (x, y) (top-left of the first glyph). o.shadow: index or -1. Returns the width. */
export function drawSmall(L, s, x, y, ink, o = undefined) {
  const t = String(s).toUpperCase(), sh = o?.shadow ?? SHADOW;
  if (sh >= 0) for (let i = 0; i < t.length; i++) { const g = FONT3.get(t[i]); if (g) blit(L, g, x + SMALL_ADV * i + 1, y + 1, sh); }
  for (let i = 0; i < t.length; i++) { const g = FONT3.get(t[i]); if (g) blit(L, g, x + SMALL_ADV * i, y, ink); }
  return smallWidth(t);
}
/** Centred on column cx. Returns the x used. */
export function drawSmallC(L, s, cx, y, ink, o = undefined) {
  const x = cx - (smallWidth(String(s)) >> 1);
  drawSmall(L, s, x, y, ink, o);
  return x;
}
/** Right-aligned: the last ink column is xr. */
export function drawSmallR(L, s, xr, y, ink, o = undefined) {
  const x = xr - smallWidth(String(s)) + 1;
  drawSmall(L, s, x, y, ink, o);
  return x;
}
