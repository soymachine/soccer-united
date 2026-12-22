// rules.js — match flow (SYNTHESIS §3.5, §4.8 step 7): kick-off, goals, ball
// out of play (throw-in / corner / goal kick), fouls from slide tackles (free
// kick, or penalty in the box; cards), halves with time scaling, and the
// phase machine. Every set piece resolves: the CPU takes after aux.takeT
// (0.9–1.5 s), a human taker auto-takes after controls.autoTakeAfter_s, and
// the sim forces a take after FORCE_TAKE_S whatever happens. U10 (ai/approach.js): a
// throw-in / corner / goal kick / free kick from open play places nobody — the taker runs
// to the ball and the kick waits for him and the fixed players (aux.spWait, clock stopped,
// gameplay.setPiece.waitMax_s / takerMax_s so it never stalls); those timers count from
// his arrival.
//
// Clock: state.clock = seconds played in the current half (real sim time),
// running in play and set pieces (not during kick-off waits, goal
// celebrations or half-time). A half lasts aux.halfLen (or
// gameplay.match.halfLength_s, 150 s = 2.5 min) and is shown as 45 game
// minutes (gameMinute). U75 (live.js): added time (gameplay.live.added) follows
// the regular time; the half ends at the first open-play tick after it that is
// not an attack in the last metres, so a pending set piece is still taken.
//
// Phase changes emit 'phase' events; restarts 'whistle'/'out'/'foul'/'card'.
//
// Knockout (aux.ko, setup.knockout; off by default — normal matches run exactly as
// before): level after half 2 → a break ('halftime', HUD: EXTRA TIME) → extra-time
// halves 3 and 4 of halfLength/3 each (15 of 45 game minutes; ends switch as in halves
// 1/2, pitch.defendedEnd by parity) → level after half 4 → penalty shootout:
//   phase 'shootout'  pause before / between kicks (players lined up in the centre
//                     circle, the ball of the last kick still rolling); then either 'end'
//                     (decided: shootoutWinner) or the next kick
//   phase 'penalty'   the existing penalty set piece at the top goal (end 0); state.half =
//                     5 + kicking team so every end-dependent rule (goal test, keeper,
//                     default aim) sees the kicking team attacking end 0
//   phase 'play'      the kick in flight: only the defending keeper acts (sim.shootoutHold);
//                     goal / saved / missed resolves it ('shootout' event) → 'shootout'
// Shootout goals go to aux.soG0/1 (never state.score); matchResult() reports both.

import { rand } from '../engine/math/prng.js';
import { BALL_FLAGS, AT_NEVER, placeForKickoff, TEAM_SIZE, makeRestartRec } from './state.js';
import { startDive, startRoll } from './actions.js';
import {
  CX, WIDTH, LENGTH, GOAL, GOAL_AREA, ballOut, isGoal, defendedEnd, attackedEnd, goalLineY, intoPitch,
  inPenaltyBox, penaltySpot, corner, goalKickSpot, PENALTY_BOX,
} from './pitch.js';
import { kickoffLayouts, formationOf, applySendOffShape } from './teams.js';
import { refereeFoul, refereeRaise, refereePoint } from './ai/referee.js';
import { drawnTaker, drawnWall, setKind, WALL_M } from './ai/setdraw.js';
import { resetTarget, foulSpotOf, CORNER_SPOTS } from './ai/foulseq.js';
import { emit } from './events.js';
import { defaultAim } from './control.js';
import { aheadOf } from './legs.js';   // U65
import { REQ, clamp, dist, setControl, slotFor, isGK, isFloored, isScripted, atan2, cos, sin, sqrt } from './common.js';
import { stepLive, startAdvantage, advantageOut, advantageGoal, bookPending, injureFouled, addLost, addedLeft, clearAdvantage, onlyIndirect } from './live.js';   // U75
import { gameStateBand, adjBand, adjMods } from './tactics.js';

export const RESTART_PHASES = Object.freeze(['kickoff', 'throw', 'corner', 'goalkick', 'freekick', 'penalty']);
const FORCE_TAKE_S = 7;          // any set piece is taken by then (stuck guard)
const HALFTIME_S = 2;
const _p = new Float64Array(2);
// knockout (see the header)
export const ET_FRACTION = 1 / 3;      // an extra-time half lasts 1/3 of a normal half (15 of 45 game minutes)
export const SHOOTOUT_KICKS = 5;       // kicks each before sudden death
export const SHOOTOUT_END = 0;         // the goal the shootout is taken at (top)
const SO_START_S = 2.5;                // 'shootout' pause before the first kick
const SO_PAUSE_S = 2.2;                // 'shootout' pause after each kick (the result shows)
const SO_KICK_MAX_S = 4;               // a kick still undecided by then is over (saved / missed)
const ET_STAMINA_MUL = 0.5;            // stamina restored between the two extra-time halves (× player.stamina.halftime)

/** Half length (s) for a state (extra-time halves 3, 4: × ET_FRACTION). */
export function halfLength(state, T) {
  const L = state.aux.halfLen > 0 ? state.aux.halfLen : T.gameplay.match.halfLength_s;
  return state.half >= 3 ? L * ET_FRACTION : L;
}

/** Displayed game minute for the HUD: 0..90 in halves 1–2 (45 a half), 90..105 / 105..120 in extra time, 120 in a shootout. */
export function gameMinute(state, T) {
  const M = T.gameplay.match;
  if (state.half <= 2) return (state.half - 1) * M.gameMinutesPerHalf + Math.min(1, state.clock / halfLength(state, T)) * M.gameMinutesPerHalf;
  const G = M.gameMinutesPerHalf, E = G * ET_FRACTION;
  if (state.half >= 5) return 2 * G + 2 * E;
  return 2 * G + (state.half - 3) * E + Math.min(1, state.clock / halfLength(state, T)) * E;
}

/**
 * Shootout decision (pure): g = goals, n = kicks taken per team, `kicks` regulation kicks
 * each (5). While either team has regulation kicks left, a team wins when the other cannot
 * catch up even scoring all its remaining ones; after that (sudden death) a team wins when
 * both have taken the same number of kicks and the goals differ. → 0 / 1 winner, −1 open.
 */
export function shootoutWinner(g0, n0, g1, n1, kicks = SHOOTOUT_KICKS) {
  if (n0 < kicks || n1 < kicks) {
    const r0 = kicks - n0 > 0 ? kicks - n0 : 0, r1 = kicks - n1 > 0 ? kicks - n1 : 0;
    if (g0 + r0 < g1) return 1;
    if (g1 + r1 < g0) return 0;
    return -1;
  }
  if (n0 === n1 && g0 !== g1) return g0 > g1 ? 0 : 1;
  return -1;
}

/** Team taking the next shootout kick: the first kicker when both have taken as many, else the other. */
export function shootoutNextTeam(aux) { return aux.soN0 === aux.soN1 ? aux.soFirst : 1 - aux.soFirst; }

/**
 * Taker of team t's n-th shootout kick (0-based): the players on the pitch in order — outfield
 * by shooting (best first; ties: lower index), the keeper last — cycling when everyone has kicked.
 */
export function shootoutTaker(state, t, n) {
  const P = state.players, base = t * TEAM_SIZE;
  let cnt = 0;
  for (let j = base; j < base + TEAM_SIZE; j++) if (!P[j].sentOff) cnt++;
  const want = n % (cnt > 0 ? cnt : 1);
  const key = (j) => (j === base ? -1 : P[j].attr.shooting * 32 + (TEAM_SIZE - (j - base)));   // higher = earlier
  for (let j = base; j < base + TEAM_SIZE; j++) {
    if (P[j].sentOff) continue;
    const kj = key(j);
    let rank = 0;
    for (let m = base; m < base + TEAM_SIZE; m++) if (m !== j && !P[m].sentOff && key(m) > kj) rank++;
    if (rank === want) return j;
  }
  return base;
}

/**
 * Match result: { score: [h, a], extraTime, pens: [h, a] | null, winner: 0 | 1 | −1 }.
 * winner from the score, else the shootout; −1 = level (a drawn non-knockout match, or a
 * knockout match not yet decided).
 */
/** The side ahead: this match's score, with the first leg when there was one (U65, legs.js). */
const legAhead = (state) => (state.aux.leg ? aheadOf(state.score, [state.aux.leg0, state.aux.leg1]) : state.score[0] > state.score[1] ? 0 : state.score[1] > state.score[0] ? 1 : -1);
export function matchResult(state) {
  const a = state.aux, s0 = state.score[0], s1 = state.score[1];
  const shootout = state.half >= 5 || (a.soN0 ?? 0) + (a.soN1 ?? 0) > 0;
  const pens = shootout ? [a.soG0 ?? 0, a.soG1 ?? 0] : null;
  let winner = legAhead(state);
  if (winner < 0 && pens && state.phase === 'end') winner = pens[0] > pens[1] ? 0 : pens[1] > pens[0] ? 1 : -1;
  return { score: [s0, s1], extraTime: state.half >= 3, pens, winner };
}

