// ai/team.js — CPU entry point (SYNTHESIS §3.4–§3.5, §4.8 step 2).
//
// aiThink(ctx, state) writes the intents (ctx.ivx/ivy desired velocity,
// ctx.req* one action request) of every player no human controls. It is a
// pure function of the state, the tuning and the match PRNG; nothing is
// allocated (scratch lives in ctx.aiw, ai/roles.js initAI).
//
//   dead ball            → ai/setpiece.js deadPhase (positions + the taker)
//   open play, per tick:
//     roles               ai/roles.js   (CHASE / PRESS / MARK / RECEIVE)
//     shared line         ai/shape.js   prepareShape
//     keeper              ai/keeper.js
//     carrier             ai/carrier.js (utility: shoot / pass / dribble / cross / clear)
//     off the ball        here: chase or receive (with headers/volleys; a
//                         chaser near the carrier jockeys until his
//                         difficulty-scaled challenge window commits),
//                         press, mark goal-side (cutting the lane to the ball),
//                         support (shape.supportTarget) or return to shape
// Difficulty (T.ai.level, §3.4 table) acts through decisionInterval_s,
// decisionNoise, aimSigma_deg, passSigma_deg, stealMul, slideRate_perS,
// cpuSpeedMul and keeperReaction_s.

import { skillAdvantage, skillIntent, skillDuel, knockChase, SK } from '../skills.js';   // U16/R1: a dribbling move's advantage window; U17/R2: CPU moves
import { rand } from '../../engine/math/prng.js';
import { CX, LENGTH, WIDTH, GOAL, defendedEnd, attackedEnd, objInPenaltyBox } from '../pitch.js';
import { REQ, openGoalR, atan2, atan2R, sincosAt, sqrt, abs, isScripted, isGK, isBusy, attackGoalY, attackAngle, iqOf, ownGoalY, attackSign } from '../common.js';
import { keeperThink } from './keeper.js';
import { carrier } from './carrier.js';
import { keeperCallPass } from './backpass.js';   // U17 J2: the single-player keeper's CALL (back pass)
import { deadPhase } from './setpiece.js';
import { foulSeqIntents } from './foulseq.js';
import { approachStep, offSpot } from './approach.js';
import { ROLE, assignRoles, initAI } from './roles.js';
import { prepareShape, formationTarget, supportTarget, zoneRow, clampZone } from './shape.js';
import { Z } from '../zones.js';
import { request, moveToT, levelOf, nearestOppR, sprintNow } from './util.js';
import { receiveSpot } from './intercept.js';   // U26 (P3): the pass receiver waits for the ball
import { laneMarginR } from './lanes.js';
import { FX, dutyRow } from '../tactics.js';
import { diveHeadTarget } from '../actions.js';
import { ASK, askOf, shielding } from '../duel.js';   // U92

export { initAI, formationTarget, ROLE };

const _t = new Float64Array(2);
const _hc = new Float64Array(5);   // U47: openGoalR register (header placement)
const _rm = new Float64Array(3);   // U43: nearestOppR register (header clearance)
const AI_HEADER_MAX_V = 20;
const AI_DIVE_SCAN_M = 12;       // m: U13 diving-header scan only for a ball this close (a flight_s look-ahead never reaches further)      // m/s: faster balls are blocked by the body, not headed (CPU, D-S6-4)

