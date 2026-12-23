// ai/keeper.js — CPU goalkeeper (SYNTHESIS §3.2 Keeper, §3.4, §3.5).
//
//  - Positioning on the arc: on the line toward the ball from the point where
//    the bisector of the post angle meets the goal line (near-post bias from
//    wide angles, B2-fix-game), at r = min(posMax, posPerDist·dist), clamped
//    to the goal width ± 1 m.
//  - Narrowing (1-v-1): an opposing carrier inside keeper.narrowDist_m with no
//    defender between him and the goal → the keeper comes off his line to
//    narrowFrac of the way (capped at narrowMax_m), cutting the angle.
//  - Rush: a loose or opposing ball inside rushDist with no team-mate closer
//    → charge it (gathering is actions.possession inside the box).
//  - Shots (KEEPER-DIVE, D-KD-1/2): the loose ball's path is predicted with the
//    sim's own ball integrator (predictPath: gravity, drag, curl, bounces; every
//    tick). A threat is a predicted crossing of the goal line inside the posts +
//    wideMargin_m and under the bar + overMargin_m. Before the reaction time
//    (team level.keeperReaction_s × (1.3 − 0.06·keeping), ± reactJitter drawn per
//    shot) he only starts to shuffle; then he shuffles to where the path crosses
//    his depth line (± his per-kick misread, readErr) and dives (tryDive) to the
//    best point of the path for his dive: parallel to the goal line, as late as
//    still reaches it (keeperRead), a step instead when he can stand / walk to it,
//    a token full-stretch dive at an unreachable ball that is going in.
//    Saves and catches themselves: actions.keeperSaves.
//  - U11 claim (owner: "more aggressive in the box, claim balls by coming out toward the
//    striker"): a loose ball (not an opponent's shot faster than claimShotMaxV_mps) whose
//    intercept point (ctx.ttb / ttk, the intercept solver) lies inside his box is his when he gets
//    there claimMargin_s × (1.3 − 0.06·keeping) before every opponent and no team-mate is clearly
//    first (claimMateYield_s): he sprints to that point (through balls, rebounds off him, loose
//    balls in the six-yard box). Never outside the box (claimBoxIn_m inside its edges).
//  - U11 carrier in the box: rushed from rushBox_m × (0.85 + 0.03·keeping) (anywhere in the goal
//    area: always), at the carrier's intercept point; within smotherDist_m × (0.85 + 0.03·keeping)
//    of the ball (smotherLead_s ahead) he dives at his feet (trySmother); actions.keeperSmother
//    resolves it (claim / foul / beaten).
//  - Distribution after keeper.hold_s: throw to the team-mate with the best
//    lane-safe value within throwMax_m, else punt toward the forwards.
//  - Penalty: the guess made at the kick (aux.penDive) is dived at once.

import { passErr } from './carrier.js';   // U89
import { FX, dutyRow } from '../tactics.js';
import { rand, outputOf } from '../../engine/math/prng.js';
import { atan2To } from '../../engine/math/dmath.js';
import { BALL_FLAGS, makeBall } from '../state.js';
import { stepBallP } from '../../engine/physics/ball.js';
import { CX, GOAL, WIDTH, LENGTH, PENALTY_BOX, defendedEnd, goalLineY, intoPitch, objInPenaltyBox, inGoalArea } from '../pitch.js';
import { startDive, bpBanned } from '../actions.js';
import { REQ, atan2, sqrt, abs, clamp, dist, attackAngle, DEG, isScripted, isWindingUp } from '../common.js';
import { posValue, nearestOpp, levelOf, gaussR, gauss, request } from './util.js';
import { laneMargin, marginToP } from './lanes.js';

/**
 * The penalty guess made at the kick (aux.penDive) is dived at once; only the
 * keeper facing the kick (aiThink visits keeper 0 first, B2-fix-game). Called
 * every tick, so the rare dive below deopts only this small function, not
 * keeperThink (B3/sim-alloc-balance). True if the keeper dived.
 */
function penaltyGuess(ctx, state, i) {
  const aux = state.aux;
  if (aux.penDive === 9 || aux.kickId < 0 || state.players[aux.kickId].team === state.players[i].team) return false;
  const g = aux.penDive; aux.penDive = 9;
  if (g === 0) return false;
  startDive(ctx, state, i, g > 0 ? 0 : Math.PI);
  return true;
}

export function keeperThink(ctx, state, i) {
  const K = ctx.T.gameplay.keeper, KA = ctx.AIt[state.players[i].team].keeper, p = state.players[i], b = state.ball, aux = state.aux, dt = ctx.dt;
  const team = p.team, end = defendedEnd(team, state.half), gy = goalLineY(end), into = intoPitch(end);
  ctx.ivx[i] = 0; ctx.ivy[i] = 0;
  if (p.act === 'dive' || p.act === 'down' || p.act === 'getup' || p.act === 'roll' || p.act === 'kick' || p.act === 'catch') return;

  // ---- holding the ball: distribute ----
  if (b.owner === i && (b.flags & BALL_FLAGS.HELD)) {
    if (aux.holdT < KA.hold_s) return;
    // U3 (D-U3-game-3): wait (up to holdWait_s) while opponents are still leaving the box
    if (KA.holdWait_s && aux.holdT < KA.holdWait_s && oppInBox(state, team, end)) return;
    distribute(ctx, state, i);
    return;
  }

  // ---- penalty guess (set by actions.restartKick at the kick) ----
  if (penaltyGuess(ctx, state, i)) return;

  // ---- U21: back-pass rule (setup.rules.backPass): a team-mate's back pass is played with the feet ----
  if (aux.bpRule && bpKeeper(ctx, state, i)) return;

  // U1-fix-game: the shot / dive / positioning paths are separate functions. A rare branch
  // (first dive, first near-post cover) deopted the whole keeperThink, which then ran in
  // baseline code for thousands of ticks and boxed every double (net loop 9.3 kB/frame).
  // Results pass through the _s scratch (no boxed double arguments or returns).
  // U11: a loose ball he gets to first inside his box → go and claim it
  if (KA.claimMargin_s !== undefined && claimLoose(ctx, state, i)) { moveTo(ctx, state, i); return; }
  const vxy2 = b.vx * b.vx + b.vy * b.vy;
  let threat = false;
  if (b.owner < 0 && vxy2 > 64 && b.vy * into < 0) {
    // U3 (D-U3-game-6): a threat is a ball that crosses the goal line inside the posts + wideMargin_m
    // and under the bar + overMargin_m (was posts + 1.5 m at any height: he dived at balls going
    // 1–2 m wide). Back passes count too (a team-mate's ball can go in); the step rule below
    // makes him collect the slow ones instead of diving
    // KEEPER-DIVE (D-KD-1): the crossing comes from the ball's predicted path (the real ball
    // physics: drag, gravity, curl, bounces; predictPath), not a straight line: a curled shot
    // bending in from wide is a threat, one bending out is not
    const tl = (gy - b.y) / b.vy;
    if (tl > 0 && tl < 2.5) {
      predictPath(ctx, state, i);
      if (_pg[2] > 0 && _pg[2] < 2 && abs(_pg[0] - CX) < GOAL.halfWidth + (KA.wideMargin_m ?? 1.5) && _pg[1] < GOAL.crossbarZ + (KA.overMargin_m ?? 9)) threat = true;
    }
  }
  if (threat) { if (keeperThreat(ctx, state, i)) return; }
  else {
    keeperPosition(ctx, state, i);
    // U11: rushing a carrier in the box: dive at his feet when close (trySmother)
    if (_s[11] === 1 && trySmother(ctx, state, i)) return;
  }
  moveTo(ctx, state, i);
}