const isRestart = (ph) => ph === 'kickoff' || ph === 'throw' || ph === 'corner' || ph === 'goalkick' || ph === 'freekick' || ph === 'penalty';

function setPhase(ctx, state, phase) {
  const prev = state.phase;
  state.phase = phase; state.phaseT = 0;
  emit(ctx.events, state.tick, 'phase', 'phase', phase, 'prev', prev);
}

/** First tick: roles from the formations, formation kick-off placement. */
export function initMatch(ctx, state) {
  for (let t = 0; t < 2; t++) {
    const F = formationOf(ctx.T, state.form[t]);
    for (let k = 0; k < TEAM_SIZE; k++) state.players[t * TEAM_SIZE + k].role = F.slots[k].role;
  }
  beginKickoff(ctx, state, state.aux.firstKick);
  state.aux.started = 1;
}

/** Kick-off for `team`: everyone to the formation kick-off layout. */
export function beginKickoff(ctx, state, team) {
  placeForKickoff(state, team, kickoffLayouts(ctx.T, state));
  resetActs(state);
  const aux = state.aux;
  aux.takeT = ctx.T.gameplay.match.kickoffAiTake_s ?? 0.8;
  const RX = ctx.T.gameplay.match.restartExtra_s;   // U27 P5: SIMULATION (kick-off after a goal / half)
  if (RX && RX.kickoff > 0) aux.takeT += RX.kickoff;
  aux.kickId = -1; aux.passTo = -1; aux.shot = 0; aux.noDirect = 0; aux.holdT = 0; aux.penDive = 9;
  aux.offMask = 0;
  humanTaker(state, team);
  if (state.phase !== 'kickoff') setPhase(ctx, state, 'kickoff');
}

function resetActs(state) {
  for (const p of state.players) {
    if (p.sentOff) continue;
    p.act = 'idle'; p.actT = 0; p.actDir = p.face;
  }
}

/** Give the restart taker to a human slot on that team (and its default aim). */
function humanTaker(state, team) {
  const r = state.restart;
  // U8 co-op: one slot takes it (the one on the taker, else the nearest); the other keeps his player
  const s = slotFor(state, team, r.takerId);
  if (s < 0) return;
  setControl(state, s, r.takerId);
  state.ctl[s].aim = defaultAim(state, team);
  state.ctl[s].fireT = -1;
}

/**
 * Award a set piece: phase = kind, ball spotted, taker chosen and placed,
 * opponents ≥ wallDistance away (a wall for free kicks near goal; penalty box
 * cleared for penalties; box set-up for corners).
 */
export function award(ctx, state, kind, team, x, y, walked = false) {
  const M = ctx.T.gameplay.match, b = state.ball, aux = state.aux;
  if (!walked) resetActs(state);
  b.x = x; b.y = y; b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0;
  b.owner = -1; b.flags = 0; b.at.t = AT_NEVER; b.at.kicker = -1;
  aux.kickId = -1; aux.passTo = -1; aux.shot = 0; aux.noDirect = 0; aux.holdT = 0; aux.penDive = 9;
  aux.offMask = 0;                                   // U5: a restart ends any offside position
  if (kind !== 'freekick') aux.indir = 0;            // U78
  aux.spWait = 0;
  aux.takeT = (kind === 'penalty' ? 1.2 : 0.9) + 0.6 * rand(state);
  // U27 P5 (D-U27-2): SIMULATION dead-ball time (match.restartExtra_s, overlay only): the CPU taker waits
  // a real restart's time, × 0.75..1.25 (no draw when the kind has none: arcade unchanged)
  const RX = M.restartExtra_s;
  if (RX && RX[kind] > 0) aux.takeT += RX[kind] * (0.75 + 0.5 * rand(state));
  // U57: a free kick near the attacked goal — the CPU taker waits for the box runners and their markers
  if (kind === 'freekick' && M.fkSetupWait_s > 0) {
    const gyA = goalLineY(defendedEnd(1 - team, state.half));
    if (dist(x, y, CX, gyA) < (M.fkSetupNear_m ?? 35)) aux.takeT += M.fkSetupWait_s;
  }
  // U4 (D-U4-game-1): after a staged foul ('reset' walk-in) the taker and every position are already set
  const taker = walked && state.restart && state.restart.takerId >= 0 ? state.restart.takerId : chooseTaker(ctx, state, kind, team, x, y);
  if (state.restart) { const r = state.restart; r.kind = kind; r.team = team; r.x = x; r.y = y; r.takerId = taker; }
  else state.restart = makeRestartRec(kind, team, x, y, taker);
  setPhase(ctx, state, kind);

  // taker behind the ball, facing the default aim
  const tp = state.players[taker], aim = defaultAim(state, team);
  if (walked) { tp.face = aim; humanTaker(state, team); return; }
  // U10 (ai/approach.js; owner: "the player who takes it should arrive running, and wait until the
  // players are in position"): nobody is placed; the taker runs in, the wall / corner box players
  // (aux.fsMask) and opponents too close run to their spots, the kick waits for them (aux.spWait)
  const SP = ctx.T.gameplay.setPiece;
  if (SP && SP.approach && state.half < 5 && SP.kinds.indexOf(kind) >= 0) {
    aux.spWait = 1;
    aux.fsMask = kind === 'freekick' ? wallMask(ctx, state, team, x, y) : kind === 'corner' ? cornerMask(ctx, state, team, taker) : 0;
    humanTaker(state, team);
    return;
  }
  tp.x = x - cos(aim) * 0.6; tp.y = y - sin(aim) * 0.6; tp.vx = 0; tp.vy = 0; tp.face = aim;
  if (kind === 'throw') {
    tp.x = x; tp.y = y; tp.act = 'throwin';
    b.owner = taker; b.flags |= BALL_FLAGS.HELD; b.z = 1.7;
  }
  const defEnd = defendedEnd(1 - team, state.half);
  if (kind === 'penalty') setupPenalty(state, team, taker, defEnd);
  else if (kind === 'corner') setupCorner(state, team, taker, defEnd);
  else {
    const R = kind === 'throw' ? 2 : M.wallDistance_m;
    keepAway(state, team, x, y, R);
    if (kind === 'freekick') setupWall(ctx, state, team, x, y, defEnd);
  }
  humanTaker(state, team);
}

/** Nearest eligible outfield player of the team (keeper for goal kicks; best shooter for penalties). */
/** Players of `team` not sent off. */
function onPitch(state, team) {
  let n = 0;
  for (let j = team * TEAM_SIZE; j < team * TEAM_SIZE + TEAM_SIZE; j++) if (!state.players[j].sentOff) n++;
  return n;
}

function chooseTaker(ctx, state, kind, team, x, y, penNear = 1e9) {
  if (kind === 'goalkick') return team * TEAM_SIZE;
  const own = drawnTaker(ctx, state, kind, team, x, y);   // U67: the taker drawn on the board
  if (own >= 0) return own;
  let best = -1, bs = 1e9;
  for (let j = team * TEAM_SIZE + 1; j < team * TEAM_SIZE + TEAM_SIZE; j++) {
    const q = state.players[j];
    if (q.sentOff) continue;
    // a penalty after the walk back (U4): the best shooter among those within penNear of the spot
    const s = kind === 'penalty' ? -q.attr.shooting * 100 + j + (dist(q.x, q.y, x, y) > penNear ? 1e4 : 0) : dist(q.x, q.y, x, y);
    if (s < bs) { bs = s; best = j; }
  }
  // U3-fix-game (D-U3-fix-game-4): the human-controlled player of the team takes it when he is
  // within TAKER_KEEP_M of the nearest candidate's distance (no A→B→A control flip at a restart)
  if (kind !== 'penalty' && best >= 0) {
    for (let s = 0; s < 2; s++) {
      const c = state.ctrlOf[s];
      if (c < 0 || c === best || c % TEAM_SIZE === 0) continue;
      const q = state.players[c];
      if (q.team === team && !q.sentOff && dist(q.x, q.y, x, y) <= bs + TAKER_KEEP_M) { best = c; break; }
    }
  }
  return best >= 0 ? best : team * TEAM_SIZE;   // no outfield player left: the keeper
}
const TAKER_KEEP_M = 4;
const PEN_TAKER_NEAR_M = 30;     // U4: penalty taker after a staged foul: best shooter within 30 m (walks ≤ ~5 s)

/** Push opponents of `team` out to radius R from (x, y). */
function keepAway(state, team, x, y, R) {
  for (const q of state.players) {
    if (q.team === team || q.sentOff) continue;
    const dx = q.x - x, dy = q.y - y, d = sqrt(dx * dx + dy * dy);
    if (d >= R) continue;
    if (d < 1e-6) { q.y = y + (y < LENGTH / 2 ? R : -R); continue; }
    q.x = clamp(x + (dx / d) * R, -1, WIDTH + 1); q.y = clamp(y + (dy / d) * R, -1, LENGTH + 1);
  }
}