/** AI intents for every player not controlled by a human (§4.8 step 2). */
export function aiThink(ctx, state) {
  const b = state.ball;
  if (!ctx.aiw) initAI(ctx);
  if (state.phase !== 'play') {
    const ph = state.phase;
    // U4 (D-U4-game-1): staged foul — everybody stands ('foul', 'sendoff') or walks back ('reset')
    if (ph === 'foul' || ph === 'sendoff') {
      // U58 (owner: "at a foul let the ball roll 3 s, the players position themselves"): with foulSeq.runOn_s
      // everybody but the offender / victim jogs to the free-kick positions (deadPhase) while the ball rolls on
      if ((ctx.T.gameplay.foulSeq.runOn_s ?? 0) > 0 && state.restart) { prepareShape(ctx, state, state.restart.team); deadPhase(ctx, state); }
      foulSeqIntents(ctx, state); return;
    }
    // U57: offSpot first, so deadPhase already sees the re-armed approach (a guest that saw the award only in
    // a snapshot; the taker now arrives running from the run-on and must not be turned to his aim first)
    const appr = ph !== 'reset' && ph !== 'out' && (state.aux.spWait !== 0 || offSpot(ctx, state));
    prepareShape(ctx, state, state.restart ? state.restart.team : -1); deadPhase(ctx, state);
    if (ph === 'reset') foulSeqIntents(ctx, state);
    else if (appr) approachStep(ctx, state);     // U10: the taker runs in (ai/approach.js); U57: not while the ball rolls out
    return;
  }
  const poss = b.owner >= 0 ? state.players[b.owner].team : -1;
  // shape possession (U1-ai-space, D-U1-ai-2): a pass in flight to a team-mate keeps the passing
  // team in its attacking shape. On the 146 m pitch the ball is in flight ~70 % of open play,
  // and with the shape keyed to the owner only, both teams fell back to the neutral shape for
  // every pass: the supporting players never reached their attacking spots (MF ~25 m short).
  const rcv = state.aux.passTo;
  const sposs = poss >= 0 ? poss : rcv >= 0 ? state.players[rcv].team : -1;
  // prepareShape first: assignRoles → formationTarget reads aiw.line/ballD, which
  // must be this tick's values (no hidden context state; B3 fun-det-critic)
  prepareShape(ctx, state, sposs);
  assignRoles(ctx, state, poss);
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    if (p.ctrl >= 0 || p.sentOff) continue;
    ctx.ivx[i] = 0; ctx.ivy[i] = 0;
    if (isScripted(p.act)) continue;
    if (p.act === 'skill') { skillIntent(ctx, state, i); continue; }   // U17/R2: a CPU dribbling move / a bitten defender runs its script
    if (isGK(i)) { keeperThink(ctx, state, i); continue; }
    // U18/R3 (D-U18-R3-2): his knock-on push still loose: race onto it (sprint), as a human holding SPRINT
    if (p.skCd > 0 && b.owner < 0 && (p.skill & 7) === SK.KNOCKON && b.lastTouch === i && state.phase === 'play') { knockChase(ctx, state, i); continue; }
    if (b.owner === i) { if (!(state.ctl[0].call === 3 || state.ctl[1].call === 3) || !keeperCallPass(ctx, state, i)) carrier(ctx, state, i); continue; }   // U17 J2
    offBall(ctx, state, i, poss, sposs);
  }
}

/** U13: a CPU diving header only near a goal (ai.roles.diveAttack_m of the goal attacked, diveDefend_m of its own). */
function diveZone(state, p, R) {
  const ga = abs(p.y - attackGoalY(p.team, state.half)), go = abs(p.y - ownGoalY(p.team, state.half)), dx = abs(p.x - CX);
  return (ga < R.diveAttack_m && dx < R.diveAttack_m) || (go < R.diveDefend_m && dx < R.diveDefend_m + 4);
}