/**
 * U21 (E-ENG, MANAGER-EVENTS.md §4.2; only with aux.bpRule). The ball at his feet (owner, not HELD) →
 * bpFeet. A loose ball he may not handle (actions.bpBanned) → no dive at it (keeperSaves would not save
 * it anyway): he runs to its intercept point when that lies in his box (+ 4 m), else holds his arc
 * (keeperPosition). True when it set his intent.
 */
function bpKeeper(ctx, state, i) {
  const b = state.ball, p = state.players[i];
  if (b.owner === i) { bpFeet(ctx, state, i); return true; }
  if (b.owner >= 0 || state.phase !== 'play' || !bpBanned(state, p.team)) return false;
  const k = ctx.ttk[i] * 3, ix = ctx.path[k], iy = ctx.path[k + 1];
  const end = defendedEnd(p.team, state.half), depth = (iy - goalLineY(end)) * intoPitch(end), ax = ix - CX;
  if (depth > -0.5 && depth < PENALTY_BOX.depth + 4 && ax < PENALTY_BOX.width / 2 + 4 && ax > -PENALTY_BOX.width / 2 - 4) {
    _s[4] = ix; _s[5] = iy; _s[6] = ctx.T.gameplay.player.topSpeed_mps;
  } else keeperPosition(ctx, state, i);
  moveTo(ctx, state, i);
  return true;
}

/**
 * U21: the CPU keeper with a back pass at his feet (aux.bpT = s on it). He stands on it for
 * keeper.bpSettle_s (no wait with an opponent within bpPress_m), then passes on the ground to the best
 * team-mate 6..bpPassMax_m away whose lane chance (ai/lanes) is ≥ bpPassMinP (the distribute score:
 * lane chance × freedom + position value; the CPU pass error by his passing), else — and always after
 * bpMax_s — clears upfield toward the wing the ball is on (REQ.CLEAR).
 */
function bpFeet(ctx, state, i) {
  const K = ctx.T.gameplay.keeper, p = state.players[i], b = state.ball, aux = state.aux, team = p.team;
  aux.bpT += ctx.dt;
  ctx.ivx[i] = 0; ctx.ivy[i] = 0;
  if (aux.bpT < K.bpSettle_s && nearestOpp(state, team, p.x, p.y) > K.bpPress_m) return;
  let best = -1, bu = -1e9;
  if (aux.bpT < K.bpMax_s) {
    const vAvg = ctx.T.gameplay.kicks.pass.v0Max_mps * ctx.AI.lanes.ballSpeedFrac;
    for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
      const q = state.players[j];
      if (q.sentOff || isScripted(q.act)) continue;
      const d = dist(b.x, b.y, q.x, q.y);
      if (d < 6 || d > K.bpPassMax_m) continue;
      const pp = marginToP(ctx, laneMargin(ctx, state, team, b.x, b.y, q.x, q.y, vAvg));
      if (pp < K.bpPassMinP) continue;
      const free = clamp((nearestOpp(state, team, q.x, q.y) - 2) / 6, 0, 1);
      const u = pp * (0.5 + 0.5 * free) + posValue(ctx, team, state.half, q.x, q.y);
      if (u > bu) { bu = u; best = j; }
    }
  }
  if (best >= 0) {
    const q = state.players[best];
    request(ctx, i, REQ.PASS, atan2(q.y - b.y, q.x - b.x), -1, best);
    ctx.reqErr[i] = gauss(state, levelOf(ctx, state, team).passSigma_deg * passErr(ctx.AIt[team].carrier, p.attr.passing) * DEG);
    return;
  }
  const att = attackAngle(team, state.half), sgnY = att > 0 ? 1 : -1;
  const aimX = b.x < CX ? 8 : WIDTH - 8, landY = clamp(b.y + sgnY * 40, 5, LENGTH - 5);
  request(ctx, i, REQ.CLEAR, atan2(landY - b.y, aimX - b.x) + (rand(state) - 0.5) * 20 * DEG, 1, -1);
}

/**
 * U11 (owner: "claim balls by coming out"): a loose ball whose intercept point (ctx.ttb / ttk, the
 * intercept solver's path) is inside his box (claimBoxIn_m inside its edges, ≥ 0.3 m in front of the
 * line, ≤ claimMaxZ_m high, within claimMaxT_s) and that he reaches claimMargin_s × (1.3 − 0.06·keeping)
 * before every opponent, with no team-mate there claimMateYield_s before him: target → _s[4..6] (true).
 * Not an opponent's shot faster than claimShotMaxV_mps (the shot logic handles those).
 */