/** Free-kick wall: 4/3/2 defenders at wallDistance on the ball–goal line for < 20/25/30 m. */
function setupWall(ctx, state, team, x, y, defEnd) {
  const M = ctx.T.gameplay.match, gy = goalLineY(defEnd);
  const d = dist(x, y, CX, gy);
  let n = 0;
  for (const w of M.wallSizes) if (d < w.under_m) { n = w.players; break; }
  if (n === 0) return;
  const ux = (CX - x) / d, uy = (gy - y) / d, R = M.wallDistance_m;
  // closest outfield defenders form the wall
  let used = 0;
  for (let k = 0; k < n; k++) {
    let best = -1, bd = 1e9;
    for (let j = (1 - team) * TEAM_SIZE + 1; j < (1 - team) * TEAM_SIZE + TEAM_SIZE; j++) {
      if ((used >> (j % TEAM_SIZE)) & 1 || state.players[j].sentOff) continue;
      const dd = dist(state.players[j].x, state.players[j].y, x, y);
      if (dd < bd) { bd = dd; best = j; }
    }
    if (best < 0) break;
    used |= 1 << (best % TEAM_SIZE);
    const off = (k - (n - 1) / 2) * 0.75, q = state.players[best];
    q.x = x + ux * R - uy * off; q.y = y + uy * R + ux * off; q.vx = 0; q.vy = 0;
    q.face = atan2(-uy, -ux);
  }
}

/** Penalty: everyone but the taker and the keeper outside the box, keeper on his line. */
function setupPenalty(state, team, taker, defEnd) {
  const gy = goalLineY(defEnd), into = intoPitch(defEnd);
  const edge = gy + into * (PENALTY_BOX.depth + 1.5);
  let k = 0;
  for (const q of state.players) {
    if (q.sentOff || q.id === taker) continue;
    if (q.id === (1 - team) * TEAM_SIZE) { q.x = CX; q.y = gy + into * 0.3; q.vx = 0; q.vy = 0; q.face = into > 0 ? Math.PI / 2 : -Math.PI / 2; continue; }
    if (isGK(q.id)) continue;      // the taker's keeper stays where he is
    if (inPenaltyBox(q.x, q.y, defEnd) || dist(q.x, q.y, state.ball.x, state.ball.y) < 9.15) {
      q.x = CX - 16 + (k % 17) * 2; q.y = edge + into * (k >= 17 ? 2 : 0); q.vx = 0; q.vy = 0; k++;
    }
  }
}

/**
 * U10: the corner box set-up as a mask (bit = player index) instead of placing them: per box
 * spot (CORNER_SPOTS) the nearest attacker (not the taker, not the keeper) and the nearest
 * defender (not the keeper). foulseq.resetTarget gives each his spot by his rank in the mask.
 */
function cornerMask(ctx, state, team, taker) {
  const defEnd = defendedEnd(1 - team, state.half), gy = goalLineY(defEnd), into = intoPitch(defEnd);
  let mask = 0;
  for (let k = 0; k < 4; k++) {
    const tx = CX + CORNER_SPOTS[k][0], ty = gy + into * CORNER_SPOTS[k][1];
    for (let side = 0; side < 2; side++) {
      const t = side === 0 ? team : 1 - team;
      if (setKind(ctx, state, t) >= 0) continue;                 // U67: it has its own drawing
      let a = -1, ad = 1e9;
      for (let j = t * TEAM_SIZE + 1; j < t * TEAM_SIZE + TEAM_SIZE; j++) {
        const q = state.players[j];
        if (j === taker || q.sentOff || (mask >> j) & 1) continue;
        const d = dist(q.x, q.y, tx, ty); if (d < ad) { ad = d; a = j; }
      }
      if (a >= 0) mask |= 1 << a;
    }
  }
  return mask;
}

/** Free-kick wall (U4 walk-in, U10 approach): the 4/3/2 defenders nearest the ball for a kick < 20/25/30 m from goal, as a mask. */
export function wallMask(ctx, state, team, x, y) {
  const M = ctx.T.gameplay.match, defTeam = 1 - team, gy = goalLineY(defendedEnd(defTeam, state.half)), d = dist(x, y, CX, gy);
  const drawn = setKind(ctx, state, defTeam) >= 0;                    // U67
  let n = 0, mask = 0;
  if (drawn && d < WALL_M) mask = drawnWall(ctx, state, defTeam);
  for (const w of M.wallSizes) if (d < w.under_m) { n = drawn ? M.wallMin ?? 0 : w.players; break; }   // U73: a drawn wall is filled up to wallMin
  for (let k = mask; k; k &= k - 1) n--;
  for (let k = 0; k < n; k++) {
    let best = -1, bd = 1e9;
    for (let j = defTeam * TEAM_SIZE + 1; j < defTeam * TEAM_SIZE + TEAM_SIZE; j++) {
      if ((mask >> j) & 1 || state.players[j].sentOff) continue;
      const dd = dist(state.players[j].x, state.players[j].y, x, y);
      if (dd < bd) { bd = dd; best = j; }
    }
    if (best < 0) break;
    mask |= 1 << best;
  }
  return mask;
}

/** Corner: 4 attackers into the box (near post, far post, spot, edge), 4 markers goal-side of them. */
function setupCorner(state, team, taker, defEnd) {
  const gy = goalLineY(defEnd), into = intoPitch(defEnd);
  let usedA = 0, usedD = 0;
  for (let k = 0; k < 4; k++) {
    const tx = CX + CORNER_SPOTS[k][0], ty = gy + into * CORNER_SPOTS[k][1];
    // nearest attacker (not the taker, not the keeper)
    let a = -1, ad = 1e9;
    for (let j = team * TEAM_SIZE + 1; j < team * TEAM_SIZE + TEAM_SIZE; j++) {
      const q = state.players[j];
      if (j === taker || q.sentOff || (usedA >> (j % TEAM_SIZE)) & 1) continue;
      const d = dist(q.x, q.y, tx, ty); if (d < ad) { ad = d; a = j; }
    }
    if (a >= 0) { usedA |= 1 << (a % TEAM_SIZE); const q = state.players[a]; q.x = tx; q.y = ty; q.vx = 0; q.vy = 0; }
    let m = -1, md = 1e9;
    for (let j = (1 - team) * TEAM_SIZE + 1; j < (1 - team) * TEAM_SIZE + TEAM_SIZE; j++) {
      const q = state.players[j];
      if (q.sentOff || (usedD >> (j % TEAM_SIZE)) & 1) continue;
      const d = dist(q.x, q.y, tx, ty); if (d < md) { md = d; m = j; }
    }
    if (m >= 0) { usedD |= 1 << (m % TEAM_SIZE); const q = state.players[m]; q.x = tx + 0.8; q.y = ty - into * 1.0; q.vx = 0; q.vy = 0; }
  }
  keepAway(state, team, state.ball.x, state.ball.y, 9.15);
}

