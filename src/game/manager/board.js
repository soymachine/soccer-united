// manager/board.js — U19 M3 (stream F): the board (docs/design/MANAGER-M3.md §6). Pure and
// deterministic: no DOM, no Math.random, no clock.
//
//   boardGoalFor(c, world)                  → 'title' | 'top' | 'mid' | 'safe' | 'up'  (M2 season.js rule)
//   goalLine(goal, n, league)               → the worst league position that meets the goal
//   initBoard(c, world, { carryFrom? })     → c.board (carryFrom = the previous season's c.board)
//   expectedPoints(c, world, fixture)       → points the board expects from the user's fixture
//   boardAfterMatch(c, world, { fixture, res }) → { conf, news:[], sacked? }   (mutates c.board)
//   boardSeasonEnd(c, world, summary)       → { verdict, conf, met, sacked? }   (mutates c.board)
//   newSeasonBoard(c, world)                → { goal, budget:{ wage, transfer } }
//
// c.board = { conf 0..100, goal, warn 0|1|2, games (user league matches managed, whole career),
//             sacked?: { md, season, reason }, last?: { season, verdict, met, conf }, msgs: [...] }

import { clamp, exp } from '../../engine/math/dmath.js';
import { buildTeam } from './squad.js';
import { strengthOf, leagueNorm, expected } from './quicksim.js';
import { tableBefore, wageBill, seasonBudget } from './finance.js';

/** Board constants (D-U19-F-3). */
export const BOARD = Object.freeze({
  startConf: 60,                 // a new manager
  carryMid: 50, carryK: 0.5, carryMet: 10,   // next season: 50 + 0.5·(conf − 50) + 10 if the goal was met
  resK: 9,                       // conf per (points − expected points) / winPoints
  posFrom: 0.25,                 // table term from 1/4 of the season
  posK: 0.15, posLo: -0.8, posHi: 0.8,       // per place above (+) / below (−) the goal line, per match, clamped
  drift: 0.02, driftTo: 55,     // per match, confidence drifts back toward 55 (a run of bad luck fades)
  debt: 0.5, overBudget: 0.5,    // per match while the balance is negative / the wage bill is over budget
  warn1: 40, warn2: 25, warnReset: 50,   // news thresholds; warnings re-arm once conf is back to 50
  sackConf: 15, sackFrom: 1 / 3, firstGames: 6,
  sackSlack: 2,                  // mid-season: kept while within 2 places of the goal line (not for 'safe'; D-U19-O-1)
  // season end
  endMet: 8, endDelight: 15, endNear: 0, endMiss: -10, endBad: -20,
  sackEndConf: 35, sackEndPlaces: 6, nearPlaces: 3,
  msgMax: 12,
});
export const GOAL_TEXT = Object.freeze({ title: 'WIN THE LEAGUE', top: 'A TOP-FOUR FINISH', mid: 'A TOP-HALF FINISH', safe: 'AVOID RELEGATION', up: 'PROMOTION' });
export const VERDICT_TEXT = Object.freeze({
  delighted: 'THE BOARD IS DELIGHTED', pleased: 'THE BOARD IS PLEASED', satisfied: 'THE BOARD IS SATISFIED',
  disappointed: 'THE BOARD IS DISAPPOINTED', sacked: 'YOU HAVE BEEN SACKED',
});

// ---------------------------------------------------------------------------
// Strength (the same cache key and value as season.js `strength`)
// ---------------------------------------------------------------------------
function strength(c, world, id) {
  const key = `${id}:${c.codes[id]}`;
  world.cache.str = world.cache.str || new Map();
  let s = world.cache.str.get(key);
  if (!s) { s = strengthOf(buildTeam(world, id, c.codes[id])); world.cache.str.set(key, s); }
  return s;
}
function norm(c, world, l) {
  world.cache.norm = world.cache.norm || new Map();
  const key = `${l.id}:${l.clubs.join(',')}`;
  let n = world.cache.norm.get(key);
  if (!n) { n = leagueNorm(l.clubs.map((id) => strength(c, world, id))); world.cache.norm.set(key, n); }
  return n;
}
const userLeague = (c) => c.leagues.find((l) => l.id === c.user.league);

/**
 * The club's strength rank in its league (season.js M2 boardGoal), except that the weaker half of
 * a second division is asked to 'safe' (a quiet season) instead of 'mid' (D-U19-F-4).
 */