function claimLoose(ctx, state, i) {
  const KA = ctx.AIt[state.players[i].team].keeper, p = state.players[i], b = state.ball, aux = state.aux;
  if (b.owner >= 0 || state.phase !== 'play') return false;
  const team = p.team;
  if (aux.shot === 2 - team && b.vx * b.vx + b.vy * b.vy > KA.claimShotMaxV_mps * KA.claimShotMaxV_mps) return false;
  if (aux.noOwnId === i && aux.noOwnT > 0) return false;
  const tK = ctx.ttb[i];
  if (tK > KA.claimMaxT_s) return false;
  const k = ctx.ttk[i] * 3, ix = ctx.path[k], iy = ctx.path[k + 1];
  if (ctx.path[k + 2] > KA.claimMaxZ_m) return false;
  const end = defendedEnd(team, state.half), gy = goalLineY(end), into = intoPitch(end), m = KA.claimBoxIn_m;
  const depth = (iy - gy) * into, ax = ix - CX;
  if (depth < 0.3 || depth > PENALTY_BOX.depth - m || ax > PENALTY_BOX.width / 2 - m || ax < m - PENALTY_BOX.width / 2) return false;
  const margin = KA.claimMargin_s * (1.3 - 0.06 * p.attr.keeping);
  const o0 = (1 - team) * 11, m0 = team * 11;
  for (let j = 0; j < 11; j++) {
    const q = state.players[o0 + j];
    if (!q.sentOff && !isScripted(q.act) && ctx.ttb[o0 + j] < tK + margin) return false;
    if (j > 0) { const r = state.players[m0 + j]; if (!r.sentOff && !isScripted(r.act) && ctx.ttb[m0 + j] + KA.claimMateYield_s < tK) return false; }
  }
  _s[4] = ix; _s[5] = iy; _s[6] = ctx.T.gameplay.player.topSpeed_mps;
  return true;
}

/** U11: rush a carrier in his box (not one already winding up a shot): from rushBox_m × (0.85 + 0.03·keeping), in the goal area always. */
function boxRush(state, KA, p, o, dMe, end) {
  if (!objInPenaltyBox(o, end) || isWindingUp(state, state.ball.owner)) return false;
  return dMe < KA.rushBox_m * (0.85 + 0.03 * p.attr.keeping) || inGoalArea(o.x, o.y, end);
}
/** U11: the carrier is met where he will be (the intercept solver's point) → _s[4..5]; _s[11] = 1 (trySmother may dive). */
function rushPoint(ctx, i) {
  const k = ctx.ttk[i] * 3;
  _s[4] = ctx.path[k]; _s[5] = ctx.path[k + 1]; _s[11] = 1;
}

/**
 * U11: rushing an opposing carrier in the box (keeperPosition, _s[11] = 1): within smotherDist_m ×
 * (0.85 + 0.03·keeping) of where the ball will be in smotherLead_s, dive at it (a low dive at his
 * feet; speed so that he arrives in ~0.2 s, not past it). True = dived.
 */
function trySmother(ctx, state, i) {
  const KA = ctx.AIt[state.players[i].team].keeper, p = state.players[i], b = state.ball;
  if (b.owner < 0 || b.z > 0.5) return false;
  const o = state.players[b.owner], R = KA.smotherDist_m * (0.85 + 0.03 * p.attr.keeping), lt = KA.smotherLead_s;
  const dx = b.x + o.vx * lt - p.x, dy = b.y + o.vy * lt - p.y, d = sqrt(dx * dx + dy * dy);
  if (d > R) return false;
  atan2To(dy, dx, _s, 1);
  p.face = _s[1];
  startDive(ctx, state, i, _s[1]);
  let want = (d - 0.3) / 0.2;
  if (want < 2) want = 2;
  const vv = sqrt(p.vx * p.vx + p.vy * p.vy);
  if (want < vv) { const f = want / vv; p.vx *= f; p.vy *= f; }
  return true;
}

/** Shot heading for the mouth: react, dive (true = dived) or step across (target → _s[4..6]). */
function keeperThreat(ctx, state, i) {
  const K = ctx.T.gameplay.keeper, KA = ctx.AIt[state.players[i].team].keeper, p = state.players[i], b = state.ball, aux = state.aux, dt = ctx.dt;
  const team = p.team, end = defendedEnd(team, state.half), gy = goalLineY(end), into = intoPitch(end);
  // reaction timer per team (named fields, not aux[key]: keyed double stores box in V8)
  // per-shot reaction jitter (B2-fix-game): the timer starts at ±reactJitter·reaction, drawn
  // once when the threat appears, so the same shot is not always saved / always scored
  const lv = levelOf(ctx, state, team), reaction = lv.keeperReaction_s * (1.3 - 0.06 * p.attr.keeping) * K.reactionMul;
  _s[0] = reaction; startReaction(ctx, state, team);
  let seen;
  if (team === 0) seen = aux.react0 += dt; else seen = aux.react1 += dt;
  // KEEPER-DIVE (D-KD-1): he shuffles toward where the predicted path crosses his own depth line
  // (else the goal line), not the straight ground line from the ball
  readErr(ctx, state, i);
  const px = (_pg[5] > 0 ? _pg[3] : _pg[0]) + _s[7];
  if (seen >= reaction && tryDive(ctx, state, i)) return true;
  // before the reaction time he only shuffles toward the ball's line
  // U74 (owner: a dive along the ground): a hard low shot is not run down: he stops lowSet_m short of it and dives (one step away: he gets behind it)
  const set = lowShot(ctx, state, i) ? KA.lowSet_m : 0, gap = px - p.x;
  _s[4] = set > 0 && abs(gap) > K.bodyReach_m ? (gap > set ? px - set : gap < -set ? px + set : p.x) : set > 0 ? px : (b.flags & BALL_FLAGS.DIP) !== 0 ? p.x + (px - p.x) * 0.1 : seen >= reaction ? px : p.x + (px - p.x) * 0.3;   // U73: at a free kick he sets himself and dives
  _s[5] = gy + into * clamp(abs(p.y - gy), 0.5, K.posMax_m);
  _s[6] = K.moveSpeed_mps * 1.3;
  return false;
}

/** U74: the ball (predictPath) meets his depth line on the grass (below keeper.lowEdgeZ_m) at ai keeper.lowMinV_mps or more. */
function lowShot(ctx, state, i) {
  const KA = ctx.AIt[state.players[i].team].keeper, b = state.ball;
  return KA.lowSet_m > 0 && _pg[5] > 0 && _pg[4] < ctx.T.gameplay.keeper.lowEdgeZ_m && (b.flags & BALL_FLAGS.DIP) === 0 &&
    b.vx * b.vx + b.vy * b.vy >= KA.lowMinV_mps * KA.lowMinV_mps;
}

