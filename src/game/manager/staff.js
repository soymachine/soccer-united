// manager/staff.js — U63: the coaching staff, the training, the club's facilities and the players' morale
// (docs/design/MANAGER-DEPTH.md §3). Pure and deterministic. The CPU clubs keep the simple rules.
//
// c.club (absent = the neutral rules of before U63; added by prepareCareer):
//   { men: { coach, fitness, doctor, keeper: null | { name, q: 2..5, wage } }, pool: { role: [2] }, seq,
//     level: { train: 1..5, youth: 1..5 }, work: null | { k, left, n }, plan: 0|1|2, focus: [{ id, k }],
//     mor: { playerId: 0..100 (absent = 60) }, talks: [{ id, md }], vows: { id: { left, need } }, cool: { id: md } }
// An empty post is run by the club's own man (quality 1): exactly the rules of before.

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';
import { ageOn } from './squad.js';
import { genName, ATTRS } from './names.js';
import { roleOf } from './transfer.js';
import { growOf, moodSwing, captainShare } from './character.js';   // U79
import { seasonIncome } from './finance.js';

export const STF = Object.freeze({
  wage: [0, 0, 1500, 3000, 5500, 9000],                      // a month, by quality
  poolEvery: 10,
  coachForm: 0.12, coachGrow: 0.03,                          // per quality point over 1
  fitFat: 0.05, docInj: 0.08, docCure: 0.06, keepGrow: 0.12,
  plan: [                                                    // LIGHT / NORMAL / HARD
    { fat: 0.8, inj: 0.8, form: 0.8, grow: 0.92 }, { fat: 1, inj: 1, form: 1, grow: 1 }, { fat: 1.2, inj: 1.3, form: 1.3, grow: 1.1 },
  ],
  focusMax: 3, focusUp: 3,                                   // tenths a full season on the attribute, age ≤ 23 (half to 29, none after)
  level: { max: 5, cost: 0.07, len: 12, train: 0.05, youth: 0.22 },
  mor: { start: 60, win: 1.5, loss: -1.5, play: 1.5, miss: { key: -5, xi: -3.5, bench: -0.5, surplus: 0 }, drift: 0.03, happy: 80, low: 40, angry: 20 },
  talk: { max: 3, wait: 4, cool: 10, vowLen: 6, vowNeed: 4, vow: 22, kept: 10, broken: -30, refuse: -6 },
});
export const ROLES = Object.freeze([['coach', 'ASSISTANT', 'FORM AND PROGRESS'], ['fitness', 'FITNESS COACH', 'PLAYERS TIRE LESS'], ['doctor', 'DOCTOR', 'FEWER, SHORTER INJURIES'], ['keeper', 'KEEPER COACH', 'KEEPERS GROW FASTER']]);
export const PLAN_TEXT = Object.freeze(['LIGHT', 'NORMAL', 'HARD']);
export const FOCUS_KEYS = Object.freeze(ATTRS.filter((k) => k !== 'keeping'));
const r01 = (k) => rand({ rngState: seedFrom(k) });
const qOf = (c, role) => (c.club?.men[role]?.q || 1) - 1;    // 0..4 over the club's own man

// ---------------------------------------------------------------- what the staff changes
/** Multipliers for season.js leagueCondition; all 1 (and cure 0) without c.club. */
export function condFactors(c) {
  if (!c.club) return null;
  const P = STF.plan[c.club.plan] || STF.plan[1];
  return { fat: P.fat * (1 - STF.fitFat * qOf(c, 'fitness')), inj: P.inj * (1 - STF.docInj * qOf(c, 'doctor')), cure: STF.docCure * qOf(c, 'doctor'), up: P.form * (1 + STF.coachForm * qOf(c, 'coach')) };
}
/** Morale's weight on a player's form: 1 at 60, 0.6 at 0, 1.27 at 100 (ups; the inverse for downs). */
export const moraleForm = (m) => 0.6 + 0.4 * m / 60;
/** How fast a player of the user's club grows this season (people.js developPlayer). */
export function growFactor(c, p) {
  if (!c.club) return 1;
  const P = STF.plan[c.club.plan] || STF.plan[1];
  return growOf(p) * P.grow * (1 + STF.coachGrow * qOf(c, 'coach')) * (1 + STF.level.train * (c.club.level.train - 1)) * (p.pos === 'GK' ? 1 + STF.keepGrow * qOf(c, 'keeper') : 1);
}
/** The individual plan's gain in tenths on one attribute at the season's end → { k, up } | null. */
export function focusGain(c, p) {
  const f = c.club?.focus.find((x) => x.id === p.id), age = ageOn(p.birth, c.year) ?? 25;
  if (!f) return null;
  const n = STF.focusUp + (c.club.level.train >= 4 ? 1 : 0);
  return age > 29 ? null : { k: f.k, up: age <= 23 ? n : Math.ceil(n / 2) };
}
/** The academy's lift to the yearly boys: overall units added to their level. */
export const youthLift = (c) => (c?.club ? STF.level.youth * (c.club.level.youth - 1) : 0);

