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
//  - Shots: once a ball heading for the mouth has been seen for the reaction
//    time (team level.keeperReaction_s × (1.3 − 0.06·keeping), ± reactJitter
//    drawn per shot), predict the closest approach of its path (not past the
//    goal line); dive at that point (actions.startDive) if it is out of
//    standing reach but within bodyReach + diveReach, else step across. The
//    dive starts when the time to the line < reach time + diveSlack_s +
//    (1 − level.keeperRead)·earlyDive_s: a reading (hard) keeper dives late
//    and is not fooled by aftertouch bend, an easy one commits early.
//    Saves and catches themselves: actions.keeperSaves.
//  - Distribution after keeper.hold_s: throw to the team-mate with the best
//    lane-safe value within throwMax_m, else punt toward the forwards.
//  - Penalty: the guess made at the kick (aux.penDive) is dived at once.

import { FX, dutyRow } from '../tactics.js';
import { rand } from '../../engine/math/prng.js';
import { atan2To } from '../../engine/math/dmath.js';
import { BALL_FLAGS } from '../state.js';
import { CX, GOAL, WIDTH, LENGTH, defendedEnd, goalLineY, intoPitch, objInPenaltyBox } from '../pitch.js';
import { startDive } from '../actions.js';
import { REQ, atan2, sqrt, abs, clamp, dist, attackAngle, DEG, isScripted } from '../common.js';
import { posValue, nearestOpp, levelOf, gaussR } from './util.js';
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
  if (p.act === 'dive' || p.act === 'down' || p.act === 'getup' || p.act === 'kick' || p.act === 'catch') return;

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

  // U1-fix-game: the shot / dive / positioning paths are separate functions. A rare branch
  // (first dive, first near-post cover) deopted the whole keeperThink, which then ran in
  // baseline code for thousands of ticks and boxed every double (net loop 9.3 kB/frame).
  // Results pass through the _s scratch (no boxed double arguments or returns).
  const vxy2 = b.vx * b.vx + b.vy * b.vy;
  let threat = false;
  if (b.owner < 0 && vxy2 > 64 && b.vy * into < 0) {
    // U3 (D-U3-game-6): a threat is a ball that crosses the goal line inside the posts + wideMargin_m
    // and under the bar + overMargin_m (was posts + 1.5 m at any height: he dived at balls going
    // 1–2 m wide). Back passes count too (a team-mate's ball can go in); the step rule below
    // makes him collect the slow ones instead of diving
    const tl = (gy - b.y) / b.vy;
    const xAt = b.x + b.vx * tl, zAt = b.z + b.vz * tl - 0.5 * ctx.BP.g * tl * tl;
    if (tl > 0 && tl < 2 && abs(xAt - CX) < GOAL.halfWidth + (KA.wideMargin_m ?? 1.5) && zAt < GOAL.crossbarZ + (KA.overMargin_m ?? 9)) threat = true;
  }
  if (threat) { if (keeperThreat(ctx, state, i)) return; }
  else keeperPosition(ctx, state, i);
  moveTo(ctx, state, i);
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
  const tk = (p.y - b.y) / b.vy;
  const px = b.x + b.vx * (tk > 0 ? tk : 0);
  if (seen >= reaction && tk > 0 && tryDive(ctx, state, i)) return true;
  // before the reaction time he only shuffles toward the ball's line
  _s[4] = seen >= reaction ? px : p.x + (px - p.x) * 0.3;
  _s[5] = gy + into * clamp(abs(p.y - gy), 0.5, K.posMax_m);
  _s[6] = K.moveSpeed_mps * 1.3;
  return false;
}