/**
 * After the reaction time (KEEPER-DIVE, D-KD-1): decide on the ball's PREDICTED path (predictPath:
 * _pp / _pg, his misread _s[7] applied) whether and when to dive, then where (bestDive) (true = dived).
 *
 *  - When: each sample k (every 1/60 s) of the path up to the goal line, within diveDepthMax_m of
 *    his depth line, is scored t_k − tNeed_k − diveDepthPen_s·|y_k − keeper y|: the time the ball
 *    takes to get there minus the time his dive needs to bring his reach to it ((distance − diving
 *    reach) / dive speed). The old rule dived at the closest approach of the straight ground path
 *    (no drag, curl or bounce) and aimed the dive there: forward / diagonal dives at a ball that
 *    was long past that point when he arrived.
 *  - No dive if a point is within his standing reach (≤ jump catch height) or close enough to
 *    walk to before the ball gets there (moveSpeed × stepFrac): he steps / shuffles instead.
 *  - Points above diveCatchZ_m or beyond his dive (diveReach_m) still count, at a 1 s score
 *    penalty: an unstoppable corner shot gets a full-stretch dive toward it, not a statue.
 *  - Timing: dives when the time to the best point ≤ tNeed + diveSlack_s + (1 − keeperRead)·
 *    earlyDive_s; the extra lead (not tNeed itself, which made far corners unreachable) is capped
 *    at diveLeadMax_s, and the whole lead at diveTime_s (else he is on the floor when it arrives).
 *  - Where: bestDive (the dive that gets closest to the ball, parallel to the line preferred).
 *  - Misjudged crossing: one draw shifts that point along the goal line by N(0, diveErr_m·diveErrMul·
 *    (1 − ½·keeperRead)·(1 + predErrPerPoint·(5 − keeping))·(1 + diveErrStretch·metres to stretch)),
 *    never to his other side.
 */
function tryDive(ctx, state, i) {
  const K = ctx.T.gameplay.keeper, KA = ctx.AIt[state.players[i].team].keeper, p = state.players[i], b = state.ball;
  const team = p.team, lv = levelOf(ctx, state, team), kp = p.attr.keeping;
  const attrR = K.reachAttrBase + K.reachAttrPerPoint * kp, attrD = K.diveAttrBase + K.diveAttrPerPoint * kp;
  const fk = (b.flags & BALL_FLAGS.DIP) !== 0;      // U73: a free kick at goal: he always goes for it, unless it comes straight at him
  const Rs = K.bodyReach_m * attrR * (KA.standReachMul ?? 1) * (fk ? 0.5 : 1);
  const Rd = (K.bodyReach_m + (K.diveBodyExtra_m ?? 0.2)) * attrR;
  const vD = K.diveSpeed_mps * attrD, dMax = (K.diveReach_m + 0.3) * attrD;
  const zStand = K.jumpCatchZ_m - 0.6, zDive = K.leapZ_m ?? K.diveCatchZ_m ?? 1.9, zToken = GOAL.crossbarZ + 0.3;
  const low = lowShot(ctx, state, i);               // U74: dived at along the ground, not walked to
  const walk = fk || low ? 0 : K.moveSpeed_mps * (KA.stepFrac ?? 0), pen = KA.diveDepthPen_s ?? 0, band = KA.diveDepthMax_m ?? 9;
  const into = intoPitch(defendedEnd(team, state.half));
  // the ball already level with / past him (a deflection, a rebound): no dive
  if ((b.y - p.y) * into <= 0.3 || (p.x - b.x) * b.vx + (p.y - b.y) * b.vy <= 0) return false;
  // passing his depth line within his standing reach (any height up to the bar): he stands / jumps
  const eR = _s[7];   // his misread of the crossing (readErr, this kick)
  // (U73: above his hands he leaps)
  const over = _pg[5] > 0 && abs(_pg[3] - p.x) <= Rs;
  if (over && (!(K.leapZ_m > 0) || _pg[4] <= zStand)) return false;
  // a token (unreachable) dive only at a ball that is really going in, by the prediction
  const token = fk || _pg[2] > 0 && abs(_pg[0] - CX) < GOAL.halfWidth && _pg[1] < GOAL.crossbarZ;
  const n = _pg[6];
  let best = -1, bestScore = -1e9, bestNeed = 0, bestR = 0;
  for (let k = 1; k < n; k += 2) {
    const o = k * 4, y = _pp[o + 1], z = _pp[o + 2], t = _pp[o + 3];
    // standing reach, or a walk across before it arrives (slow balls): no dive (the ball as he sees it)
    const tx = _pp[o] - p.x, dy = y - p.y, dt2 = sqrt(tx * tx + dy * dy);
    if (z <= zStand && (dt2 <= Rs || (walk > 0 && dt2 - Rs < walk * (t - 0.08)))) return false;
    // where he thinks it goes (misread along the line)
    const dx = tx + eR, d = sqrt(dx * dx + dy * dy);
    if (z > zToken || (dy < 0 ? -dy : dy) > band) continue;
    const r = d - Rd;
    let need = r > 0 ? r / vD : 0, score = t - need - pen * (dy < 0 ? -dy : dy);
    if (z > zDive || r > dMax) {
      if (!token) continue;
      score -= 1; if (need > K.diveTime_s) need = K.diveTime_s;
    }
    if (score > bestScore) { bestScore = score; best = k; bestNeed = need; bestR = r > 0 ? r : 0; }
  }
  if (best < 0) return false;
  const o = best * 4, tB = _pp[o + 3];
  // dive as late as still reaches the ball (reads bent / aftertouched shots better than diving early)
  // level.keeperRead 0 → dives as soon as he has reacted (a bent shot fools him), 1 → at the last moment
  let lead = bestNeed + KA.diveSlack_s + (1 - lv.keeperRead) * KA.earlyDive_s;
  const cap = bestNeed > KA.diveLeadMax_s ? bestNeed : KA.diveLeadMax_s;
  if (lead > cap) lead = cap;
  if (lead > K.diveTime_s) lead = K.diveTime_s;
  if (over ? _pg[5] > KA.diveLeadMax_s : tB > lead) return false;   // (over his head: a jump when it arrives)
  // U3 (D-U3-game-6): only one dive per kick (aux.gkDive0/1 = the tick of the kick he dived at)
  const kickTick = state.tick - Math.round(state.aux.kickT / ctx.dt);
  if (KA.oneDivePerKick && (team === 0 ? state.aux.gkDive0 : state.aux.gkDive1) === kickTick) return false;
  // ...and none at his own parry (the rebound of the ball he just pushed away: he is getting up)
  if (KA.oneDivePerKick && b.lastTouch === i && state.aux.kickId === i) return false;
  if (team === 0) state.aux.gkDive0 = kickTick; else state.aux.gkDive1 = kickTick;
  // the dive itself: the point to arrive at (with the ball) whose dive passes closest to the ball's
  // path while it is catchable, parallel to the line preferred (bestDive → _s[8..10]); else the timing point
  _s[8] = _pp[o] + eR; _s[9] = _pp[o + 2] > (K.diveCatchZ_m ?? 1.9) ? p.y : _pp[o + 1]; _s[10] = tB;
  if (over) { _s[8] = _pg[3]; _s[9] = p.y; _s[10] = _pg[5]; } else bestDive(ctx, state, i);
  // misjudged crossing (B3-fix-game, along the goal line since KEEPER-DIVE): one draw at the dive
  gaussR(state, _s, 3);
  // (a full-stretch dive is judged worse: × (1 + diveErrStretch·stretch m), and a better keeper reads it better)
  const e = _s[3] * KA.diveErr_m * (fk ? KA.fkErr : low ? KA.lowErr : 1) * K.diveErrMul * (1 - 0.5 * lv.keeperRead) * (1 + (K.predErrPerPoint ?? 0) * (5 - kp)) *
    (1 + (KA.diveErrStretch ?? 0) * bestR);
  // the misjudgement moves the point along his line but never to his other side (a wrong-way dive at a
  // ball he had read looked broken, U3 'wrongdir')
  // (the fallback is computed on every dive, not only in the rare branch: a branch first taken in
  // a match had no type feedback and deopted tryDive, which then ran unoptimized, boxing doubles)
  const lx = _s[8] - p.x, cMin = lx < 0 ? -0.3 : 0.3;
  let cx = lx + e;
  if (cx * lx < 0 || (cx < 0 ? -cx : cx) < 0.3) cx = cMin;
  const cy = _s[9] - p.y, tD = _s[10];
  const dist2 = sqrt(cx * cx + cy * cy);
  // face the ball as he goes (the view picks the dive clip side from facing vs dive direction)
  atan2To(b.y - p.y, b.x - p.x, _s, 1);
  p.face = _s[1];
  atan2To(cy, cx, _s, 1);
  startDive(ctx, state, i, _s[1]);
  // dive to the point, not through it (B3-fix-game): arrive with the ball,
  // speed = (distance − ½·bodyReach) / time to it
  const reachT = tD < K.diveTime_s ? (tD > 0.05 ? tD : 0.05) : K.diveTime_s;
  let want = (dist2 - 0.5 * K.bodyReach_m) / reachT;
  if (want < 1) want = 1;
  const vv = sqrt(p.vx * p.vx + p.vy * p.vy);
  if (want < vv) { const k = want / vv; p.vx *= k; p.vy *= k; }
  return true;
}

