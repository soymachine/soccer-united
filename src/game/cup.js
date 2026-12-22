// cup.js — INTERNATIONAL CUP: 32 nations, 8 groups of 4, single-match knockouts
// (round of 16 → final). Pure and deterministic: no DOM, no Math.random, no
// wall clock. Every simulated match draws from its own PRNG stream seeded by
// (cup seed, fixture id), so a user result never changes another fixture's
// simulation and the same seed always gives the same cup.
//
// The cup is plain JSON (serializeCup / loadCup): the team data it needs
// (ratings, starters' numbers, names, positions, shooting, keeping) is copied
// in at creation, so a saved cup replays the same even if teams.json changes.
//
//   const cup = createCup({ teams: teamsJson, userCode: 'ESP' | 'RANDOM', seed });
//   cupStage(cup)          → { key, title, ko, matchday, index } | null (finished)
//   nextUserMatch(cup)     → { id, home, away, round, title, group, knockout, userSide, cond } | null
//                          (U11 cond: the fixture's pitch + weather, conditions.cupConditions(seed, id))
//   recordUserResult(cup, { score:[h,a], pens:[h,a]|null, extraTime?, scorers:[{ team:0|1, num, name, minute, own? }] })
//                          → the user's fixture result goes in; the rest of the round is simulated; advances
//   simulateUserMatch(cup) → the CPU plays the user's match too (then as recordUserResult)
//   simulateToEnd(cup)     → after elimination: simulate every remaining round
//   groupTable(cup, g)     → [{ code, p, w, d, l, gf, ga, gd, pts }] sorted
//   bracket(cup)           → [{ key, title, fixtures:[{ id, home|null, away|null, res|null, winner|null }] }]
//   roundFixtures(cup, i)  → fixtures of round i (default: the last played round)
//   topScorers(cup, n)     → [{ code, num, name, goals }]
//   cupStatus(cup)         → 'playing' | 'eliminated' | 'champion'
//   serializeCup(cup) / loadCup(jsonOrObj) → string / cup | null (version checked)
//   cupPlayers(cup) / setCupPlayers(cup, 1|2) → humans on the user's nation (2 = local co-op;
//                          createCup({ players: 2 }); the key is absent for 1)

import { rand, randInt, seedFrom } from '../engine/math/prng.js';
import { fnv1aString } from '../engine/math/hash.js';
import { exp, clamp } from '../engine/math/dmath.js';
import { cupConditions } from './conditions.js';

export const CUP_VERSION = 1;
export const DEFAULT_FIELD = Object.freeze([
  // Europe (14)
  'GER', 'ITA', 'FRA', 'ENG', 'ESP', 'NED', 'POR', 'CZE', 'SWE', 'CRO', 'UKR', 'SUI', 'POL', 'SCG',
  // South America (5)
  'BRA', 'ARG', 'ECU', 'PAR', 'URU',
  // North & Central America (3)
  'MEX', 'USA', 'CRC',
  // Africa (5)
  'CIV', 'GHA', 'TUN', 'CMR', 'NGA',
  // Asia & Oceania (5)
  'JPN', 'KOR', 'IRN', 'KSA', 'AUS',
]);
export const GROUP_LETTERS = 'ABCDEFGH';
/** Per matchday, the two pairings of group slots [home, away]. */
export const GROUP_FIXTURES = Object.freeze([[[0, 1], [2, 3]], [[0, 2], [3, 1]], [[3, 0], [1, 2]]]);
/** R16: [group of the winner, group of the runner-up]. */
export const R16_PAIRS = Object.freeze([[0, 1], [2, 3], [4, 5], [6, 7], [1, 0], [3, 2], [5, 4], [7, 6]]);
export const ROUND_KEYS = Object.freeze(['G1', 'G2', 'G3', 'R16', 'QF', 'SF', 'F']);
export const ROUND_TITLES = Object.freeze({
  G1: 'GROUP STAGE - MATCHDAY 1', G2: 'GROUP STAGE - MATCHDAY 2', G3: 'GROUP STAGE - MATCHDAY 3',
  R16: 'ROUND OF 16', QF: 'QUARTER-FINALS', SF: 'SEMI-FINALS', F: 'FINAL',
});
export const ROUND_SHORT = Object.freeze({ G1: 'MD1', G2: 'MD2', G3: 'MD3', R16: 'R16', QF: 'QF', SF: 'SF', F: 'FINAL' });
const KO_KEYS = ['R16', 'QF', 'SF', 'F'];
/** Goal-rate slope per rating point (calibrated: strong vs weak ≈ 2.0 vs 0.6 goals). */
export const SIM_K = 0.32;

