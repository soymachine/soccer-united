// manager/cups.js — U64: the national cup and Europe (docs/design/MANAGER-DEPTH.md §4). Pure and deterministic.
// Generic names only. The national cup: single matches; level after 90 minutes = extra time and penalties.
// U65: Europe over two legs (away goals count double, extra time and penalties in the second), and the group
// stage of the Continental Cup from 1991-92 (events.js `euro`): FORMATS.
//
// c.cups (added by prepareCareer before the first match; absent = no cups) = { y, list: [cup], honours: [{ y, t }] }
// cup = { k: 'nat' | 'one' | 'two', name, fmt?, wp?, groups?: [[clubId × 4]], at: [matchday of each round], rounds: [[tie]], win }
//   fmt (U65, absent = single matches): the key of FORMATS; then a "round" is one date: a leg, a group matchday.
// tie = { h, a, f?: [h, a] goals of the first leg, r: null | { s: [h, a], p?: [h, a], g: [[side, playerId, minute]] } }
// A round is due when the user has played `at[r]` league matches; the user's tie is then the next fixture.

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';
import { leagueNorm, simMatch, withPlan, tacticFor } from './quicksim.js';
import { rulesFor } from './events.js';
import { aheadOf } from '../legs.js';

export const CUPS = Object.freeze({
  nat: { size: 32, at: [0.12, 0.3, 0.5, 0.7, 0.9], prize: [10000, 20000, 40000, 80000, 200000], conf: 1.5 },
  one: { size: 16, at: [0.2, 0.4, 0.6, 0.8], prize: [50000, 100000, 200000, 400000], conf: 2 },
  two: { size: 16, at: [0.2, 0.4, 0.6, 0.8], prize: [30000, 60000, 120000, 250000], conf: 2 },
  // U65: Europe by legs and groups — the gate of a home match, a group match won, points on the board's trust
  from: 0.1, to: 0.94, legShare: 0.7, groupWin: 25000, drawConf: 0.5,
  winConf: 8, upsetConf: -4, gate: [1, 1.1, 1.2, 1.4, 1.7], share: 0.5, rep: { nat: 0.1, one: 0.4, two: 0.2 },
});
export const CUP_NAME = Object.freeze({ one: 'CONTINENTAL CUP', two: 'MERIDIAN CUP' });
const LAND = { ENG: 'ENGLISH', ESP: 'SPANISH', ITA: 'ITALIAN', GER: 'GERMAN', FRA: 'FRENCH' };
const repOf = (w, id) => w.clubById.get(id)?.reputation ?? 4;

// ---------------------------------------------------------------- U65: formats
const two = (n, p) => [{ n, leg: 1, p }, { n, leg: 2, p }], groups = (p) => [1, 2, 3, 4, 5, 6].map((md) => ({ n: 'GROUP', md, p }));
const R16 = 'ROUND OF 16', QF = 'QUARTER-FINAL', SF = 'SEMI-FINAL', F = 'FINAL';
/** Every date of a cup: { n: round, leg: 0 single | 1 | 2 } or { n: 'GROUP', md }, p = the prize for going through. */
export const FORMATS = Object.freeze({
  ko2: [...two(R16, 50000), ...two(QF, 100000), ...two(SF, 200000), { n: F, leg: 0, p: 400000 }],                 // 1990-91
  g2: [...two(R16, 50000), ...groups(200000), { n: F, leg: 0, p: 400000 }],                                       // 1991-92: two groups, the winners in the final
  g2s: [...two(R16, 50000), ...groups(100000), { n: SF, leg: 0, p: 200000 }, { n: F, leg: 0, p: 400000 }],         // 1993-94: the first two in the semi-finals
  g4: [...groups(100000), ...two(QF, 120000), ...two(SF, 200000), { n: F, leg: 0, p: 400000 }],                    // 1994-95: four groups, then the quarter-finals
  mer: [...two(R16, 30000), ...two(QF, 60000), ...two(SF, 120000), ...two(F, 250000)],                            // the Meridian Cup: two legs, the final too
});
/** The date `r` of a cup (null = an old single-match round). */
export const stageOf = (cup, r) => (cup.fmt ? FORMATS[cup.fmt][r] : null);
/** Does the match of this date decide who goes on? */
export const decides = (cup, r) => { const g = stageOf(cup, r); return !g || (!g.md && g.leg !== 1); };
/** Goals over both legs [h, a] (a single match: its score). */
export const aggOf = (t) => [t.r.s[0] + (t.f?.[0] ?? 0), t.r.s[1] + (t.f?.[1] ?? 0)];
const winnerOf = (t) => { const w = aheadOf(t.r.s, t.f), p = t.r.p; return w >= 0 ? (w ? t.a : t.h) : p[0] > p[1] ? t.h : t.a; };
export { winnerOf as cupWinner, aheadOf };
/** How it was decided: '' | 'AWAY GOALS' | 'PENALTIES'. */
export const howOf = (t) => { const [x, y] = aggOf(t); return x !== y ? '' : aheadOf(t.r.s, t.f) >= 0 ? 'AWAY GOALS' : 'PENALTIES'; };
export const roundName = (cup, r) => {
  const g = stageOf(cup, r);
  if (g) return g.md ? `GROUP MATCH ${g.md} OF 6` : g.leg ? `${g.n}, ${g.leg === 1 ? '1ST' : '2ND'} LEG` : g.n;
  const n = cup.at.length - r;
  return n === 1 ? 'FINAL' : n === 2 ? 'SEMI-FINAL' : n === 3 ? 'QUARTER-FINAL' : `ROUND OF ${2 ** n}`;
};
/** The prize for getting past date `r`. */
export const prizeOf = (cup, r) => stageOf(cup, r)?.p ?? CUPS[cup.k].prize[r] ?? 0;

