// manager/curve.js — U65: career curves (docs/design/RATINGS-CURVES.md §2). Pure and deterministic.
// Every player has a curve: how good he can be at each age. It goes through the level he had when the career met
// him, climbs to his potential at his peak age (early, normal or late developer), stays and falls. It is only a
// promise: the season's games, injuries, morale and match ratings move the real level under or over it.
//
//   typeOf(seed, id)                   → 0 early | 1 normal | 2 late
//   curveOf({ ovr, age, pot, pos }, t) → { type, peak, pk (age), hold (last year at the top), at(age) }
//   perfOf({ rating, games, titles, morale, missed }) → -1..1, how the season went
//   baseOf(world, people, id)          → { p, age, year } the first record of the player
//   seenCurve(c, world, p, know)       → what the user's scouts can draw | null
//   writeLog(c, world)                 → the real points of the user's players

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp, pow } from '../../engine/math/dmath.js';
import { ageOn, playerOvr } from './squad.js';
import { ATTRS } from './names.js';

export const CV = Object.freeze({
  share: [0.25, 0.8], peak: [24, 27, 30], cap: 31, gk: 2, exp: 1.6, step: 0.6, hold: 29,
  fallShift: 2, fall: { GK: 0.05, DF: 0.08, MF: 0.067, FW: 0.1 },         // years between types; overall per tenth of declineBase (measured)
  maxGain: 0.8, lostPot: 0.45, up: 0.15, potUp: 0.25, perfGrow: 0.6, perfFall: 0.4,
  rating: 6.5, ratingK: 0.55, title: 0.25, morale: 0.004, injury: 0.05, minGames: 5,
  band: [0.35, 0.07, 0.8], logMax: 20,
});
export const TYPE_TEXT = Object.freeze(['EARLY DEVELOPER', 'NORMAL', 'LATE DEVELOPER']);
const r01 = (k) => rand({ rngState: seedFrom(k) });

/** The seed of the career's first season (advanceSeason adds a constant every year). */
export const seed0 = (c) => ((c.seed >>> 0) - Math.imul((c.history || []).length, 0x9e3779b9)) >>> 0;
export function typeOf(seed, id) { const x = r01(`${seed >>> 0}:curve:${id}`); return x < CV.share[0] ? 0 : x < CV.share[1] ? 1 : 2; }
/** The age of his best level: the type's, later when there is too much left to learn. */
export function peakAge({ ovr, age, pot, pos }, type = 1) {
  const g = pos === 'GK' ? CV.gk : 0, gap = Math.max(0, pot - ovr);
  return gap < 0.05 || age >= CV.cap + g ? Math.min(age, CV.peak[type] + g) : clamp(Math.max(CV.peak[type] + g, age + Math.ceil(gap / CV.step)), age + 1, CV.cap + g);
}
/** Yearly decline in tenths before the per-attribute weight, by age (keepers use age − 2). */
export function declineBase(age) {
  const D = { 29: 0.5, 30: 1.5, 31: 3, 32: 4, 33: 5.5, 34: 7 };
  return age < 29 ? 0 : D[age] ?? 8;
}
export function curveOf(b, type = 1) {
  const g = b.pos === 'GK' ? CV.gk : 0, pk = peakAge(b, type), sh = g + CV.fallShift * (type - 1), hold = Math.max(pk, CV.hold + sh);
  // the years after `hold` bite as the real ones do (developSeason), smoothly inside a year
  const fallTo = (a) => { let s = 0; for (let x = hold + 1; x - 1 < a; x++) s += CV.fall[b.pos] * declineBase(x - sh) * Math.min(1, a - x + 1); return s; };
  const past = b.age >= pk, top = past ? Math.min(10, b.ovr + fallTo(b.age)) : b.pot, from = past ? CV.peak[type] + g : pk;
  const at = (a) => {
    if (a > hold) return clamp(top - fallTo(a), 1, 10);
    if (a >= from) return top;
    // before his first record (or for a man past his peak): the usual climb of ten years
    if (past || a < b.age) { const lo = past ? top - 2.2 : b.ovr, a1 = past ? from : b.age, n = past ? 9 : 4; return clamp(past ? top - 2.2 * pow(clamp((a1 - a) / n, 0, 1), CV.exp) : lo - 0.45 * (a1 - a), 1, 10); }
    return top - (top - b.ovr) * pow((pk - a) / (pk - b.age), CV.exp);
  };
  return { type, peak: top, pk: past ? from : pk, hold, at };
}
/** This year's growth in overall units for a full season on the way to `pot` (peak age `pk`). */
export function growthOf(ovr, age, pot, pk) {
  const gap = Math.max(0, pot - ovr);
  if (age >= pk || !gap) return 0;
  return Math.min(CV.maxGain, gap * (1 - pow((pk - age - 1) / (pk - age), CV.exp)));
}