function offBall(ctx, state, i, poss, sposs) {
  const b = state.ball, p = state.players[i], w = ctx.aiw, A = ctx.AIt[p.team];
  switch (w.role[i]) {
    case ROLE.CHASE: case ROLE.RECEIVE: {
      if (poss === 1 - p.team && jockey(ctx, state, i)) { maybeSlide(ctx, state, i, poss); return; }
      const k = ctx.ttk[i], RB = A.roles.receive;
      // U26 (P3, D-U26-3): the pass receiver with time to spare jogs to a later point of the ball's path and
      // waits for it (arrives braking, faces it) instead of sprinting into the earliest one
      const kw = w.role[i] === ROLE.RECEIVE && RB && RB.brake && b.owner < 0 ? receiveSpot(ctx, state, i, RB) : -1;
      if (kw >= 0) { _t[0] = ctx.path[kw * 3]; _t[1] = ctx.path[kw * 3 + 1]; moveToT(ctx, state, i, _t, false, 9999); }
      else { _t[0] = ctx.path[k * 3]; _t[1] = ctx.path[k * 3 + 1]; moveToT(ctx, state, i, _t, true, 0); turbo(ctx, state, i, 0); }
      const ex = p.x - b.x, ey = p.y - b.y, d = sqrt(ex * ex + ey * ey), zc = b.z + ctx.BP.r, C = ctx.T.gameplay.controls;
      // no header straight back at a ball that was just played (stops "header tennis")
      if (b.owner < 0 && zc >= C.airBallZ_m[0] && zc <= C.airBallZ_m[1] && d < 1.6 && !isBusy(p) &&
          state.aux.kickT >= A.roles.headerGap_s && b.vx * b.vx + b.vy * b.vy < AI_HEADER_MAX_V * AI_HEADER_MAX_V * ctx.BP.loftK * ctx.BP.loftK &&   // U6: lofts fly loftK faster
          !(w.role[i] === ROLE.RECEIVE && controlsHigh(ctx, state, i))) {
        request(ctx, i, REQ.HEADER, headerAim(ctx, state, i), 1, -1);
      } else if (b.owner < 0 && b.z > 0.1 && d < AI_DIVE_SCAN_M && !isBusy(p) && state.aux.kickT >= A.roles.headerGap_s &&
          b.vx * b.vx + b.vy * b.vy < AI_HEADER_MAX_V * AI_HEADER_MAX_V * ctx.BP.loftK * ctx.BP.loftK &&
          !(w.role[i] === ROLE.RECEIVE && controlsHigh(ctx, state, i)) && diveZone(state, p, A.roles) && diveHeadTarget(ctx, state, i) >= 0) {
        // U13 (D-U13-2): the ball will pass ahead of him beyond header reach but within a dive: diving header
        request(ctx, i, REQ.HEADER, headerAim(ctx, state, i), 1, -1);
      } else maybeSlide(ctx, state, i, poss);
      return;
    }
    case ROLE.PRESS: {
      // goal-side of the carrier, closing the way to the goal
      const o = state.players[b.owner];
      const ogy = ownGoalY(p.team, state.half), dx = CX - o.x, dy = ogy - o.y, l = sqrt(dx * dx + dy * dy) || 1;
      _t[0] = o.x + (dx / l) * A.roles.pressGoalSide_m; _t[1] = o.y + (dy / l) * A.roles.pressGoalSide_m;
      // U5 cover shadow (§3.4.3): toward the pass line to the most dangerous receiver
      const r = w.shadowRcv[p.team], sh = A.roles.pressShadow;
      if (r >= 0 && sh > 0) {
        const q = state.players[r], ex = q.x - o.x, ey = q.y - o.y, el = sqrt(ex * ex + ey * ey) || 1;
        _t[0] += (o.x + (ex / el) * 1.5 - _t[0]) * sh; _t[1] += (o.y + (ey / el) * 1.5 - _t[1]) * sh;
      }
      moveToT(ctx, state, i, _t, true, 0);
      turbo(ctx, state, i, 1);
      maybeSlide(ctx, state, i, poss);
      return;
    }
    case ROLE.RUN: {
      // U15: winger run (roles.attackRoles); calling for it first (markOf 0), then sprinting (1)
      // U55: markOf 2 = AMAGO coming short, 3 = AMAGO going in behind, 4 = third man in behind (roles.dummyRuns)
      const mk = w.markOf[i];
      if (mk >= 2) dummyTarget(ctx, state, i, mk, _t); else runTarget(ctx, state, i, _t);
      moveToT(ctx, state, i, _t, mk !== 0, -1);
      if (mk === 1 || mk >= 3) runSprint(ctx, state, i);
      return;
    }
    case ROLE.OFFER: {
      // U15: come short to offer the carrier a passing line
      offerTarget(ctx, state, i, _t);
      moveToT(ctx, state, i, _t, askOf(state, i) === ASK.NEAR, -1);   // U92: asked for, he comes running
      return;
    }
    case ROLE.DOUBLE:
      // U15: 2 v 1 (own function: keeps this switch small enough for V8 to optimize without boxing)
      doubleMove(ctx, state, i, poss);
      return;
    case ROLE.SCREEN: {
      // U5 (§3.4.2): the carrier is beyond our engage depth: block the way to goal at that depth
      const o = state.players[b.owner];
      const sgn = attackSign(p.team, state.half), ogy = ownGoalY(p.team, state.half);
      const cd = (o.y - ogy) * sgn, e = w.engage[p.team] - 1.5, f = cd > 1 ? (e > 0 ? e : 0) / cd : 0;
      _t[0] = CX + (o.x - CX) * f; _t[1] = ogy + (o.y - ogy) * f;
      moveToT(ctx, state, i, _t, false, -1);   // −1 = roles.returnSprintBeyond_m (util.moveToT; U10: no double argument)
      return;
    }
    case ROLE.BLOCK: {
      // U29 (D-U29-1): into the carrier's shooting line, blockDist_m (+ blockStep_m) toward our goal centre
      const o = state.players[b.owner], R = A.roles;
      const ogy = ownGoalY(p.team, state.half), dx = CX - o.x, dy = ogy - o.y, l = sqrt(dx * dx + dy * dy) || 1;
      const r = R.blockDist_m + w.markOf[i] * R.blockStep_m;
      _t[0] = o.x + (dx / l) * r; _t[1] = o.y + (dy / l) * r;
      moveToT(ctx, state, i, _t, true, 0);
      return;
    }
    case ROLE.COVER: {
      // U5: behind the defender who stepped out, toward our goal
      const c = state.players[w.markOf[i]];
      const ogy = ownGoalY(p.team, state.half), dx = CX - c.x, dy = ogy - c.y, l = sqrt(dx * dx + dy * dy) || 1;
      _t[0] = c.x + (dx / l) * A.roles.coverDrop_m; _t[1] = c.y + (dy / l) * A.roles.coverDrop_m;
      moveToT(ctx, state, i, _t, true, 0);
      return;
    }
    case ROLE.MARK: {
      // goal-side of the man, pulled toward the ball to cut the pass lane
      const o = state.players[w.markOf[i]];
      const ogy = ownGoalY(p.team, state.half), dx = CX - o.x, dy = ogy - o.y, l = sqrt(dx * dx + dy * dy) || 1;
      // U6 (D-U6-game-3): TIGHT marking stands closer to the man and is pulled less toward the ball
      const tight = ctx.dutyFx[dutyRow(state, i) + FX.markTight];
      const g = A.roles.markGoalSide_m * (1 - 0.6 * tight), c = A.roles.markBallSide * (1 - 0.7 * tight);
      const mx = o.x + (dx / l) * g, my = o.y + (dy / l) * g;
      _t[0] = mx + (b.x - mx) * c; _t[1] = my + (b.y - my) * c;
      // U5-fix-game (D-U5-fix-game-1): in a compact block a midfielder marks in his zone, not up the pitch
      const F = A.formations;
      if (F.mfGapOut_m > 0 && F.markSlack_m < 50 && p.role === 'MF' && w.ballD[p.team] < F.mfGapZone * LENGTH) {
        const sg = attackSign(p.team, state.half), lim = w.line[p.team] + F.mfGapOut_m + F.markSlack_m;
        if ((_t[1] - ogy) * sg > lim) _t[1] = ogy + sg * lim;
      }
      // U5b (D-U5b-game-2): on a trap step-up a defender marking a forward steps up with the line
      // (he leaves the man offside instead of keeping him on)
      if (w.lineState[p.team] > 0 && p.role === 'DF') {
        const sg = attackSign(p.team, state.half), lim = w.line[p.team] - (1 - p.attr.positioning / 10) * F.trapLag_m;
        if ((_t[1] - ogy) * sg < lim) _t[1] = ogy + sg * lim;
      }
      moveToT(ctx, state, i, _t, true, 0);
      turbo(ctx, state, i, 2);
      return;
    }
    default: {
      let full = false;
      if (sposs === p.team) {
        supportTarget(ctx, state, i, _t);
        // attacking transition (U1-ai-space): a support target more than attackSprint_m
        // up the pitch is sprinted to, so the forwards actually join the attack on the long
        // pitch (they jogged and stayed ~5 m ahead of the ball while their spot was ~30 m ahead)
        const ahead = (_t[1] - p.y) * attackSign(p.team, state.half);
        if (ahead > (A.roles.attackSprint_m ?? 1e9)) full = true;   // U5c: a mistimed run is no longer a sprint (D-U5c-game-2)
        // U5 counter (§3.2): everyone sprints forward in the window after the opponent lost it
        if (A.roles.counterSprint > 0 && ahead > 0) {
          const lt = p.team === 0 ? state.aux.lossT1 : state.aux.lossT0;
          if (state.tick - lt < A.carrier.counter_s / ctx.dt) full = true;
        }
        // U73: caught beyond the line that stepped up, he runs back onside (the sharper his IQ, the sooner)
        if (ahead < 0 && A.offside.iq && state.aux.offRule && state.aux.passTo !== i) {
          const sg = attackSign(p.team, state.half);
          if ((p.y - ownGoalY(p.team, state.half)) * sg - w.offLine[p.team] > (10 - iqOf(p)) * A.offside.iq.back_m - 1) full = true;
        }
      } else {
        formationTarget(ctx, state, i, sposs, _t);
        if (w.lineState[p.team] > 0 && p.role === 'DF') full = true;   // U5b: the trap steps up at a sprint
        // U30 P13 (D-U30-1, SIMULATION: roles.recoverBeyond_m > 0): the opponents have the ball and he is
        // more than recoverBeyond_m on the wrong side of it (farther from his own goal): sprint back
        const RB = A.roles.recoverBeyond_m;
        if (RB > 0 && sposs === 1 - p.team) {
          const sg = attackSign(p.team, state.half), og = ownGoalY(p.team, state.half);
          if ((p.y - og) * sg > (b.y - og) * sg + RB) full = true;
        }
      }
      const zo = zoneRow(ctx, state, i);
      if (zo >= 0) { drawnMove(ctx, state, i, zo, full); return; }   // U66: how hard he runs to be on his spot
      const rs = ctx.dutyFx[dutyRow(state, i) + FX.recSprint_m];
      moveToT(ctx, state, i, _t, full, rs > 0 ? rs : -1);
      if (full) turbo(ctx, state, i, 2);
    }
  }
}

