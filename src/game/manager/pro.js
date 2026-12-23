// manager/pro.js — U81: the PLAYER CAREER. One footballer, from the youth team to the end: the manager's career
// engine (season.js) runs the leagues, the cups, the market and the nations; here is what is his own: the coach's
// trust and whether he plays, training week by week, wages, what happens off the pitch, offers and moves, his
// country, the seasons behind him. Design: docs/design/PLAYER-CAREER.md. Pure and seeded: no DOM, clock or Math.random.
//
//   createPro(data, { name, nat, pos, foot, look, clubId, seed })  → { career, world }
//   preparePro(c, data)          → world of a loaded career
//   proNext(c)                   → the next match (club, cup or country) | null
//   selection(c, world, f)       → { st: 'start'|'bench'|'out'|'inj'|'ban', why, rank, need }
//   startPro(c, world)           → what a match on the pitch needs: { f, teams, L, k, lineup, start } | null
//   endPro(c, world, S, result)  → the match report (also c.pro.last); simulatePro(c, world) the same without playing
//   TRAIN / setTraining, HELP / hireHelp, EVENTS / answerEvent, acceptOffer / refuseOffer, summerOffers, advancePro, retirePro

import { rand, seedFrom } from '../../engine/math/prng.js';
import { clamp } from '../../engine/math/dmath.js';
import { asciiName } from '../cup.js';
import { rate, newTally } from '../ratings.js';
import { ATTRS, genPlayer, lookOf } from './names.js';
import { ageOn, bestXI, playerOvr } from './squad.js';
import { careerWorld, emptyPeople, refreshWorld } from './people.js';
import { wageDemand } from './contracts.js';
import { windowAt } from './transfer.js';
import { newCups } from './cups.js';
import { ensureNations, calledUp, natFixture, natSides, natUserTeam, recordNat, summerCup, cupTitle, howFar, NATIONS } from './nations.js';
import { startDugout, playMinute, subOf, benchOf, dugResult, joinStart, joinResult } from './dugout.js';
import {
  createCareer, asPlayer, nextUserFixture, userTeam, clubTeam, clubName, recordUserResult, leagueTable, advanceSeason, worldFor, ordinal, dugoutSides, matchRules,
} from './season.js';

export const PRO = Object.freeze({
  age: 17, level: 4.9, pot: 8.4, trust: 35, retireFrom: 32, retireAt: 40,
  spots: { GK: 1, DF: 4, MF: 4, FW: 2 }, bench: { GK: 1, DF: 2, MF: 3, FW: 2 },
  sway: 1.1,                    // what the coach's trust is worth in level, from -1.1 to +1.1
  train: 46, match: 30,        // points of growth: a week of training, 90 minutes at 6.0 (100 points = one tenth)
  par: { GK: 6.8, DF: 6.5, MF: 6.35, FW: 6.7 },   // a normal season's average in each position
  pace: { GK: 0.65, DF: 1, MF: 1.25, FW: 1 },      // fewer attributes to raise = slower, more = faster
  target: 5,                    // matches of each target of the coach
  log: 40,
});
/** What moves the overall in each position (squad.playerOvr), and what is at least part of the job. */
export const KEYS = Object.freeze({
  GK: ['keeping', 'keeping', 'positioning'], DF: ['tackling', 'positioning', 'heading', 'speed'],
  MF: ['passing', 'vision', 'dribbling', 'tackling', 'endurance'], FW: ['shooting', 'shooting', 'dribbling', 'speed', 'heading'],
});
export const TRAIN = Object.freeze([
  ['shoot', 'FINISHING', ['shooting', 'heading'], 'SHOOTING AND HEADING'],
  ['ball', 'BALL SKILLS', ['dribbling', 'passing'], 'DRIBBLING AND PASSING'],
  ['mind', 'READING THE GAME', ['vision', 'positioning', 'passing'], 'VISION, POSITIONING, PASSING'],
  ['def', 'DEFENDING', ['tackling', 'positioning', 'heading'], 'TACKLING, POSITIONING, HEADING'],
  ['body', 'GYM AND SPRINTS', ['speed', 'endurance'], 'SPEED AND STAMINA. TIRING'],
  ['keep', 'KEEPER DRILLS', ['keeping', 'positioning'], 'KEEPING AND POSITIONING'],
  ['rest', 'REST', [], 'FRESH LEGS, NO PROGRESS'],
]);
export const trainOf = (k) => TRAIN.find((t) => t[0] === k) || TRAIN[0];
export const trainingFor = (pos) => TRAIN.filter(([k]) => (pos === 'GK' ? ['keep', 'mind', 'body', 'rest'].includes(k) : k !== 'keep'));
export const BEST_TRAIN = Object.freeze({ GK: 'keep', DF: 'def', MF: 'mind', FW: 'shoot' });
/** People he can pay for a season: [key, name, cost at level 50, what it does]. */
export const HELP = Object.freeze([
  ['coach', 'PERSONAL TRAINER', 40000, 'TRAINING IS WORTH A THIRD MORE'],
  ['physio', 'PHYSIOTHERAPIST', 25000, 'LESS TIRED, SHORTER INJURIES'],
  ['agent', 'BIG AGENT', 30000, 'MORE OFFERS, BETTER WAGES'],
]);

const H = (c, key) => ({ rngState: seedFrom(`${c.seed}:${c.year}:pro:${key}`) });
const r01 = (c, key) => rand(H(c, key));
const round = Math.round;
const nm = (p) => asciiName(p?.shortAscii || p?.short || p?.name || '?');

// ---------------------------------------------------------------- who he is
export const me = (c, world) => world.playerById.get(c.pro.id);
export const proAge = (c, world) => ageOn(me(c, world).birth, c.year) ?? PRO.age;
const newSeasonStats = () => ({ ap: 0, st: 0, g: 0, a: 0, r: 0, m: 0, inj: 0 });
export function proNews(c, text) { c.pro.log.unshift([c.year, c.md | 0, String(text).slice(0, 60)]); if (c.pro.log.length > PRO.log) c.pro.log.length = PRO.log; }

