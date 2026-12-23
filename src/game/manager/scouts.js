// manager/scouts.js — U62: what the user knows about other clubs' players, and the scouts who find out
// (docs/design/MANAGER-DEPTH.md §2). Pure and deterministic. The CPU clubs always know everything.
//
// c.scout (absent = everything is known, as before U62; added by prepareCareer):
//   { staff: [{ id, name, q: 1..5, wage (a month), job, left, n }], pool: [candidates], known: { playerId: 1..3 },
//     reports: [{ t: 'league'|'player'|'youth', md, y, by, ids, where }], boys: [people.add records], seq }
// job = null | { t: 'league', id: leagueId, pos: null|'GK'.., age: 0..3 (AGES) } | { t: 'youth' } | { t: 'player', id, back }
//
// Knowledge: 3 = exact; 2 = overall exact, potential about right; 1 = about right; 0 = a rough idea.

import { r100, potOf, tenth } from '../r100.js';   // U65: ratings shown 1-100
import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';
import { ageOn } from './squad.js';
import { genName } from './names.js';
import { RESERVES, reserveIntake } from './people.js';
import { sellerStance } from './transfer.js';
import { ABROAD, isAbroad } from './prospects.js';   // U91

export const SCT = Object.freeze({
  max: 3, wage: [0, 1200, 2400, 4200, 7000, 11000],         // a month, by quality
  every: [0, 5, 4, 4, 3, 3],                                // matchdays per league report
  follow: [0, 3, 2, 2, 1, 1], youth: [0, 10, 9, 8, 7, 6],
  picks: 3, extra: 4,                                        // names in a report; players of the league known better, × quality
  err: [1.6, 0.8, 0, 0], perr: [0, 1.6, 0.9, 0],             // widest error of the overall / the potential shown
  star: 8, knownMax: 400, reports: 12, boys: 3, poolEvery: 12,
  boyFee: [0, 10000, 15000, 25000, 40000, 60000],
});
export const AGES = Object.freeze([['ANY AGE', 0, 99], ['21 OR UNDER', 0, 21], ['23 OR UNDER', 0, 23], ['24 TO 29', 24, 29]]);
export const JOB_POS = Object.freeze([null, 'GK', 'DF', 'MF', 'FW']);
const r01 = (k) => rand({ rngState: seedFrom(k) });

// ---------------------------------------------------------------- knowledge
/** How well the user knows a player (0..3). */
export function knowOf(c, world, p) {
  if (!c?.scout || !p || p.club === c.user.club || p.loan?.from === c.user.club || p.lc === c.user.club) return 3;
  let k = c.scout.known[p.id] | 0;
  if (k >= 3 || isAbroad(p)) return k;   // U91: abroad only a scout knows
  const lid = p.club ? leagueIdx(c).get(p.club) : null;
  if (lid && lid === c.user.league) k = Math.max(k, 2);
  if (p.ovr >= SCT.star) k = Math.max(k, 2);
  if (!p.club || (lid && world.leagueById.get(lid)?.country === world.leagueById.get(c.user.league)?.country)) k = Math.max(k, 1);
  return k;
}
const idx = new WeakMap();
function leagueIdx(c) {
  let m = idx.get(c.leagues);
  if (!m) { m = new Map(); for (const l of c.leagues) for (const id of l.clubs) m.set(id, l.id); idx.set(c.leagues, m); }
  return m;
}
/**
 * What the user sees of a player: { k, ovr (the figure shown), pot | null, lo, hi (the range of the overall),
 * text ('72' | '70?'), potText ('80' | '80?' | '?') }. The error is fixed per player and level of knowledge.
 */