/**
 * U54 (D-U54-2, owner: "the CPU players should be able to sprint"): a CPU run at full speed to _t uses
 * SPRINT like a human holding it (runSprint: top speed x sprintMul by pace while the energy p.spr lasts;
 * an empty tank = no boost and no recharge until the run ends) when it is long enough:
 * kind 0 chase / receive a loose ball, 1 press the carrier (roles.turbo.chase_m), 2 a marker or a
 * defender / attacker far from his spot on a full-speed run (turbo.run_m). No PRNG draw.
 */
function turbo(ctx, state, i, kind) {
  const TB = ctx.AIt[state.players[i].team].roles.turbo;
  if (!TB || !(TB.chase_m > 0) || levelOf(ctx, state, state.players[i].team).turbo === 0) return;   // EASY CPU: no turbo
  const p = state.players[i], dx = _t[0] - p.x, dy = _t[1] - p.y, lim = kind === 2 ? TB.run_m : TB.chase_m;
  if (dx * dx + dy * dy < lim * lim) return;
  sprintNow(ctx, state, i);
}

/**
 * Challenge timing (B2-fix-game): a chaser close to the opposing carrier
 * jockeys level.jockey_m goal-side of him and only commits to the ball in
 * challenge windows (ai.roles.challengeWindow_s) whose hash < level.challengeCommit.
 * The hash is a stateless function of (window, player, match), so CPU
 * challenges vary in timing without extra state, and harder levels commit
 * more often and stand off closer. Returns true while jockeying.
 */