/**
 * KEEPER-DIVE (D-KD-1): the dive to make now. Candidates: every predicted point (every 1/60 s,
 * misread _s[7] applied) he can dive to by the end of the dive, each reached "with the ball" (speed
 * (distance − ½·bodyReach) / its time, at most his dive speed vD). Each candidate dive is checked
 * against the whole path while the ball is catchable (z ≤ zDive) and he is still in the air: cost =
 * the closest it gets to the ball (m) + diveParallelPen_m × |sin(angle to the goal line)|. The best
 * one → _s[8..10] (point x, y, time); _s[8..10] are left as they are if no candidate meets the ball.
 * Once per dive (allocation-free; ≤ 30 × 60 distance checks).
 */
function bestDive(ctx, state, i) {
  const K = ctx.T.gameplay.keeper, KA = ctx.AIt[state.players[i].team].keeper, p = state.players[i];
  const vD = K.diveSpeed_mps * (K.diveAttrBase + K.diveAttrPerPoint * p.attr.keeping), zLow = K.diveCatchZ_m ?? 1.9, zDive = K.leapZ_m ?? zLow, band = KA.diveDepthMax_m ?? 9;
  const n = _pg[6], eR = _s[7], tMax = K.diveTime_s, half = 0.5 * K.bodyReach_m, par = KA.diveParallelPen_m ?? 0;
  let best = 1e9;
  for (let k = 1; k < n; k += 2) {
    const o = k * 4, tk = _pp[o + 3];
    if (tk > tMax) break;
    const dx = _pp[o] + eR - p.x, dy = _pp[o + 1] - p.y;
    if (_pp[o + 2] > zDive || (dy < 0 ? -dy : dy) > band) continue;
    if (_pp[o + 2] > zLow && (dy < 0 ? -dy : dy) > 0.25 * (dx < 0 ? -dx : dx)) continue;   // U73: a leap goes up and along the line, not out at the ball
    const d = sqrt(dx * dx + dy * dy);
    if (d < 0.05) continue;
    let sp = (d - half) / (tk > 0.05 ? tk : 0.05);
    if (sp > vD) sp = vD; else if (sp < 1) sp = 1;
    const ux = (dx / d) * sp, uy = (dy / d) * sp;
    let m = 1e18;
    for (let j = 0; j < n; j++) {
      const q = j * 4, tj = _pp[q + 3];
      if (tj > tMax) break;
      if (_pp[q + 2] > zDive) continue;
      const ex = _pp[q] + eR - p.x - ux * tj, ey = _pp[q + 1] - p.y - uy * tj, e2 = ex * ex + ey * ey;
      if (e2 < m) m = e2;
    }
    if (m > 1e17) continue;
    const c = sqrt(m) + par * ((dy < 0 ? -dy : dy) / d);
    if (c < best) { best = c; _s[8] = _pp[o] + eR; _s[9] = _pp[o + 1]; _s[10] = tk; }
  }
}