// ---------------------------------------------------------------- posts
const clubRep = (c, world) => clamp(world.clubById.get(c.user.club)?.reputation ?? 4, 1, 10);
function newPool(c, world) {
  const K = c.club, tag = `${c.year}:${K.seq++}`, rep = clubRep(c, world), nats = ['ENG', 'ESP', 'ITA', 'GER', 'FRA'];
  K.pool = Object.fromEntries(ROLES.map(([role]) => [role, [0, 1].map((i) => {
    const h = { rngState: seedFrom(`${c.seed}:staff:${tag}:${role}:${i}`) };
    const q = clamp(Math.round(2 + i + rep / 6 + 2 * (rand(h) - 0.6)), 2, 5), nm = genName(nats[Math.floor(rand(h) * 5) % 5], () => rand(h));
    return { name: nm.short, q, wage: STF.wage[q] };
  })]));
}
export function hireStaff(c, role, i) {
  const K = c.club, o = K?.pool[role]?.[i];
  if (!o || c.biz?.frozen) return { ok: false };
  K.pool[role].splice(i, 1); K.men[role] = o;
  return { ok: true, man: o };
}
export function fireStaff(c, role) {
  const o = c.club?.men[role];
  if (!o) return { ok: false };
  c.club.men[role] = null;
  return { ok: true, man: o };
}
export const staffWages = (c) => Object.values(c?.club?.men || {}).reduce((t, m) => t + (m?.wage || 0), 0);

// ---------------------------------------------------------------- facilities, training
export function levelQuote(c, world, k) {
  const L = c.club.level[k];
  if (L >= STF.level.max) return null;
  return { to: L + 1, len: STF.level.len, cost: Math.max(20000, Math.round(STF.level.cost * L * seasonIncome(c, world).total / 5000) * 5000) };
}
/** Start the works (the caller books the cost). */
export function raiseLevel(c, world, k) {
  const q = levelQuote(c, world, k);
  if (!q || c.club.work || c.biz?.frozen) return { ok: false, reason: c.club.work ? 'works' : 'max' };
  if ((c.fin?.bal ?? 0) < q.cost) return { ok: false, reason: 'money' };
  c.club.work = { k, left: q.len, n: q.to };
  return { ok: true, ...q };
}
export function setPlan(c, i) { c.club.plan = clamp(i | 0, 0, 2); return c.club.plan; }
/** The individual plan of a player (k null = none). */
export function setFocus(c, id, k) {
  const F = c.club.focus, i = F.findIndex((x) => x.id === id);
  if (!k) { if (i >= 0) F.splice(i, 1); return { ok: true }; }
  if (i >= 0) { F[i].k = k; return { ok: true }; }
  if (F.length >= STF.focusMax) return { ok: false, reason: 'full' };
  F.push({ id, k });
  return { ok: true };
}

// ---------------------------------------------------------------- morale
export const moraleOf = (c, id) => (c.club ? c.club.mor[id] ?? STF.mor.start : STF.mor.start);
export const moraleWord = (m) => (m >= STF.mor.happy ? 'HAPPY' : m >= STF.mor.low ? 'FINE' : m >= STF.mor.angry ? 'UNHAPPY' : 'ANGRY');
const bump = (c, id, d) => { c.club.mor[id] = Math.round(10 * clamp(moraleOf(c, id) + d, 0, 100)) / 10; };

/**
 * Answer a player who wants to talk: 'promise' (he plays `vowNeed` of the next `vowLen` games), 'list' (he may
 * leave; the caller lists him) or 'no'.
 */
/** U76: a word from the bench (dugout.js). */
export function moraleBump(c, id, d) { if (c.club) bump(c, id, d); }
export function answerTalk(c, id, how) {
  const K = c.club, T = STF.talk, i = K?.talks.findIndex((t) => t.id === id) ?? -1;
  if (i < 0) return { ok: false };
  K.talks.splice(i, 1);
  K.cool[id] = (c.md | 0) + T.cool;
  if (how === 'promise') { K.vows[id] = { left: T.vowLen, need: T.vowNeed }; bump(c, id, T.vow); } else if (how === 'list') bump(c, id, T.kept);
  else bump(c, id, T.refuse);
  return { ok: true, list: how === 'list' };
}
/**
 * After a user matchday. `onIds` = the set of player ids who played, `outIds` = the injured (they do not
 * complain), `outcome` 1 / 0 / -1. → { news, leave: ids who ask to be sold }
 */