// ---------------------------------------------------------------------------
// Per-tick rules (§4.8 step 7)
// ---------------------------------------------------------------------------
export function rules(ctx, state) {
  const G = ctx.T.gameplay, M = G.match, b = state.ball, aux = state.aux, dt = ctx.dt;
  const ph = state.phase;
  if (ctx.T.gameplay.live) stepLive(ctx, state);        // U75: added time announced, advantage, muscle injuries
  // U27 P5 (D-U27-2): SIMULATION runs the clock through every stoppage (real football: dead time is part of
  // the 45 minutes); arcade stops it in the staged foul, the kick-off, the taker's run-in and after a goal
  const run = M.clockAlwaysRuns === true;

  // U4 (D-U4-game-0/1): staged foul — the clock is stopped in all three
  if (ph === 'foul') { if (run) state.clock += dt; stepFoul(ctx, state); return; }
  if (ph === 'sendoff') { if (run) state.clock += dt; stepSendOff(ctx, state); return; }
  if (ph === 'reset') { if (run) state.clock += dt; stepReset(ctx, state); return; }

  if (isRestart(ph)) {
    state.clock += !run && (ph === 'kickoff' || aux.spWait > 0) ? 0 : dt;     // U10: stopped while the taker runs in
    if (ctx.taken) {
      aux.indir = 0;
      aux.spWait = 0; aux.fsMask = 0;
      state.restart = null; setPhase(ctx, state, 'play');
      if (state.half >= 5) shootoutTaken(ctx, state);
      return;
    }
    // stuck guard: force the default take
    if (state.phaseT >= (aux.takeT + 3 > FORCE_TAKE_S ? aux.takeT + 3 : FORCE_TAKE_S) && state.restart) {   // U27: after a SIMULATION wait
      const r = state.restart;
      ctx.req[r.takerId] = REQ.RESTART; ctx.reqDir[r.takerId] = defaultAim(state, r.team); ctx.reqPow[r.takerId] = -1; ctx.reqTo[r.takerId] = -1;
    }
    // dead ball stays on its spot (a thrown-in ball is HELD by the taker)
    if (!(b.flags & BALL_FLAGS.HELD) && state.restart) { b.x = state.restart.x; b.y = state.restart.y; b.vx = 0; b.vy = 0; b.vz = 0; b.z = 0; }
    return;
  }
  // U57 (owner: "when the ball goes out let it roll and the players move for 3 s"): 'out' = the whistle has gone,
  // the ball rolls on outside, everybody jogs toward the restart (ai/setpiece.js deadPhase by restart.kind, no
  // taker yet); after match.outRun_s the restart is awarded as before (state.restart holds kind / team / spot)
  if (ph === 'out') {
    state.clock += dt;
    // the advertising boards (match.outBoard_m [beyond the touchline, beyond the goal line]): the ball
    // bounces back off them losing most of its speed, so it stays near the line and on screen
    const BD = M.outBoard_m;
    if (BD) {
      const bs = BD[0], be = BD[1], k = M.outBoardBounce ?? 0.3;
      if (b.x < -bs || b.x > WIDTH + bs) { b.x = b.x < 0 ? -bs : WIDTH + bs; b.vx *= -k; b.vy *= k; b.spin = 0; }
      if (b.y < -be || b.y > LENGTH + be) { b.y = b.y < 0 ? -be : LENGTH + be; b.vy *= -k; b.vx *= k; b.spin = 0; }
    }
    const r = state.restart;
    if (state.phaseT >= (M.outRun_s ?? 0) && r) award(ctx, state, r.kind, r.team, r.x, r.y);
    return;
  }
  if (ph === 'goal') {
    if (run) state.clock += dt;
    if (state.phaseT >= M.goalFreeze_s) beginKickoff(ctx, state, state.restart ? state.restart.team : 0);
    return;
  }
  if (ph === 'halftime') {
    if (state.phaseT >= HALFTIME_S) {
      // half 1 → 2; knockout: 2 → 3 (extra time), 3 → 4
      const h = state.half + 1;
      state.half = h; state.clock = 0; aux.lostM = 0; aux.addM = 0;
      // U5 fatigue: the break restores some stamina (less between the extra-time halves)
      const S = ctx.T.gameplay.player.stamina;
      if (S?.enabled) {
        const add = h === 4 ? S.halftime * ET_STAMINA_MUL : S.halftime;
        for (const p of state.players) { const v = p.stamina + add; p.stamina = v > 1 ? 1 : v; }
      }
      // kick-offs alternate: halves 1 and 3 the first kicker, halves 2 and 4 the other team
      beginKickoff(ctx, state, h & 1 ? aux.firstKick : 1 - aux.firstKick);
    }
    return;
  }
  if (ph === 'shootout') { stepShootoutPause(ctx, state); return; }
  if (ph === 'end') return;

  // ---- open play ----
  if (state.half >= 5) { shootoutKick(ctx, state); return; }      // knockout: a shootout kick in flight
  if (aux.spWait !== 0) aux.spWait = 0;            // U10: a guest that saw the kick only in a snapshot
  state.clock += dt;
  const sp = b.vx * b.vx + b.vy * b.vy;
  aux.stillT = sp < 0.0025 && b.owner < 0 ? aux.stillT + dt : 0;

  // foul from a slide (actions.slideContacts)
  if (ctx.foulBy >= 0) { aux.offMask = 0; applyFoul(ctx, state); return; }

  if (ctx.advLost) { ctx.advLost = 0; recall(ctx, state); return; }   // U75: the advantage came to nothing
  // U5 offside (D-U5-design-4): the first touch by a team-mate frozen offside at the last kick,
  // checked before the goal test (a goal from it is not given)
  if ((aux.offMask !== 0 || ctx.offHit >= 0) && offsideCheck(ctx, state)) return;
  // U5 in-match tactic bands (D-U5-design-9), once per adjust.eval_s of play
  if (ctx.T.tactics && state.tick % ctx.adjEvery === 0) adjustTick(ctx, state);

  // goal?
  const r = ctx.BP.r;
  for (let end = 0; end < 2; end++) {
    const inNet = (b.flags & BALL_FLAGS.IN_NET) && (end === 0 ? b.y < 0 : b.y > LENGTH);
    if (!inNet && !isGoal(b.x, b.y, b.z, r, end)) continue;
    let team = 0;
    for (let t = 0; t < 2; t++) if (attackedEnd(t, state.half) === end) team = t;
    if (aux.noDirect && b.lastTouch === aux.noDirect - 1) {      // a throw-in cannot score directly
      ballOutOfPlay(ctx, state, end === 0 ? 'end0' : 'end1');
      return;
    }
    goalScored(ctx, state, team);
    return;
  }
  // out?
  const out = ballOut(b.x, b.y, r);
  if (out) { ballOutOfPlay(ctx, state, out); return; }

  // time up?
  if (state.clock >= halfLength(state, ctx.T) && !(ctx.T.gameplay.live && addedLeft(ctx, state))) {   // U75
    // knockout: level after 90' → extra time (a break first); a break between the extra-time
    // halves; level after 120' → penalty shootout
    const h = state.half, level = aux.ko && legAhead(state) < 0;
    if (level && h >= 4) { beginShootout(ctx, state); return; }
    const brk = h === 1 || (aux.ko && h === 3) || (level && h === 2);
    clearAdvantage(aux);                       // U75: a booking still pending is forgotten at the break
    emit(ctx.events, state.tick, 'whistle', 'why', brk ? 'half' : 'end');
    b.owner = -1; b.flags &= ~BALL_FLAGS.HELD; b.vx = 0; b.vy = 0; b.vz = 0;
    setPhase(ctx, state, brk ? 'halftime' : 'end');
  }
}

// ---------------------------------------------------------------------------
// Knockout: penalty shootout (see the header)
// ---------------------------------------------------------------------------

/** End of extra time, level: the shootout starts (coin toss for the first kicker). */
function beginShootout(ctx, state) {
  const aux = state.aux, b = state.ball;
  emit(ctx.events, state.tick, 'whistle', 'why', 'end');
  aux.soFirst = rand(state) < 0.5 ? 0 : 1;
  aux.soN0 = 0; aux.soN1 = 0; aux.soG0 = 0; aux.soG1 = 0; aux.soBits0 = 0; aux.soBits1 = 0; aux.soRes = 0;
  aux.kickId = -1; aux.passTo = -1; aux.shot = 0; aux.noDirect = 0; aux.holdT = 0; aux.penDive = 9; aux.offMask = 0; aux.indir = 0;
  state.half = 5 + aux.soFirst;
  state.restart = null;
  penaltySpot(SHOOTOUT_END, _p);
  b.x = _p[0]; b.y = _p[1]; b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0;
  b.owner = -1; b.flags = 0; b.at.t = AT_NEVER; b.at.kicker = -1;
  lineUpShootout(state, -1, -1);
  setPhase(ctx, state, 'shootout');
}

/**
 * Everyone but the taker and the defending keeper stands in the centre circle (two rows per
 * team, facing the shootout goal); the keeper on his line, the taker behind the ball.
 */
function lineUpShootout(state, taker, gk) {
  const cy = LENGTH / 2, face = SHOOTOUT_END === 0 ? -Math.PI / 2 : Math.PI / 2;
  const m = [0, 0];
  for (const q of state.players) {
    if (q.sentOff) continue;
    q.vx = 0; q.vy = 0; q.act = 'idle'; q.actT = 0;
    if (q.id === taker) continue;
    if (q.id === gk) {
      const gy = goalLineY(SHOOTOUT_END), into = intoPitch(SHOOTOUT_END);
      q.x = CX; q.y = gy + into * 0.3; q.face = into > 0 ? Math.PI / 2 : -Math.PI / 2; q.actDir = q.face;
      continue;
    }
    const k = m[q.team]++, row = k >= 6 ? 1 : 0, col = k % 6;
    q.x = CX + (q.team === 0 ? -1 : 1) * (1.4 + col * 1.25);
    q.y = cy - 1.5 + row * 1.7;
    q.face = face; q.actDir = face;
  }
}

/** 'shootout' pause: after it, 'end' when decided, else the next kick. */
function stepShootoutPause(ctx, state) {
  const aux = state.aux;
  if (state.phaseT < (aux.soN0 + aux.soN1 > 0 ? SO_PAUSE_S : SO_START_S)) return;
  if (shootoutWinner(aux.soG0, aux.soN0, aux.soG1, aux.soN1) >= 0) {
    emit(ctx.events, state.tick, 'whistle', 'why', 'end');
    setPhase(ctx, state, 'end');
    return;
  }
  const k = shootoutNextTeam(aux), n = k ? aux.soN1 : aux.soN0;
  const taker = shootoutTaker(state, k, n), gk = (1 - k) * TEAM_SIZE;
  state.half = 5 + k;                                   // team k attacks SHOOTOUT_END
  aux.soRes = 0;
  // co-op (both human slots on one team): the two take turns, P1 the 1st, 3rd, 5th... kick of
  // the team and P2 the others; in goal the same turns against the opponent's kicks
  const coop = coopTeam(state);
  if (coop === k) setControl(state, n & 1, taker);      // humanTaker (award) keeps the slot already on him
  penaltySpot(SHOOTOUT_END, _p);
  const x = _p[0], y = _p[1];
  if (state.restart) { const r = state.restart; r.kind = 'penalty'; r.team = k; r.x = x; r.y = y; r.takerId = taker; }
  else state.restart = makeRestartRec('penalty', k, x, y, taker);
  lineUpShootout(state, taker, gk);
  const tp = state.players[taker], aim = defaultAim(state, k);
  tp.x = x - cos(aim) * 0.6; tp.y = y - sin(aim) * 0.6; tp.face = aim; tp.actDir = aim;
  award(ctx, state, 'penalty', k, x, y, true);          // the penalty set piece (taker kept, nobody re-placed)
  // a human on the defending team keeps his keeper (control.js does not switch in a shootout)
  if (coop === 1 - k) setControl(state, n & 1, gk);
  else {
    for (let s = 0; s < 2; s++) {
      const c = state.ctrlOf[s];
      if (c >= 0 && state.players[c].team === 1 - k) setControl(state, s, gk);
    }
  }
}