// ---- groups
const G_MD = [[[0, 1], [2, 3]], [[3, 0], [1, 2]], [[0, 2], [3, 1]]];
const groupDay = (cup, md) => cup.groups.flatMap((g, i) => G_MD[(md - 1) % 3].map(([x, y]) => (md > 3 ? { h: g[y], a: g[x], g: i, r: null } : { h: g[x], a: g[y], g: i, r: null })));
/** The table of group `i` → [{ id, p, w, d, l, gf, ga, pts }], best first. */
export function groupTable(cup, i) {
  const T = new Map(cup.groups[i].map((id, k) => [id, { id, k, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }]));
  for (const ts of cup.rounds) for (const t of ts) {
    if (t.g !== i || !t.r) continue;
    const [x, y] = t.r.s, H = T.get(t.h), A = T.get(t.a);
    H.p++; A.p++; H.gf += x; H.ga += y; A.gf += y; A.ga += x;
    if (x > y) { H.w++; A.l++; H.pts += cup.wp; } else if (y > x) { A.w++; H.l++; A.pts += cup.wp; } else { H.d++; A.d++; H.pts++; A.pts++; }
  }
  return [...T.values()].sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.k - b.k);
}
/** How many of a group go through. */
export const groupOut = (cup) => (cup.fmt === 'g2' ? 1 : 2);