function jockey(ctx, state, i) {
  const b = state.ball, p = state.players[i], o = state.players[b.owner], A = ctx.AIt[p.team];
  const qx = p.x - o.x, qy = p.y - o.y;
  if (qx * qx + qy * qy > A.roles.jockeyRange_m * A.roles.jockeyRange_m) return false;
  const lv = levelOf(ctx, state, p.team);
  const W = Math.max(1, Math.round(A.roles.challengeWindow_s / ctx.dt));
  // U16/R1 (D-U16-R1-3): wrong-footed by a dribbling move (its advantage window): no commit, and he
  // reads the carrier skill.advReadLag_s late (jockeys off where the carrier was)
  if (o.skCd > 0 && skillAdvantage(ctx, o)) return jockeyLate(ctx, state, i, o);
  if (windowHash(((state.tick + i * 11) / W) | 0, i, state.aux.firstKick + state.aux.ref * 2) < lv.challengeCommit * A.roles.commitMul) return false;
  const ogy = ownGoalY(p.team, state.half), dx = CX - o.x, dy = ogy - o.y, l = sqrt(dx * dx + dy * dy) || 1;
  const jm = lv.jockey_m * A.roles.jockeyMul;
  _t[0] = o.x + (dx / l) * jm; _t[1] = o.y + (dy / l) * jm;
  moveToT(ctx, state, i, _t, true, 0);
  return true;
}



/**
 * U15b (owner: "does a runner use the turbo?"): a winger in the run phase sprints like a human
 * holding SPRINT: ctx.sprint 2 (mover top speed × sprintMul by pace, sim.movePlayers) while his
 * sprint energy p.spr lasts (control.sprintEnergy drains it; it recharges when he stops sprinting),
 * and his intent is scaled by the same factor (as control.js does for a human).
 */
function runSprint(ctx, state, i) {
  if (ctx.AIt[state.players[i].team].roles.runSprint !== 1) return;
  sprintNow(ctx, state, i);
}


/**
 * U66 (D-U66-6): a player with a drawn spot goes to it (_t) at the pace of his EFFORT: HARD sprints from 6 m, with the
 * SPRINT burst from turbo.run_m on; NORMAL from 14 m; EASY jogs until he is 34 m away.
 */
function drawnMove(ctx, state, i, zo, full) {
  const ef = ctx.zn[zo + Z.effort];
  moveToT(ctx, state, i, _t, full && ef !== 2, ef === 1 ? 6 : ef === 2 ? 34 : 14);
  if (ef === 1 || (full && ef === 0)) turbo(ctx, state, i, 2);
}

/** U15 DOUBLE: close the carrier from the side away from the first defender (markOf), and challenge. */
function doubleMove(ctx, state, i, poss) {
  const p = state.players[i], b = state.ball, A = ctx.AIt[p.team], w = ctx.aiw;
  const o = state.players[b.owner], f = state.players[w.markOf[i]];
  let ux = o.x - f.x, uy = o.y - f.y;
  const ul = sqrt(ux * ux + uy * uy) || 1; ux /= ul; uy /= ul;
  let vx = -uy, vy = ux;
  if (vx * (p.x - o.x) + vy * (p.y - o.y) < 0) { vx = -vx; vy = -vy; }
  const sd = A.roles.doubleSide_m;
  const ex = o.x - p.x, ey = o.y - p.y;
  if (ex * ex + ey * ey < 2.2 * 2.2 && jockeyCommit(ctx, state, i)) { _t[0] = b.x; _t[1] = b.y; }
  else { _t[0] = o.x + vx * sd + ux * 0.6; _t[1] = o.y + vy * sd + uy * 0.6; }
  moveToT(ctx, state, i, _t, true, 0);
  maybeSlide(ctx, state, i, poss);
}

/** U16/R1: jockey off the carrier's position skill.advReadLag_s ago (a late read; rare path, own function). */
function jockeyLate(ctx, state, i, o) {
  const p = state.players[i], lag = ctx.T.gameplay.skill.advReadLag_s, lv = levelOf(ctx, state, p.team), A = ctx.AIt[p.team];
  const ox = o.x - o.vx * lag, oy = o.y - o.vy * lag;
  const ogy = ownGoalY(p.team, state.half), dx = CX - ox, dy = ogy - oy, l = sqrt(dx * dx + dy * dy) || 1;
  const jm = lv.jockey_m * A.roles.jockeyMul;
  _t[0] = ox + (dx / l) * jm; _t[1] = oy + (dy / l) * jm;
  moveToT(ctx, state, i, _t, true, 0);
  return true;
}