/** Team both human slots control (co-op), else −1. */
function coopTeam(state) {
  const a = state.ctrlOf[0], b = state.ctrlOf[1];
  if (a < 0 || b < 0) return -1;
  const t = state.players[a].team;
  return state.players[b].team === t ? t : -1;
}

/**
 * The shootout penalty was just taken: a human keeper dives the way his stick points at
 * the kick (left / right; neutral = stays), in place of the CPU guess.
 */
function shootoutTaken(ctx, state) {
  const gk = (1 - (state.half - 5)) * TEAM_SIZE, s = state.players[gk].ctrl;
  if (s < 0) return;
  state.aux.penDive = 9;
  const sx = ctx.stickX[s];
  if (sx > 0.3) startDive(ctx, state, gk, 0);
  else if (sx < -0.3) startDive(ctx, state, gk, Math.PI);
}

/** A shootout kick in flight: goal / saved / missed → the 'shootout' event and pause. */
function shootoutKick(ctx, state) {
  const b = state.ball, aux = state.aux, k = state.half - 5, gk = (1 - k) * TEAM_SIZE, r = ctx.BP.r;
  ctx.foulBy = -1;
  // did the keeper get a touch (save / parry / deflection) this tick?
  if (aux.soRes === 0) {
    if (b.lastTouch === gk) aux.soRes = -1;
    else {
      const ev = ctx.events;
      for (let i = 0; i < ev.length; i++) {
        const e = ev[i];
        if (e.t === state.tick && ((e.kind === 'save' && e.gk === gk) || (e.kind === 'deflect' && e.player === gk))) { aux.soRes = -1; break; }
      }
    }
  }
  let res = 0;
  const inNet = (b.flags & BALL_FLAGS.IN_NET) && (SHOOTOUT_END === 0 ? b.y < 0 : b.y > LENGTH);
  if (inNet || isGoal(b.x, b.y, b.z, r, SHOOTOUT_END)) res = 1;
  else {
    const sp = b.vx * b.vx + b.vy * b.vy;
    // a parry heading back out beyond the goal area cannot go in any more: saved at once
    const away = aux.soRes === -1 && (b.vy * intoPitch(SHOOTOUT_END) > 0) && Math.abs(b.y - goalLineY(SHOOTOUT_END)) > GOAL_AREA.depth;
    if (away || ballOut(b.x, b.y, r) || b.owner >= 0 || state.phaseT >= SO_KICK_MAX_S || (state.phaseT > 0.5 && sp < 1 && b.z < 0.3)) {
      res = aux.soRes === -1 || b.owner === gk ? 2 : 3;
    }
  }
  if (!res) return;
  const g = res === 1 ? 1 : 0, n = k ? aux.soN1 : aux.soN0, taker = shootoutTaker(state, k, n);
  if (k === 0) { aux.soN0++; aux.soG0 += g; aux.soBits0 = ((aux.soBits0 * 2) % 1073741824) + g; }
  else { aux.soN1++; aux.soG1 += g; aux.soBits1 = ((aux.soBits1 * 2) % 1073741824) + g; }
  aux.soRes = res; aux.shot = 0; aux.passTo = -1;
  emit(ctx.events, state.tick, 'shootout', 'team', k, 'taker', taker, 'result', res === 1 ? 'goal' : res === 2 ? 'saved' : 'missed', 'g0', aux.soG0, 'g1', aux.soG1);
  if (g && taker >= 0) { const p = state.players[taker]; if (!isScripted(p.act)) { p.act = 'celebrate'; p.actT = 0; } }
  setPhase(ctx, state, 'shootout');
}

function goalScored(ctx, state, team) {
  const b = state.ball, aux = state.aux;
  aux.offMask = 0;
  if (aux.advBy) { if (advantageGoal(state, team)) { recall(ctx, state); return; } bookPending(ctx, state); }   // U75
  addLost(ctx, state, 'goal');
  state.score[team]++;
  const scorer = b.lastTouch, own = scorer >= 0 && state.players[scorer].team !== team ? 1 : 0;
  if (aux.shot === team + 1) { if (team === 0) aux.onTgt0++; else aux.onTgt1++; }
  aux.shot = 0; aux.passTo = -1;
  emit(ctx.events, state.tick, 'goal', 'team', team, 'scorer', scorer, 'own', own);
  emit(ctx.events, state.tick, 'whistle', 'why', 'goal');
  b.owner = -1; b.flags &= ~BALL_FLAGS.HELD;
  // the conceding team kicks off next (restart record reused as "next kick-off team")
  if (state.restart) { state.restart.kind = 'kickoff'; state.restart.team = 1 - team; state.restart.takerId = -1; }
  else state.restart = makeRestartRec('kickoff', 1 - team, CX, LENGTH / 2, -1);
  if (scorer >= 0 && !own) { const p = state.players[scorer]; p.act = 'celebrate'; p.actT = 0; }
  setPhase(ctx, state, 'goal');
}

/**
 * U5 offside check (docs/design/tactics.md §4.1): by the last toucher —
 * the kicker: nothing; a masked team-mate: OFFSIDE (free kick to the defenders at his
 * spot, referee points); another team-mate: mask cleared; an opponent: cleared unless this
 * tick has his save / deflection (then he becomes neutral: aux.offBy). True = whistled.
 */
export function offsideCheck(ctx, state) {
  const b = state.ball, aux = state.aux;
  let lt = ctx.offHit >= 0 ? ctx.offHit : b.lastTouch;   // offHit: a masked mate's own kick (header)
  // U5b (D-U5b-game-2): the intended receiver of the pass, frozen offside, who gets within
  // offside.involve_m of the loose ball is involved in play (attempting to play a ball close to
  // him) — whistled even if a defender or the keeper then gets there first
  const pt = aux.passTo, inv = ctx.T.gameplay.offside?.involve_m ?? 0;
  if (inv > 0 && pt >= 0 && b.owner < 0 && b.z < 2.5 && lt !== pt && state.players[pt].team === aux.offTeam &&
      ((aux.offMask >> (pt - aux.offTeam * 11)) & 1)) {
    const r = state.players[pt], dx = r.x - b.x, dy = r.y - b.y;
    if (dx * dx + dy * dy < inv * inv) lt = pt;
  }
  if (lt < 0 || lt === aux.offBy) return false;
  const q = state.players[lt], t = aux.offTeam;
  if (q.team === t) {
    if (!((aux.offMask >> (lt - t * 11)) & 1)) { aux.offMask = 0; return false; }
    aux.offMask = 0;
    if (t === 0) aux.offs0++; else aux.offs1++;
    const x = clamp(q.x, 1, WIDTH - 1), y = clamp(q.y, 1, LENGTH - 1);
    emit(ctx.events, state.tick, 'offside', 'by', lt, 'team', t, 'x', x, 'y', y);
    emit(ctx.events, state.tick, 'whistle', 'why', 'offside');
    b.owner = -1; b.flags &= ~BALL_FLAGS.HELD;
    if (ctx.T.gameplay.live?.indirect) aux.indir = 1;   // U78: an offside is an indirect free kick
    award(ctx, state, 'freekick', 1 - t, x, y);
    refereePoint(state);
    return true;
  }
  const ev = ctx.events;
  for (let k = 0; k < ev.length; k++) {
    const e = ev[k];
    if (e.t === state.tick && ((e.kind === 'save' && e.gk === lt) || (e.kind === 'deflect' && e.player === lt))) { aux.offBy = lt; return false; }
  }
  aux.offMask = 0;
  return false;
}

/**
 * U5 in-match adjustment (§6.4, D-U5-design-9) for teams with tac.auto: the band from
 * score / minute / red cards with hysteresis — minute bands only enter (and wait
 * holdGameMin game minutes after the last change); a band whose condition no longer holds
 * (the score or the reds changed) is left at once. Writes aux.adj{t} (band | mods << 3),
 * aux.adjT{t}; emits 'tactic'. The sim rebuilds the team's AI view from tacSig.
 */
