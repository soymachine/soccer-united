// manager/history.js — U77 (D-U77-2): the club's memory. Records, all-time scorers and appearances, legends,
// memorable matches, the balance against the rivals and the manager's own balance. Pure; everything in c.hist, which
// is optional (a save without it gets one that starts now) and goes with the career from season to season.
//
//   c.hist = { v:1, club, y0,                       the club it speaks of, the season it starts
//     leg: [[name, games, goals, y0, y1]],          men of the past: invented (names.js), then your own who left
//     p: { id: [games, goals, y0, name] },          the squad's men (with what they had done before you came)
//     rec: { win, loss: [gf, ga, opp, y, home], at: [n, opp, y], in, out: [name, fee, y], run: [best, now], w: [best, now], season: [name, goals, y] },
//     mem: [[y, md, text]],                         newest first
//     d: { club: [w, d, l] },                       matches against the rivals
//     mg: [p, w, d, l] }                            the manager's matches, at every club

import { rand, seedFrom } from '../../engine/math/prng.js';
import { asciiName } from '../cup.js';
import { ageOn } from './squad.js';
import { genName } from './names.js';
import { derbyOf } from './rivals.js';

export const HIST = Object.freeze({
  legends: 8, mem: 40, men: 60,                    // kept
  bigWin: 5, bigLoss: 5, derbyWin: 3, comeback: 2, // memorable from this margin
  games: 100, goals: 50,                           // milestones, every
  legendGames: 200, legendGoals: 80,               // a man who leaves with this much is a legend of the club
});
const nameOf = (p) => asciiName(p?.shortAscii || p?.short || p?.name || '?').toUpperCase();
const rng = (key) => { const h = { rngState: seedFrom(key) }; return () => rand(h); };
const nm = (world, id) => asciiName(world.clubById.get(id)?.name || id).toUpperCase();

/** What a man had done for the club before the career began: from his age and line, always the same. */
function past(c, p, club) {
  const r = rng(`${club}:${p.id}:past`), age = ageOn(p.birth, c.year) ?? 24;
  const years = Math.max(0, Math.min(age - 19, Math.floor(r() * r() * 11)));
  if (!years) return [0, 0, c.year];
  const games = Math.round(years * (16 + 16 * r())), per = p.pos === 'FW' ? 0.36 : p.pos === 'MF' ? 0.1 : p.pos === 'DF' ? 0.025 : 0;
  return [games, Math.round(games * per * (0.6 + 0.8 * r())), c.year - years];
}
/** Men nobody saw play: invented, the same for a club in every career. */
function oldMen(world, club, year) {
  const r = rng(`${club}:legends`), land = world.clubById.get(club)?.country || 'ENG', rep = world.clubById.get(club)?.reputation ?? 4, out = [], used = new Set();
  for (let tries = 0; out.length < HIST.legends; tries++) {
    const n = asciiName(genName(land, r).short).toUpperCase();
    if (used.has(n) && tries < 60) continue;
    used.add(n);
    const k = out.length, scorer = k < 5, games = Math.round((scorer ? 190 : 300) + (scorer ? 170 : 160) * r()), goals = scorer ? Math.round((70 + 10 * rep) * (1.25 - 0.17 * k) * (0.9 + 0.2 * r())) : Math.round(28 * r());
    const y1 = year - 3 - Math.floor(r() * 45);
    out.push([n, games, goals, y1 - Math.max(6, Math.round(games / 34)), y1]);
  }
  return out;
}

/** The memory of the user's club; made now when there is none, or when the manager changed clubs. */
export function ensureHistory(c, world) {
  if (c.hist?.club === c.user.club) return c.hist;
  const club = c.user.club, rep = world.clubById.get(club)?.reputation ?? 4, mg = c.hist?.mg || [0, 0, 0, 0];
  const h = c.hist = { v: 1, club, y0: c.year, leg: oldMen(world, club, world.data?.leagues?.year ?? 1990), p: {}, rec: { run: [9 + Math.round(rep), 0], w: [4 + Math.round(rep / 3), 0] }, mem: [], d: {}, mg };
  for (const p of world.squadOf(club)) if (!p.loan) h.p[p.id] = [...past(c, p, club), nameOf(p)];
  return h;
}
const entry = (c, world, id) => c.hist.p[id] || (c.hist.p[id] = [0, 0, c.year, nameOf(world.playerById.get(id))]);
function remember(c, text) {
  const m = c.hist.mem;
  m.unshift([c.year, c.md | 0, String(text).slice(0, 64)]);
  if (m.length > HIST.mem) m.length = HIST.mem;
}