/** The record of a new man (people.add shape), as good as PRO.level in his position. */
export function proRecord({ name, nat, pos, foot = 'R', look = null, heightCm = 180, year, clubId, seed }) {
  const key = `${seed}:pro`, g = genPlayer({ seedKey: key, pos, nat, level: PRO.level, age: PRO.age, year, potential: PRO.pot });
  const nice = String(name || g.name).replace(/\s+/g, ' ').trim().slice(0, 16), short = nice.toUpperCase().slice(0, 12), asc = asciiName(short);
  const rec = { ...g, id: `y${year}-${clubId}-pro`, club: clubId, name: nice, short, foot, heightCm, look: { ...(look || lookOf(nat, key, heightCm)) } };
  delete rec.shortAscii; if (asc !== short) rec.shortAscii = asc;
  return rec;
}
/** Level him: every attribute moved by the same tenths until his overall is `level`. */
function levelled(rec, level) {
  const a = rec.attrs.map((v) => clamp(round(v * 10), 20, 95)), ov = () => { const p = { pos: rec.pos }; ATTRS.forEach((k, i) => { p[k] = a[i] / 10; }); return playerOvr(p); };
  for (let n = 0; n < 80; n++) { const d = level - ov(); if (Math.abs(d) < 0.04) break; for (let i = 0; i < a.length; i++) a[i] = clamp(a[i] + Math.sign(d), 20, 95); }
  return a;
}

export function createPro(data, { name = '', nat = 'ENG', pos = 'FW', foot = 'R', look = null, heightCm = 180, clubId, seed = 1 }) {
  seed >>>= 0;
  const year = data.leagues.year ?? 1990, people = emptyPeople();
  const rec = proRecord({ name, nat, pos, foot, look, heightCm, year, clubId, seed });
  rec.contract = { until: year + 2, wage: 1500 };
  people.add.push(rec);
  people.p[rec.id] = { a: levelled(rec, PRO.level), pot: PRO.pot };
  const w0 = careerWorld(data, people, year);
  people.p[rec.id].k = { until: year + 2, wage: wageDemand(w0.playerById.get(rec.id), { age: PRO.age, clubRep: w0.clubById.get(clubId)?.reputation, year }) };
  const world = refreshWorld(w0, people, year), c = asPlayer(createCareer(world, { clubId, seed, people }));
  c.pro = {
    v: 1, id: rec.id, trust: PRO.trust, fans: 5, money: 0, train: BEST_TRAIN[pos], xp: ATTRS.map(() => 0), help: {}, s: newSeasonStats(), hist: [], hon: [], caps: [0, 0],
    log: [], ev: null, offers: [], off: null, tgt: null, last: null, next: null, deal: null, loan: null, n: 0, tot: [0, 0, 0], since: year,
  };
  proNews(c, `${clubName(world, clubId)} GIVE YOU A FIRST CONTRACT`);
  preparePro(c, data, world);
  return { career: c, world };
}
export function preparePro(c, data, world = null) {
  const w = world || worldFor(c, data);
  ensureNations(c);
  if (!c.cups && !c.md && !c.finished) newCups(c, w);
  if (!c.pro.tgt) newTarget(c, w);
  return w;
}

// ---------------------------------------------------------------- the next match, and does he play
export const proNext = (c) => (c.pro.end ? null : nextUserFixture(c) || natFixture(c));
const teamNow = (c, world, f) => (f?.nat ? natUserTeam(c, world) : userTeam(c, world));
export function selection(c, world, f = proNext(c)) {
  if (!f) return { st: 'none', why: '' };
  const team = teamNow(c, world, f), mine = team.players.find((p) => p.id === c.pro.id);
  if (!mine) return { st: 'out', why: 'NOT IN THE SQUAD' };
  if (mine.cupInj > 0) return { st: mine.cupSus ? 'ban' : 'inj', why: mine.cupSus ? 'SUSPENDED' : `INJURED: ${mine.cupInj} MATCH${mine.cupInj > 1 ? 'ES' : ''}`, num: mine.num };
  const pos = mine.pos, spots = PRO.spots[pos], trust = f.nat ? 50 : c.pro.trust;
  const own = playerOvr(mine) + PRO.sway * (trust - 50) / 50;
  const men = team.players.filter((p) => p.pos === pos && p.id !== mine.id && !(p.cupInj > 0)).map((p) => [playerOvr(p), p]).sort((a, b) => b[0] - a[0] || (a[1].id < b[1].id ? -1 : 1));
  const rank = men.filter((x) => x[0] > own).length + 1, rival = men[Math.min(spots, men.length) - 1]?.[1] || null;
  let st = rank <= spots ? 'start' : rank <= spots + PRO.bench[pos] ? 'bench' : 'out', why = `${ordinal(rank)} CHOICE OF ${men.length + 1} (${pos})`;
  if (!f.nat && c.pro.promise > 0 && st !== 'start') { st = st === 'out' ? 'bench' : 'start'; why = 'THE COACH KEEPS HIS WORD'; }
  if (st === 'bench' && pos === 'GK') { if (f.cup && f.cr <= 1) { st = 'start'; why = 'THE CUP KEEPER'; } }
  else if (st === 'bench' && f.cup && f.cr === 0) { st = 'start'; why = 'ROTATION FOR THE CUP'; }
  else if (st === 'out' && f.cup && f.cr === 0) { st = 'bench'; why = 'ROTATION FOR THE CUP'; }
  return { st, why, rank, spots, rival: rival && { id: rival.id, name: nm(rival), ovr: playerOvr(rival) }, own, num: mine.num, need: men[spots - 1] ? men[spots - 1][0] - own : 0 };
}
/** The coach's eleven (shirt numbers, slots of 4-4-2) with or without him. */
function eleven(c, world, f, on) {
  const team = teamNow(c, world, f), id = c.pro.id;
  return bestXI(team.players.filter((p) => !(p.cupInj > 0) && (on || p.id !== id)), null, (p) => (p.id === id ? 99 : playerOvr(p))).map((p) => p.num);
}
/** The minute the coach sends him on: earlier with his trust. */
const minuteOn = (c, f) => clamp(round(76 - 0.18 * c.pro.trust - 8 * r01(c, `on:${f.id}`)), 50, 76);

