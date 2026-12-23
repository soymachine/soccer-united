// manager/nations.js — U77 (D-U77-3): national teams. Call-ups of the club's men, the offer to run a national team, and
// the summer tournaments: a world cup of 16 in even years (1994, 1998…), a European cup of 8 between them (1992…).
// The players of the data by nationality, filled up with invented men where a country has too few. Pure; state in
// c.nat (optional: a save without it gets one).
//
//   c.nat = { v:1, team: code | null, offer: { code, md } | null, no: year refused, men: [ids] | null, caps: { id: n },
//             log: [{ y, k, win, me?, far?, met? }], cup: { y, k, name, groups, rounds: [[{ h, a, g?, r }]], win } | null }
//   Ids of nations: 'nt:ENG' (nationClub gives a club-shaped record), so the match, the bench and the screens take them.

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';
import { buildTeam, playerOvr, ATTR_KEYS } from './squad.js';
import { genPlayer } from './names.js';
import { settle } from './cups.js';
import { strengthOf, leagueNorm, simMatch, tacticFor, withPlan } from './quicksim.js';
import { applyCupCondition, asciiName, ensureCond } from '../cup.js';
import { pickConditions } from '../conditions.js';

export const NAT = Object.freeze({
  squad: 20, line: { GK: 2, DF: 7, MF: 7, FW: 4 }, pool: { GK: 4, DF: 12, MF: 12, FW: 8 },
  breaks: [0.2, 0.42, 0.68], offerAt: 0.5, offerFor: 6,   // parts of the league; matchdays the offer stands
  called: 18, fat: 0.12, hurt: 0.03, mor: 2.5,            // a call-up: tired legs, a knock now and then, a proud man
  rep: { win: 1, met: 0.4, miss: -0.3 },
});
// code: [name, level of the first eleven, Europe?, home shirt/second/shorts/socks, away shirt/second/shorts/socks, nationalities]
const N = {
  ENG: ['England', 9, 1, 'FFFFFF 000040 000040 FFFFFF', 'F00000 FFFFFF FFFFFF F00000'], ITA: ['Italy', 9.2, 1, '0048BA FFFFFF FFFFFF 0048BA', 'FFFFFF 0048BA 0048BA FFFFFF'],
  GER: ['Germany', 9.2, 1, 'FFFFFF 000000 000000 FFFFFF', '1E7B3A FFFFFF FFFFFF 1E7B3A'], FRA: ['France', 8.8, 1, '2040A0 FFFFFF FFFFFF F00000', 'FFFFFF 2040A0 2040A0 FFFFFF'],
  ESP: ['Spain', 8.7, 1, 'D71726 F1BF00 2040A0 000040', 'FFFFFF D71726 2040A0 FFFFFF'], BRA: ['Brazil', 9.2, 0, 'FFE540 009C3B 4080FF FFFFFF', '2A4A9F FFE540 FFFFFF 2A4A9F'],
  ARG: ['Argentina', 9, 0, '75AADB FFFFFF 000000 FFFFFF', '1B2A5A 75AADB 1B2A5A 1B2A5A'], NED: ['Holland', 8.9, 1, 'FF5533 FFFFFF FFFFFF FF5533', 'FFFFFF FF6600 FF6600 FFFFFF'],
  YUG: ['Yugoslavia', 8.4, 1, '2040C0 FFFFFF FFFFFF F00000', 'FFFFFF 2040C0 2040C0 FFFFFF', 'YUG SRB SCG CRO SVN BIH MKD MNE'], RUS: ['Russia', 8.2, 1, 'F0F0F0 F00000 2040C0 F0F0F0', 'D52B1E FFFFFF FFFFFF D52B1E', 'RUS URS UKR'],
  BEL: ['Belgium', 8.3, 1, 'EE3137 000000 000000 EE3137', 'FFFFFF 000000 000000 FFFFFF'], DEN: ['Denmark', 8.3, 1, 'C8102E FFFFFF FFFFFF C8102E', 'FFFFFF C8102E C8102E FFFFFF'],
  SWE: ['Sweden', 8.2, 1, 'FFF200 006AA7 006AA7 FFF200', '006AA7 FFF200 006AA7 006AA7'], ROU: ['Romania', 8.2, 1, 'FCD116 002B7F 002B7F CE1126', '002B7F FCD116 002B7F 002B7F'],
  CZE: ['Czech Republic', 7.9, 1, 'D7141A FFFFFF FFFFFF 11457E', 'FFFFFF D7141A FFFFFF FFFFFF', 'CZE TCH SVK'], POL: ['Poland', 7.7, 1, 'FFFFFF F00000 F00000 FFFFFF', 'F00000 FFFFFF F00000 F00000'],
  SCO: ['Scotland', 7.8, 1, '000040 FFFFFF FFFFFF C8102E', 'FFDD00 C8102E 000040 FFDD00'], IRL: ['Ireland', 7.7, 1, '009A44 FFFFFF FFFFFF 009A44', 'FFFFFF 009A44 009A44 FFFFFF'],
  WAL: ['Wales', 7.6, 1, 'D30731 00AB39 D30731 D30731', 'FFFFFF D30731 00AB39 FFFFFF'], BUL: ['Bulgaria', 7.9, 1, 'FFFFFF D62612 00966E FFFFFF', 'D62612 00966E FFFFFF D62612'],
  URU: ['Uruguay', 8.1, 0, '80BBFF FFFFFF 000000 000000', 'FFFFFF 80BBFF 000000 FFFFFF'], COL: ['Colombia', 8, 0, 'FFE540 2040A0 2040A0 F00000', '2040A0 FFE540 2040A0 2040A0'],
  MEX: ['Mexico', 7.6, 0, '007A3D FFFFFF FFFFFF F00000', 'FFFFFF 007A3D 007A3D FFFFFF'], CMR: ['Cameroon', 7.5, 0, '007A3D FCD116 CE1126 FCD116', 'FCD116 007A3D 007A3D FCD116'],
  NGA: ['Nigeria', 7.7, 0, '008751 FFFFFF 008751 008751', 'FFFFFF 008751 FFFFFF FFFFFF'], USA: ['USA', 7, 0, 'FFFFFF BF0A30 212D45 FFFFFF', '1F2A44 BF0A30 1F2A44 1F2A44'],
};
export const NATIONS = N;
const EURO = (k) => !!N[k][2];
const kit = (s) => { const [shirt, shirt2, shorts, socks] = s.split(' ').map((x) => `#${x}`); return { pattern: 'plain', shirt, shirt2, shorts, socks }; };
const CLUB = new Map(Object.entries(N).map(([k, v]) => [`nt:${k}`, { id: `nt:${k}`, name: v[0], short: v[0], country: k, league: null, reputation: Math.round(10 * clamp((v[1] - 6.4) * 3.4, 1, 10)) / 10, kits: { home: kit(v[3]), away: kit(v[4]) } }]));
/** A nation as a club record ('nt:ENG'), or null for any other id. */
export const nationClub = (id) => CLUB.get(id) || null;
const codeOf = (id) => String(id).slice(3);
const LINE = ['GK', 'DF', 'MF', 'FW'];
const byOvr = (a, b) => b.ovr - a.ovr || (a.id < b.id ? -1 : 1);

