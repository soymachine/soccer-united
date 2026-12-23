// manager/awards.js — U80: the awards of the finished season in the user's league. Nothing here changes a result:
// it reads the table, the scorers, the user's match ratings (c.rat) and, for the other clubs, how good their men
// are and how the club did. Pure and seeded: the same season always gives the same names.
//
//   seasonAwards(c, world) → { y, league, boot, best, young, mgr, xi: [11] }   man = { id, name, club, pos, age, mark, goals }
//   giveAwards(c, world)   → news; keeps c.awards and a line in c.hist.aw, and pleases the user's winners
//   minePart(c, A)         → how many prizes went to the user's club

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';
import { asciiName } from '../cup.js';
import { ageOn, bestXI } from './squad.js';

export const AWARDS = Object.freeze({
  youngAge: 21, minGames: 0.4,                         // a man of the user's club must have played this share of the league
  base: 6.1, level: 0.3, team: 0.7, goal: 0.022, dice: 0.25,   // the mark of a man nobody rated
  xi: { GK: 1, DF: 4, MF: 4, FW: 2 }, morale: 8, rep: 0.3, keep: 30,
});
const nameOf = (p) => asciiName(p.shortAscii || p.short || p.name || p.id).toUpperCase();
const r1 = (v) => Math.round(v * 10) / 10;

/** `table` = the final league table (rows with .club), `goals` = Map id → league goals. */
export function seasonAwards(c, world, table, scorers) {
  const K = AWARDS, n = table.length, U = c.user.club, goals = new Map(scorers.map((s) => [s.id, s.goals])), men = [];
  const xis = new Map(table.map((r) => [r.club, bestXI(world.squadOf(r.club))]));
  let sum = 0, cnt = 0; for (const xi of xis.values()) for (const p of xi) { sum += p.ovr; cnt++; }
  const mean = cnt ? sum / cnt : 6, rounds = Math.max(1, 2 * (n - 1));
  table.forEach((row, i) => {
    const high = 1 - 2 * i / Math.max(1, n - 1), own = row.club === U, list = own ? world.squadOf(U).filter((p) => (c.rat?.[p.id]?.[0] || 0) >= K.minGames * rounds) : xis.get(row.club);
    const seen = new Set(list.map((p) => p.id));
    const more = own ? [] : world.squadOf(row.club).filter((p) => !seen.has(p.id) && (goals.get(p.id) || 0) >= 8);   // a scorer is never forgotten
    for (const p of [...list, ...more]) {
      const g = goals.get(p.id) || 0, e = own ? c.rat[p.id] : null;
      const mark = e ? e[1] / 10 / e[0] + 0.35 * K.team * high
        : K.base + K.level * (p.ovr - mean) + 0.5 * K.team * high + K.dice * (2 * rand({ rngState: seedFrom(`${c.seed}:${c.year}:aw:${p.id}`) }) - 1);
      men.push({ id: p.id, name: nameOf(p), club: row.club, pos: p.pos, age: ageOn(p.birth, c.year) ?? 25, goals: g, mark: r1(clamp(mark + K.goal * g, 1, 10)) });
    }
  });
  men.sort((a, b) => b.mark - a.mark || b.goals - a.goals || (a.id < b.id ? -1 : 1));
  const xi = [];
  for (const [pos, k] of Object.entries(K.xi)) xi.push(...men.filter((m) => m.pos === pos).slice(0, k));
  // the manager who did most with what he had: places won over the strength of his men, a little for the title
  const str = [...xis].map(([club, l]) => [club, l.reduce((s, p) => s + p.ovr, 0)]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)).map((x) => x[0]);
  let mgr = null, top = -99;
  table.forEach((r, i) => { const v = str.indexOf(r.club) - i + (i === 0 ? 4 : 0) - 0.35 * i; if (v > top) { top = v; mgr = { club: r.club, pos: i + 1, exp: str.indexOf(r.club) + 1 }; } });
  const s0 = scorers[0], boot = s0 ? { id: s0.id, name: nameOf(world.playerById.get(s0.id) || { id: s0.name }), club: s0.club, goals: s0.goals } : null;
  return { y: c.year, league: c.user.league, boot, best: men[0] || null, young: men.find((m) => m.age <= K.youngAge) || null, mgr, xi };
}
export function minePart(c, A = c.awards) {
  if (!A) return 0;
  const U = c.user.club;
  return [A.boot, A.best, A.young, A.mgr].filter((x) => x?.club === U).length;
}
export function giveAwards(c, world, table, scorers, happy = () => {}) {
  const A = c.awards = seasonAwards(c, world, table, scorers), U = c.user.club, news = [], mine = (x) => x?.club === U;
  if (mine(A.boot)) news.push(`${A.boot.name} WINS THE GOLDEN BOOT: ${A.boot.goals} GOALS`);
  if (mine(A.best)) news.push(`${A.best.name} IS THE PLAYER OF THE SEASON`);
  if (mine(A.young)) news.push(`${A.young.name} IS THE YOUNG PLAYER OF THE SEASON`);
  if (mine(A.mgr) && !c.pro) news.push('YOU ARE THE MANAGER OF THE SEASON');
  const xi = A.xi.filter(mine).length;
  if (xi) news.push(`${xi} OF YOUR MEN IN THE TEAM OF THE SEASON`);
  for (const id of new Set([A.boot, A.best, A.young, ...A.xi].filter(mine).map((x) => x.id))) happy(id, AWARDS.morale);
  if (c.hist) {
    const cn = (id) => asciiName(world.clubById.get(id)?.name || id).toUpperCase();
    (c.hist.aw || (c.hist.aw = [])).unshift([c.year, A.boot ? `${A.boot.name} ${A.boot.goals}` : '-', A.best?.name || '-', A.young?.name || '-', A.mgr ? (mine(A.mgr) ? 'YOU' : cn(A.mgr.club)) : '-', minePart(c, A)]);
    if (c.hist.aw.length > AWARDS.keep) c.hist.aw.length = AWARDS.keep;
  }
  return news;
}
export const awardRep = (c) => (c.awards?.mgr?.club === c.user.club ? AWARDS.rep : 0);