/** How his season went, -1..1: match ratings, titles, morale, injuries. */
export function perfOf({ rating = null, games = 0, titles = 0, morale = 60, missed = 0 }) {
  const r = rating != null && games >= CV.minGames ? CV.ratingK * (rating - CV.rating) : 0;
  return clamp(r + (games >= CV.minGames ? CV.title * titles : 0) + CV.morale * (morale - 60) - Math.min(0.5, CV.injury * missed), -1, 1);
}

// ---------------------------------------------------------------- the first record
const maps = new WeakMap();
export function baseOf(world, people, id) {
  const P = world.data?.players?.players || [];
  let m = maps.get(P);
  if (!m) { m = new Map(P.map((p) => [p.id, p])); maps.set(P, m); }
  const p = m.get(id) || (people?.add || []).find((x) => x.id === id);
  if (!p) return null;
  const y = m.has(id) ? world.data.leagues?.year ?? 1990 : +(/(\d{4})/.exec(id)?.[1] || world.data.leagues?.year || 1990);
  return { p, year: y, age: clamp(ageOn(p.birth, y) ?? 25, 14, 45) };
}
const ovrOfRec = (p) => { const n = { pos: p.pos }; ATTRS.forEach((k, i) => { n[k] = p.attrs[i]; }); return playerOvr(n); };
/** The curve of a player of the career, through his first record. */
export function careerCurve(c, world, id) {
  const b = baseOf(world, c.people, id);
  if (!b) return null;
  const ovr = ovrOfRec(b.p);
  return { ...curveOf({ ovr, age: b.age, pot: Math.max(ovr, b.p.potential ?? 0), pos: b.p.pos }, typeOf(seed0(c), id)), age0: b.age };
}

// ---------------------------------------------------------------- what the user sees
/**
 * know 3 = the exact curve; 2 = a band around it, shifted a little; less = null (nobody has watched him).
 * → { exact, type, pk, ages: [from, to], lo(age), hi(age), mid(age), real: [[age, ovr, rating|null]] }
 */
export function seenCurve(c, world, p, know) {
  const v = careerCurve(c, world, p.id);
  if (!v) return null;
  const now = clamp(ageOn(p.birth, c.year) ?? 25, 14, 45), log = (c.log?.[p.id] || []).map((x) => [ageOn(p.birth, x[0]) ?? 0, x[1] / 10, x[2] ? x[2] / 10 : null]);
  const real = [...log.filter((x) => x[0] < now), [now, p.ovr, null]];
  if (know < 2) return { none: true, real, now, ages: [16, 36] };
  const e = know >= 3 ? 0 : 1, sh = e * 0.7 * (r01(`${seed0(c)}:cvseen:${p.id}`) - 0.5), w = (a) => e * Math.min(CV.band[2], CV.band[0] + CV.band[1] * Math.max(0, a - now));
  const mid = (a) => clamp(v.at(a) + sh * clamp((a - now) / 4, 0, 1), 1, 10);
  return { exact: !e, type: v.type, pk: v.pk, hold: v.hold, peak: v.peak, now, ages: [16, 36], mid, lo: (a) => (a <= now ? mid(a) : clamp(mid(a) - w(a), 1, 10)), hi: (a) => (a <= now ? mid(a) : clamp(mid(a) + w(a), 1, 10)), real };
}
/** The season that ends, written down for the user's players: c.log[id] = [[year, level (tenths), rating (tenths), games, goals]]. */
export function writeLog(c, world) {
  const out = {}, old = c.log || {};
  for (const p of [...world.squadOf(c.user.club), ...world.reservesOf(c.user.club)]) {
    const r = c.rat?.[p.id];
    out[p.id] = [...(old[p.id] || []), [c.year, Math.round(10 * p.ovr), r?.[0] ? Math.round(r[1] / r[0]) : 0, r?.[0] || 0, r?.[2] || 0]].slice(-CV.logMax);
  }
  return out;
}