export function adjustTick(ctx, state) {
  const T = ctx.T, A = T.tactics.adjust, aux = state.aux, minute = gameMinute(state, T);
  const easy = (T.options?.difficulty ?? 'normal') === 'easy';
  for (let t = 0; t < 2; t++) {
    if (!state.tac[t].auto) continue;
    const cur = t === 0 ? aux.adj0 : aux.adj1;
    const g = gameStateBand(T, state, t, minute);
    let nb = g.band;
    if (easy && (nb === 1 || nb === 2)) nb = 0;                 // easy CPU only chases a game
    const nm = g.mods, cb = adjBand(cur), cm = adjMods(cur);
    if (nb === cb && nm === cm) continue;
    const last = t === 0 ? aux.adjT0 : aux.adjT1;
    const sinceMin = (state.tick - last) * ctx.dt * T.gameplay.match.gameMinutesPerHalf / halfLength(state, T);
    const holds = bandHolds(T, state, t, cb, minute);
    if (nm === cm && holds && sinceMin < A.holdGameMin) continue;
    const v = nb | (nm << 3);
    if (t === 0) { aux.adj0 = v; aux.adjT0 = state.tick; } else { aux.adj1 = v; aux.adjT1 = state.tick; }
    emit(ctx.events, state.tick, 'tactic', 'team', t, 'band', nb, 'why', 'band');
  }
}

/** Does band b's own condition still hold for team t (score + minute)? */
function bandHolds(T, state, t, b, minute) {
  if (b === 0) return true;
  const A = T.tactics.adjust, diff = state.score[t] - state.score[1 - t];
  if (b === 1) return diff === 1 && minute >= A.protectMin;
  if (b === 2) return (diff >= 2 && minute >= A.closeMin) || diff >= 3;
  if (b === 3) return (diff === -1 || diff === -2) && minute >= A.chaseMin;
  return diff < 0 && minute >= A.allInMin;
}

/** Ball wholly over a line: throw-in, corner or goal kick (§3.5). */
function ballOutOfPlay(ctx, state, out) {
  const b = state.ball, aux = state.aux;
  const last = b.lastTeam >= 0 ? b.lastTeam : 0;
  if (aux.advBy) { if (advantageOut(state, out)) { recall(ctx, state); return; } bookPending(ctx, state); }   // U75
  aux.shot = 0;
  emit(ctx.events, state.tick, 'whistle', 'why', 'out');
  if (out === 'side') {
    const x = b.x < CX ? 0 : WIDTH, y = clamp(b.y, 1, LENGTH - 1);
    emit(ctx.events, state.tick, 'out', 'type', 'throw', 'team', 1 - last);
    awardOut(ctx, state, 'throw', 1 - last, x, y);
    return;
  }
  const end = out === 'end0' ? 0 : 1;
  let def = 0;
  for (let t = 0; t < 2; t++) if (defendedEnd(t, state.half) === end) def = t;
  const side = b.x < CX ? 0 : 1;
  if (last === def) {
    corner(end, side, _p);
    const into = intoPitch(end);
    emit(ctx.events, state.tick, 'out', 'type', 'corner', 'team', 1 - def);
    awardOut(ctx, state, 'corner', 1 - def, _p[0] + (side === 0 ? 0.5 : -0.5), _p[1] + into * 0.5);
  } else {
    goalKickSpot(end, side, _p);
    emit(ctx.events, state.tick, 'out', 'type', 'goalkick', 'team', def);
    awardOut(ctx, state, 'goalkick', def, _p[0], _p[1]);
  }
}

/**
 * U57: a ball-out restart. With match.outRun_s > 0 (not in a shootout) the 'out' phase runs first: the restart
 * is recorded (no taker yet, takerId −1) and awarded when it ends (rules step); else awarded at once (U56 and before).
 */
function awardOut(ctx, state, kind, team, x, y) {
  if (!((ctx.T.gameplay.match.outRun_s ?? 0) > 0) || state.half >= 5) { award(ctx, state, kind, team, x, y); return; }
  const aux = state.aux;
  aux.kickId = -1; aux.passTo = -1; aux.noDirect = 0; aux.offMask = 0; aux.spWait = 0; aux.fsMask = 0;
  if (state.restart) { const r = state.restart; r.kind = kind; r.team = team; r.x = x; r.y = y; r.takerId = -1; }
  else state.restart = makeRestartRec(kind, team, x, y, -1);
  setPhase(ctx, state, 'out');
}

/**
 * A foul (slide, standing challenge, aerial, box steal; ctx.foul* set by actions.js):
 * whistle and the card decision (D-U3-game-2) now, then the staged stoppage (U4,
 * D-U4-game-0/1): phase 'foul' (everyone stands, the victim falls and gets up, the
 * referee runs to the offender and raises the card) → 'sendoff' after a red (he runs
 * off the pitch) → 'reset' (everyone walks to the restart spots) → free kick / penalty.
 * The card decision draws from the PRNG here, in the same order as before; the card
 * itself (p.card, aux yel/red, the 'card' event) happens when the referee raises it.
 */
function applyFoul(ctx, state) {
  const G = ctx.T.gameplay, by = ctx.foulBy, victim = ctx.foulOn, p = state.players[by], aux = state.aux, b = state.ball;
  ctx.foulBy = -1;
  const defEnd = defendedEnd(p.team, state.half);
  let pen = inPenaltyBox(ctx.foulX, ctx.foulY, defEnd) ? 1 : 0;
  const ind = onlyIndirect(ctx, state, pen);                      // U78 (D-U78-1): not a penalty, an indirect free kick
  if (ind) pen = 0;
  if (p.team === 0) aux.fouls0++; else aux.fouls1++;
  emit(ctx.events, state.tick, 'foul', 'by', by, 'victim', victim, 'penalty', pen, 'x', ctx.foulX, 'y', ctx.foulY);
  if (aux.advBy) bookPending(ctx, state);                         // U75: a new foul: the booking of the earlier one first
  const why = cardFor(ctx, state, by, victim, pen, defEnd);       // 0 none, else CARD_WHY index + 1
  let card = 0, w = -1;                                          // aux.fsCard: 0 none, 1 yellow, 2 red, 3 second yellow
  if (why) {
    let red = why === 3 || why === 4, none = false;              // dogso, serious
    if (!red && p.card >= 1) red = true;                         // second yellow
    if (isGK(by) && red) { red = false; if (p.card >= 1) none = true; }   // keepers are not sent off (no outfield keeper, D-U3-game-2)
    // a team is never reduced below cards.minPlayers (Law 3: 7): a further red is not shown
    if (red && onPitch(state, p.team) <= (G.cards?.minPlayers ?? 7)) { red = false; if (p.card >= 1) none = true; }
    if (!none) {
      const second = red && why !== 3 && why !== 4;
      card = !red ? 1 : second ? 3 : 2;
      w = second ? 4 : why - 1;
    }
  }
  // U75 (D-U75-1): the advantage rule — the fouled side still has the ball in a good spot: play on
  if (startAdvantage(ctx, state, by, victim, pen || ind, card, w)) return;
  aux.indir = ind ? 1 : 0;
  stageFoul(ctx, state, by, victim, pen, card, w, why, true);
}

/** U75: the advantage came to nothing: back to the foul (its own spot, its own card). */
function recall(ctx, state) {
  const aux = state.aux, by = aux.advBy - 1, on = aux.advOn - 1, card = aux.advCard, w = aux.advWhy;
  ctx.foulX = aux.advX; ctx.foulY = aux.advY; ctx.foulBy = -1; ctx.foulKind = 1; ctx.foulSev = 0;
  clearAdvantage(aux); aux.offMask = 0; aux.indir = 0;
  stageFoul(ctx, state, by, on, 0, card, w, 0, false);
}

