// manager/cups.js — U64: the national cup and Europe (docs/design/MANAGER-DEPTH.md §4). Pure and deterministic.
// Generic names only. Single matches; level after 90 minutes = extra time and penalties.
//
// c.cups (added by prepareCareer before the first match; absent = no cups) = { y, list: [cup], honours: [{ y, t }] }
// cup = { k: 'nat' | 'one' | 'two', name, at: [matchday of each round], rounds: [[tie]], win: clubId | null }
// tie = { h, a, r: null | { s: [h, a], p?: [h, a], g: [[side, playerId, minute]] } }
// A round is due when the user has played `at[r]` league matches; the user's tie is then the next fixture.

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';
import { leagueNorm, simMatch, tacticFor } from './quicksim.js';

export const CUPS = Object.freeze({
  nat: { size: 32, at: [0.12, 0.3, 0.5, 0.7, 0.9], prize: [10000, 20000, 40000, 80000, 200000], conf: 1.5 },
  one: { size: 16, at: [0.2, 0.4, 0.6, 0.8], prize: [50000, 100000, 200000, 400000], conf: 2 },
  two: { size: 16, at: [0.2, 0.4, 0.6, 0.8], prize: [30000, 60000, 120000, 250000], conf: 2 },
  winConf: 8, upsetConf: -4, gate: [1, 1.1, 1.2, 1.4, 1.7], share: 0.5, rep: { nat: 0.1, one: 0.4, two: 0.2 },
});
export const CUP_NAME = Object.freeze({ one: 'CONTINENTAL CUP', two: 'MERIDIAN CUP' });
const LAND = { ENG: 'ENGLISH', ESP: 'SPANISH', ITA: 'ITALIAN', GER: 'GERMAN', FRA: 'FRENCH' };
const repOf = (w, id) => w.clubById.get(id)?.reputation ?? 4;
const winnerOf = (t) => { const { s, p } = t.r; return s[0] !== s[1] ? (s[0] > s[1] ? t.h : t.a) : p[0] > p[1] ? t.h : t.a; };
export { winnerOf as cupWinner };
export const roundName = (cup, r) => { const n = cup.at.length - r; return n === 1 ? 'FINAL' : n === 2 ? 'SEMI-FINAL' : n === 3 ? 'QUARTER-FINAL' : `ROUND OF ${2 ** n}`; };

/** The draw of a round: seeded pairs; the smaller club (a lower division first) plays at home. */
function draw(c, world, cup, clubs, r) {
  const h = { rngState: seedFrom(`${c.seed}:${c.year}:${cup.k}:draw:${r}`) }, a = clubs.slice(), tier = (id) => c.leagues.find((l) => l.clubs.includes(id))?.id;
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(h) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  const T = (id) => world.leagueById.get(tier(id))?.tier ?? 1, out = [];
  for (let i = 0; i < a.length; i += 2) out.push(T(a[i]) < T(a[i + 1]) ? { h: a[i + 1], a: a[i], r: null } : { h: a[i], a: a[i + 1], r: null });
  return out;
}
/** Last season's order of a league: the final table when given, else by reputation. */
const orderOf = (world, l, prev) => prev?.[l.id] || l.clubs.slice().sort((x, y) => repOf(world, y) - repOf(world, x) || (x < y ? -1 : 1));

/**
 * The season's cups. prev = { [leagueId]: [clubIds, first to last] } of last season (null in the first),
 * cupWinner = last season's national cup winner.
 */
export function newCups(c, world, { prev = null, cupWinner = null, honours = [] } = {}) {
  const U = c.user.club, R = c.leagues.find((l) => l.id === c.user.league).rounds.length;
  const land = world.leagueById.get(c.user.league).country, ld = (l) => world.leagueById.get(l.id);
  const make = (k, name, clubs) => { const cup = { k, name, at: CUPS[k].at.map((x) => Math.round(x * R)), rounds: [], win: null }; cup.rounds.push(draw(c, world, cup, clubs, 0)); return cup; };
  // the national cup: the first division, then the best of the second up to 32 (the user's club always)
  const all = c.leagues.filter((l) => ld(l).country === land).sort((a, b) => ld(a).tier - ld(b).tier).flatMap((l) => orderOf(world, l, prev && Object.fromEntries(Object.entries(prev).map(([id, o]) => [id, [...o.filter((x) => l.clubs.includes(x)), ...l.clubs.filter((x) => !o.includes(x))]]))));
  const nat = all.slice(0, CUPS.nat.size);
  if (!nat.includes(U)) nat[nat.length - 1] = U;
  const list = [make('nat', `${LAND[land] || land} CUP`, nat)];
  // Europe: places 1–3 of each first division, then 4–6, by last season's tables
  const tops = c.leagues.filter((l) => ld(l).tier === 1).map((l) => (prev?.[l.id] || orderOf(world, l, null)));
  const pick = (from, to, not) => { const s = tops.flatMap((o) => o.slice(from, to)).filter((id) => !not.has(id)); return s; };
  const one = pick(0, 3, new Set()), used = new Set(one);
  const rest = tops.flatMap((o) => o.slice(3, 9)).sort((x, y) => repOf(world, y) - repOf(world, x) || (x < y ? -1 : 1));
  for (const id of rest) { if (one.length >= 16) break; if (!used.has(id)) { one.push(id); used.add(id); } }
  const two = pick(3, 6, used);
  if (cupWinner && !used.has(cupWinner) && !two.includes(cupWinner)) two.unshift(cupWinner);
  for (const id of rest) { if (two.length >= 16) break; if (!used.has(id) && !two.includes(id)) two.push(id); }
  two.length = Math.min(two.length, 16);
  const k = two.includes(U) ? 'two' : 'one', clubs = k === 'two' ? two : one;
  if (clubs.length === 16) list.push(make(k, CUP_NAME[k], clubs));
  c.cups = { y: c.year, list, honours };
  return c.cups;
}