/** Run the bench engine to a minute; somebody hurt is replaced. */
function runTo(L, min) {
  while (!L.done && L.min < min) {
    playMinute(L);
    if (L.need != null) {
      const out = L.need, gk = L.sides[L.U].by.get(out).pos, inn = benchOf(L).filter((p) => (p.pos === 'GK') === (gk === 'GK')).sort((a, b) => (b.pos === gk) - (a.pos === gk) || playerOvr(b) - playerOvr(a))[0];
      if (inn) subOf(L, out, inn.num);
      L.need = null;
    }
  }
}
/** He comes on: for the most tired man of his line. → true when he is on the pitch */
function comeOn(L, num) {
  const s = L.sides[L.U], p = s.by.get(num);
  if (s.xi.includes(num)) return true;
  const men = s.xi.filter((n) => s.by.get(n).pos === p.pos), out = men.sort((a, b) => s.men.get(a).sta - s.men.get(b).sta || a - b)[0];
  return out != null && subOf(L, out, num).ok;
}
const flag = (t, xi) => ({ ...t, players: [...xi.map((n) => ({ ...t.players.find((p) => p.num === n), starter: true })), ...t.players.filter((p) => !xi.includes(p.num)).map((p) => ({ ...p, starter: false }))] });

/** Everything a match on the pitch needs, or null when he does not play it. */
export function startPro(c, world) {
  const f = proNext(c), sel = f && selection(c, world, f);
  if (!sel || (sel.st !== 'start' && sel.st !== 'bench')) return null;
  const lineup = eleven(c, world, f, sel.st === 'start'), sides = (f.nat ? natSides : dugoutSides)(c, world, f, lineup).sides;
  let L = null, xi = lineup, start = null;
  if (sel.st === 'bench') {
    if (sel.num == null || me(c, world).pos === 'GK') return null;
    L = startDugout(c, world, { lineup }); runTo(L, minuteOn(c, f));
    if (!comeOn(L, sel.num)) return null;
    xi = L.sides[L.U].xi.slice(); start = joinStart(L);
  }
  const teams = sides.map((s, i) => (i === f.userSide ? flag(s.team, xi) : L ? flag(s.team, L.sides[i].xi) : s.team));
  return { f, sel, teams, L, lineup: xi, k: xi.indexOf(sel.num), start, rules: f.nat ? { maxSubs: 3 } : matchRules(c, world) };
}
/** The match without playing it: the bench engine from the first minute to the last. */
export function simulatePro(c, world) {
  const f = proNext(c); if (!f) return null;
  const sel = selection(c, world, f), L = startDugout(c, world, { lineup: eleven(c, world, f, sel.st === 'start') });
  if (sel.st === 'bench' && me(c, world).pos !== 'GK') { runTo(L, minuteOn(c, f)); comeOn(L, sel.num); }
  runTo(L, 91);
  return finish(c, world, f, sel, dugResult(L));
}
export function endPro(c, world, S, result) { return finish(c, world, S.f, S.sel, S.L ? joinResult(S.L, result) : result); }