// ---------------------------------------------------------------------------
// Ratings
// ---------------------------------------------------------------------------
const avg = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : 5);
const st = (p, k) => (typeof p[k] === 'number' ? p[k] : 5);
const r2 = (v) => Math.round(v * 100) / 100;

/** Starting XI of a teams.json team (starters, padded with the first others). */
export function startersOf(team) {
  const ps = team?.players || [];
  const xi = ps.filter((p) => p.starter);
  for (const p of ps) { if (xi.length >= 11) break; if (!xi.includes(p)) xi.push(p); }
  return xi.slice(0, 11);
}

/**
 * Rating indexes (1..10 scale) from the starters' stats:
 * att (forwards' + midfielders' finishing), mid (passing / vision), def (defenders), gk, ovr.
 */
export function teamRating(team) {
  const xi = startersOf(team);
  const by = (pos) => xi.filter((p) => p.pos === pos);
  const fw = by('FW'), mf = by('MF'), df = by('DF'), gk = by('GK');
  const attOf = (p) => 0.4 * st(p, 'shooting') + 0.25 * st(p, 'dribbling') + 0.2 * st(p, 'speed') + 0.15 * st(p, 'heading');
  const att = avg([...fw.map(attOf), ...fw.map(attOf), ...mf.map(attOf)]);
  const mid = avg(mf.map((p) => 0.35 * st(p, 'passing') + 0.25 * st(p, 'vision') + 0.15 * st(p, 'dribbling') + 0.1 * st(p, 'tackling') + 0.15 * st(p, 'endurance')));
  const def = avg(df.map((p) => 0.4 * st(p, 'tackling') + 0.3 * st(p, 'positioning') + 0.15 * st(p, 'heading') + 0.15 * st(p, 'speed')));
  const g = avg(gk.map((p) => 0.7 * st(p, 'keeping') + 0.3 * st(p, 'positioning')));
  const ovr = 0.3 * att + 0.3 * mid + 0.3 * def + 0.1 * g;
  return { att: r2(att), mid: r2(mid), def: r2(def), gk: r2(g), ovr: r2(ovr) };
}
const attackIndex = (r) => r.att * 0.55 + r.mid * 0.45;
const defenceIndex = (r) => r.def * 0.6 + r.mid * 0.25 + r.gk * 0.15;

/** ASCII upper-case for the pixel font (strips accents; unknown symbols dropped). */
export function asciiName(s) {
  return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase()
    .replace(/[^A-Z0-9 .'\-]/g, '').replace(/\s+/g, ' ').trim();
}

/** Compact copy of a team for the cup (ratings + starters for scorers / shoot-outs). */
function cupTeam(t) {
  return {
    code: t.code, name: asciiName(t.name) || t.code, region: t.region || 'EUR', tier: t.tier || 3,
    rating: teamRating(t),
    xi: startersOf(t).map((p) => ({ num: p.num, name: asciiName(p.shortAscii || p.short || p.name) || `NO ${p.num}`,
      pos: p.pos || 'MF', sh: st(p, 'shooting'), kp: st(p, 'keeping') })),
  };
}

// ---------------------------------------------------------------------------
// Field and draw
// ---------------------------------------------------------------------------
/** The 32 codes: DEFAULT_FIELD (missing ones filled by the best others), user team swapped in. */
export function buildField(teamsJson, userCode) {
  const list = teamsJson?.teams || [];
  const byCode = new Map(list.map((t) => [t.code, t]));
  const rating = new Map(list.map((t) => [t.code, teamRating(t).ovr]));
  const field = DEFAULT_FIELD.filter((c) => byCode.has(c));
  if (field.length < 32) {
    const rest = list.filter((t) => !field.includes(t.code)).sort((a, b) => rating.get(b.code) - rating.get(a.code) || (a.code < b.code ? -1 : 1));
    while (field.length < 32 && rest.length) field.push(rest.shift().code);
  }
  if (userCode && byCode.has(userCode) && !field.includes(userCode)) {
    const region = byCode.get(userCode).region;
    const same = field.filter((c) => byCode.get(c).region === region);
    const pool = (same.length ? same : field).slice()
      .sort((a, b) => rating.get(a) - rating.get(b) || (a < b ? -1 : 1));
    field[field.indexOf(pool[0])] = userCode;
  }
  return field;
}

const regionLimit = (r) => (r === 'EUR' ? 2 : 1);
function shuffle(arr, h) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = randInt(h, i + 1); const t = a[i]; a[i] = a[j]; a[j] = t; }
  return a;
}