/** The draw of a round: seeded pairs; the smaller club (a lower division first) plays at home. */
function draw(c, world, cup, clubs, r) {
  const h = { rngState: seedFrom(`${c.seed}:${c.year}:${cup.k}:draw:${r}`) }, a = clubs.slice(), tier = (id) => c.leagues.find((l) => l.clubs.includes(id))?.id;
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rand(h) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  const T = (id) => world.leagueById.get(tier(id))?.tier ?? 1, out = [];
  for (let i = 0; i < a.length; i += 2) out.push(T(a[i]) < T(a[i + 1]) ? { h: a[i + 1], a: a[i], r: null } : { h: a[i], a: a[i + 1], r: null });
  return out;
}
/** U65: a seeded shuffle that keeps clubs of one country apart when it can: `same(list)` counts the clashes. */
function apart(h, a, same) {
  let best = null, n = Infinity;
  for (let k = 0; k < 40 && n > 0; k++) {
    const b = a.slice();
    for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand(h) * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
    const x = same(b);
    if (x < n) { n = x; best = b; }
  }
  return best;
}
const pairs = (list, size, land) => { let n = 0; for (let i = 0; i < list.length; i += size) for (let x = i; x < i + size; x++) for (let y = x + 1; y < i + size; y++) if (land(list[x]) === land(list[y])) n++; return n; };
/** The dates of Europe: a draw, the second legs, the groups, who goes on. `on` = the clubs still in. */
function drawEurope(c, world, cup, r, on) {
  const g = FORMATS[cup.fmt][r], h = { rngState: seedFrom(`${c.seed}:${c.year}:${cup.k}:draw:${r}`) }, land = (id) => world.clubById.get(id)?.country;
  if (g.leg === 2) return cup.rounds[r - 1].map((t) => ({ h: t.a, a: t.h, f: [t.r.s[1], t.r.s[0]], r: null }));
  if (g.md === 1) {   // pots by reputation, one of each in a group
    const n = on.length / 4, pots = on.slice().sort((x, y) => repOf(world, y) - repOf(world, x) || (x < y ? -1 : 1));
    let best = null, low = Infinity;
    for (let k = 0; k < 60 && low > 0; k++) {
      const G = Array.from({ length: n }, () => []);
      for (let p = 0; p < 4; p++) { const pot = pots.slice(p * n, p * n + n); for (const x of G) x.push(pot.splice(Math.floor(rand(h) * pot.length), 1)[0]); }
      const x = pairs(G.flat(), 4, land);
      if (x < low) { low = x; best = G; }
    }
    cup.groups = best;
  }
  if (g.md) return groupDay(cup, g.md);
  if (r && FORMATS[cup.fmt][r - 1].md) {   // out of the groups
    const T = cup.groups.map((_, i) => groupTable(cup, i));
    if (cup.fmt === 'g2') return [rand(h) < 0.5 ? { h: T[0][0].id, a: T[1][0].id, r: null } : { h: T[1][0].id, a: T[0][0].id, r: null }];
    if (cup.fmt === 'g2s') return [{ h: T[0][0].id, a: T[1][1].id, r: null }, { h: T[1][0].id, a: T[0][1].id, r: null }];
    const m = rand(h) < 0.5 ? [1, 0, 3, 2] : [2, 3, 0, 1];   // the winners play the second leg at home
    return T.map((t, i) => ({ h: T[m[i]][1].id, a: t[0].id, r: null }));
  }
  const a = apart(h, on, (b) => (r ? 0 : pairs(b, 2, land))), out = [];
  for (let i = 0; i < a.length; i += 2) out.push({ h: a[i], a: a[i + 1], r: null });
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
  const euro = (k, name, clubs) => {   // U65
    const rl = rulesFor(c.year, land), cup = { k, name, fmt: k === 'two' ? 'mer' : rl.euro, wp: rl.euroWin, at: [], rounds: [], win: null }, n = FORMATS[cup.fmt].length;
    cup.at = FORMATS[cup.fmt].map((_, i) => Math.round(R * (CUPS.from + (CUPS.to - CUPS.from) * i / (n - 1))));
    cup.rounds.push(drawEurope(c, world, cup, 0, clubs));
    return cup;
  };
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
  if (clubs.length === 16) list.push(euro(k, CUP_NAME[k], clubs));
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
export const aliveIn = (c, cup) => { const r = cup.rounds.length - 1; return !cup.win && cup.rounds[r].some((t) => (t.h === c.user.club || t.a === c.user.club) && (!t.r || !decides(cup, r) || winnerOf(t) === c.user.club)); };
/** The user's next tie in a cup, due or not → { r, tie, in: matchdays } | null. */
export function nextTie(c, cup) {
  const r = cup.rounds.length - 1, tie = cup.win ? null : cup.rounds[r].find((t) => !t.r && (t.h === c.user.club || t.a === c.user.club));
  return tie ? { r, tie, in: Math.max(0, cup.at[r] - (c.md | 0)) } : null;
}

/** A tie by the quick engine: 90 minutes, then extra time (a third of the draws), then penalties. */
export function simTie(c, cup, r, k, strOf, norm, override = null, plan = null) {
  const t = cup.rounds[r][k], key = `${c.seed}:${c.year}:${cup.k}:${r}:${k}`, sh = override?.[t.h] || strOf(t.h), sa = override?.[t.a] || strOf(t.a), U = c.user.club;
  const res = simMatch(key, sh, sa, norm, t.h === U ? withPlan(c.user.tactic, plan) : tacticFor(sh, sa, true), t.a === U ? withPlan(c.user.tactic, plan) : tacticFor(sa, sh, false));
  return decides(cup, r) ? settle(res, key, sh.ovr - sa.ovr, [sh, sa], t.f) : res;
}
/** Give a level result its winner. `d` = the home side's advantage in level, `f` = the first leg [h, a]. */
export function settle(res, key, d, strs = null, f = null) {
  if (aheadOf(res.s, f) >= 0 || (res.p && res.p[0] !== res.p[1])) return res;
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
    const last = r === cup.at.length - 1, on = decides(cup, r) ? ties.map(winnerOf) : null;
    // the scorers of finished rounds are not needed any more
    for (const t of ties) if (t.h !== c.user.club && t.a !== c.user.club) t.r = { s: t.r.s, ...(t.r.p ? { p: t.r.p } : {}) };
    if (last) { cup.win = on[0]; won.push({ cup, win: on[0] }); if (on[0] === c.user.club) c.cups.honours.unshift({ y: c.year, t: cup.name }); } else cup.rounds.push(cup.fmt ? drawEurope(c, world, cup, r + 1, on) : draw(c, world, cup, on, r + 1));
  }
  return won;
}
/** Reputation won in this season's cups (units of 1..10). */
export const cupRep = (c) => (c.cups?.list || []).reduce((t, cup) => t + (cup.win === c.user.club ? CUPS.rep[cup.k] : 0), 0);