// ---------------------------------------------------------------- after a match
const countHon = (c) => (c.cups?.honours || []).length;
function finish(c, world, f, sel, res) {
  const P = c.pro, id = P.id, w0 = c.week | 0, hon0 = countHon(c), cond0 = c.cond[sel.num] || {}, side = f.userSide;
  const caps0 = c.nat?.caps?.[id] || 0;
  if (!f.nat && summerCup(c.year)) c.nat.team = calledUp(c, world).find((x) => x.p.id === id)?.code || null;   // the summer's tournament waits for him
  const nat = natCode(c, world);
  let news = [];
  if (f.nat) news = recordNat(c, world, res)?.news || []; else recordUserResult(c, world, res);
  const pl = (res.played || []).find((q) => q.num === sel.num), row = (res.ratings || []).find((q) => q.team === side && q.num === sel.num);
  const gf = res.score[side], ga = res.score[1 - side], min = pl && pl.frac > 0 ? row?.min || round(90 * pl.frac) : 0;
  const r = min ? row?.r ?? rate(newTally(), { pos: me(c, world).pos, gf, ga, min }) : 0, g = row?.g | 0, a = row?.a | 0;
  const motm = !!min && !(res.ratings || []).some((q) => q !== row && q.r > r);
  const R = P.last = {
    id: f.id, t: f.nat || f.cup ? f.title : `MATCHDAY ${f.round + 1}`, h: f.home, a: f.away, s: res.score.slice(), ...(res.pens ? { p: res.pens.slice() } : {}), side, nat: f.nat ? 1 : 0,
    st: min ? (sel.st === 'start' ? 'start' : 'bench') : sel.st, min, r, g, as: a, m: motm ? 1 : 0, up: [], d: 0, n: [],
  };
  const add = (t) => { R.n.push(t); proNews(c, t); };
  if (min) {
    const T = P.tot;
    if (f.nat) { P.caps[0]++; P.caps[1] += g; } else {
      const s = P.s; s.ap++; if (sel.st === 'start') s.st++; s.g += g; s.a += a; s.r += round(10 * r); if (motm) s.m++;
      if (!T[0]) add(`YOUR DEBUT FOR ${clubName(world, c.user.club)}`);
      if (g && !T[1]) add('YOUR FIRST GOAL AS A PROFESSIONAL');
      T[0]++; T[1] += g; T[2] += a;
      if ([50, 100, 200, 300, 400, 500, 600].includes(T[0])) add(`${T[0]} GAMES AS A PROFESSIONAL`);
      for (const k of [50, 100, 200, 300]) if (T[1] >= k && T[1] - g < k) add(`${k} CAREER GOALS`);
    }
    if (g >= 3) add(`A HAT-TRICK AGAINST ${clubName(world, side ? f.home : f.away)}`);
    // the coach and the people
    const d = clamp(2.6 * (r - PRO.par[me(c, world).pos] + 0.2) * (sel.st === 'start' ? 1 : 0.8) + 0.4 * g, -5, 5);
    if (!f.nat) R.d = trust(c, d);
    fans(c, (0.05 + 0.05 * (world.clubById.get(c.user.club)?.reputation ?? 4)) * (0.7 * (r - 6.2) + 0.6 * g + (motm ? 0.6 : 0)) + (f.nat ? 0.6 : 0));
  } else if (!f.nat && sel.st !== 'inj') R.d = trust(c, 0.05 * (45 - P.trust) + 0.5);
  if (P.promise > 0 && !f.nat) P.promise--;
  for (const t of news) add(t);
  // his country in the season (nations.js breaks): a cap, now and then a goal
  const caps1 = c.nat?.caps?.[id] || 0;
  if (!f.nat && caps1 === caps0 + 1) {
    P.caps[0]++; const p = me(c, world), gl = r01(c, `capg:${caps1}`) < { GK: 0, DF: 0.05, MF: 0.14, FW: 0.32 }[p.pos] ? 1 : 0; P.caps[1] += gl;
    add(P.caps[0] === 1 ? `FIRST CAP FOR ${NATIONS[nat]?.[0].toUpperCase() || p.nat}!` : `A CAP FOR ${NATIONS[nat]?.[0].toUpperCase() || p.nat}${gl ? ', AND A GOAL' : ''}`);
  }
  if (!f.nat) week(c, world, { min, r, R, cond0, w0, num: sel.num, add });
  if (countHon(c) > hon0) for (const h of c.cups.honours.slice(0, countHon(c) - hon0)) { P.hon.unshift([c.year, h.t]); add(`YOU WIN: ${h.t}`); }
  if (c.finished && !P.sum) endSeason(c, world, add);
  P.n++;
  return R;
}
/** The nation that calls him (a player of nations.js' 26), or null. */
export function natCode(c, world) { const p = me(c, world); return Object.keys(NATIONS).find((k) => (NATIONS[k][5] || k).split(' ').includes(p.nat)) || null; }
/** Hearts: the more he has, the harder the next one. */
function fans(c, d) { const v = c.pro.fans; c.pro.fans = clamp(round(10 * (v + (d > 0 ? d * (1 - v / 105) : d))) / 10, 0, 100); }
function trust(c, d) { const t = c.pro.trust, n = clamp(round(10 * (t + (d > 0 ? d * Math.min(1, (108 - t) / 50) : d))) / 10, 0, 100); c.pro.trust = n; return round(10 * (n - t)) / 10; }

/** Growth: points into the attributes; 100 of them are a tenth. The nearer to his ceiling and the older, the less. */
const AGE_F = [[18, 1.3], [20, 1.15], [22, 1], [24, 0.8], [26, 0.6], [28, 0.45], [30, 0.3], [32, 0.18], [99, 0.08]];
const ageF = (a) => AGE_F.find((x) => a <= x[0])[1];
export function growthRoom(p, k) { const key = KEYS[p.pos].includes(k), top = clamp((p.potential ?? 8) + (key ? 0.7 : -1.2), 3, 9.9); return clamp((top - p[k]) / 2.6, 0, 1.15); }
function grow(c, world, list, pts, R) {
  if (!list.length || pts <= 0) return;
  const P = c.pro, p = me(c, world), e = c.people.p[P.id], f = ageF(proAge(c, world));
  let moved = false;
  if (!c.people.n0?.[P.id]) c.people.n0 = { ...c.people.n0, [P.id]: e.a.slice() };   // U82: he keeps his number while he improves
  for (const k of list) {
    const i = ATTRS.indexOf(k); P.xp[i] += round(pts / list.length * f * PRO.pace[p.pos] * growthRoom(p, k));
    while (P.xp[i] >= 100 && e.a[i] < 99) { P.xp[i] -= 100; e.a[i]++; moved = true; if (!R.up.includes(k)) R.up.push(k); }
  }
  if (moved) {
    const ovr = me(c, world).ovr; refreshWorld(world, c.people, c.year);
    if (Math.floor(me(c, world).ovr * 2) > Math.floor(ovr * 2)) proNews(c, `YOUR LEVEL REACHES ${round(10 * me(c, world).ovr)}`);
  }
}
function week(c, world, o) {
  const P = c.pro, p = me(c, world), rep = world.clubById.get(c.user.club)?.reputation ?? 4, cd = c.cond[o.num];
  const [k, , list] = trainOf(P.train), hurt = cd?.inj > 0;
  if (o.min) grow(c, world, KEYS[p.pos], PRO.match * (o.min / 90) * clamp(1 + 0.35 * (o.r - 6), 0.4, 2), o.R);
  if (!hurt) grow(c, world, list, PRO.train * (0.85 + 0.03 * rep) * (P.help.coach ? 1.33 : 1), o.R);
  if (cd) {
    if (k === 'rest') cd.fat = round(100 * cd.fat * 0.4) / 100; else if (k === 'body') cd.fat = round(100 * clamp(cd.fat + 0.06, 0, 1)) / 100;
    if (P.help.physio) { cd.fat = round(100 * cd.fat * 0.6) / 100; if (cd.inj > 1 && !(o.cond0.inj > 0)) cd.inj--; }
    if (cd.inj > 0 && !(o.cond0.inj > 0)) { P.s.inj++; o.add(`INJURED: OUT FOR ${cd.inj} MATCH${cd.inj > 1 ? 'ES' : ''}`); }
  }
  if (k === 'rest') trust(c, -0.4);
  P.money += round((p.contract?.wage || 0) / 4) * Math.max(1, (c.week | 0) - o.w0);
  target(c, world, o);
  if (!c.finished) { offersInSeason(c, world); newEvent(c, world); }
}