/** Draw 8 groups of 4 from 4 pots (by rating) with regional limits; h = { rngState }. */
export function drawGroups(codes, teamsByCode, h) {
  const sorted = codes.slice().sort((a, b) => teamsByCode[b].rating.ovr - teamsByCode[a].rating.ovr || (a < b ? -1 : 1));
  const pots = [0, 1, 2, 3].map((p) => sorted.slice(p * 8, p * 8 + 8));
  for (let attempt = 0; attempt < 500; attempt++) {
    const groups = [[], [], [], [], [], [], [], []];
    let ok = true;
    for (let p = 0; p < 4 && ok; p++) {
      for (const code of shuffle(pots[p], h)) {
        const region = teamsByCode[code].region;
        const opts = [];
        for (let g = 0; g < 8; g++) {
          if (groups[g].length !== p) continue;
          const same = groups[g].filter((c) => teamsByCode[c].region === region).length;
          if (same < regionLimit(region)) opts.push(g);
        }
        if (!opts.length) { ok = false; break; }
        groups[opts[randInt(h, opts.length)]].push(code);
      }
    }
    if (ok) return groups;
  }
  const groups = [[], [], [], [], [], [], [], []];   // fallback: no regional limits
  for (const pot of pots) shuffle(pot, h).forEach((c, i) => groups[i].push(c));
  return groups;
}

// ---------------------------------------------------------------------------
// Creation
// ---------------------------------------------------------------------------
/** New cup. userCode 'RANDOM' (or unknown) picks a team deterministically from the seed. */
export function createCup({ teams, userCode = 'RANDOM', seed = 1, players = 1 }) {
  const list = teams?.teams || [];
  if (list.length < 32) throw new Error('cup: needs at least 32 teams');
  seed = seedFrom(seed);
  const h = { rngState: seed };
  let user = String(userCode || 'RANDOM').toUpperCase();
  if (!list.some((t) => t.code === user)) user = list[randInt(h, list.length)].code;
  const field = buildField(teams, user);
  const byCode = {};
  for (const c of field) byCode[c] = cupTeam(list.find((t) => t.code === c));
  const groups = drawGroups(field, byCode, h);
  let off = 0;
  for (const c of field) off += attackIndex(byCode[c].rating) - defenceIndex(byCode[c].rating);
  const cup = {
    v: CUP_VERSION, seed, user, teams: byCode, groups, offset: r2(off / field.length),
    rounds: [], cur: 0, status: 'playing', out: null, champion: null, finished: false,
  };
  if (players === 2) cup.players = 2;     // co-op cup (local 2 players); absent = 1 player (old saves)
  setCupSquad(cup, list.find((t) => t.code === user));   // U15: squad condition (fatigue, injuries, form)
  GROUP_FIXTURES.forEach((md, m) => {
    const fixtures = [];
    groups.forEach((g, gi) => md.forEach(([a, b], k) => fixtures.push({ id: `G${m + 1}${GROUP_LETTERS[gi]}${k}`, group: gi, home: g[a], away: g[b], res: null })));
    cup.rounds.push({ key: `G${m + 1}`, ko: false, fixtures });
  });
  return cup;
}

// ---------------------------------------------------------------------------
// Results and standings
// ---------------------------------------------------------------------------
/** Winner code of a played fixture (null for a group draw / not played). */
export function winnerOf(f) {
  const r = f?.res; if (!r) return null;
  if (r.score[0] !== r.score[1]) return r.score[0] > r.score[1] ? f.home : f.away;
  if (r.pens) return r.pens[0] > r.pens[1] ? f.home : f.away;
  return null;
}
export function loserOf(f) { const w = winnerOf(f); return w == null ? null : w === f.home ? f.away : f.home; }

function groupFixtures(cup, g) {
  const out = [];
  for (const r of cup.rounds) if (!r.ko) for (const f of r.fixtures) if (f.group === g) out.push(f);
  return out;
}
export function groupOf(cup, code) { return cup.groups.findIndex((g) => g.includes(code)); }