/** U15: the doubler commits to the ball in the same difficulty-scaled challenge windows as a jockeying chaser. */
function jockeyCommit(ctx, state, i) {
  const o = state.players[state.ball.owner];
  if (o && o.skCd > 0 && skillAdvantage(ctx, o)) return false;   // U16/R1: wrong-footed by a dribbling move
  const A = ctx.AIt[state.players[i].team], lv = levelOf(ctx, state, state.players[i].team);
  const W = Math.max(1, Math.round(A.roles.challengeWindow_s / ctx.dt));
  return windowHash(((state.tick + i * 11) / W) | 0, i, state.aux.firstKick + state.aux.ref * 2) < lv.challengeCommit * A.roles.commitMul;
}

// U15 offer spots around the carrier: (lateral, forward) unit offsets, forward = the attack direction
const OFFER_DIR = new Float64Array([-0.77, 0.64, 0.77, 0.64, -1, 0.09, 1, 0.09, -0.64, -0.77, 0.64, -0.77]);
const _or = new Float64Array(5);

/**
 * U15 OFFER spot of player i into out: of six points offerDist_m from the carrier (diagonal ahead,
 * square, diagonal behind) the one with the best lane from the ball, minus the run to it
 * (offerMoveW per 10 m) and minus crowding (another team-mate within offerSpace_m), plus a little
 * for forward spots. Forwards stay onside.
 */
function offerTarget(ctx, state, i, out) {
  const p = state.players[i], b = state.ball, t = p.team, A = ctx.AIt[t].roles, w = ctx.aiw;
  const o = state.players[b.owner], sgn = attackSign(t, state.half), og = ownGoalY(t, state.half);
  const D = A.offerDist_m, sp2 = A.offerSpace_m * A.offerSpace_m;
  const lim = state.aux.offRule ? w.offLine[t] - 1 : 1e9;
  let bs = -1e9, bx = p.x, by = p.y;
  for (let k = 0; k < 6; k++) {
    const lx = OFFER_DIR[k * 2], fy = OFFER_DIR[k * 2 + 1];
    let x = o.x + lx * D, y = o.y + sgn * fy * D;
    if (x < 3 || x > WIDTH - 3 || y < 3 || y > LENGTH - 3) continue;
    if ((y - og) * sgn > lim) y = og + sgn * lim;
    _or[0] = b.x; _or[1] = b.y; _or[2] = x; _or[3] = y; _or[4] = ctx.AI.lanes.supportSpeed_mps;
    let sc = laneMarginR(ctx, state, t, _or, 0) * 0.001;
    if (sc > 0.6) sc = 0.6;
    const mx = x - p.x, my = y - p.y;
    sc -= A.offerMoveW * sqrt(mx * mx + my * my) * 0.1 - 0.15 * fy;
    for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
      if (j === i || j === b.owner) continue;
      const q = state.players[j], qx = q.x - x, qy = q.y - y;
      if (qx * qx + qy * qy < sp2) { sc -= 0.3; break; }
    }
    if (sc > bs) { bs = sc; bx = x; by = y; }
  }
  out[0] = bx; out[1] = by;
}

/**
 * U15 RUN target of winger i into out: down his flank (wingWide_m from the touchline) when the ball
 * is central or on the far side, a diagonal inside (to CX ± 0.12·W) when the ball is out on his wing;
 * depth: wingAhead_m ahead of himself while calling, the run's end beyond that while running, held
 * onside (offside line − 0.8 m) with the offside rule on (the through ball is led into the space).
 */
function runTarget(ctx, state, i, out) {
  const p = state.players[i], b = state.ball, t = p.team, A = ctx.AIt[t].roles, w = ctx.aiw;
  const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half);
  formationTarget(ctx, state, i, t, out);
  const side = out[0] < CX ? -1 : 1;
  const ballOut = (b.x - CX) * side > 0.2 * WIDTH;
  let tx = ballOut ? CX + side * 0.12 * WIDTH : CX + side * (WIDTH * 0.5 - A.wingWide_m);
  let d = (p.y - og) * sgn + (w.markOf[i] === 1 ? A.wingRunDepth_m : A.wingAhead_m);
  const lim = state.aux.offRule ? w.offLine[t] - 0.8 : LENGTH - 8;
  if (d > lim) d = lim;
  if (d > LENGTH - 8) d = LENGTH - 8;
  if (w.markOf[i] === 0) tx = p.x + (tx - p.x) * 0.3;            // calling: a step toward the lane, arm up
  out[0] = tx < 2 ? 2 : tx > WIDTH - 2 ? WIDTH - 2 : tx; out[1] = og + sgn * d;
  const zo = zoneRow(ctx, state, i);
  if (zo >= 0) clampZone(ctx, state, i, zo, out, 8);          // U66: the run ends near his zone
}