/** After the reaction time: dive at the closest approach of the ball's path if it is due now (true = dived). */
function tryDive(ctx, state, i) {
  const K = ctx.T.gameplay.keeper, KA = ctx.AIt[state.players[i].team].keeper, p = state.players[i], b = state.ball;
  const team = p.team, gy = goalLineY(defendedEnd(team, state.half));
  const lv = levelOf(ctx, state, team);
  const vxy2 = b.vx * b.vx + b.vy * b.vy;
  // closest approach of the ball's ground path to the keeper (not past the goal line):
  // diving at that point cuts a shot across him instead of chasing it along his line
  const sp = sqrt(vxy2), ux = b.vx / sp, uy = b.vy / sp;
  let sAl = (p.x - b.x) * ux + (p.y - b.y) * uy;
  const sLine = (gy - b.y) / uy;
  if (sAl > sLine) sAl = sLine;
  // time to the closest point: the ball slows on the way (air drag, or rolling friction on the
  // ground), so use the mean speed over the path, not the current one. Assuming constant speed
  // made long shots arrive later than predicted: the keeper dived early, was on the floor when
  // the ball came, and 20 m+ shots out-scored close ones (B3-fix-game, fun-det critic)
  const BP = ctx.BP, dec = b.z > 0.05 ? BP.drag * vxy2 : BP.rollLin * sp + BP.rollConst;
  let vm = sp - 0.5 * dec * (sAl / sp);
  if (vm < sp * 0.4) vm = sp * 0.4;
  const tc = sAl / vm;
  let cx = b.x + ux * sAl - p.x, cy = b.y + uy * sAl - p.y;
  const off = sqrt(cx * cx + cy * cy);
  const zAt = b.z + b.vz * tc - 0.5 * ctx.BP.g * tc * tc;
  // dive as late as still reaches the ball (reads bent / aftertouched shots better than diving early)
  // level.keeperRead 0 → dives as soon as he has reacted (a bent shot fools him), 1 → at the last moment
  let need = (off - K.bodyReach_m) / K.diveSpeed_mps + KA.diveSlack_s + (1 - lv.keeperRead) * KA.earlyDive_s;
  // never so early that the dive (diveTime_s in the air) is over before the ball arrives
  if (need > KA.diveLeadMax_s) need = KA.diveLeadMax_s;
  if (!(tc > 0 && off > K.bodyReach_m * 0.8 && off < K.bodyReach_m + K.diveReach_m + 0.3 && tc < need && zAt < 2.2)) return false;
  // U3 (D-U3-game-6): no dive at a ball he can take standing or with a step — within his
  // standing reach, or close enough to walk across before it arrives (slow balls) — and
  // only one dive per kick (aux.gkDive0/1 = the tick of the kick he dived at)
  const Rs = K.bodyReach_m * (K.reachAttrBase + K.reachAttrPerPoint * p.attr.keeping) * (KA.standReachMul ?? 0);
  if (off <= Rs) return false;
  if (KA.stepFrac && off - Rs < K.moveSpeed_mps * KA.stepFrac * (tc - 0.08)) return false;
  const kickTick = state.tick - Math.round(state.aux.kickT / ctx.dt);
  if (KA.oneDivePerKick && (team === 0 ? state.aux.gkDive0 : state.aux.gkDive1) === kickTick) return false;
  // ...and none at his own parry (the rebound of the ball he just pushed away: he is getting up)
  if (KA.oneDivePerKick && b.lastTouch === i && state.aux.kickId === i) return false;
  if (team === 0) state.aux.gkDive0 = kickTick; else state.aux.gkDive1 = kickTick;
  // misjudged line (B3-fix-game): one draw at the dive shifts the point he dives at across
  // the ball's path by N(0, diveErr_m·(1 − ½·keeperRead)); diving to the exact point (below)
  // alone saved ~75 % of shots
  gaussR(state, _s, 3);
  const e = _s[3] * KA.diveErr_m * K.diveErrMul * (1 - 0.5 * lv.keeperRead);
  cx -= uy * e; cy += ux * e;
  const offE = sqrt(cx * cx + cy * cy);
  atan2To(cy, cx, _s, 1);
  startDive(ctx, state, i, _s[1]);
  // dive to the point, not through it (B3-fix-game): at full dive speed a keeper who
  // committed early slid ~3.7 m and was past the ball, or already down, when it arrived
  // (most 16 m+ goals). Arrive with the ball: speed = (off − ½·bodyReach) / time to it.
  const reachT = tc < K.diveTime_s ? (tc > 0.05 ? tc : 0.05) : K.diveTime_s;
  const want = (offE - 0.5 * K.bodyReach_m) / reachT, vv = sqrt(p.vx * p.vx + p.vy * p.vy);
  if (want < vv) { const k = want / vv; p.vx *= k; p.vy *= k; }
  return true;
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
  if (o && o.team !== team && o.act === 'windup' && ox * ox + oy * oy < KA.readWindupDist_m * KA.readWindupDist_m) {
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
    rush = b.owner < 0 || dMe < (state.players[b.owner].act === 'windup' ? KA.rushWindup_m : KA.rushCarrier_m);
    for (let j = team * 11 + 1; rush && j < team * 11 + 11; j++) {
      const q = state.players[j];
      const qx = q.x - b.x, qy = q.y - b.y;
      if (!q.sentOff && sqrt(qx * qx + qy * qy) < dMe) rush = false;
    }
  }
  if (rush) { tx = b.x; ty = b.y; speed = ctx.T.gameplay.player.topSpeed_mps; }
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
// [4..6] move target x, y, speed
const _s = new Float64Array(7);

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
