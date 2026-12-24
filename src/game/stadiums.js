// stadiums.js — U84 (D-U84-1): every home side has its own ground: how the grass is mown and what is around it. View
// only: decided by the home team's name, country and size, so both peers of an online match see the same one, and the
// match itself never reads it.
//
//   stadiumOf(team, { seats }) → { mow, kind, dens, seed, home: [rgb, rgb], away: null, name }
//   groundText(st)             → 'BIG STANDS, CHECKERED GRASS' (menus)
//   stadiumMargin(st)          → px the camera may show beyond its usual limits { side, top, bottom }

import { hexToRgb } from '../engine/math/oklab.js';

/** Ways to mow (render/passes/pitch.js mowBand). */
export const MOW = Object.freeze(['BANDS', 'WIDE BANDS', 'STRIPES', 'CHECKS', 'DIAGONALS', 'RINGS', 'BIG BANDS']);
/** Grounds, smallest first (pitch.js stadium). */
export const KIND = Object.freeze({ PLAIN: 0, RAIL: 1, TERRACE: 2, STAND: 3, TRACK: 4 });
const KIND_TEXT = ['OPEN FIELD', 'VILLAGE GROUND', 'STANDING TERRACES', 'BIG STANDS', 'RUNNING TRACK'];
const MOW_TEXT = ['BANDED', 'WIDE BANDED', 'STRIPED', 'CHECKERED', 'DIAGONAL', 'RINGED', 'BROAD BANDED'];
/** Countries where a running track round the pitch is common (share of their big grounds). */
const TRACKS = { ITA: 0.4, GER: 0.45, ESP: 0.15, FRA: 0.2, ENG: 0 };

function hash(s) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 13; h = Math.imul(h, 1540483477); h ^= h >>> 15;
  return h >>> 0;
}
const rgbOf = (hex, d) => { try { return hexToRgb(hex || d); } catch { return hexToRgb(d); } };

export function stadiumOf(team, { seats = 0 } = {}) {
  const id = String(team?.club || team?.id || team?.name || team?.code || 'x'), h = hash(`ground|${id}`), a = (h % 1000) / 1000, b = ((h >>> 10) % 1000) / 1000;
  // size 0..1: a club by its seats (else its reputation), a national team by its tier
  const nat = !team?.club, size = seats > 0 ? Math.min(1, seats / 60000) : nat ? [1, 0.95, 0.75, 0.5][(team?.tier | 0) - 1] ?? 0.6 : Math.min(1, (team?.reputation ?? 3) / 8);
  const track = nat ? 0.3 : TRACKS[team?.country] ?? 0.15;
  const kind = size < 0.22 ? KIND.RAIL : size < 0.45 ? (a < 0.3 ? KIND.RAIL : KIND.TERRACE) : a < track ? KIND.TRACK : size < 0.65 && b < 0.6 ? KIND.TERRACE : KIND.STAND;
  // small grounds are mown plainly; big ones take pride in it
  const mow = size < 0.22 ? [0, 1, 0, 6][(h >>> 20) & 3] : [0, 1, 2, 3, 4, 5, 6, 3][(h >>> 20) & 7];
  const kit = team?.kits?.home || {};
  return { mow, kind, dens: kind === KIND.RAIL ? 0.45 : 0.6 + 0.35 * size, seed: h & 1023, home: [rgbOf(kit.shirt, '#F00000'), rgbOf(kit.shirt2 || kit.shorts, '#FFFFFF')] };
}
export const groundText = (st) => `${KIND_TEXT[st.kind]}, ${MOW_TEXT[st.mow]} GRASS`;
/** Room for the stands at the edges of the view (px at any zoom). */
export function stadiumMargin(st) {
  if (!st || st.kind === KIND.PLAIN) return { side: 0, top: 0, bottom: 0 };
  return st.kind === KIND.TRACK ? { side: 68, top: 64, bottom: 84 } : st.kind === KIND.RAIL ? { side: 48, top: 36, bottom: 58 } : { side: 60, top: 60, bottom: 76 };
}
