// ai/carrier.js — the CPU ball carrier (SYNTHESIS §3.4): every
// level.decisionInterval_s (staggered by player index, and on the first tick
// with the ball) it scores every option in one unit — expected goals of the
// possession (ai/util.js posValue / shotXG) — and takes the best:
//
//   SHOOT    xG(dist, mouth angle, open cone) − shotCost
//   PASS j   p·(V(target) + openBonus·free) − (1 − p)·Vopp(here)
//            p from the lane margin (ai/lanes.js) to the led target
//   DRIBBLE  for each of `dribbleDirections` directions within ±90° of the
//            attack (plus straight back toward the own half when pressed):
//            keep·V(5 m ahead) − (1 − keep)·Vopp(here), keep from the lane
//            margin of the carrier's own run; the current direction gets
//            a small stickiness bonus
//   CROSS    wide in the final crossZone: crossBase + crossPerMate·mates in the box
//   LONG     own half only (depth < longMaxDepth_m): lofted ball to a mate at
//            least longMinFwd_m ahead: pL·V(him) − (1 − pL)·Vopp(him) − longCost
//            (× (1 − longPressRelief·press)), pL from how free he is — the way
//            out of a high press (B2-fix-game)
//   CLEAR    a flat clearValue (a long hoof upfield), only offered in the own third
//
// "pass if pressed within passIfPressed_m" falls out of the scoring (pressure
// lowers the dribble keep chance); utilities get ±level.decisionNoise so
// easy CPUs pick worse options. Shot aim: the most open point of the mouth +
// aimSigma noise (bigger for harder shots); pass aim: + level.passSigma_deg.

import { rand } from '../../engine/math/prng.js';
import { CX, CY, WIDTH, LENGTH } from '../pitch.js';
import { REQ, cos, sin, atan2, abs, clamp, dist, DEG, attackSign, attackAngle, attackGoalY, ownGoalY, planSpeed,
  openGoal, isScripted, wrapAngle } from '../common.js';
import { request, aimNoise, gauss, posValue, shotXG, nearestOpp, levelOf } from './util.js';
import { laneMargin, leadTarget, marginToP } from './lanes.js';

const _o = new Float64Array(4);

/** Carrier intents for AI player i (owns the ball, not HELD). */
export function carrier(ctx, state, i) {
  const p = state.players[i];
  const interval = Math.max(1, Math.round(levelOf(ctx, state, p.team).decisionInterval_s / ctx.dt));
  if (p.act !== 'dribble' || p.actT < ctx.dt * 1.5 || (state.tick + i * 7) % interval === 0) decide(ctx, state, i);
  if (ctx.req[i] !== REQ.NONE) return;
  // run along the committed dribble direction (p.actDir), steering off the lines
  const top = planSpeed(ctx.T, p) * 1.2;
  let a = p.actDir;
  const nx = p.x + cos(a) * 3, ny = p.y + sin(a) * 3;
  if (nx < 1.5 || nx > WIDTH - 1.5 || ny < 1.5 || ny > LENGTH - 1.5) { a = atan2(CY - p.y, CX - p.x); p.actDir = a; }
  ctx.ivx[i] = cos(a) * top; ctx.ivy[i] = sin(a) * top;
}