/** Sorted table: points, goal difference, goals for, head-to-head points, rating, code. */
export function groupTable(cup, g) {
  const rows = {};
  for (const c of cup.groups[g]) rows[c] = { code: c, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0 };
  const fx = groupFixtures(cup, g);
  for (const f of fx) {
    if (!f.res) continue;
    const a = rows[f.home], b = rows[f.away], [x, y] = f.res.score;
    a.p++; b.p++; a.gf += x; a.ga += y; b.gf += y; b.ga += x;
    if (x > y) { a.w++; b.l++; a.pts += 3; } else if (x < y) { b.w++; a.l++; b.pts += 3; } else { a.d++; b.d++; a.pts++; b.pts++; }
  }
  const list = Object.values(rows);
  for (const r of list) r.gd = r.gf - r.ga;
  const h2h = (x, y) => {
    let p = 0;
    for (const f of fx) {
      if (!f.res) continue;
      const [a, b] = f.res.score;
      if (f.home === x && f.away === y) p += a > b ? 3 : a === b ? 1 : 0;
      else if (f.home === y && f.away === x) p += b > a ? 3 : a === b ? 1 : 0;
    }
    return p;
  };
  list.sort((a, b) => (b.pts - a.pts) || (b.gd - a.gd) || (b.gf - a.gf)
    || (h2h(b.code, a.code) - h2h(a.code, b.code))
    || (cup.teams[b.code].rating.ovr - cup.teams[a.code].rating.ovr) || (a.code < b.code ? -1 : 1));
  return list;
}

// ---------------------------------------------------------------------------
// Match simulation (Poisson goals; knockouts: extra time, then penalties)
// ---------------------------------------------------------------------------
/** Expected goals of attacker ratings rA vs defender ratings rD. */
export function expectedGoals(cup, rA, rD) {
  const x = attackIndex(rA) - defenceIndex(rD) - (cup.offset || 0);
  return clamp(1.25 * exp(SIM_K * x), 0.15, 5);
}
function poisson(lambda, h) {
  const L = exp(-lambda);
  let k = 0, p = 1;
  do { k++; p *= rand(h); } while (p > L && k < 20);
  return k - 1;
}
const POS_W = { GK: 0, DF: 0.35, MF: 1.2, FW: 3.6 };
function pickScorer(team, h) {
  const ws = team.xi.map((p) => (POS_W[p.pos] ?? 1) * p.sh * p.sh);
  let tot = 0; for (const w of ws) tot += w;
  let x = rand(h) * tot;
  for (let i = 0; i < ws.length; i++) { x -= ws[i]; if (x < 0) return team.xi[i]; }
  return team.xi[team.xi.length - 1];
}
function addGoals(res, n, side, team, m0, m1, h) {
  for (let i = 0; i < n; i++) {
    const p = pickScorer(team, h);
    res.scorers.push({ team: side, num: p.num, name: p.name, minute: m0 + randInt(h, m1 - m0 + 1) });
  }
}
function shootout(th, ta, h) {
  const takers = (t) => t.xi.filter((p) => p.pos !== 'GK').sort((a, b) => b.sh - a.sh || a.num - b.num);
  const keeper = (t) => t.xi.find((p) => p.pos === 'GK') || t.xi[0];
  const kh = takers(th), ka = takers(ta), gh = keeper(th), ga = keeper(ta);
  const kick = (p, g) => rand(h) < clamp(0.75 + (p.sh - g.kp) * 0.025, 0.55, 0.92);
  let a = 0, b = 0, i = 0;
  for (; i < 5; i++) {
    if (kick(kh[i % kh.length], ga)) a++;
    if (a > b + (5 - i) || b > a + (4 - i)) { i++; break; }
    if (kick(ka[i % ka.length], gh)) b++;
    if (a > b + (4 - i) || b > a + (4 - i)) { i++; break; }
  }
  while (a === b) {
    if (kick(kh[i % kh.length], ga)) a++;
    if (kick(ka[i % ka.length], gh)) b++;
    i++;
  }
  return [a, b];
}

/** Simulate one fixture (pure in (cup.seed, fixture id, teams)). */
export function simulateFixture(cup, f, ko) {
  const h = { rngState: seedFrom(`${cup.seed}:${f.id}:${f.home}:${f.away}`) };
  const th = cup.teams[f.home], ta = cup.teams[f.away];
  const lh = expectedGoals(cup, th.rating, ta.rating), la = expectedGoals(cup, ta.rating, th.rating);
  const res = { score: [poisson(lh, h), poisson(la, h)], et: false, pens: null, scorers: [], sim: true };
  addGoals(res, res.score[0], 0, th, 1, 90, h);
  addGoals(res, res.score[1], 1, ta, 1, 90, h);
  if (ko && res.score[0] === res.score[1]) {
    res.et = true;
    const eh = poisson(lh / 3, h), ea = poisson(la / 3, h);
    res.score[0] += eh; res.score[1] += ea;
    addGoals(res, eh, 0, th, 91, 120, h);
    addGoals(res, ea, 1, ta, 91, 120, h);
    if (res.score[0] === res.score[1]) res.pens = shootout(th, ta, h);
  }
  res.scorers.sort((a, b) => a.minute - b.minute || a.team - b.team);
  return res;
}

