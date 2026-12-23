// ai/setpiece.js — CPU behaviour while the ball is dead (SYNTHESIS §3.5):
// kick-off, throw-in, corner, goal kick, free kick, penalty and the goal
// celebration walk-back.
//
// Positioning (every AI player not taking the kick):
//   goal       walk back to the home position
//   kickoff / penalty  stay where rules.js placed them
//   corner     players rules.setupCorner put in the box (4 attackers, 4
//              markers; U10: they run there during the approach, ai/approach.js)
//              hold; everyone else takes his formation spot
//   freekick   the wall (defenders within wallHold_m of the ball) holds;
//              near goal the attacking FW/MF move into box spots
//              (U45, SIM: ai.setPieces.fkMark, the defenders not in the wall
//              mark those runners goal-side)
//   throw      the two nearest team-mates offer short options
//   goalkick   formation spots (the taking team in its attacking shape)
//   Opponents of the taking team always keep wallDistance from the ball.
// Taker (after aux.takeT): lane-checked short options or the long ball:
//   kickoff  short pass; throw: best lane-safe mate, else a long throw up the
//   line; corner: short (shortCorner chance, if a mate is free) or a cross to
//   the spot ± spread; goal kick: short to a free defender or a long punt;
//   free kick: shot within freeKickShoot_m, else the best pass, else a ball
//   into the box; penalty: a corner of the goal with half aim noise.

import { rand } from '../../engine/math/prng.js';
import { CX, LENGTH, WIDTH, objInPenaltyBox, attackedEnd } from '../pitch.js';
import { homeOf } from '../teams.js';
import { defaultAim } from '../control.js';
import { REQ, openGoal, atan2, sqrt, abs, dist, DEG, isScripted, isGK, attackAngle, attackGoalY, attackSign, clamp, RESTART_SHOT } from '../common.js';
import { fkNear, fkBar } from '../actions.js';   // U73
import { request, moveToT, aimNoise, posValue, nearestOpp, curlAimR } from './util.js';
import { laneMargin, leadTarget, marginToP } from './lanes.js';
import { formationTarget } from './shape.js';
import { resetTarget } from './foulseq.js';
import { drawnSet, manMarkers, setKind } from './setdraw.js';

const _w = new Float64Array(3);   // U73: a wall spot
const _t = new Float64Array(4);
const _c = new Float64Array(5);          // curlAimR register (direct free kick)
const _mk = new Int16Array(22);          // U45 (D-U45-1, SIM): free-kick marker → attacker it marks, −1 none

