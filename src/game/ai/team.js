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

import { rand } from '../../engine/math/prng.js';
import { CX, LENGTH, WIDTH, defendedEnd, objInPenaltyBox } from '../pitch.js';
import { REQ, atan2, atan2R, sincosAt, sqrt, abs, isScripted, isGK, isBusy, attackGoalY, attackAngle, ownGoalY, attackSign } from '../common.js';
import { keeperThink } from './keeper.js';
import { carrier } from './carrier.js';
import { deadPhase } from './setpiece.js';
import { foulSeqIntents } from './foulseq.js';
import { approachStep, offSpot } from './approach.js';
import { ROLE, assignRoles, initAI } from './roles.js';
import { prepareShape, formationTarget, supportTarget } from './shape.js';
import { request, moveToT, levelOf, nearestOppR } from './util.js';
import { FX, dutyRow } from '../tactics.js';
import { diveHeadTarget } from '../actions.js';

export { initAI, formationTarget, ROLE };

const _t = new Float64Array(2);
const AI_HEADER_MAX_V = 20;
const AI_DIVE_SCAN_M = 12;       // m: U13 diving-header scan only for a ball this close (a flight_s look-ahead never reaches further)      // m/s: faster balls are blocked by the body, not headed (CPU, D-S6-4)

/** AI intents for every player not controlled by a human (§4.8 step 2). */
export function aiThink(ctx, state) {
  const b = state.ball;
  if (!ctx.aiw) initAI(ctx);
  if (state.phase !== 'play') {
    const ph = state.phase;
    // U4 (D-U4-game-1): staged foul — everybody stands ('foul', 'sendoff') or walks back ('reset')
    if (ph === 'foul' || ph === 'sendoff') { foulSeqIntents(ctx, state); return; }
    prepareShape(ctx, state, state.restart ? state.restart.team : -1); deadPhase(ctx, state);
    if (ph === 'reset') foulSeqIntents(ctx, state);
    else if (state.aux.spWait !== 0 || offSpot(ctx, state)) approachStep(ctx, state);     // U10: the taker runs in (ai/approach.js)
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
    if (isGK(i)) { keeperThink(ctx, state, i); continue; }
    if (b.owner === i) { carrier(ctx, state, i); continue; }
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
      const k = ctx.ttk[i];
      _t[0] = ctx.path[k * 3]; _t[1] = ctx.path[k * 3 + 1];
      moveToT(ctx, state, i, _t, true, 0);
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
      maybeSlide(ctx, state, i, poss);
      return;
    }
    case ROLE.SCREEN: {
      // U5 (§3.4.2): the carrier is beyond our engage depth: block the way to goal at that depth
      const o = state.players[b.owner];
      const sgn = attackSign(p.team, state.half), ogy = ownGoalY(p.team, state.half);
      const cd = (o.y - ogy) * sgn, e = w.engage[p.team] - 1.5, f = cd > 1 ? (e > 0 ? e : 0) / cd : 0;
      _t[0] = CX + (o.x - CX) * f; _t[1] = ogy + (o.y - ogy) * f;
      moveToT(ctx, state, i, _t, false, -1);   // −1 = roles.returnSprintBeyond_m (util.moveToT; U10: no double argument)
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
      } else {
        formationTarget(ctx, state, i, sposs, _t);
        if (w.lineState[p.team] > 0 && p.role === 'DF') full = true;   // U5b: the trap steps up at a sprint
      }
      const rs = ctx.dutyFx[dutyRow(state, i) + FX.recSprint_m];
      moveToT(ctx, state, i, _t, full, rs > 0 ? rs : -1);
    }
  }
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
  if (windowHash(((state.tick + i * 11) / W) | 0, i, state.aux.firstKick + state.aux.ref * 2) < lv.challengeCommit * A.roles.commitMul) return false;
  const ogy = ownGoalY(p.team, state.half), dx = CX - o.x, dy = ogy - o.y, l = sqrt(dx * dx + dy * dy) || 1;
  const jm = lv.jockey_m * A.roles.jockeyMul;
  _t[0] = o.x + (dx / l) * jm; _t[1] = o.y + (dy / l) * jm;
  moveToT(ctx, state, i, _t, true, 0);
  return true;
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
  const p = state.players[i], agy = attackGoalY(p.team, state.half);
  return abs(agy - p.y) < (ctx.AIt[p.team].roles.headerAtGoal_m ?? 30) ? atan2(agy - p.y, CX - p.x) : attackAngle(p.team, state.half);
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
  const still = o.ctrl >= 0 && o.vx * o.vx + o.vy * o.vy < sv * sv ? RA.slideStillMul ?? 1 : 1;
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
  if (rand(state) >= levelOf(ctx, state, p.team).slideRate_perS * RA.slideMul * box * still * ctx.dt) return;
  if (off) return;
  _t[0] = b.y + b.vy * 0.12 - p.y; _t[1] = b.x + b.vx * 0.12 - p.x; atan2R(_t, 0);
  request(ctx, i, REQ.SLIDE, _t[0], 1, -1);
}
