// manager/jobs.js — U64: the manager's own name and the jobs other clubs offer (docs/design/MANAGER-DEPTH.md §4).
// Pure: the offers follow from the finished season, nothing is stored but c.mgr = { rep (1..10), y (last season counted) }.

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';

export const JOB = Object.freeze({ met: 0.4, missed: -0.5, champion: 0.8, promoted: 0.8, relegated: -0.8, sacked: -1, cup: 0.4, up: 0.8, down: 3, sackedUp: -0.5, sackedDown: 4, max: 3 });
const repOf = (w, id) => w.clubById.get(id)?.reputation ?? 4;
export const managerRep = (c, world) => c.mgr?.rep ?? repOf(world, c.user.club);

/** The manager's reputation after the finished season. */
export function repAfter(c, world) {
  const r0 = managerRep(c, world), me = c.summary?.user;
  if (!me) return r0;
  let d = me.sacked || c.board?.sacked ? JOB.sacked : me.goalMet ? JOB.met : JOB.missed;
  if (me.champion) d += JOB.champion;
  if (me.promoted) d += JOB.promoted;
  if (me.relegated) d += JOB.relegated;
  d += JOB.cup * (c.cups?.list || []).filter((x) => x.win === c.user.club).length;
  // a name drifts towards the size of the club it works for
  return Math.round(10 * clamp(r0 + d + 0.1 * (repOf(world, c.user.club) - r0), 1, 10)) / 10;
}
/** The clubs that want him for next season → [{ club, league, rep }], best first; [] while the season runs. */
export function jobOffers(c, world) {
  if (!c.finished || !c.summary) return [];
  const sacked = !!(c.board?.sacked || c.summary.user.sacked), rep = repAfter(c, world), U = c.user.club, met = !!c.summary.user.goalMet;
  const land = world.leagueById.get(c.user.league)?.country, h = { rngState: seedFrom(`${c.seed}:${c.year}:jobs`) };
  const hi = rep + (sacked ? JOB.sackedUp : JOB.up), lo = rep - (sacked ? JOB.sackedDown : JOB.down);
  const all = [];
  for (const l of c.leagues) for (const id of l.clubs) {
    const r = repOf(world, id);
    if (id === U || r > hi || r < lo) continue;
    all.push({ club: id, league: l.id, rep: r, w: rand(h) + (world.leagueById.get(l.id)?.country === land ? 0.5 : 0) + 0.12 * (r - lo) });
  }
  // sacked and with a small name: the smallest clubs always need somebody
  if (sacked && all.length < 2) for (const l of c.leagues.filter((x) => world.leagueById.get(x.id)?.tier === 2)) for (const id of l.clubs) if (id !== U && !all.some((o) => o.club === id)) all.push({ club: id, league: l.id, rep: repOf(world, id), w: rand(h) - repOf(world, id) });
  const n = sacked ? 2 + Math.floor(rand(h) * 2) : met ? 1 + Math.floor(rand(h) * JOB.max) : rand(h) < 0.4 ? 1 : 0;
  all.sort((a, b) => b.w - a.w || (a.club < b.club ? -1 : 1));
  return all.slice(0, n).map(({ w, ...o }) => o).sort((a, b) => b.rep - a.rep || (a.club < b.club ? -1 : 1));
}