function decide(ctx, state, i) {
  const A = ctx.T.ai, Cr = A.carrier, U = A.utility;
  const p = state.players[i], b = state.ball, team = p.team, half = state.half, lvl = levelOf(ctx, state, team);
  const sgn = attackSign(team, half), gy = attackGoalY(team, half), og = ownGoalY(team, half);
  const att = attackAngle(team, half);
  const noise = lvl.decisionNoise;
  const vOppHere = posValue(ctx, 1 - team, half, b.x, b.y);
  const pressD = nearestOpp(state, team, p.x, p.y);
  const depth = (b.y - og) * sgn;
  // pressure 0..1: an opponent within passIfPressed_m makes holding the ball costly, passing cheaper
  const press = clamp((Cr.passIfPressed_m - pressD) / Cr.passIfPressed_m, 0, 1);

  // ---- shoot ----
  let bestU = -1e9, bestK = 0, bestArg = 0;
  const dGoal = dist(b.x, b.y, CX, gy);
  let shotX = CX;
  if (dGoal <= Cr.shootRange_m) {
    const open = openGoal(state, team, b.x, b.y, gy, 0.7, _o, 0);
    shotX = _o[0];
    const u = shotXG(ctx, team, half, b.x, b.y, open) * U.shootMul - U.shotCost + gauss(state, noise);
    if (open >= Cr.shootOpenCone || dGoal < Cr.alwaysShoot_m) { bestU = u; bestK = 1; }
  }

  // ---- pass ----
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    if (j === i) continue;
    const q = state.players[j];
    if (q.sentOff || isScripted(q.act)) continue;
    const d0 = dist(b.x, b.y, q.x, q.y);
    if (d0 < Cr.passMin_m || d0 > Cr.passMax_m) continue;
    const v0 = leadTarget(ctx, state, b.x, b.y, j, _o, 0);
    const tx = _o[0], ty = _o[1];
    if (tx < 0.5 || tx > WIDTH - 0.5 || ty < 0.5 || ty > LENGTH - 0.5) continue;
    const fwd = (ty - b.y) * sgn;
    if (fwd < -Cr.backPassMax_m) continue;
    const p0 = marginToP(ctx, laneMargin(ctx, state, team, b.x, b.y, tx, ty, v0 * A.lanes.ballSpeedFrac));
    const free = clamp((nearestOpp(state, team, tx, ty) - 1) / U.freeRange_m, 0, 1);
    const gain = posValue(ctx, team, half, tx, ty) + U.openBonus * free;
    const u = p0 * gain - (1 - p0) * vOppHere * U.lossMul - U.passCost * (1 - U.pressPassRelief * press) + gauss(state, noise);
    if (u > bestU) { bestU = u; bestK = 2; bestArg = j; }
  }

  // ---- dribble ----
  const n = Cr.dribbleDirections, sp = planSpeed(ctx.T, p) * ctx.T.gameplay.player.withBallMul;
  let dribA = att, dribU = -1e9;
  for (let k = 0; k <= n; k++) {
    let a;
    if (k < n) a = att + (-90 + (180 * k) / (n - 1)) * DEG;
    else { if (pressD > Cr.passIfPressed_m || depth < Cr.noTurnBackDepth_m) break; a = att + Math.PI; }   // turn back out of pressure (not near the own goal)
    const L = Cr.dribbleLook_m, ax = b.x + cos(a) * L, ay = b.y + sin(a) * L;
    if (ax < 1.5 || ax > WIDTH - 1.5 || ay < 1.5 || ay > LENGTH - 1.5) continue;
    const m = laneMargin(ctx, state, team, p.x, p.y, ax, ay, sp);
    const keep = clamp(U.keepBase + m * 0.001 * U.keepPerS, U.keepClamp[0], U.keepClamp[1]) * (1 - U.pressKeepLoss * press);
    const vOppA = posValue(ctx, 1 - team, half, ax, ay);                  // losing it there gives them this
    let u = keep * posValue(ctx, team, half, ax, ay) - (1 - keep) * (vOppHere > vOppA ? vOppHere : vOppA) * U.lossMul + gauss(state, noise);
    if (abs(wrapAngle(a - p.actDir)) < 0.3) u += U.dribbleStick * (1 - U.pressStickRelief * press);
    if (abs(wrapAngle(a - p.face)) > 2.2) u -= U.turnCost;                   // a sharp reverse risks losing it
    if (u > dribU) { dribU = u; dribA = a; }
  }
  if (dribU > bestU) { bestU = dribU; bestK = 3; }

  // ---- long ball (own half only): direct play over a high press ----
  if (depth < Cr.longMaxDepth_m) {
    let longU = -1e9, longJ = -1;
    for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
      const q = state.players[j];
      if (j === i || q.sentOff || isScripted(q.act)) continue;
      const fwd = (q.y - b.y) * sgn, d0 = dist(b.x, b.y, q.x, q.y);
      if (fwd < Cr.longMinFwd_m || d0 > Cr.longMax_m) continue;
      const pL = clamp((nearestOpp(state, team, q.x, q.y) - U.longFreeMin_m) / U.longFreeRange_m, U.longPClamp[0], U.longPClamp[1]);
      const u = pL * posValue(ctx, team, half, q.x, q.y) - (1 - pL) * posValue(ctx, 1 - team, half, q.x, q.y) * U.lossMul
        - U.longCost * (1 - U.longPressRelief * press) + gauss(state, noise);
      if (u > longU) { longU = u; longJ = j; }
    }
    if (longJ >= 0 && longU > bestU) { bestU = longU; bestK = 6; bestArg = longJ; }
  }

  // ---- cross ----
  const edge = p.x < WIDTH - p.x ? p.x : WIDTH - p.x;
  if (abs(gy - p.y) < Cr.crossZone_m && edge < Cr.crossTouchline_m) {
    let inBox = 0;
    for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
      const q = state.players[j];
      if (j !== i && !q.sentOff && abs(gy - q.y) < 16.5 && abs(q.x - CX) < 20) inBox++;
    }
    const u = U.crossBase + U.crossPerMate * (inBox < 4 ? inBox : 4) + gauss(state, noise);
    if (u > bestU) { bestU = u; bestK = 4; }
  }

  // ---- clear (own third only) ----
  if (depth < LENGTH / 3 && U.clearValue + gauss(state, noise) > bestU) { bestU = U.clearValue; bestK = 5; }

  switch (bestK) {
    case 1: {
      const pw = clamp(Cr.shotPowerBase + dGoal * Cr.shotPowerPerM + 0.2 * rand(state), 0.5, 1);
      request(ctx, i, REQ.SHOT, atan2(gy - b.y, shotX - b.x) + aimNoise(ctx, state, Cr.shotNoiseBase + Cr.shotNoisePerPow * pw, team), pw, -1);
      return;
    }
    case 2:
      request(ctx, i, REQ.PASS, att, -1, bestArg);
      ctx.reqErr[i] = gauss(state, lvl.passSigma_deg * DEG);
      return;
    case 4: request(ctx, i, REQ.CROSS, 0, 1, -1); return;
    case 6:
      request(ctx, i, REQ.LONG, att, 1, bestArg);
      ctx.reqErr[i] = gauss(state, lvl.passSigma_deg * DEG);
      return;
    case 5: {
      // hoof upfield, angled toward the near touchline (away from the middle of the own box)
      const side = b.x < CX ? -1 : 1;
      request(ctx, i, REQ.CLEAR, att + side * (20 + 25 * rand(state)) * DEG * (sgn > 0 ? -1 : 1), 1, -1);
      return;
    }
    default: p.actDir = dribA;
  }
}