export function boardGoalFor(c, world) {
  const l = userLeague(c), ld = world.leagueById.get(l.id);
  const rank = l.clubs.slice().sort((x, y) => strength(c, world, y).ovr - strength(c, world, x).ovr || (x < y ? -1 : 1)).indexOf(c.user.club);
  const n = l.clubs.length;
  if (ld.tier > 1) return rank < Math.max(3, ld.promote || 3) ? 'up' : rank < n / 2 ? 'mid' : 'safe';
  return rank < 2 ? 'title' : rank < 5 ? 'top' : rank < n / 2 ? 'mid' : 'safe';
}
/** Worst final position (1-based) that meets `goal` in a league of n clubs (season.js goalMet). */
export function goalLine(goal, n, ld) {
  switch (goal) {
    case 'title': return 1;
    case 'top': return 4;
    case 'mid': return Math.floor(n / 2);
    case 'up': return ld?.promote || 3;
    default: return n - Math.max(ld?.relegate || 0, 3);   // a second division (no drop) still has a bottom three
  }
}
/** The goal as a news line; a second division's 'safe' reads as the bottom three. */
export function goalTextFor(goal, ld) {
  return goal === 'safe' && !(ld?.relegate > 0) ? 'STAY OUT OF THE BOTTOM THREE' : GOAL_TEXT[goal] || '';
}

// ---------------------------------------------------------------------------
// Start / carry-over
// ---------------------------------------------------------------------------
export function carryConf(prev) {
  if (!prev) return BOARD.startConf;
  const conf = BOARD.carryMid + BOARD.carryK * ((prev.conf ?? 50) - BOARD.carryMid) + (prev.last?.met ? BOARD.carryMet : 0);
  return clamp(Math.round(conf), 0, 100);
}
export function initBoard(c, world, { carryFrom = null } = {}) {
  c.board = {
    conf: carryConf(carryFrom), goal: boardGoalFor(c, world), warn: 0, games: carryFrom?.games ?? 0,
    ...(carryFrom?.last ? { last: carryFrom.last } : {}), msgs: [],
  };
  return c.board;
}
/** Next season's goal and budgets (call on the new season's career, after initFinance). */
export function newSeasonBoard(c, world) {
  return { goal: boardGoalFor(c, world), budget: seasonBudget(c, world) };
}

// ---------------------------------------------------------------------------
// After each user match
// ---------------------------------------------------------------------------
function poissonP(l, k) { let p = exp(-l); for (let i = 1; i <= k; i++) p *= l / i; return p; }
/** { win, draw, loss } probabilities for the user from the quick engine's expected goals. */
export function outcomeProbs(c, world, fixture) {
  const l = c.leagues.find((x) => x.id === fixture.league);
  const [lh, la] = expected(strength(c, world, fixture.home), strength(c, world, fixture.away), norm(c, world, l));
  let hw = 0, d = 0, aw = 0;
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) {
    const p = poissonP(lh, i) * poissonP(la, j);
    if (i > j) hw += p; else if (i === j) d += p; else aw += p;
  }
  const t = hw + d + aw;
  return fixture.userSide ? { win: aw / t, draw: d / t, loss: hw / t } : { win: hw / t, draw: d / t, loss: aw / t };
}
export function expectedPoints(c, world, fixture) {
  const wp = world.leagueById.get(fixture.league)?.winPoints ?? 2, o = outcomeProbs(c, world, fixture);
  return wp * o.win + o.draw;
}
function userPlayed(c) {
  const l = userLeague(c);
  let n = 0;
  for (let r = 0; r < l.rounds.length; r++) {
    const k = l.rounds[r].findIndex(([x, y]) => l.clubs[x] === c.user.club || l.clubs[y] === c.user.club);
    if (k >= 0 && l.res[r][k]) n++;
  }
  return n;
}
function msg(c, t) { c.board.msgs.unshift({ season: c.season, md: c.md | 0, t }); if (c.board.msgs.length > BOARD.msgMax) c.board.msgs.length = BOARD.msgMax; }

/**
 * Call once after the user's fixture is stored (res = the league result { s:[h,a] }), with the
 * fixture as nextUserFixture returned it before the match. Mutates c.board.
 */