// ---------------------------------------------------------------- the coach's target
function newTarget(c, world) {
  const pos = me(c, world).pos, h = H(c, `tgt:${c.pro.n}`), x = rand(h), lo = c.pro.trust < 45;
  const list = [['rate', round(10 * PRO.par[pos]) - (lo ? 2 : -1)], ['play', lo ? 3 : 4]];
  if (pos === 'FW') list.push(['goals', lo ? 2 : 3]); else if (pos === 'MF') list.push(['ga', 2]); else list.push(['clean', 2]);
  const [k, v] = list[Math.floor(x * list.length)];
  c.pro.tgt = { k, v, left: PRO.target, have: 0, ap: 0, sum: 0 };
}
export function targetText(t) {
  if (!t) return '';
  const w = { rate: `AVERAGE ${(t.v / 10).toFixed(1)} OR BETTER`, play: `PLAY IN ${t.v} MATCHES`, goals: `SCORE ${t.v} GOALS`, ga: `${t.v} GOALS OR ASSISTS`, clean: `${t.v} CLEAN SHEETS ON THE PITCH` };
  return w[t.k];
}
export function targetNow(t) { return t.k === 'rate' ? (t.ap ? (t.sum / t.ap / 10).toFixed(1) : '-') : String(t.have); }
function target(c, world, o) {
  const P = c.pro, t = P.tgt, R = o.R, ga = R.s[1 - R.side];
  t.left--;
  if (o.min) { t.ap++; t.sum += round(10 * o.r); t.have += t.k === 'play' ? 1 : t.k === 'goals' ? R.g : t.k === 'ga' ? R.g + R.as : t.k === 'clean' && ga === 0 ? 1 : 0; }
  const met = t.k === 'rate' ? t.left <= 0 && t.ap > 0 && t.sum / t.ap >= t.v : t.have >= t.v;
  if (!met && t.left > 0) return;
  if (met) { trust(c, 5); o.add('TARGET MET: THE COACH IS PLEASED'); } else if (t.ap) { trust(c, -3); o.add('TARGET MISSED'); }
  newTarget(c, world);
}