/**
 * U55 (D-U55-2/3) AMAGO / third-man target of i into out (ai.roles.dummy): coming short (mk 2) check_m back
 * toward the ball and a little toward it sideways; in behind (mk 3) go_m beyond the offside line, angled
 * toward the goal; the third man (mk 4) the same, in the lane of the forward who came short (aiw.runRef).
 * At most LENGTH − 6 deep.
 */
function dummyTarget(ctx, state, i, mk, out) {
  const p = state.players[i], b = state.ball, t = p.team, DM = ctx.AIt[t].roles.dummy, w = ctx.aiw;
  const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half);
  if (mk === 2) {
    out[0] = p.x + (b.x - p.x) * 0.15; out[1] = p.y - sgn * DM.check_m;
    return;
  }
  if (mk === 5) {                                             // U89: the wall pass — straight on, past his man, up to the line
    const CB = ctx.AIt[t].roles.combo, lim = state.aux.offRule ? w.offLine[t] - 0.5 : LENGTH - 8;
    let d = (p.y - og) * sgn + CB.ahead_m;
    if (d > lim) d = lim;
    if (d > LENGTH - 8) d = LENGTH - 8;
    const x = p.x + (CX - p.x) * CB.inside;
    out[0] = x < 3 ? 3 : x > WIDTH - 3 ? WIDTH - 3 : x; out[1] = og + sgn * d;
    return;
  }
  const lx = mk === 4 ? state.players[w.runRef[i]].x : p.x;
  let d = w.offLine[t] + DM.go_m;
  if (d > LENGTH - 6) d = LENGTH - 6;
  const tx = lx + (CX - lx) * 0.25;
  out[0] = tx < 3 ? 3 : tx > WIDTH - 3 ? WIDTH - 3 : tx; out[1] = og + sgn * d;
}