export function seenOf(c, world, p) {
  const k = knowOf(c, world, p), pot = potOf(p);
  if (k >= 3) return { k, ovr: Math.round(p.ovr * 10) / 10, pot, lo: p.ovr, hi: p.ovr, text: r100(p.ovr), potText: r100(pot) };
  const e = (w, t) => w * (r01(`${c.seed}:seen:${p.id}:${t}:${k}`) - 0.5);
  const x = p.ovr + e(SCT.err[k], 'o'), ovr = k >= 2 ? Math.round(p.ovr * 10) / 10 : clamp(Math.round(x), 1, 10);
  const sp = k ? clamp(Math.round(2 * (pot + e(2 * SCT.perr[k], 'p'))) / 2, ovr, 10) : null;
  return { k, ovr, pot: sp, lo: k >= 2 ? ovr : clamp(k ? Math.floor(x) : ovr - 1, 1, 10), hi: k >= 2 ? ovr : clamp(k ? Math.ceil(x) : ovr + 1, 1, 10), text: k >= 2 ? r100(p.ovr) : `${r100(ovr)}?`, potText: sp == null ? '?' : `${r100(sp)}?` };
}
/** An attribute as the user sees it → { v, sure }. */
export function seenAttr(c, world, p, key) {
  const k = knowOf(c, world, p), v = p[key] ?? 5;
  if (k >= 2) return { v, sure: true };
  return { v: clamp(Math.round(v + (k ? 2 : 4) * (r01(`${c.seed}:attr:${p.id}:${key}:${k}`) - 0.5)), 1, 10), sure: false };
}
function learn(c, id, k) { const n = c.scout.known; if ((n[id] | 0) < k) { delete n[id]; n[id] = k; } }

// ---------------------------------------------------------------- staff
const scoutRec = (c, key, q) => {
  const h = { rngState: seedFrom(`${c.seed}:scout:${key}`) }, nats = ['ENG', 'ESP', 'ITA', 'GER', 'FRA', 'ENG'];
  const nm = genName(nats[Math.floor(rand(h) * nats.length) % nats.length], () => rand(h));
  return { id: `s${key}`, name: String(nm.short || nm.name || nm).toUpperCase(), q, wage: SCT.wage[q], job: null, left: 0, n: 0 };
};
function newPool(c, world) {
  const rep = clamp(world.clubById.get(c.user.club)?.reputation ?? 4, 1, 10), s = c.scout, tag = `${c.year}:${s.seq++}`;
  s.pool = [0, 1, 2].map((i) => scoutRec(c, `${tag}:${i}`, clamp(Math.round(1 + i + rep / 5 + 2 * (r01(`${c.seed}:pool:${tag}:${i}`) - 0.5)), 1, 5)));
}
export function hireScout(c, i) {
  const s = c.scout, o = s?.pool[i];
  if (!o || s.staff.length >= SCT.max || c.biz?.frozen) return { ok: false };
  s.pool.splice(i, 1); s.staff.push(o);
  return { ok: true, scout: o };
}
export function fireScout(c, i) {
  const s = c.scout, o = s?.staff[i];
  if (!o) return { ok: false };
  s.staff.splice(i, 1);
  return { ok: true, scout: o };
}
export const scoutWages = (c) => (c?.scout?.staff || []).reduce((t, x) => t + x.wage, 0);
const timeOf = (s) => (!s.job ? 0 : (s.job.t === 'player' ? SCT.follow : s.job.t === 'youth' ? SCT.youth : SCT.every)[s.q]);
/** Give scout `i` a job (null = rest). A new job starts its trip again. */
export function setJob(c, i, job) {
  const s = c.scout?.staff[i];
  if (!s) return { ok: false };
  s.job = job; s.left = timeOf(s);
  return { ok: true, scout: s };
}
/** Send the best free (else the best) scout to watch one player; then he goes back to his old job. */
export function watchPlayer(c, id) {
  const st = c.scout?.staff || [];
  if (st.some((s) => s.job?.t === 'player' && s.job.id === id)) return { ok: false, reason: 'already' };
  const pick = st.filter((s) => s.job?.t !== 'player').sort((a, b) => (a.job ? 1 : 0) - (b.job ? 1 : 0) || b.q - a.q)[0];
  if (!pick) return { ok: false, reason: st.length ? 'busy' : 'none' };
  pick.job = { t: 'player', id, back: pick.job }; pick.left = timeOf(pick);
  return { ok: true, scout: pick };
}
export const watched = (c, id) => (c?.scout?.staff || []).find((s) => s.job?.t === 'player' && s.job.id === id) || null;