// ---------------------------------------------------------------- the men
function people(world) {
  if (world.cache.nats) return world.cache.nats;
  const of = new Map(), out = new Map(Object.keys(N).map((k) => [k, []]));
  for (const k of Object.keys(N)) for (const n of (N[k][5] || k).split(' ')) of.set(n, k);
  for (const p of world.playerById.values()) { const k = !p.retired && of.get(p.nat); if (k) out.get(k).push(p); }
  for (const l of out.values()) l.sort(byOvr);
  return (world.cache.nats = out);
}
/** The men a national coach can call, best first in each line; invented ones where the country has too few. */
export function natPool(c, world, code) {
  const key = `pool:${code}:${c.year}`, hit = world.cache[key];
  if (hit) return hit;
  const all = people(world).get(code) || [], out = [], lvl = N[code][1];
  for (const pos of LINE) {
    const men = all.filter((p) => p.pos === pos).slice(0, NAT.pool[pos]), need = NAT.line[pos] + 1;
    for (let i = men.length; i < need; i++) {
      const seedKey = `nt:${code}:${pos}:${i}:${Math.floor(c.year / 4)}`;
      const raw = genPlayer({ seedKey, pos, nat: code, level: lvl - 0.5 - 0.22 * i, age: 24 + (seedFrom(seedKey) >>> 0) % 8, year: c.year }), p = { ...raw, id: `nt:${code}:${pos}${i}`, club: null };
      ATTR_KEYS.forEach((k, j) => { p[k] = raw.attrs[j]; });
      p.ovr = playerOvr(p); men.push(p);
    }
    out.push(...men.sort(byOvr));
  }
  return (world.cache[key] = out);
}
/** The squad of a nation: the coach's list when it is the user's (men who are gone are replaced), else the best. */
export function natSquad(c, world, code) {
  const pool = natPool(c, world, code), mine = c.nat?.team === code && c.nat.men ? new Set(c.nat.men) : null, out = [];
  for (const pos of LINE) {
    const men = pool.filter((p) => p.pos === pos), first = mine ? men.filter((p) => mine.has(p.id)) : [];
    out.push(...[...first, ...men.filter((p) => !first.includes(p))].slice(0, NAT.line[pos]));
  }
  return out;
}
/** Call `id` up: he takes the place of the weakest man of his line. → the man who stays at home, or null */
export function natCall(c, world, id) {
  const code = c.nat?.team, pool = code && natPool(c, world, code), p = pool?.find((x) => x.id === id), sq = p && natSquad(c, world, code);
  if (!p || sq.some((x) => x.id === id)) return null;
  const line = sq.filter((x) => x.pos === p.pos), out = line[line.length - 1] === undefined ? null : line.reduce((a, b) => (b.ovr < a.ovr ? b : a));
  c.nat.men = sq.filter((x) => x !== out).map((x) => x.id).concat(id);
  return out;
}
/** A nation as a team of the match engine. Its tactic is saved apart from the friendly's side of the same name. */
export function natTeam(c, world, code) {
  const sq = natSquad(c, world, code);
  const team = buildTeam({ year: c.year, cache: { teams: new Map() }, clubById: CLUB, squadOf: () => sq }, `nt:${code}`, code);
  return { ...team, tacKey: `nt.${code}` };
}
/** The user's national side as it plays now: the talk before the match counts (dugout.js sayTalk). */
export function natUserTeam(c, world) {
  const code = c.nat.team, team = natTeam(c, world, code), nums = team.players.map((p) => p.num);
  const cup = { seed: c.seed, user: code, cond: {}, squadNames: {}, teams: { [code]: { xi: [] } } };
  for (const p of team.players) cup.squadNames[p.num] = asciiName(p.shortAscii || p.short || p.name);
  ensureCond(cup, nums);
  for (const p of team.players) if (cup.cond[p.num]) cup.cond[p.num] = { fat: 0, inj: 0, form: c.tt?.id === natFixture(c)?.id && c.tt?.men?.includes(p.id) ? c.tt.e : 0 };
  return { ...applyCupCondition(cup, team), tacKey: team.tacKey };
}

