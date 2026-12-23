// manager/report.js — U86 (D-U86-1): the report on the next rival, read before the match: how they play, who hurts, where
// they break and what would work against them. Everything comes from what the game already uses (autoTactic picks their
// style on the pitch, planOf weighs yours in a simulated match), so the advice is what the match will reward.
//
//   rivalDossier(T, c, world, f, { norms, mine }) → { id, name, team, home, pos, played, last: [...], met: [...], scorer,
//        ground, full: bool, style: { id, preset, form, text }, stars: [{ p, trait }], lines: [{ k, his, ours }],
//        duels: [{ s, v }], best: { id, form, f, a, why }, all: [the same for every style, best first], now: { f, a, why } | null }
//     mine = the user's saved tactic { form, rec, duty, zones, lineup } | null.   full = false without scouts: only what
//     anybody can see (table, results, scorer, ground, big names).   Pure, no PRNG.

import { autoTactic, defaultLineup, makeTacRec } from '../tactics.js';
import { playerOvr } from './squad.js';
import { asciiName } from '../cup.js';
import { starsOf } from '../traits.js';
import { stadiumOf, groundText } from '../stadiums.js';
import { planOf } from './plan.js';
import { clubTeam, userTeam, leagueTable, clubName, topScorers } from './season.js';
import { seatsOf } from './business.js';

/** How each style looks from the bench. */
export const STYLE_TEXT = Object.freeze({
  equilibrado: 'NO EXTREMES: THEY WAIT FOR YOUR MISTAKE', 'presion-alta': 'THEY PRESS YOU IN YOUR OWN HALF', asfixia: 'THEY PRESS EVERYWHERE, ALL THE TIME',
  posesion: 'THEY KEEP THE BALL AND WAIT FOR THE GAP', contragolpe: 'THEY WAIT AND RUN WHEN THEY WIN IT', 'bloque-medio': 'THEY CLOSE THE MIDDLE OF THE PITCH',
  'bloque-bajo': 'THEY DEFEND DEEP, NEAR THEIR AREA', 'juego-directo': 'LONG BALLS TO THE STRIKERS', 'ataque-total': 'EVERYBODY FORWARD, FEW STAY BACK', cerrojo: 'ALL BEHIND THE BALL, NOTHING ELSE',
});
const LINES = [['GOAL', 'GK'], ['DEFENCE', 'DF'], ['MIDFIELD', 'MF'], ['ATTACK', 'FW']];
const num = (p, a) => (typeof p?.[a] === 'number' ? p[a] : 5);
const mean = (l, k) => l.reduce((t, p) => t + num(p, k), 0) / Math.max(1, l.length);
const top = (l, k) => l.slice().sort((a, b) => num(b, k) - num(a, k) || a.num - b.num)[0];

/** The last `n` league results of any club in the career, newest first. */
export function clubLast(c, id, n = 5) {
  const l = c.leagues.find((x) => x.clubs.includes(id)), out = [];
  if (!l) return out;
  for (let r = l.rounds.length - 1; r >= 0 && out.length < n; r--) {
    const k = l.rounds[r].findIndex(([x, y]) => l.clubs[x] === id || l.clubs[y] === id), res = k >= 0 && l.res[r][k];
    if (!res) continue;
    const [x, y] = l.rounds[r][k], home = l.clubs[x] === id, gf = res.s[home ? 0 : 1], ga = res.s[home ? 1 : 0];
    out.push({ round: r, opp: l.clubs[home ? y : x], home, gf, ga, res: gf > ga ? 'W' : gf < ga ? 'L' : 'D' });
  }
  return out;
}

