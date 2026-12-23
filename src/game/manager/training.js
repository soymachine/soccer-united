// manager/training.js — U82: the training week of the user's club (docs/design/MANAGER-DEPTH.md §3b). Pure, no PRNG.
//
// One theme a week (c.club.wk = { k, run }). It does two things: the men are a little sharper at it in the matches of
// that week (season.js userTeam, the pitch and the simulation alike), and what they learn goes there first. What a player
// learns in a season is what it was (people.js developSeason): most of it now arrives week by week, the rest in summer.
//
//   c.club.xp   { playerId: [10 hundredths of a tenth] }   on the way to the next point of each attribute
//   c.club.fp   { playerId: [hundredths, points given] }   his individual plan, on top
//   c.club.wks  { theme: weeks }                           this season; what the veterans work on falls more slowly
//   c.club.up   [[id, attribute index, value in tenths]]   the points of the last week
//   c.people.n0 { playerId: [10 tenths] }                  his attributes before this season's training: the shirt numbers
//                                                          (squad.buildTeam) and the summer's sums (people.js) read them

import { clamp } from '../../engine/math/dmath.js';
import { ageOn, playerOvr } from './squad.js';
import { ATTRS } from './names.js';
import { tenthsOf } from './contracts.js';
import { valueOf } from './people.js';
import { careerCurve, growthOf } from './curve.js';
import { growFactor, focusGain } from './staff.js';

export const TRN = Object.freeze({
  share: 0.7,                              // of a season's growth, week by week
  weight: 2.2,                             // the theme's attributes against the usual share
  sharp: [0.2, 0.3, 0.4],                  // attribute units in this week's matches: first, second, third week running
  rest: { grow: 0.35, fat: 0.55 },         // a week of recovery: what is learnt, the tiredness left before the match
  hard: 1.12,                              // a week of fitness work tires more
  idle: 0.15, res: 0.4,                    // minutes counted for a man who did not play, for a reserve
  save: 0.35,                              // of the yearly decline in what is trained at least every other week
});
/** [key, name, attributes, what it does] */
export const THEMES = Object.freeze([
  ['bal', 'BALANCED', [], 'A LITTLE OF EVERYTHING'],
  ['att', 'ATTACKING', ['shooting', 'dribbling'], 'SHOOTING, DRIBBLING'],
  ['pass', 'PASSING GAME', ['passing', 'vision'], 'PASSING, VISION'],
  ['def', 'DEFENDING', ['tackling', 'positioning'], 'TACKLING, POSITION'],
  ['air', 'CROSSES', ['heading', 'positioning'], 'HEADING, POSITION'],
  ['phy', 'FITNESS', ['speed', 'endurance'], 'SPEED, STAMINA. TIRING'],
  ['rest', 'RECOVERY', [], 'FRESH LEGS, LITTLE LEARNT'],
]);
export const themeOf = (k) => THEMES.find((t) => t[0] === k) || THEMES[0];
export const weekOf = (c) => c.club?.wk?.k || 'bal';
/** Choose this week's theme; another one starts from the first week. */
export function setWeek(c, k) {
  if (!c.club || weekOf(c) === themeOf(k)[0]) return weekOf(c);
  const was = c.club.was;
  c.club.wk = { k: themeOf(k)[0], run: was && was[0] === k ? was[1] : 0 };   // back before the match: nothing lost
  return c.club.wk.k;
}
/** How much sharper this week's theme makes them, in attribute units (0 = none). */
export function sharpness(c) { return c.club && themeOf(weekOf(c))[2].length ? TRN.sharp[Math.min(TRN.sharp.length - 1, c.club.wk?.run | 0)] : 0; }
/** The user's men as they come out of this week's training. */
export function sharpen(c, team) {
  const s = sharpness(c), rest = weekOf(c) === 'rest';
  if (!s && !rest) return team;
  const keys = themeOf(weekOf(c))[2];
  return { ...team, players: team.players.map((p) => { const q = { ...p }; for (const k of keys) q[k] = Math.min(10, q[k] + s); return q; }) };
}
/** Tiredness on the day of the match, after a week of recovery. */
export const restFat = (c, fat) => (c.club && weekOf(c) === 'rest' ? Math.round(100 * fat * TRN.rest.fat) / 100 : fat);
export const weekFat = (c) => (c.club && weekOf(c) === 'phy' ? TRN.hard : 1);