/** The staged foul of applyFoul (fresh) or of an advantage that came to nothing (recall: nobody falls again). */
function stageFoul(ctx, state, by, victim, pen, card, w, why, fresh) {
  const G = ctx.T.gameplay, p = state.players[by], aux = state.aux, b = state.ball, defEnd = defendedEnd(p.team, state.half);
  emit(ctx.events, state.tick, 'whistle', 'why', ctx.foulKind === 4 ? 'hand' : aux.indir ? 'indirect' : 'foul');
  if (G.live) addLost(ctx, state, card ? 'card' : 'foul');
  aux.fsBy = by; aux.fsOn = victim; aux.fsCard = card; aux.fsWhy = w; aux.fsShown = 0; aux.fsMask = 0;
  refereeFoul(state, by, card ? 'run' : 'point');
  // the victim goes down (fall + lying) for foulSeq.victimDown_s, then gets up (getup_s)
  const F = G.foulSeq;
  if (victim >= 0 && F && fresh) {
    const v = state.players[victim];
    if (!v.sentOff && v.act !== 'slide') {
      const vs = sqrt(v.vx * v.vx + v.vy * v.vy), rp = rollChance(ctx, p, v, vs, why);   // U13: his running speed at the whistle
      const rux = rp > 0 ? v.vx / vs : 0, ruy = rp > 0 ? v.vy / vs : 0;                    // ... and direction (rp > 0 → vs ≥ minSpeed)
      v.act = 'down'; v.actT = 0; v.actDir = F.victimDown_s + F.getup_s;
      // U4-fix-game (D-U4-fix-game-3): he falls AWAY from the offender (along a slide, else
      // offender → victim) by about victimPush_m, keeping his own momentum: 'down' decays the
      // velocity ×0.85 a tick, so the fall travels v·dt·0.85/0.15 (no teleport: ≤ 0.12 m a tick)
      if (p.act === 'slide') { const m = F.slideStopMul ?? 1; p.vx *= m; p.vy *= m; }   // the slide stops at the man
      const push = F.victimPush_m ?? 0;
      if (push > 0) {
        let ux = v.x - p.x, uy = v.y - p.y;
        if (p.act === 'slide') { const sv = sqrt(p.vx * p.vx + p.vy * p.vy); if (sv > 1) { ux = p.vx / sv; uy = p.vy / sv; } }
        const ul = sqrt(ux * ux + uy * uy);
        if (ul > 1e-6) {
          const k = push / (ctx.dt * 0.85 / 0.15) / ul;
          let vx = v.vx + ux * k, vy = v.vy + uy * k;
          const sp = sqrt(vx * vx + vy * vy), cap = F.victimFallMax_mps ?? 9;
          if (sp > cap) { vx *= cap / sp; vy *= cap / sp; }
          v.vx = vx; v.vy = vy;
        }
      }
      // U13 (D-U13-3): a hard foul on a fast runner sometimes sends him rolling along his run
      if (rp > 0 && rand(state) < rp) startRoll(ctx, v, rux, ruy, vs);
      if (G.live) injureFouled(ctx, state, victim);              // U75
    }
  }
  // the restart to come (kind, team, spot); the taker is chosen when the walk back starts
  let x, y, kind;
  if (pen) { penaltySpot(defEnd, _p); x = _p[0]; y = _p[1]; kind = 'penalty'; }
  else {
    foulSpotOf(ctx.foulX, ctx.foulY, defEnd, _p); x = _p[0]; y = _p[1]; kind = 'freekick';
    if (aux.indir) {                                              // U78: in the box, on its own spot, out of the goal area
      const gy = goalLineY(defEnd), into = intoPitch(defEnd), m = G.live.indirect.minDepth_m;
      x = ctx.foulX; y = (ctx.foulY - gy) * into < m ? gy + into * m : ctx.foulY;
    }
  }
  if (state.restart) { const r = state.restart; r.kind = kind; r.team = 1 - p.team; r.x = x; r.y = y; r.takerId = -1; }
  else state.restart = makeRestartRec(kind, 1 - p.team, x, y, -1);
  // dead ball: nobody owns it; it rolls to a stop (stepFoul). U4-fix-game (D-U4-fix-game-4): a ball
  // moving fast at the whistle (a pass / shot just played) is capped at foulSeq.deadBallMax_mps so
  // it stops within ~2 m instead of rolling 10-20 m out of the frame as if play went on
  // U58 (owner: "let the ball roll a bit"): with foulSeq.runOn_s the cap is runBallMax_mps (it rolls on, slowing at runDecel)
  const ro = (G.foulSeq?.runOn_s ?? 0) > 0;
  const bs = sqrt(b.vx * b.vx + b.vy * b.vy), bm = (ro ? G.foulSeq.runBallMax_mps : G.foulSeq?.deadBallMax_mps) ?? 1e9;
  if (bs > bm) { b.vx *= bm / bs; b.vy *= bm / bs; }
  b.owner = -1; b.flags &= ~BALL_FLAGS.HELD; b.at.t = AT_NEVER; b.at.kicker = -1;
  aux.kickId = -1; aux.passTo = -1; aux.shot = 0; aux.noDirect = 0; aux.holdT = 0;
  setPhase(ctx, state, 'foul');
}

/**
 * U13 (D-U13-3): chance that the victim of this foul rolls (gameplay.foulRoll). 0 unless he ran at
 * ≥ minSpeed_mps and the foul was hard: a slide (foulKind 0), a closing speed of the offender
 * toward him ≥ hardClosing_mps, or a card (why > 0). Else base + perSpeed·(speed − min) +
 * perSev·severity, clamped to [0, max]. Pure: the caller draws the PRNG only when > 0.
 */
function rollChance(ctx, p, v, vs, why) {
  const R = ctx.T.gameplay.foulRoll;
  if (!R || !R.enabled || vs < R.minSpeed_mps) return 0;
  const ux = v.x - p.x, uy = v.y - p.y, ul = sqrt(ux * ux + uy * uy);
  const closing = ul > 1e-6 ? ((p.vx - v.vx) * ux + (p.vy - v.vy) * uy) / ul : 0;
  if (!(ctx.foulKind === 0 || closing >= R.hardClosing_mps || why > 0)) return 0;
  return clamp(R.base + R.perSpeed * (vs - R.minSpeed_mps) + R.perSev * ctx.foulSev, 0, R.max);
}

/** True when player i is on his feet (not sliding / down / getting up). */
function upright(state, i) {
  if (i < 0) return true;
  const q = state.players[i];
  return q.sentOff || !(isFloored(q.act) || q.act === 'slide' || q.act === 'dive' || q.act === 'header');
}

/** The dead ball during 'foul' / 'sendoff': it drops and rolls to a stop inside the pitch. */
function deadRoll(ctx, state) {
  const b = state.ball, dt = ctx.dt, F = ctx.T.gameplay.foulSeq;
  if (b.z > 0 || b.vz > 0) {
    b.vz -= ctx.BP.g * dt; b.z += b.vz * dt;
    if (b.z <= 0) { b.z = 0; b.vz = b.vz < -2 ? -b.vz * 0.4 : 0; }
  }
  const dec = (F.runOn_s ?? 0) > 0 && state.phase === 'foul' && state.phaseT < F.runOn_s ? F.runDecel_mps2 : F.ballDecel_mps2;   // U58: the run-on
  const s = sqrt(b.vx * b.vx + b.vy * b.vy), ns = s - dec * dt, k = ns > 0 && s > 1e-9 ? ns / s : 0;
  b.vx = b.vx * k + 0; b.vy = b.vy * k + 0; b.x += b.vx * dt; b.y += b.vy * dt;   // + 0: a stopped ball has v = 0, never −0 (clone ≡ JSON)
  if (b.x < 0.3) { b.x = 0.3; b.vx = 0; } else if (b.x > WIDTH - 0.3) { b.x = WIDTH - 0.3; b.vx = 0; }
  if (b.y < 0.3) { b.y = 0.3; b.vy = 0; } else if (b.y > LENGTH - 0.3) { b.y = LENGTH - 0.3; b.vy = 0; }
  b.spin *= 0.9;
}

/** Phase 'foul' (U4): stand, fall/get up, referee approach + card; then 'sendoff' or 'reset'. */
function stepFoul(ctx, state) {
  const G = ctx.T.gameplay, F = G.foulSeq, R = G.referee, aux = state.aux, rf = state.referee, by = aux.fsBy;
  deadRoll(ctx, state);
  const t = state.phaseT;
  if (aux.fsCard && !aux.fsShown && by >= 0) {
    const q = state.players[by], dx = q.x - rf.x, dy = q.y - rf.y, d = sqrt(dx * dx + dy * dy);
    const sp = sqrt(rf.vx * rf.vx + rf.vy * rf.vy);
    const there = rf.act === 'run' && d <= R.cardRaiseMax_m && (sp < 1.5 || d <= R.cardDist_m + 0.2) && upright(state, by);
    if (there || t >= F.foulMax_s - R.cardShow_s - 0.2) raiseCard(ctx, state);
    return;
  }
  const cardDone = !aux.fsCard || (aux.fsShown && rf.act !== 'yellow' && rf.act !== 'red' && rf.act !== 'whistle');
  const fm = (F.runOn_s ?? 0) > F.freezeMin_s ? F.runOn_s : F.freezeMin_s;    // U58: at least the run-on
  if ((t >= fm && upright(state, aux.fsOn) && upright(state, by) && cardDone) || t >= F.foulMax_s) {
    if (aux.fsCard >= 2) { sendOff(ctx, state, by); setPhase(ctx, state, 'sendoff'); }
    else beginReset(ctx, state);
  }
}

/** The referee raises the decided card (U4: the 'card' event, p.card and the stats happen now). */
function raiseCard(ctx, state) {
  const aux = state.aux, by = aux.fsBy, p = state.players[by], red = aux.fsCard >= 2;
  aux.fsShown = 1;
  if (aux.fsCard !== 2) { if (p.team === 0) aux.yel0++; else aux.yel1++; }
  if (red) { if (p.team === 0) aux.red0++; else aux.red1++; }
  p.card = red ? 2 : 1;
  refereeRaise(state, by, red ? 'red' : 'yellow');
  emit(ctx.events, state.tick, 'card', 'player', by, 'color', red ? 'red' : 'yellow', 'team', p.team, 'why', WHY[aux.fsWhy] ?? 'reckless');
}

