// live.js — U75 "live match" rules (D-U75-1..3), called by rules.js. All knobs in gameplay.live; without the
// section the match runs as before. Deterministic: dmath through common.js, PRNG only where an event may happen.
//
//  advantage  after a foul outside the box with no red card, when the fouled side still has (or is clearly first
//             to) the ball from halfway on, play goes on for up to window_s. The opponents win it, or it goes out
//             with nothing gained → the whistle, back to the spot. Else the advantage is over; a yellow card
//             waits for the next dead ball. State: aux.adv* (state.js).
//  added      time lost in a half (goals, cards, substitutions, injuries, fouls; aux.lostM, game minutes) is
//             added to it: announced when the regular time is up (event 'added', aux.addM); an attack in the last
//             metres is allowed to finish (attackDist_m, attackMax_s).
//  injury     a hard foul, or sprinting on empty legs, may injure a player (event 'injury', aux.injMask): he limps
//             (speedMul, no sprint) until he is replaced. Keepers are left out; one per team and match at most.

import { rand } from '../engine/math/prng.js';
import { emit } from './events.js';
import { TEAM_SIZE } from './state.js';
import { LENGTH, attackedEnd } from './pitch.js';
import { refereeRaise } from './ai/referee.js';
import { halfLength } from './rules.js';
import { isGK, isFloored } from './common.js';

const WHY = ['reckless', 'tactical', 'dogso', 'serious', 'second'];

/** Seconds of play per displayed game minute. */
const minuteS = (state, T) => (state.aux.halfLen > 0 ? state.aux.halfLen : T.gameplay.match.halfLength_s) / T.gameplay.match.gameMinutesPerHalf;

/** Displayed minutes of added time being played (1, 2, …), 0 in regular time. */
export function addedMinute(state, T) {
  if (!state.aux?.addM || state.half > 4 || state.phase === 'halftime' || state.phase === 'end') return 0;
  const over = state.clock - halfLength(state, T);
  return over < 0 ? 0 : Math.floor(over / minuteS(state, T)) + 1;
}

/** Add the game minutes lost by `what` (gameplay.live.added.lost) to this half. */
export function addLost(ctx, state, what) {
  const A = ctx.T.gameplay.live?.added;
  if (A && state.half <= 4) state.aux.lostM += A.lost[what] ?? 0;
}

/** True while the half goes on after its regular time: added time left, or an attack in the last metres. */
export function addedLeft(ctx, state) {
  const A = ctx.T.gameplay.live.added, aux = state.aux;
  if (!A || state.half > 4) return false;
  if (aux.addM === 0) return true;                       // announced on the next tick (stepLive)
  const end = halfLength(state, ctx.T) + aux.addM * minuteS(state, ctx.T);
  if (state.clock < end) return true;
  if (state.clock >= end + A.attackMax_s) return false;
  const b = state.ball, t = b.lastTeam;
  if (t !== 0 && t !== 1) return false;
  return (attackedEnd(t, state.half) === 1 ? LENGTH - b.y : b.y) < A.attackDist_m && b.vx * b.vx + b.vy * b.vy < 1600 && !(b.owner >= 0 && isGK(b.owner));
}

/** Once per tick (rules.js), every phase. */
export function stepLive(ctx, state) {
  const L = ctx.T.gameplay.live, aux = state.aux, ph = state.phase;
  if (state.half > 4 || ph === 'halftime' || ph === 'end' || ph === 'goal') return;
  if (L.added && aux.addM === 0 && state.clock >= halfLength(state, ctx.T)) {
    const A = L.added, et = state.half > 2, hi = et ? A.maxEt : A.max[state.half - 1];
    let m = Math.round((et ? A.baseEt : A.base[state.half - 1]) + aux.lostM);
    m = m < 1 ? 1 : m > hi ? hi : m;
    aux.addM = m;
    emit(ctx.events, state.tick, 'added', 'min', m, 'half', state.half);
  }
  if (ph !== 'play') return;
  if (aux.advBy !== 0 && aux.advT >= 0) stepAdvantage(ctx, state, L.advantage);
  if (L.injury && state.tick % 60 === 0) muscle(ctx, state, L.injury);
}