/** The user's cup tie that is due now → { cup, r, k, tie } | null. */
export function dueTie(c) {
  if (!c.cups || c.finished) return null;
  for (const cup of c.cups.list) {
    const r = cup.rounds.length - 1;
    if (cup.win || (c.md | 0) < cup.at[r]) continue;
    const k = cup.rounds[r].findIndex((t) => !t.r && (t.h === c.user.club || t.a === c.user.club));
    if (k >= 0) return { cup, r, k, tie: cup.rounds[r][k] };
  }
  return null;
}
/** Is the user still in this cup? */
export const aliveIn = (c, cup) => !cup.win && cup.rounds[cup.rounds.length - 1].some((t) => (t.h === c.user.club || t.a === c.user.club) && (!t.r || winnerOf(t) === c.user.club));
/** The user's next tie in a cup, due or not → { r, tie, in: matchdays } | null. */
export function nextTie(c, cup) {
  const r = cup.rounds.length - 1, tie = cup.win ? null : cup.rounds[r].find((t) => !t.r && (t.h === c.user.club || t.a === c.user.club));
  return tie ? { r, tie, in: Math.max(0, cup.at[r] - (c.md | 0)) } : null;
}

/** A tie by the quick engine: 90 minutes, then extra time (a third of the draws), then penalties. */
export function simTie(c, cup, r, k, strOf, norm, override = null) {
  const t = cup.rounds[r][k], key = `${c.seed}:${c.year}:${cup.k}:${r}:${k}`, sh = override?.[t.h] || strOf(t.h), sa = override?.[t.a] || strOf(t.a), U = c.user.club;
  const res = simMatch(key, sh, sa, norm, t.h === U ? c.user.tactic : tacticFor(sh, sa, true), t.a === U ? c.user.tactic : tacticFor(sa, sh, false));
  return settle(res, key, sh.ovr - sa.ovr, [sh, sa]);
}
/** Give a level result its winner. `d` = the home side's advantage in level. */
export function settle(res, key, d, strs = null) {
  if (res.s[0] !== res.s[1] || (res.p && res.p[0] !== res.p[1])) return res;
  const h = { rngState: seedFrom(`${key}:et`) }, pHome = clamp(0.5 + 0.08 * d, 0.25, 0.75);
  const side = rand(h) < pHome ? 0 : 1;
  if (strs && rand(h) < 0.35) {
    const xi = strs[side].xi, i = Math.min(xi.length - 1, Math.floor(rand(h) * xi.length)), p = xi[i];
    res.s[side]++; res.g.push([side, p.id, 91 + Math.floor(rand(h) * 29)]);
    return res;
  }
  const lose = 2 + Math.floor(rand(h) * 3);
  res.p = side ? [lose, lose + 1] : [lose + 1, lose];
  return res;
}
/**
 * Play every round that is due, the user's open tie excepted, and draw the next ones. `strOf(clubId)` =
 * quicksim strength. → names of the news: [{ cup, win }] for the cups decided now.
 */
export function advanceCups(c, world, strOf) {
  const won = [];
  for (const cup of c.cups?.list || []) while (!cup.win) {
    const r = cup.rounds.length - 1, ties = cup.rounds[r];
    if ((c.md | 0) < cup.at[r] || ties.some((t) => !t.r && (t.h === c.user.club || t.a === c.user.club))) break;
    if (ties.some((t) => !t.r)) {
      const norm = leagueNorm(ties.flatMap((t) => [strOf(t.h), strOf(t.a)]));
      ties.forEach((t, k) => { if (!t.r) t.r = simTie(c, cup, r, k, strOf, norm); });
    }
    const on = ties.map(winnerOf);
    // the scorers of finished rounds are not needed any more
    for (const t of ties) if (t.h !== c.user.club && t.a !== c.user.club) t.r = { s: t.r.s, ...(t.r.p ? { p: t.r.p } : {}) };
    if (on.length === 1) { cup.win = on[0]; won.push({ cup, win: on[0] }); if (on[0] === c.user.club) c.cups.honours.unshift({ y: c.year, t: cup.name }); } else cup.rounds.push(draw(c, world, cup, on, r + 1));
  }
  return won;
}
/** Reputation won in this season's cups (units of 1..10). */
export const cupRep = (c) => (c.cups?.list || []).reduce((t, cup) => t + (cup.win === c.user.club ? CUPS.rep[cup.k] : 0), 0);