// ---------------------------------------------------------------- off the pitch
const E = (label, s, eff, bad = null, p = 1) => ({ label, s, eff, bad, p });
/** [key, when it can happen, the question, answers]. eff: t trust, f fans, m money in months of wages, fat legs, x training points, ev promise. `p` = chance that it goes well. */
export const EVENTS = Object.freeze([
  ['minutes', (q) => q.sel !== 'start' && q.md > 3, 'YOU ARE NOT PLAYING MUCH. WHAT NOW?', [E('ASK THE COACH', 'HE PROMISES YOU TWO MATCHES', { ev: 2 }, { s: 'HE DOES NOT LIKE THE QUESTION', t: -5 }, 0.6), E('WORK HARDER', 'EXTRA HOURS AFTER TRAINING', { x: 120, t: 2, fat: 0.1 }), E('COMPLAIN TO THE PRESS', 'THE FANS ASK FOR YOU', { f: 4, t: -7 })]],
  ['party', (q) => q.age < 30, 'TEAM-MATES GO OUT THE NIGHT BEFORE TRAINING', [E('GO WITH THEM', 'A GREAT NIGHT. NOBODY NOTICES', { t: 1, fat: 0.12 }, { s: 'THE COACH FINDS OUT', t: -7, fat: 0.15 }, 0.55), E('STAY AT HOME', 'EARLY TO BED, FRESH LEGS', { fat: -0.2 })]],
  ['press', () => true, 'A NEWSPAPER WANTS AN INTERVIEW', [E('PRAISE THE COACH', 'HE READS IT WITH A SMILE', { t: 3 }), E('TALK ABOUT YOURSELF', 'THE FANS LOVE IT', { f: 4, t: -2 }, { s: 'THEY CALL YOU BIG-HEADED', f: -4, t: -2 }, 0.6), E('NO COMMENT', 'NOTHING HAPPENS', {})]],
  ['boots', (q) => q.fans >= 12, 'A BOOT MAKER OFFERS YOU A CONTRACT', [E('TAKE THE MONEY', 'TWO DAYS OF PHOTOS, GOOD PAY', { m: 2, fat: 0.08 }), E('KEEP YOUR OLD BOOTS', 'THE COACH LIKES A QUIET MAN', { t: 2 })]],
  ['school', () => true, 'A SCHOOL ASKS YOU TO VISIT', [E('GO THERE', 'THE KIDS WILL NOT FORGET IT', { f: 4, fat: 0.04 }), E('SEND A SIGNED SHIRT', 'A NICE GESTURE', { f: 1 })]],
  ['extra', () => true, 'THE ASSISTANT OFFERS EXTRA TRAINING', [E('STAY LONGER', 'YOU FEEL THE PROGRESS', { x: 160, fat: 0.14 }), E('GO HOME', 'REST IS TRAINING TOO', { fat: -0.12 })]],
  ['row', (q) => q.trust < 60, 'A TEAM-MATE KICKS YOU IN TRAINING', [E('LAUGH IT OFF', 'THE GROUP LIKES YOU', { t: 2 }), E('FACE HIM', 'HE RESPECTS YOU NOW', { t: 3, f: 1 }, { s: 'YOU ARE BOTH SENT HOME', t: -5 }, 0.5)]],
  ['pen', (q) => q.pos !== 'GK' && q.trust >= 50, 'WHO TAKES THE NEXT PENALTY?', [E('I DO', 'THE COACH WRITES YOUR NAME DOWN', { t: 2, f: 2 }), E('LET THE CAPTAIN', 'NO PRESSURE', { t: 1 })]],
  ['family', () => true, 'YOUR FAMILY MISSES YOU', [E('A WEEKEND AT HOME', 'YOU COME BACK WITH A SMILE', { fat: -0.25, t: -1 }), E('BRING THEM TO A MATCH', 'THEY SING LOUDER THAN ANYBODY', { f: 1, m: -0.2 })]],
  ['advert', (q) => q.fans >= 30, 'TELEVISION WANTS YOU FOR AN ADVERT', [E('DO IT', 'YOUR FACE IS EVERYWHERE', { m: 4, f: 3, t: -2 }), E('NOT IN THE SEASON', 'FOOTBALL COMES FIRST', { t: 3 })]],
  ['captain', (q) => q.trust >= 85 && q.ap >= 80 && !q.cap, 'THE COACH OFFERS YOU THE ARMBAND', [E('ACCEPT', 'YOU ARE THE CAPTAIN', { cap: 1, f: 8, t: 4 }), E('NOT YET', 'HE UNDERSTANDS', { t: -1 })]],
  ['tired', (q) => q.fat >= 0.3, 'THE DOCTOR SAYS YOUR LEGS ARE HEAVY', [E('TAKE TWO DAYS OFF', 'LIKE NEW', { fat: -0.35, t: -1 }), E('PLAY THROUGH IT', 'THE COACH SEES A FIGHTER', { t: 2, fat: 0.1 })]],
]);
const eventOf = (k) => EVENTS.find((e) => e[0] === k);
function newEvent(c, world) {
  const P = c.pro; if (P.ev || P.offers.length || P.n - (P.evN ?? -2) < 4 || r01(c, `ev:${P.n}`) > 0.42) return;
  const p = me(c, world), f = proNext(c), sel = f ? selection(c, world, f) : null;
  const q = { sel: sel?.st, md: c.md, age: proAge(c, world), fans: P.fans, trust: P.trust, pos: p.pos, ap: P.tot[0], cap: P.cap, fat: c.cond[sel?.num]?.fat || 0 };
  const list = EVENTS.filter((e) => e[1](q) && !(P.evs || []).includes(e[0]));
  if (!list.length) return;
  const first = list.find((e) => e[0] === 'captain' || e[0] === 'tired'), e = first || list[Math.floor(r01(c, `evk:${P.n}`) * list.length)];
  P.ev = e[0]; P.evN = P.n; P.evs = [e[0], ...(P.evs || [])].slice(0, 5);
}
/** The question waiting for him: { k, q, a: [labels] } | null. */
export function eventNow(c) { const e = c.pro.ev && eventOf(c.pro.ev); return e ? { k: e[0], q: e[2], a: e[3].map((x) => x.label) } : null; }
export function answerEvent(c, world, i) {
  const P = c.pro, e = P.ev && eventOf(P.ev), a = e?.[3][i]; if (!a) return null;
  const ok = !a.bad || r01(c, `eva:${P.n}:${i}`) < a.p, x = ok ? a.eff : a.bad, s = ok ? a.s : a.bad.s, num = clubTeam(c, world, c.user.club).players.find((p) => p.id === P.id)?.num, cd = c.cond[num];
  P.ev = null;
  if (x.t) trust(c, x.t);
  if (x.f) fans(c, x.f);
  if (x.m) P.money += round(x.m * (me(c, world).contract?.wage || 0));
  if (x.fat && cd) cd.fat = round(100 * clamp(cd.fat + x.fat, 0, 1)) / 100;
  if (x.x) grow(c, world, trainOf(P.train)[2].length ? trainOf(P.train)[2] : KEYS[me(c, world).pos], x.x, { up: [] });
  if (x.ev) P.promise = x.ev;
  if (x.cap) P.cap = 1;
  proNews(c, s);
  return { ok, s };
}
export function setTraining(c, k) { if (TRAIN.some((t) => t[0] === k)) c.pro.train = k; }
export function helpCost(c, world, k) { const o = me(c, world).ovr / 5; return round(HELP.find((h) => h[0] === k)[2] * o * o * o / 1000) * 1000; }
export function hireHelp(c, world, k) {
  const cost = helpCost(c, world, k), P = c.pro;
  if (P.help[k] || P.money < cost) return false;
  P.money -= cost; P.help[k] = 1; return true;
}