// ---------------------------------------------------------------- reports
function leagueReport(c, world, s) {
  const j = s.job, [, a0, a1] = AGES[j.age | 0] || AGES[0], l = c.leagues.find((x) => x.id === j.id), all = [];
  const men = j.id === ABROAD ? [[...world.playerById.values()].filter((p) => isAbroad(p))]   // U91: the countries outside the game
    : (l?.clubs || []).filter((id) => id !== c.user.club).map((id) => world.squadOf(id));
  for (const sq of men) for (const p of sq) {
    const age = ageOn(p.birth, c.year) ?? 25;
    if ((j.pos && p.pos !== j.pos) || age < a0 || age > a1) continue;
    all.push([p, age]);
  }
  const tag = `${c.seed}:${c.year}:${s.id}:${s.n}`, budget = c.fin?.budget?.transfer || 0;
  const score = ([p, age]) => p.ovr + (age <= 23 ? 0.6 : 0.15) * Math.max(0, (p.potential ?? p.ovr) - p.ovr)
    - ((p.value || 0) > 1.2 * budget ? 2.5 : 0) - ((c.scout.known[p.id] | 0) >= 3 ? 1.5 : 0) + (6 - s.q) * 0.5 * (r01(`${tag}:${p.id}`) - 0.5);
  const best = all.map((x) => [x[0], score(x)]).sort((x, y) => y[1] - x[1] || (x[0].id < y[0].id ? -1 : 1));
  const ids = [];
  for (const [p] of best.slice(0, 12)) { if (ids.length >= SCT.picks) break; if (sellerStance(c, world, p.id).forSale) ids.push(p.id); }
  for (const id of ids) learn(c, id, 3);
  // on his trips he sees many more players a little
  all.map(([p]) => [p, r01(`${tag}:see:${p.id}`)]).sort((x, y) => x[1] - y[1]).slice(0, SCT.extra * s.q).forEach(([p]) => learn(c, p.id, s.q >= 4 ? 2 : 1));
  return { t: 'league', ids, where: j.id, pos: j.pos || null };
}
function youthReport(c, world, s) {
  const S = c.scout;
  if (S.boys.length >= SCT.boys) return null;
  const h = `${c.seed}:${c.year}:${s.id}:${s.n}:boy`, want = JOB_POS[1 + Math.floor(r01(h) * 4) % 4];
  const have = ['GK', 'DF', 'MF', 'FW'].filter((p) => p !== want).flatMap((p) => [0, 1, 2, 3, 4].map(() => ({ pos: p })));
  const club = world.clubById.get(c.user.club), sq = world.squadOf(c.user.club);
  const top = sq.map((p) => p.ovr).sort((a, b) => b - a).slice(0, 11), level = top.reduce((t, v) => t + v, 0) / Math.max(1, top.length);
  const [rec] = reserveIntake({ clubId: c.user.club, club, year: c.year, seed: c.seed >>> 0, have, n: 1, level: level * (0.88 + 0.02 * s.q), tag: `g${S.seq++}x` });
  if (!rec) return null;
  rec.potential = tenth(rec.potential + (s.q < 2 ? -1 : r01(`${h}:p`) < 0.15 * (s.q - 2) ? 1 : 0));
  rec.fee = SCT.boyFee[s.q];
  S.boys.push(rec);
  return { t: 'youth', ids: [rec.id], where: null };
}
/** After a user matchday: trips go on, reports come in. → { news } */
export function scoutsAfterMatch(c, world) {
  const S = c.scout, news = [];
  for (const s of S.staff) {
    if (!s.job || --s.left > 0) continue;
    s.n++;
    let r = null;
    if (s.job.t === 'player') {
      const p = world.playerById.get(s.job.id);
      if (p && !p.retired) { learn(c, p.id, 3); r = { t: 'player', ids: [p.id], where: null }; }
      s.job = s.job.back || null;
    } else r = s.job.t === 'youth' ? youthReport(c, world, s) : leagueReport(c, world, s);
    s.left = timeOf(s);
    if (!r || !r.ids.length) continue;
    S.reports.unshift({ ...r, md: c.md | 0, by: s.name });
    S.reports.length = Math.min(S.reports.length, SCT.reports);
    news.push(r.t === 'youth' ? `${s.name} HAS FOUND A BOY FOR THE RESERVES` : `SCOUT REPORT FROM ${s.name}`);
  }
  if ((c.md | 0) % SCT.poolEvery === 0) newPool(c, world);
  const ks = Object.keys(S.known);
  if (ks.length > SCT.knownMax) for (const id of ks.slice(0, ks.length - SCT.knownMax)) delete S.known[id];
  return { news };
}
/** A boy found by a scout joins the reserves (the caller books `fee` and rebuilds the world). */
export function signBoy(c, world, i) {
  const b = c.scout?.boys[i];
  if (!b) return { ok: false, reason: 'gone' };
  if (world.reservesOf(c.user.club).length >= RESERVES.max) return { ok: false, reason: 'resfull' };
  if ((c.fin?.bal ?? 0) < b.fee) return { ok: false, reason: 'money' };
  c.scout.boys.splice(i, 1);
  const { fee, ...rec } = b;
  c.people.add.push(rec);
  return { ok: true, fee, id: rec.id, name: rec.short };
}
export function refuseBoy(c, i) { return c.scout?.boys.splice(i, 1).length ? { ok: true } : { ok: false }; }