/** Intents of every AI player while the ball is dead (any phase but 'play'). */
export function deadPhase(ctx, state) {
  const r = state.restart, b = state.ball, M = ctx.T.gameplay.match, S = ctx.AI.setPieces;
  // U4: during the walk back after a foul ('reset') everyone positions for the kind being awarded
  // U57: while the ball rolls out ('out') they jog toward the positions for the kind about to be awarded
  // U58 (owner: "the players must position themselves and I lose control of mine"): during the run-on ('out', and
  // 'foul' / 'sendoff' with foulSeq.runOn_s) the human-controlled players are positioned too (auto), and the
  // spots are measured from the restart spot, not from the ball still rolling away
  const sp = state.phase, run = sp === 'out' || ((sp === 'foul' || sp === 'sendoff') && (ctx.T.gameplay.foulSeq.runOn_s ?? 0) > 0);
  const ph = (sp === 'reset' || run) && r ? r.kind : sp;
  const bx = run && r && sp !== 'out' ? r.x : b.x, by = run && r && sp !== 'out' ? r.y : b.y;
  let off1 = -1, off2 = -1;                   // throw-in: the two nearest mates offer
  if (r && ph === 'throw') {
    let d1 = 1e9, d2 = 1e9;
    for (let j = r.team * 11 + 1; j < r.team * 11 + 11; j++) {
      const q = state.players[j];
      if (j === r.takerId || q.sentOff) continue;
      const ex = r.x - q.x, ey = r.y - q.y, d = sqrt(ex * ex + ey * ey);
      if (d < d1) { off2 = off1; d2 = d1; off1 = j; d1 = d; } else if (d < d2) { off2 = j; d2 = d; }
    }
  }
  const FM = S.fkMark;                       // U45 (SIM only): mark the box runners at a free kick near goal
  const marking = r && ph === 'freekick' && FM !== undefined && abs(attackGoalY(r.team, state.half) - r.y) < FM.box_m;
  if (marking) fkMarkers(state, r, S.wallHold_m, FM.zone_m);
  const set = r && (ph === 'corner' || ph === 'freekick') && (setKind(ctx, state, 0) >= 0 || setKind(ctx, state, 1) >= 0);   // U67
  if (set) manMarkers(ctx, state);
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    if ((p.ctrl >= 0 && !run) || p.sentOff) continue;
    ctx.ivx[i] = 0; ctx.ivy[i] = 0;
    if (isScripted(p.act) || ph === 'halftime' || ph === 'end') continue;
    if (ph === 'goal') {
      if (p.act === 'celebrate') continue;
      homeOf(ctx.T, state, i, _t, 0);
      moveToT(ctx, state, i, _t, false, 1e9);
      continue;
    }
    if (!r) continue;
    if (r.takerId === i) {
      if (state.phase !== r.kind) continue;          // U4: still walking to the ball ('reset', ai/foulseq.js)
      if (state.aux.spWait > 0) continue;            // U10: still running to the ball (ai/approach.js)
      p.face = defaultAim(state, p.team);
      if (state.phase === r.kind && state.phaseT >= state.aux.takeT) takeRestart(ctx, state, i);
      continue;
    }
    if (ph === 'penalty' || ph === 'kickoff') continue;
    if (isGK(i)) {
      homeOf(ctx.T, state, i, _t, 0);
      // U73: a free kick near his goal: he waits close to his line, a step to the side the wall leaves open (a dipping ball used to drop behind him)
      if (p.team !== r.team && fkNear(ctx.T, state, r.team)) { const g = attackGoalY(r.team, state.half); _t[0] = CX + clamp((CX - r.x) * 0.08, -0.9, 0.9); _t[1] = g + (r.y > g ? 0.8 : -0.8); }
      moveToT(ctx, state, i, _t, false, 1e9); continue;
    }
    const mine = p.team === r.team;
    // U73: once the kick is ready the wall stands, drawn or not
    if (!mine && ((state.aux.fsMask >> i) & 1) && state.phase === 'freekick' && resetTarget(ctx, state, i, _w) === 1) {
      _t[0] = _w[0]; _t[1] = _w[1]; moveToT(ctx, state, i, _t, false, 6);
      continue;
    }
    if (set) {                                       // U67 (D-U67-2): the drawn set play
      const j = drawnSet(ctx, state, i, _t);
      if (j === 2) continue;                         // in the wall
      if (j > 0) {
        const m = j === 3 ? ctx.spMk[i] : -1;
        if (m >= 0) {                                // goal-side of his man
          const q = state.players[m], gy = attackGoalY(r.team, state.half), gx = CX - q.x, gyy = gy - q.y, gd = sqrt(gx * gx + gyy * gyy), k = gd > 1e-6 ? 1.2 / gd : 0;
          _t[0] = q.x + gx * k; _t[1] = q.y + gyy * k;
        }
        if (!mine) {
          const dx = _t[0] - bx, dy = _t[1] - by, d = sqrt(dx * dx + dy * dy), R = M.wallDistance_m + 0.5;
          if (d < R) { const k = d > 1e-6 ? R / d : 0; _t[0] = bx + (d > 1e-6 ? dx * k : 0); _t[1] = by + (d > 1e-6 ? dy * k : R); }
        }
        moveToT(ctx, state, i, _t, false, 6);
        continue;
      }
    }
    // hold set-up positions
    if (ph === 'corner' && objInPenaltyBox(p, attackedEnd(r.team, state.half))) continue;
    if (ph === 'freekick' && !mine) { const wx = bx - p.x, wy = by - p.y; if (sqrt(wx * wx + wy * wy) < S.wallHold_m) continue; }
    if (ph === 'throw' && (i === off1 || i === off2)) {
      // short option: 9 m into the pitch, ± 7 m along the line
      const into = r.x < CX ? 1 : -1, along = (i === off1 ? 1 : -1) * attackSign(r.team, state.half);
      _t[0] = clamp(r.x + into * S.throwOfferIn_m, 2, WIDTH - 2);
      _t[1] = clamp(r.y + along * S.throwOfferAlong_m, 2, LENGTH - 2);
      moveToT(ctx, state, i, _t, false, 6);
      continue;
    }
    const zk = marking && !mine && _mk[i] < 0 && S.fkZone ? zoneRank(state, r, i, S.wallHold_m) : -1;
    if (marking && !mine && _mk[i] >= 0) {
      // goal-side of the runner, gap_m toward the middle of the goal (U45, D-U45-1)
      const q = state.players[_mk[i]], gy = attackGoalY(r.team, state.half);
      const gx = CX - q.x, gyy = gy - q.y, gd = sqrt(gx * gx + gyy * gyy);
      const k = gd > 1e-6 ? FM.gap_m / gd : 0;
      _t[0] = q.x + gx * k; _t[1] = q.y + gyy * k;
    } else if (zk >= 0 && zk < S.fkZone.spots.length) {
      // U57: a defender neither in the wall nor marking takes a zonal spot in front of his goal
      const gy = attackGoalY(r.team, state.half), sg = attackSign(r.team, state.half), z = S.fkZone.spots[zk];
      _t[0] = CX + z[0]; _t[1] = gy - sg * z[1];
    } else formationTarget(ctx, state, i, r.team, _t);
    if (mine && ph === 'freekick' && p.role !== 'DF') {
      const gy = attackGoalY(p.team, state.half);
      if (abs(gy - by) < S.freeKickBox_m) {
        // U57 (ai.setPieces.fkBox): the first n non-defenders (index order) take the box spots; the rest the U45 band
        const bk = S.fkBox && marking ? boxRank(state, r, i) : -1;
        if (bk >= 0 && bk < S.fkBox.n && bk < S.fkBox.spots.length) { const z = S.fkBox.spots[bk]; _t[0] = CX + z[0]; _t[1] = gy - attackSign(p.team, state.half) * z[1]; }
        else { _t[1] = gy - attackSign(p.team, state.half) * (8 + (i % 3) * 3); _t[0] = CX + ((i % 4) - 1.5) * 5; }
      }
    }
    if (!mine) {             // keep the distance from the ball
      const dx = _t[0] - bx, dy = _t[1] - by, d = sqrt(dx * dx + dy * dy), R = M.wallDistance_m + 0.5;
      if (d < R) { const k = d > 1e-6 ? R / d : 0; _t[0] = bx + (d > 1e-6 ? dx * k : 0); _t[1] = by + (d > 1e-6 ? dy * k : R); }
    }
    moveToT(ctx, state, i, _t, false, 15);
  }
}