/** No shot coming: read a wind-up, rush, narrow or hold the arc (target → _s[4..6]). */
function keeperPosition(ctx, state, i) {
  const K = ctx.T.gameplay.keeper, KA = ctx.AIt[state.players[i].team].keeper, p = state.players[i], b = state.ball, aux = state.aux, dt = ctx.dt;
  const team = p.team, end = defendedEnd(team, state.half), gy = goalLineY(end), into = intoPitch(end);
  const vxy2 = b.vx * b.vx + b.vy * b.vy;
  let tx, ty, speed = K.moveSpeed_mps;
  // reading a shooter's wind-up near goal: the reaction clock already runs (at readWindup rate),
  // so a long telegraphed wind-up is easier to save than a snap shot (B2-fix-game)
  const o = b.owner >= 0 ? state.players[b.owner] : null;
  const ox = o ? o.x - CX : 0, oy = o ? o.y - gy : 0;
  if (o && o.team !== team && isWindingUp(state, b.owner) && ox * ox + oy * oy < KA.readWindupDist_m * KA.readWindupDist_m) {   // U10: + a human SHOOT charge
    _s[0] = levelOf(ctx, state, team).keeperReaction_s * (1.3 - 0.06 * p.attr.keeping) * K.reactionMul;
    startReaction(ctx, state, team);
    if (team === 0) aux.react0 += dt * KA.readWindup; else aux.react1 += dt * KA.readWindup;
  } else if (team === 0) aux.react0 = 0; else aux.react1 = 0;
  const gbx = b.x - CX, gby = b.y - gy, dBall = sqrt(gbx * gbx + gby * gby);
  // U3-fix-game (D-U3-fix-game-3): a loose ball slower than looseCollect_mps inside his own box is
  // his to collect whoever touched it last (his own parry / a block / a back pass): he used to
  // back off to his line from a ball lying 0.6 m in front of him while the striker ran in
  const loose = b.owner < 0 && b.z < 1 && vxy2 < (KA.looseCollect_mps ?? 0) * (KA.looseCollect_mps ?? 0) && objInPenaltyBox(b, end);
  const theirs = b.owner >= 0 ? state.players[b.owner].team !== team : b.lastTeam !== team || vxy2 < 4 || loose;
  // ---- rush a loose / opposing ball close to goal ----
  let rush = false;
  // U5 sweeper keeper: block level (keeper.sweepRush_m) + SK duty
  const sweepRush = KA.sweepRush_m + ctx.dutyFx[dutyRow(state, i) + FX.gkSweepRush_m];
  if (theirs && (dBall < K.rushDist_m + sweepRush || loose) && b.z < 1 && (b.owner < 0 || clearRun(state, team))) {
    const mx = p.x - b.x, my = p.y - b.y, dMe = sqrt(mx * mx + my * my);
    // a dribbled ball is only rushed when the keeper is close to it; from further out he
    // narrows the angle instead (rushing from 10 m left the near post open, B2-fix-game)
    // a shooter winding up (a telegraphed, slow-moving shot) is rushed from further out
    // (rushWindup_m): a 0.6 s full-power wind-up 6 m out scored every time (B3-fix-game)
    rush = b.owner < 0 || dMe < (isWindingUp(state, b.owner) ? KA.rushWindup_m : KA.rushCarrier_m);
    // U11: a carrier inside the box is rushed from rushBox_m × (0.85 + 0.03·keeping); in the goal area always.
    // Not a shooter already winding up (rushWindup_m above decides): he sets himself for a telegraphed shot
    if (!rush && b.owner >= 0 && KA.rushBox_m > 0) rush = boxRush(state, KA, p, o, dMe, end);
    for (let j = team * 11 + 1; rush && j < team * 11 + 11; j++) {
      const q = state.players[j];
      const qx = q.x - b.x, qy = q.y - b.y;
      if (!q.sentOff && sqrt(qx * qx + qy * qy) < dMe) rush = false;
    }
  }
  _s[11] = 0;
  if (rush) {
    tx = b.x; ty = b.y; speed = ctx.T.gameplay.player.topSpeed_mps;
    // U11: a carrier is met where he will be (the intercept solver's point), not chased
    if (b.owner >= 0 && KA.rushBox_m > 0) { rushPoint(ctx, i); tx = _s[4]; ty = _s[5]; }
  }
  else {
    // on the arc around the point where the bisector of the post angle (as seen from the
    // ball) meets the goal line, at min(posMax, posPerDist·dist): from a wide angle the
    // keeper covers the near post instead of standing on the line to the goal centre
    bisectX(b.x, b.y, gy);
    let ax = _s[2];
    // from wide, lean further to the near post (its shots arrive soonest): nearPostBias × wideness
    const wide = clamp((abs(b.x - CX) - GOAL.halfWidth) / KA.nearPostWide_m, 0, 1);
    ax += ((b.x < CX ? CX - GOAL.halfWidth + 0.5 : CX + GOAL.halfWidth - 0.5) - ax) * KA.nearPostBias * wide;
    const dx = b.x - ax, dy = b.y - gy, d = sqrt(dx * dx + dy * dy);
    let r = Math.min(K.posMax_m + KA.sweepPos_m + ctx.dutyFx[dutyRow(state, i) + FX.gkSweepPos_m], K.posPerDist * d);   // U5 sweeper
    // 1-v-1: an opposing carrier through on goal → come out and narrow the angle
    if (b.owner >= 0 && theirs && d < KA.narrowDist_m && clearRun(state, team)) {
      r = Math.min(KA.narrowMax_m, d * KA.narrowFrac);
      speed = K.moveSpeed_mps * 1.2;
    }
    const k = d > 1e-6 ? r / d : 0;
    tx = ax + dx * k; ty = gy + (d > 1e-6 ? dy * k : into);
    // U1 (D-U1-8): a wide ball close to goal → stand at the near post (its shots arrive
    // soonest and cannot be reached by a dive from the middle): weight
    // min(1, nearPostCover × wide × (1 − d/nearPostRange_m)) toward 0.6 m inside the near post
    if (d < K.nearPostRange_m) {
      let wgt = K.nearPostCover * wide * (1 - d / K.nearPostRange_m);
      if (wgt > 1) wgt = 1;
      tx += ((b.x < CX ? CX - GOAL.halfWidth + 0.6 : CX + GOAL.halfWidth - 0.6) - tx) * wgt;
    }
    if ((ty - gy) * into < 0.5) ty = gy + into * 0.5;
    tx = clamp(tx, CX - GOAL.halfWidth - 1, CX + GOAL.halfWidth + 1);
  }
  _s[4] = tx; _s[5] = ty; _s[6] = speed;
}