// ---------------------------------------------------------------- the season
export function ensureNations(c) { return c.nat || (c.nat = { v: 1, team: null, offer: null, men: null, caps: {}, log: [], cup: null }); }
/** The tournament of this summer: 'world' | 'euro' | null. */
export const summerCup = (year) => ((year + 1) % 4 === 2 ? 'world' : (year + 1) % 4 === 0 ? 'euro' : null);
export const cupTitle = (k) => (k === 'world' ? 'WORLD CUP' : 'EUROPEAN NATIONS CUP');
const nameP = (p) => asciiName(p.shortAscii || p.short || p.name).toUpperCase();
/** The user's men called up by any nation now: [{ p, code }]. */
export function calledUp(c, world, club = c.user.club) {
  const nat = people(world), out = [], mine = world.squadOf(club);
  for (const code of Object.keys(N)) if (mine.some((p) => nat.get(code).includes(p))) for (const p of natSquad(c, world, code).slice(0, 99)) if (p.club === club) out.push({ p, code });
  return out.sort((a, b) => byOvr(a.p, b.p));
}
const listNames = (l) => (l.length > 3 ? `${l.slice(0, 2).map((x) => nameP(x.p)).join(', ')} AND ${l.length - 2} MORE` : l.map((x) => nameP(x.p)).join(', '));
/**
 * After a league matchday of the user (`round` of `R`, from 1): an international week, or the offer of a nation.
 * → { news, tired: [ids], hurt: [ids] }: season.js books the legs.
 */