/** Phase 'sendoff' (U4): the sent-off player runs off (sim.walkOff); everyone else stands. */
function stepSendOff(ctx, state) {
  const F = ctx.T.gameplay.foulSeq, by = state.aux.fsBy;
  deadRoll(ctx, state);
  const q = by >= 0 ? state.players[by] : null;
  const c = F.sendOffClear_m;
  if (!q || q.x < -c || q.x > WIDTH + c || q.y < -c || q.y > LENGTH + c || state.phaseT >= F.foulMax_s) beginReset(ctx, state);
}

/** Start the walk back (U4): the taker, the walk-in set (wall / penalty box), phase 'reset'. */
function beginReset(ctx, state) {
  const r = state.restart, aux = state.aux, M = ctx.T.gameplay.match;
  r.takerId = chooseTaker(ctx, state, r.kind, r.team, r.x, r.y, PEN_TAKER_NEAR_M);
  const defTeam = 1 - r.team, defEnd = defendedEnd(defTeam, state.half);
  let mask = 0;
  if (r.kind === 'penalty') {
    for (let j = 0; j < state.players.length; j++) {
      const q = state.players[j];
      if (q.sentOff || j === r.takerId || isGK(j)) continue;
      if (inPenaltyBox(q.x, q.y, defEnd) || dist(q.x, q.y, r.x, r.y) < M.wallDistance_m) mask |= 1 << j;
    }
  } else mask = wallMask(ctx, state, r.team, r.x, r.y);
  aux.fsMask = mask;
  humanTaker(state, r.team);
  setPhase(ctx, state, 'reset');
}

const _rt = new Float64Array(3);
/** Phase 'reset' (U4): the ball rolls back to the spot; done when the walk-in set has arrived → the set piece. */
function stepReset(ctx, state) {
  const F = ctx.T.gameplay.foulSeq, r = state.restart, b = state.ball, dt = ctx.dt;
  // the ball back to the spot (it rolls: the ball view spins it from its velocity)
  if (b.z > 0 || b.vz > 0) { b.vz -= ctx.BP.g * dt; b.z += b.vz * dt; if (b.z <= 0) { b.z = 0; b.vz = 0; } }
  const ex = r.x - b.x, ey = r.y - b.y, ed = sqrt(ex * ex + ey * ey);
  let ballOk = false;
  if (ed < 0.05) { b.x = r.x; b.y = r.y; b.vx = 0; b.vy = 0; ballOk = b.z <= 0; }
  else { let v = ed * 6; if (v > F.ballReturn_mps) v = F.ballReturn_mps; b.vx = (ex / ed) * v; b.vy = (ey / ed) * v; b.x += b.vx * dt; b.y += b.vy * dt; }
  let settled = ballOk;
  if (settled) {
    const tol2 = F.settleTol_m * F.settleTol_m;
    for (let i = 0; i < state.players.length; i++) {
      const p = state.players[i];
      if (p.sentOff) continue;
      if (resetTarget(ctx, state, i, _rt) !== 1) continue;
      const dx = _rt[0] - p.x, dy = _rt[1] - p.y;
      if (dx * dx + dy * dy > tol2 || isFloored(p.act)) { settled = false; break; }
    }
  }
  if (settled || state.phaseT >= F.resetMax_s) finishReset(ctx, state);
}

/** End of the walk back: the free kick / penalty, nobody re-placed (no teleport). */
function finishReset(ctx, state) {
  const r = state.restart, b = state.ball;
  b.x = r.x; b.y = r.y; b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0;
  award(ctx, state, r.kind, r.team, r.x, r.y, true);
  refereePoint(state);
  if (r.kind !== 'freekick' || !(ctx.T.gameplay.match.wallMin > 0)) state.aux.fsMask = 0;                  // U73: the wall keeps its men until the kick
}
const WHY = ['reckless', 'tactical', 'dogso', 'serious', 'second'];

/**
 * Card for a foul (U3, D-U3-game-2) → 0 none, or CARD_WHY index + 1:
 *  dogso (3)    the victim had (or was about to get) the ball within cards.dogsoDist_m of the
 *               goal with at most cards.dogsoMaxDefenders of the fouler's team goal-side of him
 *               (the keeper counts); in the box a slide at the ball is only a yellow (penalty given)
 *  serious (4)  severity > tackle.redSeverity
 *  reckless (1) severity > tackle.yellowSeverity
 *  tactical (2) stopping a promising attack: the victim had the ball in the fouler's half with
 *               at most cards.spaMaxDefenders goal-side of him; booked with cards.spaP
 * Severity is set by the foul site (ctx.foulSev); referee strictness (tackle.refereeMul) scales it.
 */
function cardFor(ctx, state, by, victim, pen, defEnd) {
  const Tk = ctx.T.gameplay.tackle, C = ctx.T.gameplay.cards, aux = state.aux;
  if (!C) return ctx.foulSev > Tk.yellowSeverity ? (ctx.foulSev > Tk.redSeverity ? 4 : 1) : 0;
  const ref = Tk.refereeMul[aux.ref] ?? 1, sev = ctx.foulSev * (1 + (ref - 1) * C.strictnessSev);
  // U3-fix-game (D-U3-fix-game-2): a player already on a yellow gets some benefit of the
  // doubt (the reckless threshold + secondYellowMargin, the tactical booking × secondYellowSpaMul)
  const booked = state.players[by].card >= 1;
  const yThr = Tk.yellowSeverity + (booked ? C.secondYellowMargin ?? 0 : 0);
  const spa = C.spaP * ref * (booked ? C.secondYellowSpaMul ?? 1 : 1);
  const v = victim >= 0 ? state.players[victim] : null, poss = ctx.foulPoss;
  if (v && poss) {
    const gy = goalLineY(defEnd), dv = Math.abs(v.y - gy), dGoal = dist(v.x, v.y, CX, gy);
    let goalSide = 0, fieldSide = 0;
    for (let j = state.players[by].team * TEAM_SIZE; j < state.players[by].team * TEAM_SIZE + TEAM_SIZE; j++) {
      const q = state.players[j];
      if (j === by || q.sentOff || q.act === 'down' || q.act === 'getup' || q.act === 'roll') continue;
      if (Math.abs(q.y - gy) < dv - 0.5 && Math.abs(q.x - v.x) < Math.abs(q.y - v.y) + 6) { goalSide++; if (!isGK(j)) fieldSide++; }
    }
    // U58 (D-U58-3, owner: "red card if he is the last defender and the attacker is going toward goal"): no outfield
    // team-mate of the fouler goal-side of the victim (the keeper alone may be), the victim within cards.lastMan_m of
    // the goal line and moving toward the goal (speed ≥ lastManSpeed_mps, within lastManCone_deg of the goal centre).
    // In the box a slide at the ball stays a yellow (penalty given), as for the dogso above. No PRNG draw.
    const LM = C.lastMan_m ?? 0;
    if (LM > 0 && fieldSide === 0 && !isGK(by) && dv < LM) {
      const vs2 = v.vx * v.vx + v.vy * v.vy, gx = CX - v.x, gyy = gy - v.y, gd = Math.sqrt(gx * gx + gyy * gyy);
      const ms = C.lastManSpeed_mps ?? 2, cosC = C.lastManCos ?? 0.5;
      if (vs2 >= ms * ms && gd > 1e-6 && (v.vx * gx + v.vy * gyy) >= cosC * Math.sqrt(vs2) * gd) return pen && ctx.foulKind === 0 ? 1 : 3;
    }
    // U29 (D-U29-2): cards.dogsoP (SIMULATION) = the referee sees an obvious chance; absent = always (no PRNG draw)
    if (dGoal < C.dogsoDist_m && goalSide <= C.dogsoMaxDefenders && (C.dogsoP === undefined || rand(state) < C.dogsoP)) {
      if (!(pen && ctx.foulKind === 0)) return 3;
      return 1;
    }
    if (sev > Tk.redSeverity) return 4;
    if (sev > yThr) return 1;
    if (dv < LENGTH / 2 && goalSide <= C.spaMaxDefenders && rand(state) < spa) return 2;
    return 0;
  }
  if (sev > Tk.redSeverity) return 4;
  if (sev > yThr) return 1;
  return 0;
}

/**
 * Red card: the player is sent off (he walks off, sim.walkOff); a human controlling
 * him moves to the team-mate nearest the ball; his team's formation closes up
 * (teams.applySendOffShape, state.slotOf).
 */
function sendOff(ctx, state, i) {
  const p = state.players[i];
  p.sentOff = true; p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0;
  if (state.ball.owner === i) state.ball.owner = -1;
  applySendOffShape(ctx.T, state, p.team);
  for (let s = 0; s < 2; s++) {
    if (state.ctrlOf[s] !== i) continue;
    const b = state.ball;
    let best = -1, bd = 1e18;
    for (let j = p.team * TEAM_SIZE + 1; j < p.team * TEAM_SIZE + TEAM_SIZE; j++) {
      const q = state.players[j];
      if (q.sentOff || (q.ctrl >= 0 && q.ctrl !== s)) continue;   // U8 co-op: not the other slot's player
      const dx = q.x - b.x, dy = q.y - b.y, d2 = dx * dx + dy * dy;
      if (d2 < bd) { bd = d2; best = j; }
    }
    if (best >= 0) setControl(state, s, best);
  }
}