/**
 * After a match of the user's club. f = the fixture (before the season moved on), res = its result, ids = the men
 * who played, att = the crowd at home. → the news it makes.
 */
export function historyAfterMatch(c, world, f, res, ids, { att = 0, cupWin = null, final = false } = {}) {
  const h = ensureHistory(c, world), news = [], U = f.userSide, opp = U ? f.home : f.away, gf = res.s[U], ga = res.s[1 - U], o = nm(world, opp), home = U ? 0 : 1, R = h.rec;
  const at = home ? 'V' : 'AT', derby = derbyOf(c.user.club, opp), sign = Math.sign(gf - ga);
  // the men
  const tops = allTime(c, 'goals'), bestG = tops[0]?.goals ?? 0, bestP = allTime(c, 'games')[0]?.games ?? 0;
  for (const id of ids) {
    const e = entry(c, world, id); e[0]++;
    if (e[0] % HIST.games === 0) news.push(`${e[3]}: ${e[0]} MATCHES FOR THE CLUB`);
    if (e[0] === bestP + 1 && bestP > 0 && allTime(c, 'games')[0].id === id) { news.push(`${e[3]} HAS PLAYED MORE THAN ANYONE HERE`); remember(c, `${e[3]} BREAKS THE APPEARANCE RECORD (${e[0]})`); }
  }
  for (const g of res.g) {
    if (g[0] !== U || g[3] || !g[1]) continue;
    const e = entry(c, world, g[1]); e[1]++;
    if (e[1] % HIST.goals === 0) news.push(`${e[3]}: ${e[1]} GOALS FOR THE CLUB`);
    if (e[1] === bestG + 1 && bestG > 0 && tops[0].id !== g[1]) { news.push(`${e[3]} IS OUR ALL-TIME TOP SCORER!`); remember(c, `${e[3]} IS THE ALL-TIME TOP SCORER (${e[1]} GOALS)`); }
  }
  // the results
  const row = [gf, ga, opp, c.year, home];
  const wider = (a, b) => !b || a[0] - a[1] > b[0] - b[1] || (a[0] - a[1] === b[0] - b[1] && a[0] > b[0]);
  if (sign > 0 && wider(row, R.win)) { if (R.win && gf - ga >= 4) news.push(`RECORD WIN: ${gf}-${ga} ${at} ${o}`); R.win = row; }
  if (sign < 0) { const x = R.loss; if (!x || ga - gf > x[1] - x[0] || (ga - gf === x[1] - x[0] && ga > x[1])) { if (x && ga - gf >= 4) news.push(`WORST DEFEAT: ${gf}-${ga} ${at} ${o}`); R.loss = row; } }
  if (home && att > (R.at?.[0] || 0)) { if (R.at && R.at[2] < c.year) news.push(`RECORD CROWD: ${att.toLocaleString('en-US')} V ${o}`); R.at = [att, opp, c.year]; }
  const streak = (k, on, word) => { const s = R[k] || (R[k] = [6, 0]), first = s[1] === s[0]; s[1] = on ? s[1] + 1 : 0; if (s[1] > s[0]) { s[0] = s[1]; if (first && !s[2]) { s[2] = 1; news.push(`${s[0]} MATCHES ${word}: A CLUB RECORD`); } } else if (!s[1]) s.length = 2; };
  streak('run', sign >= 0, 'UNBEATEN'); streak('w', sign > 0, 'WON IN A ROW');
  const mg = h.mg; mg[0]++; mg[2 - sign]++;
  if (derby) { const d = h.d[opp] || (h.d[opp] = [0, 0, 0]); d[1 - sign]++; }
  // the ones to remember
  const score = `${gf}-${ga} ${at} ${o}`;
  if (cupWin) remember(c, `${cupWin} WON, ${score}`);
  else if (final) remember(c, `FINAL LOST, ${score}`);
  else if (derby && sign > 0 && gf - ga >= HIST.derbyWin) remember(c, `${derby}: ${score}`);
  else if (gf - ga >= HIST.bigWin) remember(c, `A PARTY: ${score}`);
  else if (ga - gf >= HIST.bigLoss) remember(c, `A BLACK DAY: ${score}`);
  else if (sign > 0) {
    let a = 0, b = 0, worst = 0;
    for (const g of res.g) { if (g[0] === U) a++; else b++; worst = Math.max(worst, b - a); }
    if (worst >= HIST.comeback) { remember(c, `FROM ${worst} DOWN TO ${score}`); news.push(`WHAT A COMEBACK: ${score}`); }
  }
  return news;
}
/** A signing ('in') or a sale ('out'): the dearest ever. */
export function historyDeal(c, dir, name, fee) {
  if (!c.hist || !(fee > 0)) return null;
  const R = c.hist.rec, was = R[dir];
  if (was && fee <= was[1]) return null;
  R[dir] = [asciiName(name).toUpperCase(), Math.round(fee), c.year];
  return was ? (dir === 'in' ? 'THE DEAREST SIGNING OF OUR HISTORY' : 'THE DEAREST SALE OF OUR HISTORY') : null;
}
/** The season is over: titles and the best scorer of a season. rows = the club's scorers [{ name, goals }]. */
export function historySeason(c, { champion = false, promoted = false, relegated = false, pos = 0, rows = [] } = {}) {
  const h = c.hist; if (!h) return [];
  const t = rows[0], out = [];
  if (t && t.goals > (h.rec.season?.[1] || 0)) { if (h.rec.season) out.push(`${t.goals} LEAGUE GOALS: A CLUB RECORD FOR ${t.name}`); h.rec.season = [t.name, t.goals, c.year]; }
  if (champion) remember(c, 'CHAMPIONS OF THE LEAGUE'); else if (promoted) remember(c, 'PROMOTED TO THE FIRST DIVISION'); else if (relegated) remember(c, 'RELEGATED');
  if (pos && (!h.rec.pos || pos < h.rec.pos[0] || c.user.league !== h.rec.pos[2])) { const up = h.rec.pos && c.user.league !== h.rec.pos[2] && !/1$/.test(c.user.league); if (!up) h.rec.pos = [pos, c.year, c.user.league]; }
  return out;
}
/** The new season: men who left with enough behind them are legends, the rest are forgotten. → news */
export function historyNewSeason(c, world) {
  const h = c.hist, out = [];
  if (!h || h.club !== c.user.club) { ensureHistory(c, world); return out; }
  const here = new Set([...world.squadOf(h.club), ...(world.reservesOf?.(h.club) || [])].map((p) => p.id));
  for (const [id, e] of Object.entries(h.p)) {
    if (here.has(id) || c.people?.p?.[id]?.ln?.from === h.club) continue;
    const top = e[0] >= HIST.legendGames || e[1] >= HIST.legendGoals;
    if (top) { out.push(`FAREWELL TO ${e[3]}: A LEGEND OF THE CLUB`); remember(c, `${e[3]} LEAVES AFTER ${e[0]} MATCHES, ${e[1]} GOALS`); }
    if (top || e[0] >= 60) h.leg.push([e[3], e[0], e[1], e[2], c.year]);
    delete h.p[id];
  }
  if (h.leg.length > HIST.men) { h.leg.sort((a, b) => b[0] + 2 * b[2] - a[0] - 2 * a[2]); h.leg.length = HIST.men; }
  return out;
}
/** The all-time list by 'goals' | 'games': [{ id | null, name, games, goals, y0, y1 | null }], best first. */
export function allTime(c, by = 'goals', n = 99) {
  const h = c.hist; if (!h) return [];
  const rows = [...h.leg.map(([name, games, goals, y0, y1]) => ({ id: null, name, games, goals, y0, y1 })), ...Object.entries(h.p).map(([id, [games, goals, y0, name]]) => ({ id, name, games, goals, y0, y1: null }))];
  const o = by === 'goals' ? 'games' : 'goals';
  return rows.filter((r) => r[by] > 0).sort((a, b) => b[by] - a[by] || b[o] - a[o] || (a.name < b.name ? -1 : 1)).slice(0, n);
}