export function nationsAfterRound(c, world, round, R, rep) {
  const n = ensureNations(c), out = { news: [], tired: [], hurt: [] };
  if (NAT.breaks.some((x) => Math.round(x * R) === round)) {
    const men = calledUp(c, world);
    for (const { p } of men) {
      n.caps[p.id] = (n.caps[p.id] || 0) + 1;
      out.tired.push(p.id);
      if (rand({ rngState: seedFrom(`${c.seed}:${c.year}:${round}:nat:${p.id}`) }) < NAT.hurt) out.hurt.push(p.id);
    }
    if (men.length) out.news.push(`INTERNATIONALS: ${listNames(men)}`);
    for (const id of out.hurt) out.news.push(`${nameP(world.playerById.get(id))} COMES BACK INJURED FROM HIS COUNTRY`);
    if (n.team) {   // a friendly of the user's nation
      const h = { rngState: seedFrom(`${c.seed}:${c.year}:${round}:natf`) }, all = Object.keys(N).filter((k) => k !== n.team), opp = all[Math.floor(rand(h) * all.length)];
      const r = simNat(c, world, `${c.seed}:${c.year}:natf:${round}`, n.team, opp, [n.team, opp]);
      out.news.push(`FRIENDLY: ${N[n.team][0].toUpperCase()} ${r.s[0]}-${r.s[1]} ${N[opp][0].toUpperCase()}`);
    }
  }
  if (n.offer && (c.md | 0) > n.offer.md + NAT.offerFor) n.offer = null;
  if (round === Math.ceil(NAT.offerAt * R) && !n.team && !n.offer && n.no !== c.year && !c.pro) {
    const code = offerOf(c, world, rep);
    if (code) { n.offer = { code, md: c.md | 0 }; out.news.push(`${N[code][0].toUpperCase()} WANT YOU FOR THE ${cupTitle(summerCup(c.year))}`); }
  }
  return out;
}
/** The nation that would call a manager of reputation `rep` for this summer's tournament. */
export function offerOf(c, world, rep) {
  const k = summerCup(c.year); if (!k) return null;
  const h = { rngState: seedFrom(`${c.seed}:${c.year}:natoffer`) }, land = world.leagueById.get(c.user.league)?.country;
  let best = null, bv = -1;
  for (const code of Object.keys(N)) {
    const need = CLUB.get(`nt:${code}`).reputation, x = rand(h);
    if ((k === 'euro' && !EURO(code)) || need > rep + 0.4) continue;
    const v = need + 2.2 * x + (code === land ? 1.5 : 0);
    if (v > bv) { bv = v; best = code; }
  }
  return best;
}
export function answerOffer(c, yes) {
  const n = c.nat; if (!n?.offer) return null;
  const code = n.offer.code; n.offer = null;
  if (yes) { n.team = code; n.men = null; n.since = c.year; } else n.no = c.year;
  return code;
}