// ---------------------------------------------------------------- offers and moves
/** What a club would make of him: 'STARTER' | 'ROTATION' | null, and how far he is from its line-up. */
function roleAt(world, club, p, lift = 0) {
  const men = world.squadOf(club).filter((q) => q.pos === p.pos && q.id !== p.id).sort((a, b) => b.ovr - a.ovr), spot = men[PRO.spots[p.pos] - 1]?.ovr ?? 4, d = p.ovr + lift - spot;
  return { role: d >= -0.05 ? 'STARTER' : d >= -0.75 ? 'ROTATION' : null, d };
}
export function offersFor(c, world, { key, n = 3, loan = false } = {}) {
  const P = c.pro, p = me(c, world), age = proAge(c, world), s = P.s, avg = s.ap ? s.r / s.ap / 10 : 6, now = world.clubById.get(c.user.club)?.reputation ?? 4;
  const lift = (age <= 21 ? 0.35 : age <= 24 ? 0.15 : age >= 31 ? -0.3 : 0) + clamp(0.35 * (avg - PRO.par[p.pos] + 0.2), -0.4, 0.5), out = [];
  for (const l of c.leagues) for (const id of l.clubs) {
    if (id === c.user.club || id === P.loan?.from) continue;
    const cl = world.clubById.get(id), rep = cl.reputation ?? 4, { role, d } = roleAt(world, id, p, lift);
    if (!role || (loan ? role !== 'STARTER' || rep > now || cl.country !== world.clubById.get(c.user.club).country : d > 1.1)) continue;
    const v = rep + 1.6 * r01(c, `${key}:${id}`) + (cl.country === p.nat ? 0.6 : 0) + (cl.country === world.clubById.get(c.user.club).country ? 0.7 : 0) + (rep > now ? 0.6 : 0);
    out.push([v, id, role, rep]);
  }
  out.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1));
  return out.slice(0, n).map(([, club, role, rep]) => ({
    club, role, kind: loan ? 'loan' : 'move', years: loan ? 1 : age >= 31 ? 1 : age <= 22 ? 3 : 2 + Math.floor(r01(c, `${key}:y:${club}`) * 2),
    wage: loan ? p.contract?.wage || 0 : wageFor(c, world, rep, role),
  }));
}
function wageFor(c, world, rep, role) { const p = me(c, world), a = proAge(c, world); return round(wageDemand(p, { age: a, clubRep: rep, year: c.year }) * (role === 'STARTER' ? 1.05 : 0.9) * (c.pro.help.agent ? 1.15 : 1) / 50) * 50; }
/** The winter window: clubs that saw him play, once; a loan for a boy who does not. */
function offersInSeason(c, world) {
  const P = c.pro, win = windowAt(c);
  if (P.offers.length && !win.open) P.offers = [];
  if (win.kind !== 'winter' || P.off === c.year || P.loan) return;
  P.off = c.year;
  const sel = selection(c, world), want = P.s.ap >= 8 && r01(c, 'winter') < 0.45 + (P.help.agent ? 0.3 : 0) + 0.004 * P.fans;
  if (sel.st === 'out' && proAge(c, world) <= 23) P.offers = offersFor(c, world, { key: 'wl', n: 2, loan: true });
  else if (want) P.offers = offersFor(c, world, { key: 'w', n: P.help.agent ? 2 : 1 });
  if (P.offers.length) proNews(c, P.offers.length > 1 ? `${P.offers.length} CLUBS WANT YOU THIS WINTER` : `${clubName(world, P.offers[0].club)} WANT YOU ${P.offers[0].kind === 'loan' ? 'ON LOAN' : 'THIS WINTER'}`);
}
export function refuseOffers(c) { if (!c.finished) { if (c.pro.offers.length) trust(c, 2); c.pro.offers = []; } }
/** Winter: the move is made now. Summer: it waits for the new season. */
export function acceptOffer(c, world, i) {
  const P = c.pro, o = P.offers[i]; if (!o) return null;
  if (c.finished) { P.next = o.club; P.deal = o; return o; }
  moveNow(c, world, o);
  P.offers = [];
  return o;
}
const spell = (c, world) => {
  const P = c.pro, s = P.s, t = leagueTable(c, world, c.user.league), pos = t.findIndex((r) => r.club === c.user.club) + 1;
  return { y: c.year, club: c.user.club, lg: c.user.league, pos, n: t.length, ...s, ovr: round(10 * me(c, world).ovr), ...(P.loan ? { loan: 1 } : {}) };
};
function moveNow(c, world, o) {
  const P = c.pro, id = P.id, from = c.user.club, e = c.people.p[id], old = clubTeam(c, world, from), l0 = c.leagues.find((l) => l.id === c.user.league), cd = c.cond[old.players.find((p) => p.id === id)?.num];
  const row = { ...spell(c, world), part: 1 };
  if (P.s.ap) P.hist.push(row);
  P.s = newSeasonStats();
  e.club = o.club;
  if (o.kind === 'loan') P.loan = { from }; else { e.k = { until: c.year + o.years, wage: o.wage }; P.loan = null; }
  const l1 = c.leagues.find((l) => l.clubs.includes(o.club));
  // the cups' dates are matchdays of the league he leaves
  if (c.cups && l1.id !== l0.id) for (const cup of c.cups.list) cup.at = cup.at.map((x) => round(x * l1.rounds.length / l0.rounds.length));
  c.user.club = o.club; c.user.league = l1.id;
  c.md = l1.rounds.findIndex((_, r) => l1.weeks[r] >= (c.week | 0)); if (c.md < 0) c.md = l1.rounds.length;
  c.min = {}; c.minFrom = 0; c.outs = {}; c.rat = {}; delete c.hist;
  refreshWorld(world, c.people, c.year);
  c.cond = cd ? { [clubTeam(c, world, o.club).players.find((p) => p.id === id).num]: cd } : {};
  P.trust = o.role === 'STARTER' ? 55 : 45; P.cap = 0; P.promise = 0; P.fans = clamp(round(8 * P.fans) / 10, 0, 100);
  newTarget(c, world);
  proNews(c, `${o.kind === 'loan' ? 'ON LOAN TO' : 'YOU SIGN FOR'} ${clubName(world, o.club)}`);
}