/**
 * U45 (D-U45-1, SIM only): free kick within fkMark.box_m of the defended goal.
 * Every outfield runner of the taking team within zone_m of that goal line
 * (nearest the goal first) gets the nearest free outfield defender who is not
 * in the wall (≥ wallHold_m from the ball). Fills _mk; no PRNG draw.
 */
function fkMarkers(state, r, wallHold, zone) {
  _mk.fill(-1);
  const gy = attackGoalY(r.team, state.half), b = state.ball, d0 = (1 - r.team) * 11;
  for (let pass = 0; pass < 10; pass++) {
    // the unmarked runner nearest the goal line
    let a = -1, ad = zone;
    for (let j = r.team * 11 + 1; j < r.team * 11 + 11; j++) {
      const q = state.players[j];
      if (j === r.takerId || q.sentOff || isMarked(j)) continue;
      const d = abs(gy - q.y);
      if (d < ad) { ad = d; a = j; }
    }
    if (a < 0) return;
    const q = state.players[a];
    let m = -1, md = 1e9;
    for (let k = d0 + 1; k < d0 + 11; k++) {
      const p = state.players[k];
      if (p.sentOff || p.ctrl >= 0 || _mk[k] >= 0 || dist(b.x, b.y, p.x, p.y) < wallHold) continue;
      const d = dist(p.x, p.y, q.x, q.y);
      if (d < md) { md = d; m = k; }
    }
    if (m < 0) return;
    _mk[m] = a;
  }
}
function isMarked(j) { for (let k = 0; k < 22; k++) if (_mk[k] === j) return true; return false; }

