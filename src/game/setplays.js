// setplays.js — U67 (D-U67-2): ready-made set plays for the tactical board and the CPU: where the ten outfield players go
// at a corner or a free kick near goal, FOR and AGAINST. Frame and storage: zones.js (real metres at that end of the
// pitch, x 0..102 with the ball on the right, d from the goal line). Pure data and pure functions.
//
//   SETPLAYS[kind] = [{ name, note, pts: [[x, d, job, need]] }]
//     need: who suits the spot. K takes it · H best in the air · L shoots from outside · P passes · S quick, stays up ·
//           D stays back · T marks / tackles · W the others (wall)
//   applySet(z, kind, i, attr)  attr(k, name) = attribute 1..10 of the man in slot k: the best man for each spot
//   setOf(z, kind)              which one it is (−1 none / changed by hand)

import { SLOTS, getSet, setSet } from './zones.js';

export const SET_NAMES = Object.freeze(['CORNER FOR', 'CORNER AGAINST', 'FREE KICK FOR', 'FREE KICK AGAINST']);
/** The ball the drawings are made for: [x, d] in the frame of the drawing. */
export const SET_BALL = Object.freeze([[101, 0], [101, 0], [64, 25], [64, 25]]);
const S = (name, note, pts) => Object.freeze({ name, note, pts: Object.freeze(pts) });
export const SETPLAYS = Object.freeze([
  Object.freeze([
    S('NEAR POST', 'ATTACK THE NEAR POST, TWO WAIT BEHIND', [[99, 2, 1, 'K'], [58, 5, 0, 'H'], [55, 8, 0, 'H'], [50, 6, 0, 'H'], [44, 7, 0, 'H'], [52, 13, 0, 'T'], [45, 20, 0, 'L'], [60, 21, 0, 'L'], [40, 58, 0, 'D'], [62, 58, 0, 'D']]),
    S('FAR POST', 'THE BEST HEADERS ARRIVE AT THE FAR POST', [[99, 2, 1, 'K'], [42, 6, 0, 'H'], [45, 9, 0, 'H'], [39, 10, 0, 'H'], [52, 5, 0, 'H'], [57, 9, 0, 'T'], [51, 19, 0, 'L'], [63, 20, 0, 'L'], [40, 58, 0, 'D'], [62, 58, 0, 'D']]),
    S('CROWD THE KEEPER', 'FIVE ON THE SIX-YARD LINE', [[99, 2, 1, 'K'], [51, 3, 0, 'H'], [54, 4, 0, 'H'], [48, 4, 0, 'H'], [57, 6, 0, 'H'], [45, 6, 0, 'H'], [51, 12, 0, 'T'], [51, 21, 0, 'L'], [40, 58, 0, 'D'], [62, 58, 0, 'D']]),
    S('SHORT CORNER', 'ONE COMES CLOSE, FOUR IN THE BOX', [[99, 2, 1, 'K'], [90, 9, 0, 'P'], [53, 6, 0, 'H'], [45, 8, 0, 'H'], [49, 11, 0, 'H'], [57, 12, 0, 'H'], [68, 20, 0, 'L'], [48, 21, 0, 'L'], [40, 58, 0, 'D'], [62, 58, 0, 'D']]),
    S('SAFE', 'THREE IN THE BOX, FOUR STAY BACK', [[99, 2, 1, 'K'], [55, 6, 0, 'H'], [46, 8, 0, 'H'], [51, 11, 0, 'H'], [47, 21, 0, 'L'], [62, 22, 0, 'P'], [34, 52, 0, 'D'], [68, 52, 0, 'D'], [45, 64, 0, 'D'], [57, 64, 0, 'D']]),
  ]),
  Object.freeze([
    S('ZONAL', 'A LINE ON THE SIX YARDS, BOTH POSTS', [[55, 1, 0, 'D'], [46, 1, 0, 'W'], [58, 5, 0, 'H'], [54, 5, 0, 'H'], [50, 5, 0, 'H'], [46, 5, 0, 'H'], [55, 11, 0, 'T'], [48, 11, 0, 'T'], [52, 19, 0, 'W'], [48, 44, 0, 'S']]),
    S('MAN TO MAN', 'EVERYBODY TAKES HIS MAN', [[55, 1, 0, 'D'], [53, 5, 0, 'H'], [50, 7, 1, 'H'], [54, 9, 1, 'H'], [47, 9, 1, 'T'], [58, 9, 1, 'T'], [51, 13, 1, 'T'], [56, 16, 1, 'W'], [45, 16, 1, 'W'], [48, 44, 0, 'S']]),
    S('MIXED', 'FOUR IN ZONES, FOUR ON THEIR BEST', [[55, 1, 0, 'D'], [57, 5, 0, 'H'], [52, 5, 0, 'H'], [47, 5, 0, 'H'], [54, 9, 1, 'T'], [49, 9, 1, 'T'], [45, 10, 1, 'T'], [57, 12, 1, 'W'], [51, 19, 0, 'W'], [48, 44, 0, 'S']]),
    S('THREE STAY UP', 'THEY MUST LEAVE MEN BACK: COUNTER', [[57, 4, 0, 'H'], [53, 5, 0, 'H'], [48, 5, 0, 'H'], [44, 7, 0, 'T'], [55, 10, 1, 'T'], [50, 10, 1, 'T'], [51, 17, 0, 'W'], [30, 52, 0, 'S'], [51, 58, 0, 'S'], [74, 52, 0, 'S']]),
  ]),
  Object.freeze([
    S('FOUR IN THE BOX', 'TWO POSTS, TWO IN THE MIDDLE', [[64, 26, 1, 'K'], [44, 8, 0, 'H'], [57, 9, 0, 'H'], [51, 11, 0, 'H'], [40, 13, 0, 'H'], [51, 22, 0, 'L'], [70, 24, 0, 'P'], [34, 34, 0, 'W'], [40, 58, 0, 'D'], [62, 58, 0, 'D']]),
    S('SIX IN THE BOX', 'EVERYTHING ON THE CROSS', [[64, 26, 1, 'K'], [44, 7, 0, 'H'], [57, 8, 0, 'H'], [51, 8, 0, 'H'], [39, 11, 0, 'H'], [48, 13, 0, 'T'], [61, 13, 0, 'T'], [51, 22, 0, 'L'], [40, 56, 0, 'D'], [62, 56, 0, 'D']]),
    S('REBOUND', 'SHOT, AND FOUR WAIT FOR THE LOOSE BALL', [[64, 26, 1, 'K'], [47, 12, 0, 'L'], [57, 12, 0, 'L'], [42, 17, 0, 'L'], [51, 18, 0, 'P'], [70, 22, 0, 'P'], [38, 30, 0, 'W'], [51, 40, 0, 'W'], [40, 58, 0, 'D'], [62, 58, 0, 'D']]),
    S('SAFE', 'TWO IN THE BOX, FOUR STAY BACK', [[64, 26, 1, 'K'], [47, 10, 0, 'H'], [56, 10, 0, 'H'], [51, 21, 0, 'L'], [72, 24, 0, 'P'], [32, 30, 0, 'P'], [34, 52, 0, 'D'], [68, 52, 0, 'D'], [45, 62, 0, 'D'], [57, 62, 0, 'D']]),
  ]),
  Object.freeze([
    S('WALL AND MEN', 'FOUR IN THE WALL, FOUR ON THEIR MEN', [[66, 16, 2, 'W'], [63, 16, 2, 'W'], [60, 16, 2, 'W'], [57, 16, 2, 'P'], [51, 9, 1, 'H'], [46, 10, 1, 'H'], [55, 10, 1, 'T'], [41, 12, 1, 'T'], [51, 20, 0, 'T'], [48, 46, 0, 'S']]),
    S('WALL AND ZONE', 'A LINE IN FRONT OF THE GOAL', [[66, 16, 2, 'W'], [63, 16, 2, 'W'], [60, 16, 2, 'P'], [57, 8, 0, 'H'], [51, 8, 0, 'H'], [46, 8, 0, 'H'], [41, 9, 0, 'T'], [52, 13, 0, 'T'], [47, 20, 0, 'T'], [48, 46, 0, 'S']]),
    S('HIGH LINE', 'HOLD THE EDGE OF THE BOX', [[66, 16, 2, 'W'], [63, 16, 2, 'W'], [60, 16, 2, 'P'], [56, 17, 0, 'H'], [51, 17, 0, 'H'], [46, 17, 0, 'H'], [41, 17, 0, 'T'], [36, 17, 0, 'T'], [70, 20, 0, 'T'], [48, 46, 0, 'S']]),
    S('TWO STAY UP', 'THREE IN THE WALL, TWO WAIT FOR THE COUNTER', [[66, 16, 2, 'W'], [63, 16, 2, 'W'], [60, 16, 2, 'P'], [55, 9, 1, 'H'], [51, 9, 1, 'H'], [46, 10, 1, 'T'], [41, 12, 1, 'T'], [51, 17, 0, 'T'], [38, 52, 0, 'S'], [64, 52, 0, 'S']]),
  ]),
]);