// ---------------------------------------------------------------- advantage

/** A foul just given (rules.applyFoul): true = play on (the advantage starts), false = whistle. */
export function startAdvantage(ctx, state, by, victim, pen, card, w) {
  const A = ctx.T.gameplay.live?.advantage, aux = state.aux, b = state.ball;
  if (!A || pen || card >= 2 || state.half >= 5 || victim < 0) return false;
  const v = state.players[victim], t = v.team;
  if (state.players[by].team === t || isGK(by)) return false;
  const e = attackedEnd(t, state.half), prog = e === 1 ? b.y / LENGTH : 1 - b.y / LENGTH;
  if (prog < A.minProgress) return false;
  // the carrier rides a light challenge: he keeps his feet and the ball
  const own = b.owner;
  let ok = own >= 0 && state.players[own].team === t && !isFloored(state.players[own].act);
  if (!ok && own < 0 && ctx.foulPoss && ctx.foulKind === 1 && ctx.foulSev < A.rideSev && v.act === 'down'
    && rand(state) < A.rideBase + A.ridePerPoint * (v.attr.dribbling - 5)) {
    v.act = 'run'; v.actT = 0; b.owner = victim; b.lastTouch = victim; b.lastTeam = t; ok = true;
    if (aux.noOwnId === victim) { aux.noOwnId = -1; aux.noOwnT = 0; }
    if (aux.noOwnId < 0) { aux.noOwnId = by; aux.noOwnT = A.rideFree_s; }
  }
  if (!ok) {
    if (own >= 0) return false;
    let mine = 1e9, his = 1e9;
    for (let j = 0; j < state.players.length; j++) {
      const q = state.players[j];
      if (j === victim || j === by || q.sentOff || isFloored(q.act)) continue;
      const d = ctx.ttb[j];
      if (q.team === t) { if (d < mine) mine = d; } else if (d < his) his = d;
    }
    if (!(mine < A.looseMax_s && mine + A.looseLead_s < his)) return false;
  }
  aux.advBy = by + 1; aux.advOn = victim + 1; aux.advX = ctx.foulX; aux.advY = ctx.foulY; aux.advT = 0;
  aux.advCard = card; aux.advWhy = w;
  emit(ctx.events, state.tick, 'advantage', 'team', t, 'by', by, 'x', ctx.foulX, 'y', ctx.foulY);
  return true;
}

const advTeam = (state) => state.players[state.aux.advOn - 1].team;

function stepAdvantage(ctx, state, A) {
  const aux = state.aux, b = state.ball, t = advTeam(state);
  aux.advT += ctx.dt;
  if (b.owner >= 0 && state.players[b.owner].team !== t) { ctx.advLost = 1; return; }          // they won it back
  const gain = attackedEnd(t, state.half) === 1 ? b.y - aux.advY : aux.advY - b.y;
  if (aux.shot === t + 1 || aux.advT >= A.window_s || (b.owner >= 0 && gain >= A.gain_m)) endAdvantage(aux);
}
function endAdvantage(aux) { if (aux.advCard) aux.advT = -1; else clearAdvantage(aux); }
/** Every field back to 0: the keyframe's rules tail is only sent while something is set (codec.js). */
export function clearAdvantage(aux) { aux.advBy = 0; aux.advOn = 0; aux.advX = 0; aux.advY = 0; aux.advT = 0; aux.advCard = 0; aux.advWhy = 0; }

/** The ball went out during the advantage: true = nothing gained, back to the foul. A shot had its chance. */
export function advantageOut(state) { return state.aux.advT >= 0 && state.aux.shot !== advTeam(state) + 1; }
/** A goal during the advantage: true = scored by the offenders' side (back to the foul). */
export function advantageGoal(state, team) { return state.aux.advT >= 0 && team !== advTeam(state); }