/** U57: rank of the taking team's player i among its box runners (not the taker / keeper / a DF), index order. */
function boxRank(state, r, i) {
  let k = 0;
  for (let j = r.team * 11 + 1; j < i; j++) { const q = state.players[j]; if (j !== r.takerId && !q.sentOff && q.role !== 'DF') k++; }
  return k;
}
/** U57: rank of defender i among his team's free defenders (not in the wall: ≥ wallHold from the ball; not marking). */
function zoneRank(state, r, i, wallHold) {
  const b = state.ball, o = (1 - r.team) * 11;
  let k = 0;
  for (let j = o + 1; j < i; j++) {
    const q = state.players[j];
    if (q.sentOff || _mk[j] >= 0 || dist(b.x, b.y, q.x, q.y) < wallHold) continue;
    k++;
  }
  return k;
}

/** U58: the nearest outfield mate at least `back` m behind the ball (toward his own goal), −1 none. */
function backMate(state, i, back) {
  const b = state.ball, team = state.players[i].team, sg = attackSign(team, state.half);
  let best = -1, bd = 1e9;
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === i || q.sentOff || isScripted(q.act)) continue;
    const dx = q.x - b.x, dy = q.y - b.y;
    if (dy * sg > -back) continue;
    const d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = j; }
  }
  return best;
}

/**
 * Best lane-safe pass target for the taker (ground pass speeds); returns
 * the player index or −1 if nobody reaches minP. maxD limits the distance.
 */
function safeMate(ctx, state, i, maxD, minP) {
  const p = state.players[i], b = state.ball, team = p.team;
  let best = -1, bu = -1e9;
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === i || q.sentOff || isScripted(q.act)) continue;
    const d = dist(b.x, b.y, q.x, q.y);
    if (d < 5 || d > maxD) continue;
    const v0 = leadTarget(ctx, state, b.x, b.y, j, _t, 2);
    const pp = marginToP(ctx, laneMargin(ctx, state, team, b.x, b.y, _t[2], _t[3], v0 * ctx.AI.lanes.ballSpeedFrac));
    if (pp < minP) continue;
    const u = pp + posValue(ctx, team, state.half, q.x, q.y) * 2 + 0.05 * clamp(nearestOpp(state, team, q.x, q.y), 0, 8);
    if (u > bu) { bu = u; best = j; }
  }
  return best;
}

