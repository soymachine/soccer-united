// rules.js — match flow (SYNTHESIS §3.5, §4.8 step 7): kick-off, goals, ball
// out of play (throw-in / corner / goal kick), fouls from slide tackles (free
// kick, or penalty in the box; cards), halves with time scaling, and the
// phase machine. Every set piece resolves: the CPU takes after aux.takeT
// (0.9–1.5 s), a human taker auto-takes after controls.autoTakeAfter_s, and
// the sim forces a take after FORCE_TAKE_S whatever happens.
//
// Clock: state.clock = seconds played in the current half (real sim time),
// running in play and set pieces (not during kick-off waits, goal
// celebrations or half-time). A half lasts aux.halfLen (or
// gameplay.match.halfLength_s, 150 s = 2.5 min) and is shown as 45 game
// minutes (gameMinute). No stoppage time (B2 scope). A half ends at the
// first open-play tick after the time is up, so a pending set piece is
// still taken.
//
// Phase changes emit 'phase' events; restarts 'whistle'/'out'/'foul'/'card'.

import { rand } from '../engine/math/prng.js';
import { BALL_FLAGS, AT_NEVER, placeForKickoff, TEAM_SIZE, makeRestartRec } from './state.js';
import {
  CX, WIDTH, LENGTH, GOAL, GOAL_AREA, ballOut, isGoal, defendedEnd, attackedEnd, goalLineY, intoPitch,
  inPenaltyBox, penaltySpot, corner, goalKickSpot, PENALTY_BOX,
} from './pitch.js';
import { kickoffLayouts, formationOf } from './teams.js';
import { emit } from './events.js';
import { defaultAim } from './control.js';
import { REQ, clamp, dist, setControl, isGK, atan2, cos, sin, sqrt } from './common.js';

export const RESTART_PHASES = Object.freeze(['kickoff', 'throw', 'corner', 'goalkick', 'freekick', 'penalty']);
const FORCE_TAKE_S = 7;          // any set piece is taken by then (stuck guard)
const HALFTIME_S = 2;
const _p = new Float64Array(2);

/** Half length (s) for a state. */
export function halfLength(state, T) { return state.aux.halfLen > 0 ? state.aux.halfLen : T.gameplay.match.halfLength_s; }

/** Displayed game minute (0..90) for the HUD: 45 game minutes per half. */
export function gameMinute(state, T) {
  const M = T.gameplay.match;
  return (state.half - 1) * M.gameMinutesPerHalf + Math.min(1, state.clock / halfLength(state, T)) * M.gameMinutesPerHalf;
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
  aux.kickId = -1; aux.passTo = -1; aux.shot = 0; aux.noDirect = 0; aux.holdT = 0; aux.penDive = 9;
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
  for (let s = 0; s < 2; s++) {
    const c = state.ctrlOf[s];
    if (c < 0 || state.players[c].team !== team) continue;
    setControl(state, s, r.takerId);
    state.ctl[s].aim = defaultAim(state, team);
    state.ctl[s].fireT = -1;
  }
}

/**
 * Award a set piece: phase = kind, ball spotted, taker chosen and placed,
 * opponents ≥ wallDistance away (a wall for free kicks near goal; penalty box
 * cleared for penalties; box set-up for corners).
 */