/** Steer toward the target in _s[4..6] (tx, ty, speed). */
function moveTo(ctx, state, i) {
  const KA = ctx.AIt[state.players[i].team].keeper, p = state.players[i], b = state.ball, top = ctx.T.gameplay.player.topSpeed_mps;
  const dx = _s[4] - p.x, dy = _s[5] - p.y, d = sqrt(dx * dx + dy * dy);
  let speed = _s[6];
  if (d < 0.15) { atan2To(b.y - p.y, b.x - p.x, _s, 1); p.face = _s[1]; return; }
  // well out of position (a quick switch of play, a cut inside): get across at sprint speed,
  // or a shot at the near post from close range was unstoppable (B3-fix-game, fun-det critic)
  if (d > KA.recoverDist_m && speed < top) speed = top;
  const v = Math.min(speed, d * 6);
  ctx.ivx[i] = (dx / d) * v; ctx.ivy[i] = (dy / d) * v;
}

// scratch: [0] reaction time for startReaction, [1] dive / face angle, [2] bisectX result, [3] gaussR draw,
// [4..6] move target x, y, speed, [7] readErr result, [8..10] bestDive point x, y, time,
// [11] U11: 1 = keeperPosition is rushing a carrier (trySmother may dive)
const _s = new Float64Array(12);

/**
 * KEEPER-DIVE (D-KD-2): keeper i's misread of where this kick crosses (m along the goal line) →
 * _s[7]. One fixed value per kick and keeper, triangular in ±readErr_m × (1 − ½·keeperRead) ×
 * (1 + predErrPerPoint·(5 − keeping)), from a hash of the kick tick (deterministic, no PRNG
 * step: it is re-read every tick of the shot and must not change the match's random stream).
 */
function readErr(ctx, state, i) {
  const KA = ctx.AIt[state.players[i].team].keeper, K = ctx.T.gameplay.keeper;
  const amp = (KA.readErr_m ?? 0) * ((state.ball.flags & BALL_FLAGS.DIP) !== 0 ? KA.fkErr : lowShot(ctx, state, i) ? KA.lowRead : 1);   // U73: set and waiting for a free kick, he reads it better
  if (!(amp > 0)) { _s[7] = 0; return; }
  const kickTick = state.tick - Math.round(state.aux.kickT / ctx.dt);
  const a = (Math.imul(kickTick, 0x9E3779B1) + Math.imul(i + 1, 0x85EBCA77)) >>> 0;
  const u = (outputOf(a) + outputOf((a ^ 0x5BD1E995) >>> 0)) * (1 / 4294967296) - 1;   // triangular in (−1, 1)
  // a prediction error: it shrinks with the time left to his line (none at point-blank range)
  const tc = _pg[5] > 0 ? _pg[5] : _pg[2], h = tc > 0 ? tc / (KA.readErrT_s ?? 0.6) : 0;
  const kp = state.players[i].attr.keeping;
  _s[7] = (h < 1 ? h : 1) * u * amp * (1 - 0.5 * levelOf(ctx, state, state.players[i].team).keeperRead) * (1 + (K.predErrPerPoint ?? 0) * (5 - kp));
}

// ---- ball path prediction (KEEPER-DIVE, D-KD-1) ----
const PRED_MAX = 264;                          // substeps (2.2 s at the 120 Hz ball substep)
const _pb = makeBall();                        // scratch ball: same hidden class as state.ball
const _pp = new Float64Array(PRED_MAX * 4);    // per substep: x, y, z, t (time from now, s)
// [0..2] goal-line crossing x, z, t (t −1: does not reach it), [3..5] keeper depth-line crossing x, z, t
// (t −1: none), [6] samples in _pp
const _pg = new Float64Array(7);

/**
 * Predict the loose ball's path with the sim's own ball integrator (ball.js stepBallP: gravity,
 * drag, curl/spin with its decay, bounces, rolling) on a scratch copy, until it crosses keeper
 * i's goal line (or 2.2 s, or it stops). Posts, net and players are not modelled. Aftertouch
 * still to come cannot be known: the path is re-predicted every tick. Allocation-free.
 */
function predictPath(ctx, state, i) {
  const b = state.ball, P = ctx.BP, p = state.players[i], end = defendedEnd(p.team, state.half);
  const gy = goalLineY(end), into = intoPitch(end), ky = p.y, dt = P.dt;
  _pb.x = b.x; _pb.y = b.y; _pb.z = b.z; _pb.vx = b.vx; _pb.vy = b.vy; _pb.vz = b.vz; _pb.spin = b.spin; _pb.flags = b.flags;
  _pg[2] = -1; _pg[5] = -1;
  let px = b.x, py = b.y, pz = b.z, t = 0, n = 0;
  while (n < PRED_MAX) {
    stepBallP(_pb, P, null);
    t += dt;
    const o = n * 4;
    _pp[o] = _pb.x; _pp[o + 1] = _pb.y; _pp[o + 2] = _pb.z; _pp[o + 3] = t;
    n++;
    const k0 = (py - ky) * into, k1 = (_pb.y - ky) * into;
    if (_pg[5] < 0 && k0 > 0 && k1 <= 0) {
      const f = k0 / (k0 - k1);
      _pg[3] = px + (_pb.x - px) * f; _pg[4] = pz + (_pb.z - pz) * f; _pg[5] = t - dt * (1 - f);
    }
    const g0 = (py - gy) * into, g1 = (_pb.y - gy) * into;
    if (g0 > 0 && g1 <= 0) {
      const f = g0 / (g0 - g1);
      _pg[0] = px + (_pb.x - px) * f; _pg[1] = pz + (_pb.z - pz) * f; _pg[2] = t - dt * (1 - f);
      break;
    }
    if (_pb.vx * _pb.vx + _pb.vy * _pb.vy < 0.25 && _pb.z <= 0) break;
    px = _pb.x; py = _pb.y; pz = _pb.z;
  }
  _pg[6] = n;
}

/** Start the per-shot reaction clock (aux.react0/1 == 0 → ± reactJitter·reaction, one PRNG draw). */
function startReaction(ctx, state, team) {
  const aux = state.aux, reaction = _s[0];   // reaction time passed in _s[0] (no boxed double argument)
  if ((team === 0 ? aux.react0 : aux.react1) !== 0) return;
  const j = (rand(state) - 0.5) * 2 * ctx.AI.keeper.reactJitter * reaction;
  if (team === 0) aux.react0 = j; else aux.react1 = j;
}