export function rivalDossier(T, c, world, f, { norms = null, mine = null } = {}) {
  if (!f || f.nat) return null;
  const id = f.userSide ? f.home : f.away, team = clubTeam(c, world, id), us = userTeam(c, world), me = c.user.club;
  const l = c.leagues.find((x) => x.clubs.includes(id)), table = l ? leagueTable(c, world, l.id) : [], row = table.find((r) => r.club === id);
  const all = clubLast(c, id, 99), hosts = f.userSide ? team : us;
  const seats = seatsOf(c, world, f);
  const out = {
    id, name: clubName(world, id), team, home: !!f.userSide, league: l?.id || null, pos: row?.p ? table.indexOf(row) + 1 : 0, played: row?.p | 0,
    last: all.slice(0, 5), met: all.filter((r) => r.opp === me).map((r) => ({ round: r.round, home: !r.home, gf: r.ga, ga: r.gf })),
    scorer: l ? topScorers(c, world, l.id, 500).find((s) => s.club === id) || null : null,
    ground: groundText(stadiumOf(hosts, { seats })), seats, stars: starsOf(team.players), full: !!T && (!c.scout || c.scout.staff.length > 0),
  };
  if (!out.full) return out;

  const cpu = autoTactic(T, team, us, { difficulty: 'normal', norms }), preset = T.tactics.presets[cpu.rec.preset];
  out.style = { id: preset.id, preset: cpu.rec.preset, form: team.formation, text: STYLE_TEXT[preset.id] || '' };

  const form = mine?.form || us.formation, lineup = mine?.lineup || defaultLineup(us, form, T);
  const men = lineup.map((n) => us.players.find((p) => p.num === n)).filter(Boolean), his = team.players.filter((p) => p.starter);
  const of = (xi, pos) => xi.filter((p) => p.pos === pos), lvl = (q) => q.reduce((t, p) => t + playerOvr(p), 0) / Math.max(1, q.length);
  out.lines = LINES.map(([k, pos]) => ({ k, his: lvl(of(his, pos)), ours: lvl(of(men, pos)) }));

  // the duels that can decide it, the most uneven first (v > 0 = ours)
  const D = [], nm = (p) => asciiName(p.short || p.name), add = (a, ka, b, kb, good, bad) => { if (!a || !b) return; const v = num(a, ka) - num(b, kb); if (Math.abs(v) >= 0.8) D.push({ v, a: v > 0 ? a : b, s: v > 0 ? good(a, b) : bad(a, b) }); };
  const hf = of(his, 'FW'), hd = of(his, 'DF'), of_ = of(men, 'FW'), od = of(men, 'DF'), slow = (q) => q.slice().sort((a, b) => num(a, 'speed') - num(b, 'speed') || a.num - b.num)[0];
  add(slow(od), 'speed', top(hf, 'speed'), 'speed', () => 'YOUR DEFENCE IS FASTER THAN THEIR ATTACK', (a, b) => `${nm(b)} RUNS AWAY FROM ${nm(a)}`);
  add(top(of_, 'speed'), 'speed', slow(hd), 'speed', (a, b) => `${nm(a)} IS MUCH FASTER THAN ${nm(b)}`, () => 'NOBODY OF YOURS RUNS BEHIND THEM');
  add({ num: 0, heading: mean(od, 'heading') }, 'heading', top(hf, 'heading'), 'heading', () => 'THE HIGH BALLS ARE YOURS AT THE BACK', (a, b) => `${nm(b)} WINS THE HIGH BALLS IN YOUR AREA`);
  add(top(of_, 'heading'), 'heading', { num: 0, heading: mean(hd, 'heading') }, 'heading', (a) => `CROSS IT: ${nm(a)} BEATS THEM IN THE AIR`, () => 'CROSSES WILL NOT HURT THEM');
  add({ num: 0, passing: mean(of(men, 'MF'), 'passing') }, 'passing', { num: 0, tackling: mean(of(his, 'MF'), 'tackling') }, 'tackling', () => 'YOUR MIDFIELD PASSES THROUGH THEIRS', () => 'THEIR MIDFIELD WILL TAKE THE BALL OFF YOU');
  out.duels = D.sort((a, b) => Math.abs(b.v) - Math.abs(a.v)).slice(0, 4).map(({ v, s }) => ({ v: v > 0 ? 1 : -1, s }));

  // what would work: every style of the game with these men against that rival
  const plan = (rec, duty, zones) => planOf(T, { team: us, opp: team, form, rec, duty, zones, lineup });
  out.all = [];
  T.tactics.presets.forEach((p, i) => { const r = plan(makeTacRec(T, i), null, null); if (r) out.all.push({ id: p.id, preset: i, form, ...r }); });
  out.all.sort((a, b) => (b.f - b.a) - (a.f - a.a) || a.preset - b.preset);
  out.best = out.all[0];
  out.now = mine?.rec ? plan(mine.rec, mine.duty, mine.zones) : null;
  return out;
}