// ---------------------------------------------------------------------------
// Flow
// ---------------------------------------------------------------------------
export function currentRound(cup) { return cup.finished ? null : cup.rounds[cup.cur] || null; }

/** { key, title, ko, matchday (1..3 | 0), index } of the round to play, null when finished. */
export function cupStage(cup) {
  const r = currentRound(cup);
  if (!r) return null;
  return { key: r.key, title: ROUND_TITLES[r.key], ko: r.ko, matchday: r.ko ? 0 : Number(r.key[1]), index: cup.cur };
}

function userFixture(cup) {
  const r = currentRound(cup);
  if (!r || cup.status !== 'playing') return null;
  return r.fixtures.find((f) => f.home === cup.user || f.away === cup.user) || null;
}

/** The user's next match, or null (eliminated, champion, finished). */
export function nextUserMatch(cup) {
  const f = userFixture(cup);
  if (!f) return null;
  const r = currentRound(cup);
  return { id: f.id, home: f.home, away: f.away, round: r.key, title: ROUND_TITLES[r.key], group: r.ko ? null : f.group, knockout: r.ko, userSide: f.home === cup.user ? 0 : 1,
    cond: cupConditions(cup.seed, f.id) };   // U11: the fixture's random pitch + weather (pure in seed and id)
}

function cleanResult(cup, f, r, ko) {
  const score = [Math.max(0, r.score?.[0] | 0), Math.max(0, r.score?.[1] | 0)];
  let pens = ko && score[0] === score[1] && Array.isArray(r.pens) ? [r.pens[0] | 0, r.pens[1] | 0] : null;
  if (ko && score[0] === score[1] && (!pens || pens[0] === pens[1])) {
    // a knockout needs a winner: a draw the match did not settle (an engine without
    // shoot-outs) goes to a simulated shoot-out (deterministic per fixture)
    pens = shootout(cup.teams[f.home], cup.teams[f.away], { rngState: seedFrom(`${cup.seed}:${f.id}:pens`) });
  }
  // scorers: at most score[t] per team (shoot-out kicks never count)
  const cnt = [0, 0], scorers = [];
  for (const s of r.scorers || []) {
    const t = s.team ? 1 : 0;
    if (cnt[t] >= score[t]) continue;
    cnt[t]++;
    scorers.push({ team: t, num: s.num | 0, name: asciiName(s.name) || '', minute: Math.max(1, s.minute | 0), ...(s.own ? { own: true } : {}) });
  }
  return { score, et: !!(r.extraTime ?? r.et) || !!pens, pens, scorers, user: true };
}

/** Record the user's result ({ score, pens, scorers }), simulate the rest of the round, advance. */
export function recordUserResult(cup, result) {
  const f = userFixture(cup);
  if (!f) throw new Error('cup: no user match to record');
  const r = currentRound(cup);
  f.res = cleanResult(cup, f, result || {}, r.ko);
  updateCondition(cup, f, f.res, Array.isArray(result?.played) ? result.played : null);   // U15
  completeRound(cup);
  return cup;
}

/** The CPU plays the user's match too (SIMULATE MATCH). */
export function simulateUserMatch(cup) {
  const f = userFixture(cup);
  if (!f) throw new Error('cup: no user match to simulate');
  completeRound(cup);
  updateCondition(cup, f, f.res, null);   // U15: the starters played it
  return cup;
}

function completeRound(cup) {
  const r = currentRound(cup);
  if (!r) return;
  for (const f of r.fixtures) if (!f.res) f.res = simulateFixture(cup, f, r.ko);
  advance(cup);
}

function advance(cup) {
  const r = currentRound(cup), u = cup.user;
  if (cup.status === 'playing') {
    if (r.key === 'G3') {
      const t = groupTable(cup, groupOf(cup, u));
      if (t[0].code !== u && t[1].code !== u) { cup.status = 'eliminated'; cup.out = 'G3'; }
    } else if (r.ko) {
      const f = r.fixtures.find((x) => x.home === u || x.away === u);
      if (f && winnerOf(f) !== u) { cup.status = 'eliminated'; cup.out = r.key; }
      else if (f && r.key === 'F') cup.status = 'champion';
    }
  }
  if (r.key === 'F') { cup.champion = winnerOf(r.fixtures[0]); cup.finished = true; return; }
  const next = r.key === 'G3' ? 'R16' : r.ko ? KO_KEYS[KO_KEYS.indexOf(r.key) + 1] : null;
  if (next) cup.rounds.push(buildKnockout(cup, next));
  cup.cur++;
}