// ---------------------------------------------------------------- the end of a season
function endSeason(c, world, add) {
  const P = c.pro, A = c.awards || {}, row = spell(c, world), hon = [];
  for (const [k, t] of [['boot', 'GOLDEN BOOT'], ['best', 'PLAYER OF THE SEASON'], ['young', 'YOUNG PLAYER OF THE SEASON']]) if (A[k]?.id === P.id) hon.push(t);
  if ((A.xi || []).some((x) => x.id === P.id)) hon.push('TEAM OF THE SEASON');
  for (const t of hon) { P.hon.unshift([c.year, t]); add(t); }
  P.sum = { ...row, hon };
  P.hist.push(row);
  P.offers = summerOffers(c, world);
  P.next = null; P.deal = null;
}
/** The summer: his club first (or the one that lent him), then the others. Always at least one. */
export function summerOffers(c, world) {
  const P = c.pro, p = me(c, world), home = P.loan?.from || c.user.club, rep = world.clubById.get(home)?.reputation ?? 4, k = p.contract, ends = !k || k.until <= c.year + 1, role = roleAt(world, home, p, 0.02 * (P.trust - 50)).role;
  const fair = wageFor(c, world, rep, role || 'ROTATION'), out = [], age = proAge(c, world);
  const agreed = !ends && !(fair > 1.25 * k.wage && P.trust >= 45);
  if (agreed) out.push({ club: home, role: role || 'RESERVE', kind: 'stay', years: k.until - c.year - 1, wage: k.wage });
  else if (!ends || P.trust >= 35 || P.loan) out.push({ club: home, role: role || 'RESERVE', kind: 'renew', years: age >= 32 ? 1 : 3, wage: Math.max(fair, ends ? 0 : k.wage) });
  if (!role && age <= 23 && !ends) out.push(...offersFor(c, world, { key: 'sl', n: 1, loan: true }));
  if (ends || r01(c, 'summer') < 0.75 + (P.help.agent ? 0.25 : 0)) out.push(...offersFor(c, world, { key: 's', n: P.help.agent ? 4 : 3 }).filter((o) => !out.some((q) => q.club === o.club)));
  if (!out.length) {   // nobody rang: the club where he fits best
    let best = null, bd = 99;
    for (const l of c.leagues) for (const id of l.clubs) { const d = Math.abs(roleAt(world, id, p).d); if (id !== home && d < bd) { bd = d; best = id; } }
    out.push({ club: best, role: 'ROTATION', kind: 'move', years: 1, wage: wageFor(c, world, world.clubById.get(best).reputation ?? 3, 'ROTATION') });
  }
  return out;
}
export const canRetire = (c, world) => c.finished && proAge(c, world) >= PRO.retireFrom && !c.pro.end;
export const mustRetire = (c, world) => proAge(c, world) >= PRO.retireAt;
export function retirePro(c, world) { c.pro.end = { y: c.year + 1, age: proAge(c, world) }; proNews(c, 'YOU HANG UP YOUR BOOTS'); return c.pro.end; }

/** What the years take after 30: tenths a season by attribute. */
const WEAR = { speed: 1.6, shooting: 0.6, passing: 0.3, tackling: 0.8, keeping: 0.4, endurance: 1.4, positioning: 0.2, vision: 0.2, heading: 0.6, dribbling: 0.9 };
/** NEXT SEASON with the offer chosen (P.next; the first of the list if none). → { career, world } */
export function advancePro(c, world, data) {
  const P = c.pro; if (!c.finished || P.end || mustRetire(c, world)) return null;
  const o = P.deal || P.offers[0], id = P.id, from = P.loan?.from || c.user.club, e = c.people.p[id], age = proAge(c, world), s = P.sum;
  P.next = o.club; e.club = o.club;
  if (o.kind === 'move' || o.kind === 'renew') e.k = { until: c.year + 1 + o.years, wage: o.wage };
  if (age >= 30) ATTRS.forEach((k, i) => { e.a[i] = clamp(e.a[i] - round(WEAR[k] * (age - 29) * 0.8 + r01(c, `wear:${k}`) - 0.5), 20, 99); });
  // a great season moves the ceiling, a lost one lowers it
  const avg = s?.ap >= 15 ? s.r / s.ap / 10 : 6.4; e.pot = clamp(round(10 * (e.pot + clamp(0.35 * (avg - PRO.par[me(c, world).pos]), -0.1, 0.3) * (age <= 26 ? 1 : 0))) / 10, 7, 9.9);
  if (c.nat) { c.nat.men = null; if (c.nat.cup?.win) c.nat.team = null; }
  const r = advanceSeason(c, world, data), n = r?.career; if (!n) return null;
  const Q = n.pro;
  Object.assign(Q, { next: null, deal: null, offers: [], ev: null, sum: null, s: newSeasonStats(), help: {}, promise: 0, last: null, tgt: null });
  if (n.nat) n.nat.team = null;
  Q.loan = o.kind === 'loan' ? { from } : null;
  if (o.club !== c.user.club) { Q.trust = o.club === from ? clamp(Q.trust, 40, 60) : o.role === 'STARTER' ? 55 : 45; Q.cap = 0; Q.fans = clamp(round(8 * Q.fans) / 10, 0, 100); } else Q.trust = clamp(round(10 * (Q.trust + 0.25 * (50 - Q.trust))) / 10, 0, 100);
  proNews(n, o.kind === 'stay' ? `${n.season}: ANOTHER SEASON AT ${clubName(r.world, o.club)}` : o.kind === 'renew' ? `A NEW CONTRACT WITH ${clubName(r.world, o.club)}` : `${o.kind === 'loan' ? 'ON LOAN TO' : 'YOU SIGN FOR'} ${clubName(r.world, o.club)}`);
  newTarget(n, r.world);
  return r;
}
/** The seasons behind him added up: { ap, g, a, r, seasons, clubs }. */
export function careerTotals(c) {
  const t = { ap: 0, g: 0, a: 0, r: 0, seasons: 0, clubs: 0 }, ys = new Set(), cl = new Set(), rows = [...c.pro.hist, ...(c.pro.sum ? [] : [{ ...c.pro.s, y: c.year, club: c.user.club }])];
  for (const x of rows) { t.ap += x.ap; t.g += x.g; t.a += x.a; t.r += x.r; ys.add(x.y); if (x.ap) cl.add(x.club); }
  t.seasons = ys.size; t.clubs = cl.size; t.avg = t.ap ? round(t.r / t.ap) / 10 : 0;
  return t;
}
/** How his country's summer went, for the end of the season: text | null. */
export function summerText(c) {
  const cup = c.nat?.cup, me2 = c.nat?.team; if (!cup || cup.y !== c.year || !me2) return null;
  return cup.win ? `${cupTitle(cup.k)}: ${['OUT IN THE GROUP', 'QUARTER-FINALS', 'SEMI-FINALS', 'RUNNERS-UP', 'WINNERS!'][howFar(cup, me2)]}` : `${cupTitle(cup.k)}: YOUR COUNTRY CALLS YOU`;
}