// ---------------------------------------------------------------- the next rival
/** Danger man, weakest line and form of `clubId` as the scouts tell it. */
export function rivalReport(world, clubId) {
  const sq = world.squadOf(clubId).slice().sort((a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
  const need = { GK: 1, DF: 4, MF: 4, FW: 2 }, line = {};
  for (const pos of Object.keys(need)) { const top = sq.filter((p) => p.pos === pos).slice(0, need[pos]); line[pos] = top.reduce((s, p) => s + p.ovr, 0) / Math.max(1, top.length); }
  const ks = Object.keys(line).sort((a, b) => line[a] - line[b]);
  return { danger: sq.find((p) => p.pos !== 'GK') || sq[0], weak: ks[0], strong: ks[3], line };
}

// ---------------------------------------------------------------- state
/** The first scouting state (new careers and older saves): one modest scout watching the league below / beside. */
export function ensureScouts(c, world) {
  if (c.scout || !c.fin || c.board?.sacked) return c.scout || null;
  c.scout = { staff: [], pool: [], known: {}, reports: [], boys: [], seq: 0 };
  const s = scoutRec(c, `${c.year}:club`, 2), ul = world.leagueById.get(c.user.league);
  const next = c.leagues.map((l) => world.leagueById.get(l.id)).find((l) => l.country === ul?.country && l.id !== ul?.id) || ul;
  c.scout.staff.push(s);
  setJob(c, 0, { t: 'league', id: next.id, pos: null, age: 0 });
  newPool(c, world);
  return c.scout;
}
/** Into season `c`: players change, so what is known ages one step; the boys not signed go elsewhere. */
export function newSeasonScouts(c, world, prev) {
  const known = {};
  for (const [id, k] of Object.entries(prev.known)) if (k > 1 && world.playerById.has(id) && !world.playerById.get(id).retired) known[id] = k - 1;
  const good = (j) => (!j ? null : j.t === 'player' ? good(j.back) : { ...j });
  c.scout = { ...prev, known, boys: [], reports: [], pool: [], staff: prev.staff.map((s) => ({ ...s, job: good(s.job) })) };
  for (const s of c.scout.staff) s.left = timeOf(s);
  newPool(c, world);
}