/** Dead ball after an advantage: the yellow card that waited (shown at once, no stoppage of its own). */
export function bookPending(ctx, state) {
  const aux = state.aux, by = aux.advBy - 1, p = state.players[by];
  if (aux.advCard === 1 && p.card === 0 && !p.sentOff) {
    p.card = 1;
    if (p.team === 0) aux.yel0++; else aux.yel1++;
    addLost(ctx, state, 'card');
    refereeRaise(state, by, 'yellow');
    emit(ctx.events, state.tick, 'card', 'player', by, 'color', 'yellow', 'team', p.team, 'why', WHY[aux.advWhy] ?? 'reckless');
  }
  clearAdvantage(aux);
}

// ---------------------------------------------------------------- U78: handball, dangerous play

/**
 * A ball kicked by an opponent hits a player's body (sim.playerContacts): at arm height it may be a handball
 * (live.hand: p, less from close range, where nobody has time to move the arm). Keepers are left out.
 * A blocked shot is booked (foulSev). True = given; rules.applyFoul whistles it (foul kind 4, no victim).
 */
export function handBall(ctx, state, c, team) {
  const H = ctx.T.gameplay.live.hand, aux = state.aux, b = state.ball, k = aux.kickId;
  if (k < 0 || isGK(c.id) || state.players[k].team === team || state.phase !== 'play' || state.half >= 5 || ctx.foulBy >= 0) return false;
  if (b.z < H.z_m[0] || b.z > H.z_m[1] || c.speed < H.minSpeed_mps) return false;
  const p = aux.kickT < H.react_s ? H.pClose : H.p;
  if (rand(state) >= p) return false;
  ctx.foulBy = c.id; ctx.foulOn = -1; ctx.foulX = b.x; ctx.foulY = b.y; ctx.foulKind = 4; ctx.foulPoss = 0; ctx.foulSub = 0;
  ctx.foulSev = aux.shot === 2 - team ? H.shotSev : 0;
  return true;
}

/** Is this foul only an indirect free kick? A light push in the box, away from the ball or on a man without it. */
export function onlyIndirect(ctx, state, pen) {
  const D = ctx.T.gameplay.live?.indirect;
  if (!D || !pen || (ctx.foulKind !== 1 && ctx.foulKind !== 2)) return false;
  return ctx.foulPoss ? ctx.foulSev < D.lightSev : ctx.foulSev < D.offBallSev;
}

// ---------------------------------------------------------------- injuries

/** May player i still be injured? (outfield, fit, nobody else of his team injured so far this match) */
function canInjure(state, i) {
  const t = state.players[i].team, m = state.aux.injMask;
  return !isGK(i) && !state.players[i].sentOff && ((m >> (t * TEAM_SIZE)) & 0x7ff) === 0;
}
function injure(ctx, state, i, why) {
  state.aux.injMask |= 1 << i;
  addLost(ctx, state, 'injury');
  emit(ctx.events, state.tick, 'injury', 'player', i, 'team', state.players[i].team, 'why', why);
}
/** The victim of a staged foul (he is down): a chance by severity (ctx.foulSev); he stays down longer. */
export function injureFouled(ctx, state, i) {
  const I = ctx.T.gameplay.live.injury;
  if (!I || !canInjure(state, i)) return;
  if (rand(state) >= I.foulBase + I.foulPerSev * ctx.foulSev) return;
  state.players[i].actDir += I.down_s;
  injure(ctx, state, i, 'foul');
}
/** Once a second: one player in turn; running hard on empty legs may pull a muscle. */
function muscle(ctx, state, I) {
  const i = (state.tick / 60) % (2 * TEAM_SIZE) | 0, p = state.players[i];
  if (p.stamina > I.muscleStamina || p.vx * p.vx + p.vy * p.vy < I.muscleSpeed_mps * I.muscleSpeed_mps || !canInjure(state, i)) return;
  if (rand(state) < I.muscleP) injure(ctx, state, i, 'muscle');
}