/** CPU set-piece decision (§3.5). */
function takeRestart(ctx, state, i) {
  const r = state.restart, p = state.players[i], S = ctx.AIt[p.team].setPieces, b = state.ball, team = p.team;
  const att = attackAngle(team, state.half), gy = attackGoalY(team, state.half);
  switch (r.kind) {
    case 'kickoff': {
      // U58 (owner: "the CPU kick-off always goes to my team"): with no lane-safe mate within 25 m the tap went
      // straight ahead (actions.restartKick kickAlong 16 m/s at att) into the opponents. Now: a looser lane check
      // further out, else the nearest mate behind the ball (a back pass at a kick-off is never contested)
      let j = safeMate(ctx, state, i, 25, 0.5);
      if (S.kickoffToMate !== false) {             // ai.setPieces.kickoffToMate (false = the pre-U58 kick-off)
        if (j < 0) j = safeMate(ctx, state, i, 35, 0.2);
        if (j < 0) j = backMate(state, i, 3);
        request(ctx, i, REQ.RESTART, j >= 0 ? atan2(state.players[j].y - b.y, state.players[j].x - b.x) : att, -1, j);
      } else request(ctx, i, REQ.RESTART, att, -1, j);
      break;
    }
    case 'throw': {
      const j = safeMate(ctx, state, i, 22, S.throwMinP);
      if (j >= 0) request(ctx, i, REQ.RESTART, atan2(state.players[j].y - b.y, state.players[j].x - b.x), -1, j);
      else {
        // long throw down the line (hold = up to 16 m/s)
        // U24 (D-U24-2): 75 % of the way from square-in to the attack, the short way round. Before, from the
        // right touchline attacking -y (perp π, att -π/2) the long way pointed out of the pitch: every such throw went out
        const perp = r.x < CX ? 0 : Math.PI;
        let da = att - perp; if (da > Math.PI) da -= 2 * Math.PI; else if (da < -Math.PI) da += 2 * Math.PI;
        const fwd = S.longThrowFwd ?? 0.75, fMin = S.longThrowFwdMin ?? fwd, N = S.longThrowNear_m ?? [0, 1];
        const k = clamp((abs(gy - r.y) - N[0]) / N[1], fMin / fwd, 1);
        const a = perp + da * fwd * k;
        request(ctx, i, REQ.RESTART, a, 0.8, -1);
      }
      break;
    }
    case 'corner': {
      const j = rand(state) < S.shortCorner ? safeMate(ctx, state, i, 18, 0.75) : -1;
      if (j >= 0) request(ctx, i, REQ.RESTART, att, -1, j);
      else request(ctx, i, REQ.RESTART, defaultAim(state, team), 0.8, -2);
      break;
    }
    case 'goalkick': {
      const j = rand(state) < S.shortGoalKick ? safeMate(ctx, state, i, 30, 0.8) : -1;
      if (j >= 0) request(ctx, i, REQ.RESTART, att, -1, j);
      else request(ctx, i, REQ.RESTART, att + (rand(state) - 0.5) * S.goalKickSpread_deg * DEG, 0.9, -1);
      break;
    }
    case 'freekick': {
      if (state.aux.indir && dist(b.x, b.y, CX, gy) < S.freeKickShoot_m) {      // U78: indirect near the goal: a short ball to the nearest mate, who shoots
        let j = -1, bd = 1e9;
        for (let q = team * 11 + 1; q < team * 11 + 11; q++) {
          const m = state.players[q], d = dist(m.x, m.y, b.x, b.y);
          if (q !== i && !m.sentOff && d > 1.5 && d < bd) { bd = d; j = q; }
        }
        request(ctx, i, REQ.RESTART, j >= 0 ? atan2(state.players[j].y - b.y, state.players[j].x - b.x) : att, -1, j);
        break;
      }
      if (dist(b.x, b.y, CX, gy) < S.freeKickShoot_m) {
        openGoal(state, team, b.x, b.y, gy, 0.6, _t, 0);
        // U73: over the wall and under the bar (kicks.fkShot), by its noise sometimes over it too
        if (S.fkLoft && fkNear(ctx.T, state, team) && rand(state) < S.fkLoft.p) {
          const L = S.fkLoft, f = fkBar(ctx, state, team, L.z_m) * (1 + (rand(state) + rand(state) - 1) * L.err * (1.5 - 0.1 * p.attr.shooting));
          request(ctx, i, REQ.RESTART, atan2(gy - b.y, _t[0] - b.x) + aimNoise(ctx, state, L.curlErr, team), clamp(f, 0, 1), RESTART_SHOT);
          break;
        }
        // direct free kick: curled round the wall toward the open point (B3-fix-game; the CPU
        // scored 0 direct free kicks): aim outside it, spin it back (ai/util.js curlAimR)
        const Sh = ctx.T.gameplay.kicks.shot, St = Sh.still ?? Sh, Cr = ctx.AI.carrier;
        _c[0] = b.x; _c[1] = b.y; _c[2] = gy; _c[3] = _t[0];
        _c[4] = (Sh.vxy_mps[0] + (Sh.vxy_mps[1] - Sh.vxy_mps[0]) * S.freeKickPower) * (St.attrBase + St.attrPerPoint * p.attr.shooting) * (St.powerMul ?? 1);
        curlAimR(ctx, Cr.curlSpin, _c, 0);
        request(ctx, i, REQ.RESTART, _c[0] + aimNoise(ctx, state, S.fkLoft ? S.fkLoft.curlErr : 1, team), S.freeKickPower, -1);
        ctx.reqErr[i] = _c[1];
        break;
      }
      const j = safeMate(ctx, state, i, 35, 0.6);
      if (j >= 0) request(ctx, i, REQ.RESTART, att, -1, j);
      else request(ctx, i, REQ.RESTART, att, -1, -1);          // tap: the pass cone picks someone
      break;
    }
    case 'penalty': {
      const side = rand(state) < 0.5 ? -1 : 1, tx = CX + side * (1.5 + 2.4 * rand(state));
      request(ctx, i, REQ.RESTART, atan2(gy - b.y, tx - b.x) + aimNoise(ctx, state, 0.5, team), 0.6 + 0.3 * rand(state), -1);
      break;
    }
    default: request(ctx, i, REQ.RESTART, att, -1, -1);
  }
}