export function boardAfterMatch(c, world, { fixture, res }) {
  const b = c.board, K = BOARD, news = [];
  if (b.sacked) return { conf: b.conf, news, sacked: b.sacked };
  const ld = world.leagueById.get(fixture.league), wp = ld?.winPoints ?? 2, l = userLeague(c), n = l.clubs.length, R = l.rounds.length;
  const gf = res.s[fixture.userSide], ga = res.s[1 - fixture.userSide];
  const pts = gf > ga ? wp : gf === ga ? 1 : 0;
  let d = K.resK * (pts - expectedPoints(c, world, fixture)) / wp + K.drift * (K.driftTo - b.conf);
  const played = userPlayed(c);
  const tab = tableBefore(c, world, l.id), pos = tab.findIndex((x) => x.club === c.user.club) + 1, line = goalLine(b.goal, n, ld);
  if (played >= Math.ceil(R * K.posFrom)) d += clamp(K.posK * (line - pos), K.posLo, K.posHi);
  if (c.fin) {
    if (c.fin.bal < 0) d -= K.debt;
    if (c.fin.budget?.wage && wageBill(c, world) > c.fin.budget.wage) d -= K.overBudget;
  }
  b.conf = clamp(Math.round(10 * (b.conf + d)) / 10, 0, 100);
  b.games = (b.games | 0) + 1;
  const warn = b.conf < K.warn2 ? 2 : b.conf < K.warn1 ? 1 : 0;
  if (warn > b.warn) { const t = warn === 2 ? 'FINAL WARNING FROM THE BOARD' : 'THE BOARD IS CONCERNED'; news.push(t); msg(c, t); b.warn = warn; }
  else if (b.conf >= K.warnReset) b.warn = 0;
  // sacked mid-season: confidence under 15, at least 1/3 of the season played, not in the first
  // 6 matches of the career, and the club is more than sackSlack places under its goal line
  // (a title challenger 2nd or 3rd is kept; 'safe' has no slack)
  if (b.conf < K.sackConf && played >= Math.ceil(R * K.sackFrom) && b.games > K.firstGames && pos > line + (b.goal === 'safe' ? 0 : K.sackSlack)) {
    b.sacked = { md: c.md | 0, season: c.season, reason: 'results' };
    news.push('YOU HAVE BEEN SACKED'); msg(c, 'YOU HAVE BEEN SACKED');
  }
  return { conf: b.conf, news, ...(b.sacked ? { sacked: b.sacked } : {}) };
}

// ---------------------------------------------------------------------------
// Season end
// ---------------------------------------------------------------------------
/** summary = season.js seasonSummary(c, world). Mutates c.board (conf, last, sacked?). */
export function boardSeasonEnd(c, world, summary) {
  const b = c.board, K = BOARD, u = summary.user, ld = world.leagueById.get(c.user.league), n = userLeague(c).clubs.length;
  const line = goalLine(b.goal, n, ld), under = u.pos - line;   // > 0: places below the line
  const met = b.goal === 'up' ? !!u.promoted : u.pos <= line && !u.relegated;
  let verdict, d;
  // delighted: the next goal up was reached too (safe → top half, mid → top four, top → title,
  // promotion → the second-division title), or promoted without being asked to
  const nextUp = { safe: 'mid', mid: 'top', top: 'title', title: 'title', up: 'title' }[b.goal] || 'title';
  const beyond = u.pos <= goalLine(nextUp, n, ld) || (b.goal !== 'up' && !!u.promoted);
  if (met && beyond) { verdict = 'delighted'; d = K.endDelight; }
  else if (met) { verdict = 'pleased'; d = K.endMet; }
  else if (!u.relegated && under <= K.nearPlaces) { verdict = 'satisfied'; d = K.endNear; }
  else { verdict = 'disappointed'; d = under > K.sackEndPlaces || u.relegated ? K.endBad : K.endMiss; }
  b.conf = clamp(Math.round(b.conf + d), 0, 100);
  const badMiss = (u.relegated && b.goal !== 'safe') || under > K.sackEndPlaces;
  if (!b.sacked && ((badMiss && b.conf < K.sackEndConf) || b.conf < K.sackConf) && b.games > K.firstGames) {
    b.sacked = { md: c.md | 0, season: c.season, reason: 'season' };
  }
  if (b.sacked) verdict = 'sacked';
  b.last = { season: c.season, verdict, met, conf: b.conf };
  msg(c, VERDICT_TEXT[verdict]);
  return { verdict, conf: b.conf, met, ...(b.sacked ? { sacked: b.sacked } : {}) };
}