export function award(ctx, state, kind, team, x, y) {
  const M = ctx.T.gameplay.match, b = state.ball, aux = state.aux;
  resetActs(state);
  b.x = x; b.y = y; b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0;
  b.owner = -1; b.flags = 0; b.at.t = AT_NEVER; b.at.kicker = -1;
  aux.kickId = -1; aux.passTo = -1; aux.shot = 0; aux.noDirect = 0; aux.holdT = 0; aux.penDive = 9;
  aux.takeT = (kind === 'penalty' ? 1.2 : 0.9) + 0.6 * rand(state);
  const taker = chooseTaker(state, kind, team, x, y);
  if (state.restart) { const r = state.restart; r.kind = kind; r.team = team; r.x = x; r.y = y; r.takerId = taker; }
  else state.restart = makeRestartRec(kind, team, x, y, taker);
  setPhase(ctx, state, kind);

  // taker behind the ball, facing the default aim
  const tp = state.players[taker], aim = defaultAim(state, team);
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
function chooseTaker(state, kind, team, x, y) {
  if (kind === 'goalkick') return team * TEAM_SIZE;
  let best = -1, bs = 1e9;
  for (let j = team * TEAM_SIZE + 1; j < team * TEAM_SIZE + TEAM_SIZE; j++) {
    const q = state.players[j];
    if (q.sentOff) continue;
    const s = kind === 'penalty' ? -q.attr.shooting * 100 + j : dist(q.x, q.y, x, y);
    if (s < bs) { bs = s; best = j; }
  }
  return best;
}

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

/** Corner: 4 attackers into the box (near post, far post, spot, edge), 4 markers goal-side of them. */
function setupCorner(state, team, taker, defEnd) {
  const gy = goalLineY(defEnd), into = intoPitch(defEnd);
  const spots = [[CX - 3, 5], [CX + 3, 7], [CX - 1, 11], [CX + 5, 13]];
  let usedA = 0, usedD = 0;
  for (let k = 0; k < 4; k++) {
    const tx = spots[k][0], ty = gy + into * spots[k][1];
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

  if (isRestart(ph)) {
    state.clock += ph === 'kickoff' ? 0 : dt;
    if (ctx.taken) { state.restart = null; setPhase(ctx, state, 'play'); return; }
    // stuck guard: force the default take
    if (state.phaseT >= FORCE_TAKE_S && state.restart) {
      const r = state.restart;
      ctx.req[r.takerId] = REQ.RESTART; ctx.reqDir[r.takerId] = defaultAim(state, r.team); ctx.reqPow[r.takerId] = -1; ctx.reqTo[r.takerId] = -1;
    }
    // dead ball stays on its spot (a thrown-in ball is HELD by the taker)
    if (!(b.flags & BALL_FLAGS.HELD) && state.restart) { b.x = state.restart.x; b.y = state.restart.y; b.vx = 0; b.vy = 0; b.vz = 0; b.z = 0; }
    return;
  }
  if (ph === 'goal') {
    if (state.phaseT >= M.goalFreeze_s) beginKickoff(ctx, state, state.restart ? state.restart.team : 0);
    return;
  }
  if (ph === 'halftime') {
    if (state.phaseT >= HALFTIME_S) {
      state.half = 2; state.clock = 0;
      beginKickoff(ctx, state, 1 - aux.firstKick);
    }
    return;
  }
  if (ph === 'end') return;

  // ---- open play ----
  state.clock += dt;
  const sp = b.vx * b.vx + b.vy * b.vy;
  aux.stillT = sp < 0.0025 && b.owner < 0 ? aux.stillT + dt : 0;

  // foul from a slide (actions.slideContacts)
  if (ctx.foulBy >= 0) { applyFoul(ctx, state); return; }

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
  if (state.clock >= halfLength(state, ctx.T)) {
    emit(ctx.events, state.tick, 'whistle', 'why', state.half >= 2 ? 'end' : 'half');
    b.owner = -1; b.flags &= ~BALL_FLAGS.HELD; b.vx = 0; b.vy = 0; b.vz = 0;
    setPhase(ctx, state, state.half >= 2 ? 'end' : 'halftime');
  }
}

function goalScored(ctx, state, team) {
  const b = state.ball, aux = state.aux;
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

/** Ball wholly over a line: throw-in, corner or goal kick (§3.5). */
function ballOutOfPlay(ctx, state, out) {
  const b = state.ball, aux = state.aux;
  const last = b.lastTeam >= 0 ? b.lastTeam : 0;
  aux.shot = 0;
  emit(ctx.events, state.tick, 'whistle', 'why', 'out');
  if (out === 'side') {
    const x = b.x < CX ? 0 : WIDTH, y = clamp(b.y, 1, LENGTH - 1);
    emit(ctx.events, state.tick, 'out', 'type', 'throw', 'team', 1 - last);
    award(ctx, state, 'throw', 1 - last, x, y);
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
    award(ctx, state, 'corner', 1 - def, _p[0] + (side === 0 ? 0.5 : -0.5), _p[1] + into * 0.5);
  } else {
    goalKickSpot(end, side, _p);
    emit(ctx.events, state.tick, 'out', 'type', 'goalkick', 'team', def);
    award(ctx, state, 'goalkick', def, _p[0], _p[1]);
  }
}

/** Foul from a slide: cards by severity, then a free kick or (in the fouler's box) a penalty. */
function applyFoul(ctx, state) {
  const Tk = ctx.T.gameplay.tackle, by = ctx.foulBy, victim = ctx.foulOn, p = state.players[by], aux = state.aux;
  ctx.foulBy = -1;
  const defEnd = defendedEnd(p.team, state.half);
  const pen = inPenaltyBox(ctx.foulX, ctx.foulY, defEnd) ? 1 : 0;
  if (p.team === 0) aux.fouls0++; else aux.fouls1++;
  emit(ctx.events, state.tick, 'foul', 'by', by, 'victim', victim, 'penalty', pen);
  emit(ctx.events, state.tick, 'whistle', 'why', 'foul');
  const sev = ctx.foulSev;
  if (sev > Tk.yellowSeverity) {
    const red = sev > Tk.redSeverity || p.card >= 1;
    p.card = red ? 2 : 1;
    emit(ctx.events, state.tick, 'card', 'player', by, 'color', red ? 'red' : 'yellow');
    if (red) sendOff(state, by);
  }
  if (pen) {
    penaltySpot(defEnd, _p);
    award(ctx, state, 'penalty', 1 - p.team, _p[0], _p[1]);
  } else {
    // never inside the goal area line of the defenders' own goal; on the pitch
    let x = clamp(ctx.foulX, 0.5, WIDTH - 0.5), y = clamp(ctx.foulY, 0.5, LENGTH - 0.5);
    const gy = goalLineY(defEnd), into = intoPitch(defEnd);
    if ((y - gy) * into < GOAL_AREA.depth && Math.abs(x - CX) < GOAL.halfWidth + 6) y = gy + into * GOAL_AREA.depth;
    award(ctx, state, 'freekick', 1 - p.team, x, y);
  }
}

/** Red card: the player leaves the pitch; a human controlling him moves on. */
function sendOff(state, i) {
  const p = state.players[i];
  p.sentOff = true; p.x = -4; p.y = LENGTH / 2 + (p.team ? 4 : -4); p.vx = 0; p.vy = 0; p.act = 'idle';
  if (state.ball.owner === i) state.ball.owner = -1;
  for (let s = 0; s < 2; s++) {
    if (state.ctrlOf[s] !== i) continue;
    for (let j = p.team * TEAM_SIZE + 9; j > p.team * TEAM_SIZE; j--) if (!state.players[j].sentOff) { setControl(state, s, j); break; }
  }
}