/** Stateless hash of (window, player, salt) → [0, 1). */
function windowHash(w, i, salt) {
  let h = Math.imul(w ^ Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(salt + 7, 0x7feb352d), 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * The intended receiver of a lofted pass brings it down instead of heading it on (U1-ai-space,
 * D-U1-ai-3): 56 headers a match, only 10 % to a team-mate, turned every long ball and switch of
 * play into a coin flip. He still heads it when an opponent is within receiveContest_m (an aerial
 * duel) or when he is within headerShoot_m of the attacked goal (a header at goal).
 */
function controlsHigh(ctx, state, i) {
  const p = state.players[i], A = ctx.AIt[p.team].roles, gy = attackGoalY(p.team, state.half);
  if (abs(gy - p.y) < (A.headerShoot_m ?? 0)) return false;
  _n[0] = p.x; _n[1] = p.y; nearestOppR(state, p.team, _n, 0);
  return _n[2] > (A.receiveContest_m ?? 1e9);
}
const _n = new Float64Array(3);

/** Header/volley aim: at goal when within 30 m of it, else upfield. */
function headerAim(ctx, state, i) {
  const p = state.players[i], agy = attackGoalY(p.team, state.half), HO = ctx.AIt[p.team].roles.headerOut;
  // U43 (P45, D-U43-1, SIM only: roles.headerOut absent in arcade): a defender heading in his own box with an
  // opponent within press_m puts it behind (toward his goal line, out_m outside the near post) with chance p
  if (HO && objInPenaltyBox(p, defendedEnd(p.team, state.half))) {
    _rm[0] = p.x; _rm[1] = p.y; nearestOppR(state, p.team, _rm, 0);
    if (_rm[2] < HO.press_m && rand(state) < HO.p) {
      const ogy = ownGoalY(p.team, state.half), sx = p.x < CX ? -1 : 1;
      return atan2(ogy - p.y, CX + sx * (GOAL.halfWidth + HO.out_m) - p.x);
    }
  }
  if (abs(agy - p.y) < (ctx.AIt[p.team].roles.headerAtGoal_m ?? 30)) {
    // U47 (P54 A, D-U47-1, SIM only: roles.headerCorner absent in arcade): the header at goal went to the
    // middle of the mouth (CX), straight at the keeper; aim k of the way to the open point far from him
    // (openGoalR, block_m). No PRNG draw.
    const HC = ctx.AIt[p.team].roles.headerCorner;
    if (HC) {
      _hc[0] = p.x; _hc[1] = p.y; _hc[2] = HC.block_m; openGoalR(state, p.team, agy, _hc, 0);
      return atan2(agy - p.y, CX + (_hc[3] - CX) * HC.k - p.x);
    }
    return atan2(agy - p.y, CX - p.x);
  }
  // U46 (P52 A, D-U46-1, SIM only: roles.headerLay absent in arcade): in the attacked box but too far to head
  // at goal, the straight-upfield header crossed the goal line inside the frame (a weak attempt the keeper always
  // had): from far_m out, head it to the freest mate within mate_m instead (opponent ≥ free_m from him), else lay it wide (side_deg
  // off the attack axis toward his own side). No PRNG draw.
  const HL = ctx.AIt[p.team].roles.headerLay;
  if (HL && abs(agy - p.y) >= HL.far_m && objInPenaltyBox(p, attackedEnd(p.team, state.half))) {
    let best = -1, bf = HL.free_m;
    for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
      const q = state.players[j];
      if (j === i || q.sentOff) continue;
      const dx = q.x - p.x, dy = q.y - p.y;
      if (dx * dx + dy * dy > HL.mate_m * HL.mate_m) continue;
      _rm[0] = q.x; _rm[1] = q.y; nearestOppR(state, p.team, _rm, 0);
      if (_rm[2] > bf) { bf = _rm[2]; best = j; }
    }
    if (best >= 0) return atan2(state.players[best].y - p.y, state.players[best].x - p.x);
    const a = attackAngle(p.team, state.half), s = (p.x < CX ? 1 : -1) * attackSign(p.team, state.half);
    return a + s * HL.side_deg * Math.PI / 180;
  }
  return attackAngle(p.team, state.half);
}

/** CPU slide tackle near an opposing carrier (rate level.slideRate_perS, from in front/side). */
function maybeSlide(ctx, state, i, poss) {
  const b = state.ball, p = state.players[i], RA = ctx.AIt[p.team].roles;
  if (poss !== 1 - p.team || b.z > 0.3 || isBusy(p)) return;
  const dx = b.x - p.x, dy = b.y - p.y, d = sqrt(dx * dx + dy * dy);
  if (d > (RA.slideReach_m ?? 2.4) || d < 0.5) return;
  // facing test cos(atan2(ball − p) − face) ≥ 0.7, through the register (no boxed doubles)
  _t[0] = b.y - p.y; _t[1] = b.x - p.x; atan2R(_t, 0);
  _t[0] -= p.face; sincosAt(_t, 0);
  if (_t[1] < (RA.slideFacing ?? 0.7)) return;
  // last-ditch: a carrier inside our box draws more (and riskier) slides (penalties, B3/sim-alloc-balance)
  const o = state.players[b.owner];
  const box = objInPenaltyBox(o, defendedEnd(p.team, state.half)) ? RA.boxSlideMul ?? 1 : 1;
  // U4-fix-game (D-U4-fix-game-5): a HUMAN carrier standing / shielding the ball (speed < slideStill_mps)
  // is challenged on foot (autoSteal), rarely slid into: the ball is at his feet, so a slide is a foul.
  // Human carriers only, so CPU v CPU balance (fun.mjs fouls / cards / set-piece goals) is unchanged
  const sv = RA.slideStill_mps ?? 0;
  const still = o.ctrl >= 0 && (o.vx * o.vx + o.vy * o.vy < sv * sv || shielding(state, o)) ? RA.slideStillMul ?? 1 : 1;
  // U9-fix: no slide that would carry him more than slideOut_m over the touch / goal line (a slide at a
  // winger running along the line went 6–8 m off the pitch). Its end point: the slide (v0 = max(v,
  // slideMinV) + slideBoost, slideDecel over slideDuration) plus the floor drift (× 0.85 per tick).
  // Worked out before the rate draw (always run: no first-time branch) and applied after it, so the
  // PRNG stream only differs where such a slide is dropped
  const Tk = ctx.T.gameplay.tackle, pv = sqrt(p.vx * p.vx + p.vy * p.vy), D = Tk.slideDuration_s;
  const v0 = (pv > Tk.slideMinV_mps ? pv : Tk.slideMinV_mps) + Tk.slideBoost_mps, v1 = v0 - Tk.slideDecel_mps2 * D;
  const run = v1 > 0 ? v0 * D - 0.5 * Tk.slideDecel_mps2 * D * D + v1 * ctx.dt * (0.85 / 0.15) : (v0 * v0) / (2 * Tk.slideDecel_mps2);
  const sx = b.x + b.vx * 0.12 - p.x, sy = b.y + b.vy * 0.12 - p.y, sl = sqrt(sx * sx + sy * sy), k = sl > 1e-6 ? run / sl : 0;
  const ex = p.x + sx * k, ey = p.y + sy * k, om = RA.slideOut_m ?? 1e9;
  const off = ex < -om || ex > WIDTH + om || ey < -om || ey > LENGTH + om;
  // U18/R3 (D-U18-R3-1): a carrier in a dribbling move (or its advantage window) is read, not slid into
  const duel = o.skCd > 0 && skillDuel(ctx, o) ? ctx.T.gameplay.skill.duelSlideMul ?? 1 : 1;
  if (rand(state) >= levelOf(ctx, state, p.team).slideRate_perS * RA.slideMul * box * still * duel * ctx.dt) return;
  if (off) return;
  _t[0] = b.y + b.vy * 0.12 - p.y; _t[1] = b.x + b.vx * 0.12 - p.x; atan2R(_t, 0);
  request(ctx, i, REQ.SLIDE, _t[0], 1, -1);
}