// ---------------------------------------------------------------- the tournament
function str(c, world, code) {
  const key = `ntstr:${code}:${c.year}:${c.nat?.team === code ? (c.nat.men || []).join() : ''}`;
  return world.cache[key] || (world.cache[key] = strengthOf(natTeam(c, world, code)));
}
function simNat(c, world, key, h, a, field, mine = null, plan = null) {
  const sh = mine && h === c.nat.team ? mine : str(c, world, h), sa = mine && a === c.nat.team ? mine : str(c, world, a), my = withPlan(c.user.tactic, plan);
  return simMatch(key, sh, sa, leagueNorm(field.map((k) => str(c, world, k))), h === c.nat?.team ? my : tacticFor(sh, sa, false), a === c.nat?.team ? my : tacticFor(sa, sh, false));
}
const field = (cup) => cup.groups.flat();
const pair4 = [[0, 1, 2, 3], [0, 2, 1, 3], [3, 0, 1, 2]];
/** This summer's tournament: the strongest and a few surprises, always the user's nation. */
export function newNatCup(c, world) {
  const n = ensureNations(c), k = summerCup(c.year);
  if (!k || n.cup?.y === c.year) return n.cup;
  const h = { rngState: seedFrom(`${c.seed}:${c.year}:natcup`) }, size = k === 'world' ? 16 : 8;
  const all = Object.keys(N).filter((x) => k === 'world' || EURO(x)).map((code) => ({ code, v: N[code][1] + 1.1 * rand(h) + (code === n.team ? 99 : 0) })).sort((a, b) => b.v - a.v).slice(0, size).map((x) => x.code);
  // pots by level, one of each in a group
  all.sort((a, b) => N[b][1] - N[a][1] || (a < b ? -1 : 1));
  const g = size / 4, groups = Array.from({ length: g }, () => []);
  for (let p = 0; p < 4; p++) { const pot = all.slice(p * g, p * g + g); for (let i = 0; i < g; i++) groups[i].push(pot.splice(Math.floor(rand(h) * pot.length), 1)[0]); }
  const rounds = [groups.flatMap((q, i) => [[0, 1], [2, 3]].map(([x, y]) => ({ h: q[pair4[0][x]], a: q[pair4[0][y]], g: i, r: null })))];
  n.cup = { y: c.year, k, name: `${cupTitle(k)} ${c.year + 1}`, groups, rounds, win: null };
  const goalRank = all.slice().sort((a, b) => str(c, world, b).ovr - str(c, world, a).ovr).indexOf(n.team);
  if (n.team) n.cup.goal = k === 'world' ? (goalRank < 2 ? 3 : goalRank < 5 ? 2 : goalRank < 10 ? 1 : 0) : goalRank < 2 ? 3 : goalRank < 5 ? 2 : 0;
  for (const { p, code } of calledUp(c, world)) if (all.includes(code)) n.caps[p.id] = (n.caps[p.id] || 0) + 3;
  return n.cup;
}
export const GOALS = Object.freeze(['WIN A MATCH', 'QUARTER-FINALS', 'SEMI-FINALS', 'REACH THE FINAL']);
/** 'GROUP MATCH 2' | 'QUARTER-FINALS' | 'SEMI-FINALS' | 'FINAL'. */
export function natRound(cup, r) { const t = cup.k === 'world' ? ['QUARTER-FINALS', 'SEMI-FINALS', 'FINAL'] : ['SEMI-FINALS', 'FINAL']; return r < 3 ? `GROUP MATCH ${r + 1}` : t[r - 3] || ''; }
export function natTable(cup, i) {
  const T = new Map(cup.groups[i].map((id, k) => [id, { id, k, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 }]));
  for (const ts of cup.rounds.slice(0, 3)) for (const t of ts) {
    if (t.g !== i || !t.r) continue;
    const [x, y] = t.r.s, H = T.get(t.h), A = T.get(t.a), wp = cup.y >= 1993 ? 3 : 2;
    H.p++; A.p++; H.gf += x; H.ga += y; A.gf += y; A.ga += x;
    if (x > y) { H.w++; A.l++; H.pts += wp; } else if (y > x) { A.w++; H.l++; A.pts += wp; } else { H.d++; A.d++; H.pts++; A.pts++; }
  }
  return [...T.values()].sort((a, b) => b.pts - a.pts || (b.gf - b.ga) - (a.gf - a.ga) || b.gf - a.gf || a.k - b.k);
}
export const natWinner = (t) => (!t.r ? null : t.r.s[0] !== t.r.s[1] ? (t.r.s[0] > t.r.s[1] ? t.h : t.a) : t.r.p ? (t.r.p[0] > t.r.p[1] ? t.h : t.a) : null);
/** The user's match that is due in the tournament, shaped like a fixture of the season, or null. */
export function natFixture(c) {
  const cup = c?.nat?.cup, me = c?.nat?.team;
  if (!cup || cup.win || !me || !c.finished) return null;
  const r = cup.rounds.length - 1, k = cup.rounds[r].findIndex((t) => !t.r && (t.h === me || t.a === me));
  if (k < 0) return null;
  const t = cup.rounds[r][k], id = `nat:${cup.y}:${r}:${k}`;
  return { id, nat: true, title: `${cup.name} - ${natRound(cup, r)}`, league: null, round: r, rounds: r + 1, k, cr: r, knockout: r >= 3, home: `nt:${t.h}`, away: `nt:${t.a}`, homeCode: t.h, awayCode: t.a, userSide: t.h === me ? 0 : 1, week: c.G, cond: pickConditions(`${c.seed}:${id}:cond`, { surface: 'normal' }) };
}
/** Play what does not need the user, draw the next rounds; `all` = his matches too. → the news when it ends */
export function advanceNat(c, world, all = false) {
  const n = c.nat, cup = n?.cup, news = [];
  while (cup && !cup.win) {
    const r = cup.rounds.length - 1, ties = cup.rounds[r];
    if (!all && ties.some((t) => !t.r && (t.h === n.team || t.a === n.team))) break;
    ties.forEach((t, k) => { if (!t.r) { const key = `${c.seed}:nat:${cup.y}:${r}:${k}`, x = simNat(c, world, key, t.h, t.a, field(cup)); if (r >= 3) settle(x, key, str(c, world, t.h).ovr - str(c, world, t.a).ovr); t.r = { s: x.s, ...(x.p ? { p: x.p } : {}) }; } });
    if (r < 2) cup.rounds.push(cup.groups.flatMap((q, i) => { const o = pair4[r + 1]; return [[o[0], o[1]], [o[2], o[3]]].map(([x, y]) => ({ h: q[x], a: q[y], g: i, r: null })); }));
    else if (r === 2) {
      const T = cup.groups.map((_, i) => natTable(cup, i).map((x) => x.id)), P = [];
      for (let i = 0; i < T.length; i += 2) P.push([T[i][0], T[i + 1][1]]);
      for (let i = 0; i < T.length; i += 2) P.push([T[i + 1][0], T[i][1]]);
      cup.rounds.push(P.map(([h, a]) => ({ h, a, r: null })));
    } else {
      const on = ties.map(natWinner);
      if (on.length === 1) { cup.win = on[0]; news.push(...finish(c)); } else cup.rounds.push(Array.from({ length: on.length / 2 }, (_, i) => ({ h: on[2 * i], a: on[2 * i + 1], r: null })));
    }
  }
  return news;
}
/** How far a nation went: 0 the group, 1 quarter-finals, 2 semi-finals, 3 the final, 4 the cup. */
export function howFar(cup, code) {
  if (cup.win === code) return 4;
  const last = cup.rounds.reduce((m, ts, r) => (ts.some((t) => t.h === code || t.a === code) ? r : m), 0);
  return last < 3 ? 0 : last - 2 + (cup.k === 'euro' ? 1 : 0);
}
const FAR = ['THE GROUP STAGE', 'THE QUARTER-FINALS', 'THE SEMI-FINALS', 'THE FINAL'];
function finish(c) {
  const n = c.nat, cup = n.cup, news = [`${N[cup.win][0].toUpperCase()} WIN THE ${cup.name}`], row = { y: cup.y + 1, k: cup.k, win: cup.win };
  if (n.team) {
    const far = howFar(cup, n.team), won = cup.groups.some((g, i) => g.includes(n.team) && natTable(cup, i).find((x) => x.id === n.team).w > 0);
    const met = far > 0 && far >= cup.goal ? true : cup.goal === 0 ? won : false;
    Object.assign(row, { me: n.team, far, met });
    n.rep = (far === 4 ? NAT.rep.win : 0) + (met ? NAT.rep.met : NAT.rep.miss);
    if (far === 4 && c.cups?.honours) c.cups.honours.unshift({ y: c.year, t: `${cupTitle(cup.k)} (${n.team})` });
    if (far === 4) news.push(`YOU WIN THE ${cupTitle(cup.k)} WITH ${N[n.team][0].toUpperCase()}!`);
    else news.push(`${N[n.team][0].toUpperCase()}: OUT IN ${FAR[far]}`);
    if (!c.pro && (!met && far < cup.goal - 1 || (!met && cup.goal === 0))) { news.push(`${N[n.team][0].toUpperCase()} LOOK FOR ANOTHER COACH`); n.team = null; n.men = null; }
  }
  n.log.unshift(row); if (n.log.length > 20) n.log.length = 20;
  return news;
}
/** The result of the user's national match (recordUserResult's shape: score, pens). */
export function recordNat(c, world, result) {
  const f = natFixture(c); if (!f) return null;
  const res = { s: [result.score[0] | 0, result.score[1] | 0], g: [] };
  if (Array.isArray(result.pens)) res.p = [result.pens[0] | 0, result.pens[1] | 0];
  if (f.knockout) settle(res, `${c.seed}:${f.id}`, 0);
  c.nat.cup.rounds[f.cr][f.k].r = { s: res.s, ...(res.p ? { p: res.p } : {}) };
  return { f, res, news: advanceNat(c, world) };
}
/** Both teams of the user's national match for the bench (season.dugoutSides' shape). */
export function natSides(c, world, f, lineup = null) {
  const team = natUserTeam(c, world), code = c.nat.team, opp = f.userSide ? f.homeCode : f.awayCode, it = natTeam(c, world, opp), by = new Map(team.players.map((p) => [p.num, p]));
  const own = Array.isArray(lineup) && lineup.length === 11 && lineup.every((x) => by.has(x)) ? lineup.slice() : team.players.filter((p) => p.starter).map((p) => p.num);
  const set = new Set(own), men = { ...team, players: [...own.map((x) => ({ ...by.get(x), starter: true })), ...team.players.filter((p) => !set.has(p.num)).map((p) => ({ ...p, starter: false }))] };
  const mine = { team, xi: own, str: strengthOf(men) }, his = { team: it, xi: it.players.filter((p) => p.starter).map((p) => p.num), str: str(c, world, opp) };
  void code;
  return { sides: f.userSide ? [his, mine] : [mine, his], up: 0, maxSubs: 3, norm: leagueNorm(field(c.nat.cup).map((k) => str(c, world, k))) };
}
export function simulateNat(c, world, { lineup = null, plan = null } = {}) {
  const f = natFixture(c); if (!f) return null;
  const S = natSides(c, world, f, lineup), key = `${c.seed}:nat:${c.nat.cup.y}:${f.cr}:${f.k}`;
  const x = simNat(c, world, key, f.homeCode, f.awayCode, field(c.nat.cup), S.sides[f.userSide].str, plan);
  if (f.knockout) settle(x, key, 0);
  return recordNat(c, world, { score: x.s, pens: x.p || null });
}