function buildKnockout(cup, key) {
  const fixtures = [];
  if (key === 'R16') {
    const t = [0, 1, 2, 3, 4, 5, 6, 7].map((g) => groupTable(cup, g));
    R16_PAIRS.forEach(([a, b], i) => fixtures.push({ id: `R16-${i}`, home: t[a][0].code, away: t[b][1].code, res: null,
      label: `1${GROUP_LETTERS[a]}-2${GROUP_LETTERS[b]}` }));
  } else {
    const prev = cup.rounds[cup.rounds.length - 1].fixtures;
    for (let i = 0; i < prev.length; i += 2) fixtures.push({ id: `${key}-${i >> 1}`, home: winnerOf(prev[i]), away: winnerOf(prev[i + 1]), res: null });
  }
  return { key, ko: true, fixtures };
}

/** After elimination (or any time): simulate every remaining round to see the champion. */
export function simulateToEnd(cup) {
  let guard = 0;
  while (!cup.finished && guard++ < 10) {
    const f = userFixture(cup);
    if (f) simulateUserMatch(cup); else completeRound(cup);
  }
  return cup;
}

/** 'playing' | 'eliminated' | 'champion'. */
export function cupStatus(cup) { return cup.status; }

/** Fixtures of round i (default: the last completed round). */
export function roundFixtures(cup, i = null) {
  const k = i ?? (cup.finished ? cup.rounds.length - 1 : cup.cur - 1);
  return cup.rounds[k]?.fixtures || [];
}

/** Knockout tree R16 → F; rounds not drawn yet have null teams. */
export function bracket(cup) {
  const sizes = { R16: 8, QF: 4, SF: 2, F: 1 };
  return KO_KEYS.map((key) => {
    const r = cup.rounds.find((x) => x.key === key);
    const fixtures = r ? r.fixtures.map((f) => ({ id: f.id, home: f.home, away: f.away, res: f.res, winner: winnerOf(f), label: f.label || null }))
      : Array.from({ length: sizes[key] }, (_, i) => ({ id: `${key}-${i}`, home: null, away: null, res: null, winner: null, label: null }));
    return { key, title: ROUND_TITLES[key], fixtures };
  });
}

/** Leading scorers (own goals excluded). */
export function topScorers(cup, n = 10) {
  const map = new Map();
  for (const r of cup.rounds) for (const f of r.fixtures) {
    if (!f.res) continue;
    for (const s of f.res.scorers) {
      if (s.own) continue;
      const code = s.team ? f.away : f.home, k = `${code}|${s.num}|${s.name}`;
      const e = map.get(k) || { code, num: s.num, name: s.name, goals: 0 };
      e.goals++; map.set(k, e);
    }
  }
  return [...map.values()].sort((a, b) => b.goals - a.goals || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) || (a.code < b.code ? -1 : 1)).slice(0, n);
}

/** The user's fixtures so far (played and next) with their round keys. */
export function userFixtures(cup) {
  const out = [];
  for (const r of cup.rounds) for (const f of r.fixtures) if (f.home === cup.user || f.away === cup.user) out.push({ key: r.key, f });
  return out;
}

// ---------------------------------------------------------------------------
// Save / load
// ---------------------------------------------------------------------------
export function serializeCup(cup) { return JSON.stringify(cup); }
/** Human players of the cup: 1, or 2 (local co-op: P1 and P2 both play the user's nation). */
export function cupPlayers(cup) { return cup?.players === 2 ? 2 : 1; }
/** Set the cup's players (1 / 2); the key is absent for 1 so 1-player saves and hashes stay as they were. */
export function setCupPlayers(cup, n) { if (n === 2) cup.players = 2; else delete cup.players; return cup; }
/** Parse + validate a saved cup; null when missing, corrupt or another version. */
export function loadCup(src) {
  try {
    const c = typeof src === 'string' ? JSON.parse(src) : src;
    if (!c || c.v !== CUP_VERSION || !Array.isArray(c.groups) || c.groups.length !== 8 || !Array.isArray(c.rounds)
      || !c.teams || !c.teams[c.user] || typeof c.cur !== 'number') return null;
    return c;
  } catch { return null; }
}
/** Short checksum of a cup (tests / QA). */
export function cupHash(cup) { return fnv1aString(serializeCup(cup)); }