/** x where the bisector of the angle between the two posts, seen from (x, y), crosses the goal line gy → _s[2]. */
function bisectX(x, y, gy) {
  const dy = gy - y;
  if (abs(dy) < 0.5) { _s[2] = clamp(x, CX - GOAL.halfWidth, CX + GOAL.halfWidth); return; }
  const lx = CX - GOAL.halfWidth - x, rx = CX + GOAL.halfWidth - x;
  const ll = sqrt(lx * lx + dy * dy), lr = sqrt(rx * rx + dy * dy);
  const ux = lx / ll + rx / lr, uy = dy / ll + dy / lr;
  _s[2] = x + (ux * dy) / uy;
}

/** No defender of `team` within 1.5 m of the line from the ball to `team`'s goal centre (segment distance inlined: no boxed doubles). */
function clearRun(state, team) {
  const b = state.ball, gy = goalLineY(defendedEnd(team, state.half));
  const sx = CX - b.x, sy = gy - b.y, l2 = sx * sx + sy * sy;
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    const q = state.players[j];
    if (q.sentOff || isScripted(q.act)) continue;
    let t = l2 > 1e-12 ? ((q.x - b.x) * sx + (q.y - b.y) * sy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = b.x + sx * t - q.x, ey = b.y + sy * t - q.y;
    if (ex * ex + ey * ey < 2.25) return false;
  }
  return true;
}

/** An opponent of `team` (on the pitch) inside the penalty box at `end`. */
function oppInBox(state, team, end) {
  for (let j = (1 - team) * 11; j < (1 - team) * 11 + 11; j++) {
    const q = state.players[j];
    if (!q.sentOff && objInPenaltyBox(q, end)) return true;
  }
  return false;
}

/** Throw to the best lane-safe team-mate within reach, else punt upfield toward the forwards. */
function distribute(ctx, state, i) {
  const KA = ctx.AIt[state.players[i].team].keeper, Kk = ctx.T.gameplay.kicks, p = state.players[i], b = state.ball, team = p.team;
  const att = attackAngle(team, state.half);
  let best = -1, bu = KA.throwMinU;
  const vAvg = Kk.gkThrow.v_mps * ctx.AI.lanes.ballSpeedFrac;
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    const q = state.players[j];
    if (q.sentOff || isScripted(q.act)) continue;
    const d = dist(b.x, b.y, q.x, q.y);
    if (d < 6 || d > KA.throwMax_m) continue;
    const pp = marginToP(ctx, laneMargin(ctx, state, team, b.x, b.y, q.x, q.y, vAvg));
    const free = clamp((nearestOpp(state, team, q.x, q.y) - 2) / 6, 0, 1);
    const u = pp * (0.5 + 0.5 * free) + posValue(ctx, team, state.half, q.x, q.y);
    if (u > bu) { bu = u; best = j; }
  }
  if (best >= 0 && rand(state) < KA.throwChance) {
    ctx.req[i] = REQ.GKTHROW; ctx.reqTo[i] = best; ctx.reqDir[i] = att;
  } else {
    // punt: toward the more advanced forward's side, with a little spread
    let fx = 0, n = 0;
    for (let j = team * 11 + 1; j < team * 11 + 11; j++) { const q = state.players[j]; if (!q.sentOff && q.role === 'FW') { fx += q.x; n++; } }
    const aimX = n ? clamp(fx / n, 12, WIDTH - 12) : CX;
    const sgnY = att > 0 ? 1 : -1, landY = b.y + sgnY * 48;
    ctx.req[i] = REQ.PUNT; ctx.reqTo[i] = -1;
    ctx.reqDir[i] = atan2(clamp(landY, 5, LENGTH - 5) - b.y, aimX - b.x) + (rand(state) - 0.5) * KA.puntSpread_deg * DEG;
  }
  ctx.reqPow[i] = 1;
}

/**
 * Test / tool helper (not used by the sim): the predicted crossings of the loose ball for keeper
 * i (predictPath) → { goalX, goalZ, goalT, lineX, lineZ, lineT } (t −1 = no crossing).
 */
export function keeperPrediction(ctx, state, i) {
  predictPath(ctx, state, i);
  return { goalX: _pg[0], goalZ: _pg[1], goalT: _pg[2], lineX: _pg[3], lineZ: _pg[4], lineT: _pg[5] };
}

/**
 * U17 J2 (D-U17-J2-1): keeper i's arc spot with no shot and no rush (the "hold the arc" branch of keeperPosition:
 * on the post-angle bisector, near-post bias from wide, near-post cover close in, r = min(posMax + sweeper,
 * posPerDist·d), clamped to the goal width ± 1 m) → out[0..1] (m). Pure: no reaction clock, no PRNG, no state
 * write (only the _s scratch). Used by the single-player keeper's assisted repositioning (control.js) and the
 * position aid (game/posaid.js); keeperPosition keeps its own copy so the CPU keeper's arithmetic is unchanged.
 */
export function keeperArcSpot(ctx, state, i, out) {
  const K = ctx.T.gameplay.keeper, KA = ctx.AIt[state.players[i].team].keeper, b = state.ball;
  const end = defendedEnd(state.players[i].team, state.half), gy = goalLineY(end), into = intoPitch(end);
  bisectX(b.x, b.y, gy);
  let ax = _s[2];
  const wide = clamp((abs(b.x - CX) - GOAL.halfWidth) / KA.nearPostWide_m, 0, 1);
  ax += ((b.x < CX ? CX - GOAL.halfWidth + 0.5 : CX + GOAL.halfWidth - 0.5) - ax) * KA.nearPostBias * wide;
  const dx = b.x - ax, dy = b.y - gy, d = sqrt(dx * dx + dy * dy);
  const r = Math.min(K.posMax_m + KA.sweepPos_m + ctx.dutyFx[dutyRow(state, i) + FX.gkSweepPos_m], K.posPerDist * d);
  const k = d > 1e-6 ? r / d : 0;
  let tx = ax + dx * k, ty = gy + (d > 1e-6 ? dy * k : into);
  if (d < K.nearPostRange_m) {
    let wgt = K.nearPostCover * wide * (1 - d / K.nearPostRange_m);
    if (wgt > 1) wgt = 1;
    tx += ((b.x < CX ? CX - GOAL.halfWidth + 0.6 : CX + GOAL.halfWidth - 0.6) - tx) * wgt;
  }
  if ((ty - gy) * into < 0.5) ty = gy + into * 0.5;
  out[0] = clamp(tx, CX - GOAL.halfWidth - 1, CX + GOAL.halfWidth + 1);
  out[1] = ty;
  return out;
}