const KEYS = { GK: ['keeping', 'positioning', 'speed', 'endurance', 'passing', 'vision'], OUT: ATTRS.filter((k) => k !== 'keeping') };
export const learnKeys = (pos) => (pos === 'GK' ? KEYS.GK : KEYS.OUT);
/** The share of each attribute in a week: 1 on average. */
export function weights(pos, k) {
  const keys = learnKeys(pos), on = themeOf(k)[2].filter((x) => keys.includes(x)), n = keys.length, m = on.length;
  const lo = m ? (n - m * TRN.weight) / (n - m) : 1;
  return ATTRS.map((x) => (!keys.includes(x) ? 0 : m && on.includes(x) ? TRN.weight : lo));
}
/** His attributes before this season's training (tenths). */
export const startOf = (people, p) => people.n0?.[p.id] || tenthsOf(p);
const ovrT = (pos, t) => { const o = { pos }; ATTRS.forEach((k, i) => { o[k] = t[i] / 10; }); return playerOvr(o); };
/** What a full season is worth to him now, in overall units (0 = past learning). */
export function growthNow(c, world, p) {
  const age = clamp(ageOn(p.birth, c.year) ?? 25, 16, 45), cv = careerCurve(c, world, p.id), o0 = ovrT(p.pos, startOf(c.people, p));
  return p.ovr >= (p.potential ?? 0) ? 0 : growthOf(o0, age, Math.max(o0, p.potential ?? 0), cv?.pk ?? 27);
}
/** Write a player's new attributes (tenths) into the overlay and into the world, in place. */
export function putAttrs(c, world, p, t) {
  const P = c.people, e = P.p[p.id] || (P.p[p.id] = {});
  if (!P.n0) P.n0 = {};
  if (!P.n0[p.id]) P.n0[p.id] = tenthsOf(p).slice();
  e.a = t.slice();
  p.n0 = P.n0[p.id]; p.a10 = t.slice(); p.attrs = t.map((x) => x / 10);
  ATTRS.forEach((k, i) => { p[k] = t[i] / 10; });
  p.ovr = playerOvr(p); p.value = valueOf(p, c.year);
}
/** Forget what was worked out from the squads (teams, strengths, roles, national pools): the attributes moved. */
export function dropCaches(world) { world.cache = { teams: new Map() }; }

/**
 * The week before the matchday just played. `onIds` who played, `outIds` who was injured (they do not train).
 * → { up: [[id, i, tenths]] }
 */
export function trainWeek(c, world, { onIds, outIds, rounds }) {
  const K = c.club, k = weekOf(c), up = [], R = Math.max(10, rounds), rest = k === 'rest';
  if (!K.xp) K.xp = {}; if (!K.fp) K.fp = {}; if (!K.wks) K.wks = {};
  const sq = world.squadOf(c.user.club), all = [...sq, ...world.reservesOf(c.user.club)], here = new Set(all.map((p) => p.id));
  for (const o of [K.xp, K.fp]) for (const id of Object.keys(o)) if (!here.has(id)) delete o[id];
  for (const p of all) {
    if (outIds.has(p.id)) continue;
    const g = growthNow(c, world, p), plan = focusGain(c, p), t = tenthsOf(p).slice(), was = up.length;
    if (g > 0) {
      const m = p.res ? TRN.res : onIds.has(p.id) ? 1 : TRN.idle, w = weights(p.pos, k);
      const pts = 1000 * TRN.share * g * (0.4 + 0.6 * m) * growFactor(c, p) * (rest ? TRN.rest.grow : 1) / R;
      const x = K.xp[p.id] || (K.xp[p.id] = ATTRS.map(() => 0));
      for (let i = 0; i < x.length; i++) {
        x[i] = Math.round(x[i] + pts * w[i]);
        while (x[i] >= 100) { x[i] -= 100; if (t[i] < 100) { t[i]++; up.push([p.id, i, t[i]]); } }
      }
    }
    if (plan && !rest) {
      const f = K.fp[p.id] || (K.fp[p.id] = [0, 0]), i = ATTRS.indexOf(plan.k);
      f[0] = Math.round(f[0] + 100 * plan.up / R);
      if (f[0] >= 100 && f[1] < plan.up) { f[0] -= 100; f[1]++; if (t[i] < 100) { t[i]++; up.push([p.id, i, t[i]]); } }
    }
    if (up.length > was) putAttrs(c, world, p, t);
  }
  if (up.length) dropCaches(world);
  K.wks[k] = (K.wks[k] | 0) + 1;
  const run = (K.wk?.run | 0) + 1;
  K.wk = { k, run }; K.was = [k, run];
  K.up = up.slice(0, 40);
  return { up };
}

/** The season's sums for people.js: → (p) => { given: points of his individual plan, keep: [share of the decline saved] } */
export function seasonTraining(c) {
  const W = c.club?.wks || {}, n = Object.values(W).reduce((a, b) => a + b, 0) || 1;
  const keep = ATTRS.map((k) => TRN.save * Math.min(1, 2 * THEMES.reduce((s, t) => s + (t[2].includes(k) ? W[t[0]] | 0 : 0), 0) / n));
  return (p) => ({ given: c.club?.fp?.[p.id]?.[1] | 0, keep });
}
/**
 * The summer after a season of training: `dev` = what the season is worth in all (developSeason from `from`, the
 * attributes before it), `now` = what he already has. The rest of the growth is added, nothing is given twice.
 */
export function settle(from, now, dev, { given = 0, keep = null } = {}, sround = Math.round) {
  let G = 0, W = -given;
  for (let i = 0; i < 10; i++) { G += Math.max(0, dev[i] - from[i]); W += now[i] - from[i]; }
  const left = G > 0 ? clamp((G - Math.max(0, W)) / G, 0, 1) : 0;
  return now.map((v, i) => { const d = dev[i] - from[i]; return clamp(v + (d > 0 ? sround(d * left, i) : sround(d * (1 - (keep?.[i] || 0)), i)), 10, 100); });
}