// ---------------------------------------------------------------------------
// U15 (owner): squad condition of the user's nation through the cup — accumulated
// fatigue, injuries and form. Pure and deterministic (hash streams of the cup seed,
// the fixture id and the shirt number). Stored in cup.cond = { [num]: { fat, inj, form } }
// (fat 0..1 accumulated fatigue, inj = matches still out, form −2..+2); created lazily
// (old saves have none). cup.news = lines about the last match (injuries, form).
// ---------------------------------------------------------------------------
export const FORM_LABELS = Object.freeze({ '-2': 'VERY POOR', '-1': 'POOR', 0: 'NORMAL', 1: 'GOOD', 2: 'EXCELLENT' });
/** Stats moved by form (±1 on every one at |form| 2, on every other one at |form| 1). */
const FORM_STATS = ['speed', 'shooting', 'passing', 'tackling', 'keeping', 'endurance', 'positioning', 'vision', 'heading', 'dribbling'];
const COND = Object.freeze({
  restPlayed: 0.45, restIdle: 0.3,       // fatigue kept after a match: played / did not play
  fatBase: 0.22, fatTired: 0.55,          // fatigue added by a full match: base + tired × (1 − stamina at the end)
  injBase: 0.025, injFat: 0.09,           // injury chance per match played: base + fatigue × injFat
  injMax: 3,                              // matches out: 1..injMax
  formWin: 0.12, formGoal: 0.3, formLoss: 0.12, formIdle: 0.1, formDrift: 0.15,
});

function condRand(cup, key) { const h = { rngState: seedFrom(`${cup.seed}:cond:${key}`) }; return rand(h); }

/** The user's condition table, created on first use from the squad numbers `nums` (initial form by seed). */
export function ensureCond(cup, nums) {
  if (!cup.cond) cup.cond = {};
  for (const n of nums || []) {
    if (cup.cond[n]) continue;
    const r = condRand(cup, `form0:${n}`);
    const form = r < 0.08 ? -2 : r < 0.27 ? -1 : r < 0.73 ? 0 : r < 0.92 ? 1 : 2;
    cup.cond[n] = { fat: 0, inj: 0, form };
  }
  return cup.cond;
}

/**
 * U73 (owner): a red card keeps the player out of the next match. `sus` = matches still to miss in his condition
 * record (absent = none, so old saves read as before). Call once per match for every squad player: serves a ban, then
 * notes a new one. Returns true when he was sent off now.
 */
export function serveBan(c, red) {
  if (c.sus > 0) c.sus--;
  if (red) c.sus = RED_BAN;
  if (!c.sus) delete c.sus;
  return !!red;
}
const RED_BAN = 1;
export const redNews = (name) => `${name} SENT OFF - MISSES THE NEXT MATCH`;
/** STATUS text of a squad player ('' = he can play): `n` matches out, `sus` = through a red card. */
export const outText = (n, sus) => (n > 0 ? `${sus ? 'BAN' : 'INJ'} ${n}` : '');

/** Condition of shirt number `num` of the user's nation ({ fat, inj, form }; fit and normal if unknown). */
export function cupCondition(cup, num) { return cup?.cond?.[num] || { fat: 0, inj: 0, form: 0 }; }

/**
 * A copy of teams.json team `team` with the cup condition applied (only the user's nation; other
 * teams are returned as they are): form ±1 on the stats (FORM_STATS: all at |form| 2, every other one
 * at |form| 1), fatigue −round(3·fat) endurance and −1 speed above 0.5, clamped 1..10. Every player
 * gets cupForm / cupFat / cupInj (matches out: injured players cannot be picked: the SQUAD screen locks them).
 * U73: a player banned after a red card counts as out too (cupInj, with cupSus: true).
 */
export function applyCupCondition(cup, team) {
  if (!cup || !team || team.code !== cup.user) return team;
  ensureCond(cup, (team.players || []).map((p) => p.num));
  const players = team.players.map((p) => {
    const c = cupCondition(cup, p.num), q = { ...p, cupForm: c.form, cupFat: r2(c.fat), cupInj: Math.max(c.inj, c.sus | 0) };
    if ((c.sus | 0) > c.inj) q.cupSus = true;
    if (c.form !== 0) {
      const s = c.form > 0 ? 1 : -1, every = Math.abs(c.form) >= 2 ? 1 : 2;
      FORM_STATS.forEach((k, i) => { if (typeof q[k] === 'number' && i % every === 0) q[k] = clamp(q[k] + s, 1, 10); });
    }
    if (c.fat > 0) {
      if (typeof q.endurance === 'number') q.endurance = clamp(q.endurance - Math.round(3 * c.fat), 1, 10);
      if (typeof q.speed === 'number' && c.fat > 0.5) q.speed = clamp(q.speed - 1, 1, 10);
    }
    return q;
  });
  // injured starters drop to the bench: the fittest bench player of the same position takes the place
  const out = players.filter((p) => p.starter && p.cupInj > 0);
  for (const p of out) {
    const sub = players.filter((q) => !q.starter && !(q.cupInj > 0) && q.pos === p.pos)
      .sort((a, b) => (a.cupFat - b.cupFat) || (a.num - b.num))[0]
      || players.filter((q) => !q.starter && !(q.cupInj > 0) && q.pos !== 'GK' && p.pos !== 'GK').sort((a, b) => a.cupFat - b.cupFat || a.num - b.num)[0];
    if (!sub) continue;
    sub.starter = true; p.starter = false;
    if (p.role) sub.role = p.role;
    // keep the slot order: the sub takes the injured player's place in the list
    const i = players.indexOf(p), j = players.indexOf(sub);
    players[i] = sub; players[j] = p;
  }
  return { ...team, players };
}