export function staffAfterMatch(c, world, { onIds, outIds, outcome, cup = false }) {
  const K = c.club, M = STF.mor, T = STF.talk, news = [], leave = [], md = c.md | 0, sq = world.squadOf(c.user.club);
  const here = new Set(sq.map((p) => p.id)), rows = [], share = outcome < 0 ? 1 - captainShare(c, world) : 1;   // U79: the captain softens a defeat
  for (const o of [K.mor, K.vows, K.cool]) for (const id of Object.keys(o)) if (!here.has(id)) delete o[id];
  K.talks = K.talks.filter((t) => here.has(t.id)); K.focus = K.focus.filter((f) => world.playerById.get(f.id)?.club === c.user.club);
  for (const p of sq) {
    const role = roleOf(world, c.user.club, p.id), on = onIds.has(p.id), out = outIds.has(p.id);
    const d = moodSwing(p, (outcome > 0 ? M.win : outcome < 0 ? M.loss : 0) * share, 'result') + (on ? M.play : out || cup ? 0 : moodSwing(p, M.miss[role], 'miss'));
    bump(c, p.id, d + M.drift * (M.start - moraleOf(c, p.id)));
    const v = K.vows[p.id];
    if (v) {
      if (on) v.need--;
      if (!out && (!cup || on)) v.left--;
      if (v.need <= 0) { delete K.vows[p.id]; bump(c, p.id, T.kept); news.push(`${p.short} THANKS YOU FOR KEEPING YOUR WORD`); }
      else if (v.left < v.need) { delete K.vows[p.id]; bump(c, p.id, T.broken); leave.push(p.id); news.push(`BROKEN PROMISE: ${p.short} WANTS TO LEAVE`); }
    } else if (moraleOf(c, p.id) < M.angry && (role === 'key' || role === 'xi') && !p.loan && !out && (K.cool[p.id] || 0) <= md && !K.talks.some((t) => t.id === p.id)) rows.push(p);
  }
  if (cup) return { news, leave };   // U64: a cup tie counts for the mood and the promises only
  // nobody answered: he takes it as a no
  for (const t of K.talks.filter((x) => md - x.md >= T.wait)) answerTalk(c, t.id, 'no');
  // at most one new talk a matchday, the best player first
  rows.sort((a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
  if (rows.length && K.talks.length < T.max) { K.talks.push({ id: rows[0].id, md }); news.push(`${rows[0].short} WANTS TO TALK TO YOU`); }
  if (K.work && --K.work.left <= 0) { K.level[K.work.k] = K.work.n; news.push(`${K.work.k === 'train' ? 'TRAINING GROUND' : 'ACADEMY'} NOW AT LEVEL ${K.work.n}`); K.work = null; }
  if (md % STF.poolEvery === 0) newPool(c, world);
  return { news, leave };
}

// ---------------------------------------------------------------- state
export function ensureStaff(c, world) {
  if (c.club || !c.fin || c.board?.sacked) return c.club || null;
  const rep = clubRep(c, world), L = rep >= 9 ? 3 : rep >= 6 ? 2 : 1;
  c.club = { men: { coach: null, fitness: null, doctor: null, keeper: null }, pool: {}, seq: 0, level: { train: L, youth: L }, work: null, plan: 1, focus: [], mor: {}, talks: [], vows: {}, cool: {} };
  newPool(c, world);
  return c.club;
}
/** Into season `c`: everybody halfway back to normal, the talks forgotten. */
export function newSeasonStaff(c, world, prev) {
  const here = new Set(world.squadOf(c.user.club).map((p) => p.id)), mor = {};
  for (const [id, m] of Object.entries(prev.mor)) if (here.has(id)) mor[id] = Math.round(10 * (m + STF.mor.start) / 2) / 10;
  const mine = (id) => world.playerById.get(id)?.club === c.user.club;
  c.club = { ...prev, mor, talks: [], vows: {}, cool: {}, focus: prev.focus.filter((f) => mine(f.id)), work: prev.work ? { ...prev.work } : null, level: { ...prev.level }, men: { ...prev.men }, fp: {}, wks: {}, up: [] };   // U82: the training of the new season
  newPool(c, world);
}