/** How well a man suits a need: sums of his attributes. */
const SUIT = {
  K: (a) => 2 * a('passing') + a('shooting'), H: (a) => 3 * a('heading'), L: (a) => 2 * a('shooting') + a('positioning') * 0.5, P: (a) => 2 * a('passing'),
  S: (a) => 2 * a('speed') + a('shooting'), D: (a) => a('speed') + 2 * a('tackling') - 1.5 * a('heading'), T: (a) => a('tackling') + a('heading') + a('positioning') * 0.5, W: (a) => 10 - a('heading') - a('speed') * 0.5,
};
const ORDER = 'KSHDTLPW';
export function applySet(z, kind, i, attr) {
  const pts = SETPLAYS[kind][i].pts, free = new Set(Array.from({ length: SLOTS - 1 }, (_, k) => k + 1));
  const idx = pts.map((_, j) => j).sort((a, b) => ORDER.indexOf(pts[a][3]) - ORDER.indexOf(pts[b][3]) || a - b);
  for (let k = 1; k < SLOTS; k++) setSet(z, kind, k, null);
  for (const j of idx) {
    const [x, d, job, need] = pts[j]; let best = -1, bs = -1e9;
    for (const k of free) { const s = SUIT[need]((n) => attr(k, n)); if (s > bs) { bs = s; best = k; } }
    free.delete(best); setSet(z, kind, best, { x, d, job });
  }
  return z;
}
export function clearSet(z, kind) { for (let k = 1; k < SLOTS; k++) setSet(z, kind, k, null); return z; }
export function setOf(z, kind) {
  const key = (l) => l.map((p) => p.slice(0, 3).join()).sort().join(' '), have = [];
  for (let k = 1; k < SLOTS; k++) { const v = getSet(z, kind, k); if (!v) return -1; have.push([v.x, v.d, v.job]); }
  const h = key(have);
  return SETPLAYS[kind].findIndex((s) => key(s.pts) === h);
}
/** What a drawn set play costs → [{ lv, s }] like zones.zoneAdvice. */
export function setAdvice(z, kind, attr, name) {
  const men = []; for (let k = 1; k < SLOTS; k++) { const v = getSet(z, kind, k); if (v) men.push({ k, ...v }); }
  const out = [], add = (lv, s) => out.push({ lv, s }), n = (f) => men.filter(f).length;
  if (!men.length) return [{ lv: 1, s: kind & 1 ? 'NOTHING DRAWN: FOUR MARK IN THE BOX, THE REST KEEP THEIR PLACES' : 'NOTHING DRAWN: THE NEAREST MAN TAKES IT, FOUR GO INTO THE BOX' }];
  const box = n((v) => v.d <= 18 && v.x > 28 && v.x < 74 && v.job !== 2), back = n((v) => v.d >= 40);
  if (!(kind & 1)) {
    const tk = men.find((v) => v.job === 1);
    if (!tk) add(1, 'NO TAKER CHOSEN: THE NEAREST MAN TAKES IT');
    else if (attr(tk.k, 'passing') < 6) add(1, `${name(tk.k)} TAKES IT, PASSING ${Math.round(attr(tk.k, 'passing') * 10)}`);
    else add(0, `${name(tk.k)} TAKES IT, PASSING ${Math.round(attr(tk.k, 'passing') * 10)}`);
    const hd = men.filter((v) => v.job !== 1 && v.d <= 18).map((v) => attr(v.k, 'heading'));
    if (hd.length) { const m = hd.reduce((a, b) => a + b, 0) / hd.length; add(m >= 6.5 ? 0 : 1, `${hd.length} IN THE BOX, HEADING ${Math.round(m * 10)} ON AVERAGE`); } else add(2, 'NOBODY IN THE BOX');
    if (back === 0) add(2, 'NOBODY STAYS BACK: A CLEARANCE IS A GOAL CHANCE'); else if (back === 1) add(1, 'ONLY ONE MAN STAYS BACK');
  } else {
    const wall = n((v) => v.job === 2), man = n((v) => v.job === 1);
    if (kind === 3 && !wall) add(2, 'NO WALL: A FREE SHOT'); else if (kind === 3 && wall > 5) add(1, `${wall} IN THE WALL: MEN LEFT ALONE`);
    if (box < 4) add(2, `ONLY ${box} DEFEND THE BOX`);
    if (man) add(0, `${man} MARK A MAN, ${box - man > 0 ? box - man : 0} KEEP A ZONE`);
    if (!back) add(1, 'NOBODY STAYS UP: THEY CAN SEND EVERYBODY'); else if (back >= 3) add(1, `${back} STAY UP: FEWER TO DEFEND, BETTER COUNTERS`);
  }
  if (!out.some((v) => v.lv)) add(0, kind & 1 ? `${box} DEFEND THE BOX AND ${back} STAY${back === 1 ? 'S' : ''} UP: NOTHING LEFT OPEN` : `${back} STAY BACK: SAFE IF IT IS CLEARED`);
  return out.sort((p, q) => q.lv - p.lv);
}