/**
 * After a user match (fixture f, the user's side `side`, result r): fatigue, injuries, form.
 * played = [{ num, frac (0..1 of the match), sta (stamina at the end 0..1) }]; null = a simulated match
 * (the starters play it all and end at 0.75).
 */
export function updateCondition(cup, f, r, played, squadNums) {
  const nums = squadNums && squadNums.length ? squadNums : Object.keys(cup.cond || {}).map(Number);
  ensureCond(cup, nums);
  const side = f.home === cup.user ? 0 : 1;
  const goals = new Map();
  for (const s of r?.scorers || []) if (s.team === side && !s.own) goals.set(s.num, (goals.get(s.num) || 0) + 1);
  const gf = r?.score?.[side] ?? 0, ga = r?.score?.[1 - side] ?? 0;
  const win = gf > ga || (gf === ga && r?.pens && r.pens[side] > r.pens[1 - side]), loss = !win && gf < ga;
  const pl = new Map();
  if (played) for (const p of played) pl.set(p.num, p);
  else for (const p of cup.teams[cup.user]?.xi || []) if (!(cup.cond[p.num]?.inj > 0) && !(cup.cond[p.num]?.sus > 0)) pl.set(p.num, { num: p.num, frac: 1, sta: 0.75 });
  const news = [];
  const nameOf = (n) => cup.squadNames?.[n] || `NO ${n}`;
  for (const n of nums) {
    const c = cup.cond[n];
    const was = c.inj;
    if (c.inj > 0) c.inj--;
    const p = pl.get(n), k = `${f.id}:${n}`;
    if (serveBan(c, p?.red)) news.push(redNews(nameOf(n)));   // U73
    if (p && p.frac > 0) {
      c.fat = clamp(c.fat * COND.restPlayed + p.frac * (COND.fatBase + COND.fatTired * (1 - clamp(p.sta ?? 0.75, 0, 1))), 0, 1);
      if (was === 0 && (p.live ? !!p.inj : condRand(cup, `inj:${k}`) < (COND.injBase + COND.injFat * c.fat) * p.frac)) {
        c.inj = 1 + Math.floor(condRand(cup, `injn:${k}`) * COND.injMax);
        news.push(`${nameOf(n)} INJURED - OUT ${c.inj} MATCH${c.inj > 1 ? 'ES' : ''}`);
      }
    } else c.fat = r2(c.fat * COND.restIdle);
    c.fat = r2(c.fat);
    // form: up after a goal / a win, down after a loss / sitting out; a pull back toward normal
    const g = goals.get(n) || 0, rf = condRand(cup, `form:${k}`);
    let up = 0, down = 0;
    if (p && p.frac > 0) { up = COND.formWin * (win ? 1 : 0) + COND.formGoal * Math.min(2, g); down = COND.formLoss * (loss ? 1 : 0); }
    else down = COND.formIdle;
    if (c.form > 0) down += COND.formDrift; else if (c.form < 0) up += COND.formDrift;
    const old = c.form;
    if (rf < up) c.form = Math.min(2, c.form + 1);
    else if (rf < up + down) c.form = Math.max(-2, c.form - 1);
    if (c.form !== old && Math.abs(c.form) === 2) news.push(`${nameOf(n)} ${c.form > 0 ? 'IN TOP FORM' : 'OUT OF FORM'}`);
  }
  cup.news = news;
  return cup.cond;
}

/** Remember the user's squad (numbers and names) for the condition table and its news lines. */
export function setCupSquad(cup, team) {
  if (!cup || !team || team.code !== cup.user) return;
  cup.squadNames = {};
  for (const p of team.players || []) cup.squadNames[p.num] = asciiName(p.shortAscii || p.short || p.name) || `NO ${p.num}`;
  ensureCond(cup, (team.players || []).map((p) => p.num));
}
