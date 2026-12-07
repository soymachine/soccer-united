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
import { PI, TAU } from '../../engine/math/dmath.js';
import { REQ, atan2, abs, clamp, sqrt, DEG, attackSign, attackAngle, attackGoalY, ownGoalY,
  openGoalR, isScripted, atan2R, sincosAt } from '../common.js';
import { request, aimNoise, gauss, levelOf, posValueR, shotXGR, nearestOppR, gaussR, curlAimR } from './util.js';
import { laneMarginR, leadTargetR } from './lanes.js';

const _o = new Float64Array(4);

/** Carrier intents for AI player i (owns the ball, not HELD). */
export function carrier(ctx, state, i) {
  const p = state.players[i];
  const interval = Math.max(1, Math.round(levelOf(ctx, state, p.team).decisionInterval_s / ctx.dt));
  if (p.act !== 'dribble' || p.actT < ctx.dt * 1.5 || (state.tick + i * 7) % interval === 0) decide(ctx, state, i);
  if (ctx.req[i] !== REQ.NONE) return;
  // run along the committed dribble direction (p.actDir), steering off the lines
  // (planSpeed and sin/cos/atan2 inline / through the _o register: no double crosses a call per tick)
  const pl = ctx.T.gameplay.player, top = pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * p.attr.speed) * 1.2;
  _o[0] = p.actDir; sincosAt(_o, 0);
  const nx = p.x + _o[1] * 3, ny = p.y + _o[0] * 3;
  if (nx < 1.5 || nx > WIDTH - 1.5 || ny < 1.5 || ny > LENGTH - 1.5) {
    _o[0] = CY - p.y; _o[1] = CX - p.x; atan2R(_o, 0); p.actDir = _o[0]; sincosAt(_o, 0);
  }
  ctx.ivx[i] = _o[1] * top; ctx.ivy[i] = _o[0] * top;
}

// Register file for decide (B3/sim-alloc-balance): every helper reads its
// doubles from and writes its results to R, so the ~40 option evaluations of a
// decision box nothing (a double crossing a non-inlined call is a HeapNumber).
//   R[0..4]  ball / candidate point (x, y) → helper result at [2] (+[3], [4])
//   R[5..9]  laneMarginR arguments (x0, y0, x1, y1, vAvg)
//   R[10]    gaussR draw      R[11..12] sincosAt (sin, cos)
//   R[13]    shot urgency f   R[14..15] shot aim / spin   R[16..20] curlAimR (B3-fix-game)
const R = new Float64Array(24);

function decide(ctx, state, i) {
  const A = ctx.T.ai, Cr = A.carrier, U = A.utility, L = A.lanes;
  const p = state.players[i], b = state.ball, team = p.team, half = state.half, lvl = levelOf(ctx, state, team);
  const sgn = attackSign(team, half), gy = attackGoalY(team, half), og = ownGoalY(team, half);
  const att = attackAngle(team, half);
  const noise = lvl.decisionNoise;
  const bx = b.x, by = b.y;
  R[0] = bx; R[1] = by; posValueR(ctx, 1 - team, half, R, 0);
  const vOppHere = R[2];
  R[0] = p.x; R[1] = p.y; nearestOppR(state, team, R, 0);
  const pressD = R[2];
  const depth = (by - og) * sgn;
  // pressure 0..1: an opponent within passIfPressed_m makes holding the ball costly, passing cheaper
  const pf = (Cr.passIfPressed_m - pressD) / Cr.passIfPressed_m, press = pf < 0 ? 0 : pf > 1 ? 1 : pf;

  // ---- shoot ----
  let bestU = -1e9, bestK = 0, bestArg = 0;
  const gdx = CX - bx, gdy = gy - by, dGoal = sqrt(gdx * gdx + gdy * gdy);
  let shotX = CX;
  if (dGoal <= Cr.shootRange_m) {
    R[0] = bx; R[1] = by; R[2] = 0.7; openGoalR(state, team, gy, R, 0);
    shotX = R[3];
    const open = R[4];
    R[0] = bx; R[1] = by; R[3] = open; shotXGR(ctx, team, half, R, 0);
    gaussR(state, R, 10);
    // shot urgency (B3-fix-game): after dryAfter_s of open play without a shot the team grows
    // keener (+dryShotBonus·f on the utility, open-cone threshold × (1 − ½f), f ramping 0 → 1
    // over dryRamp_s), so a pinned side still gets its efforts in (critic: spells > 90 s, 0-shot teams)
    dryR(state, team, Cr, R, 13);
    const u = R[2] * U.shootMul - U.shotCost + R[13] * U.dryShotBonus + R[10] * noise;
    if (open >= Cr.shootOpenCone * (1 - 0.5 * R[13]) || dGoal < Cr.alwaysShoot_m) { bestU = u; bestK = 1; }
  }

  // ---- pass ----
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    if (j === i) continue;
    const q = state.players[j];
    if (q.sentOff || isScripted(q.act)) continue;
    const qdx = q.x - bx, qdy = q.y - by, d0 = sqrt(qdx * qdx + qdy * qdy);
    if (d0 < Cr.passMin_m || d0 > Cr.passMax_m) continue;
    R[0] = bx; R[1] = by; leadTargetR(ctx, state, j, R, 0);
    const tx = R[2], ty = R[3], v0 = R[4];
    if (tx < 0.5 || tx > WIDTH - 0.5 || ty < 0.5 || ty > LENGTH - 0.5) continue;
    const fwd = (ty - by) * sgn;
    if (fwd < -Cr.backPassMax_m) continue;
    R[5] = bx; R[6] = by; R[7] = tx; R[8] = ty; R[9] = v0 * L.ballSpeedFrac;
    const pp = L.pBase + laneMarginR(ctx, state, team, R, 5, j) * 0.001 * L.pPerS;      // = marginToP
    const p0 = pp < L.pClamp[0] ? L.pClamp[0] : pp > L.pClamp[1] ? L.pClamp[1] : pp;
    R[0] = tx; R[1] = ty; nearestOppR(state, team, R, 0);
    const ff = (R[2] - 1) / U.freeRange_m, free = ff < 0 ? 0 : ff > 1 ? 1 : ff;
    R[0] = tx; R[1] = ty; posValueR(ctx, team, half, R, 0);
    const gain = R[2] + U.openBonus * free;
    gaussR(state, R, 10);
    const u = p0 * gain - (1 - p0) * vOppHere * U.lossMul - U.passCost * (1 - U.pressPassRelief * press) + R[10] * noise;
    if (u > bestU) { bestU = u; bestK = 2; bestArg = j; }
  }

  // ---- dribble ----
  const pl = ctx.T.gameplay.player;
  const n = Cr.dribbleDirections, sp = pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * p.attr.speed) * pl.withBallMul;
  let dribA = att, dribU = -1e9;
  for (let k = 0; k <= n; k++) {
    let a;
    if (k < n) a = att + (-90 + (180 * k) / (n - 1)) * DEG;
    else { if (pressD > Cr.passIfPressed_m || depth < Cr.noTurnBackDepth_m) break; a = att + Math.PI; }   // turn back out of pressure (not near the own goal)
    const Ld = Cr.dribbleLook_m;
    R[11] = a; sincosAt(R, 11);
    const ax = bx + R[12] * Ld, ay = by + R[11] * Ld;
    if (ax < 1.5 || ax > WIDTH - 1.5 || ay < 1.5 || ay > LENGTH - 1.5) continue;
    R[5] = p.x; R[6] = p.y; R[7] = ax; R[8] = ay; R[9] = sp;
    const m = laneMarginR(ctx, state, team, R, 5);
    const kf = U.keepBase + m * 0.001 * U.keepPerS;
    const keep = (kf < U.keepClamp[0] ? U.keepClamp[0] : kf > U.keepClamp[1] ? U.keepClamp[1] : kf) * (1 - U.pressKeepLoss * press);
    R[0] = ax; R[1] = ay; posValueR(ctx, 1 - team, half, R, 0);
    const vOppA = R[2];                                                    // losing it there gives them this
    R[0] = ax; R[1] = ay; posValueR(ctx, team, half, R, 0);
    gaussR(state, R, 10);
    let u = keep * R[2] - (1 - keep) * (vOppHere > vOppA ? vOppHere : vOppA) * U.lossMul + R[10] * noise;
    // |wrapAngle(a − actDir)| < 0.3 → stick; |wrapAngle(a − face)| > 2.2 → turn cost (wrap inline: no boxed doubles)
    let w1 = a - p.actDir;
    if (!(w1 > -PI && w1 <= PI)) { w1 = w1 - TAU * Math.floor((w1 + PI) / TAU); if (w1 <= -PI) w1 += TAU; }
    if ((w1 < 0 ? -w1 : w1) < 0.3) u += U.dribbleStick * (1 - U.pressStickRelief * press);
    let w2 = a - p.face;
    if (!(w2 > -PI && w2 <= PI)) { w2 = w2 - TAU * Math.floor((w2 + PI) / TAU); if (w2 <= -PI) w2 += TAU; }
    if ((w2 < 0 ? -w2 : w2) > 2.2) u -= U.turnCost;                         // a sharp reverse risks losing it
    if (u > dribU) { dribU = u; dribA = a; }
  }
  if (dribU > bestU) { bestU = dribU; bestK = 3; }

  // ---- long ball (own half only): direct play over a high press ----
  if (depth < Cr.longMaxDepth_m) {
    let longU = -1e9, longJ = -1;
    for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
      const q = state.players[j];
      if (j === i || q.sentOff || isScripted(q.act)) continue;
      const qdx = q.x - bx, qdy = q.y - by;
      const fwd = (q.y - by) * sgn, d0 = sqrt(qdx * qdx + qdy * qdy);
      // switch of play (U1-ai-space, D-U1-ai-5): a lofted ball at least switchMinDx_m across the
      // pitch to a mate level or ahead (≥ −switchBack_m) also qualifies — the wide pitch has room
      // on the far side that the forward-only long ball never used
      const sw = (qdx < 0 ? -qdx : qdx) >= (Cr.switchMinDx_m ?? 1e9) && fwd >= -(Cr.switchBack_m ?? 0);
      if ((fwd < Cr.longMinFwd_m && !sw) || d0 > Cr.longMax_m || d0 < Cr.passMin_m) continue;
      R[0] = q.x; R[1] = q.y; nearestOppR(state, team, R, 0);
      const lf = (R[2] - U.longFreeMin_m) / U.longFreeRange_m;
      const pL = lf < U.longPClamp[0] ? U.longPClamp[0] : lf > U.longPClamp[1] ? U.longPClamp[1] : lf;
      R[0] = q.x; R[1] = q.y; posValueR(ctx, team, half, R, 0);
      const vMine = R[2];
      R[0] = q.x; R[1] = q.y; posValueR(ctx, 1 - team, half, R, 0);
      gaussR(state, R, 10);
      const u = pL * vMine - (1 - pL) * R[2] * U.lossMul
        - U.longCost * (1 - U.longPressRelief * press) + R[10] * noise;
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
    gaussR(state, R, 10);
    const u = U.crossBase + U.crossPerMate * (inBox < 4 ? inBox : 4) + R[10] * noise;
    if (u > bestU) { bestU = u; bestK = 4; }
  }

  // ---- clear (own third only) ----
  if (depth < LENGTH / 3) { gaussR(state, R, 10); if (U.clearValue + R[10] * noise > bestU) { bestU = U.clearValue; bestK = 5; } }

  switch (bestK) {
    case 1: {
      const pw = clamp(Cr.shotPowerBase + dGoal * Cr.shotPowerPerM + 0.2 * rand(state), 0.5, 1);
      R[14] = atan2(gy - b.y, shotX - b.x); R[15] = 0;
      // curled shot (B3-fix-game): from curlMin_m out, curlChance·shooting/5 of shots are aimed
      // outside the target and bent back in with curlSpin (the CPU's aftertouch); its own
      // function so the rare branch does not deopt decide (alloc gate)
      if (dGoal > Cr.curlMin_m && rand(state) < Cr.curlChance * p.attr.shooting * 0.2) curlShot(ctx, p, gy, shotX, pw);
      request(ctx, i, REQ.SHOT, R[14] + aimNoise(ctx, state, Cr.shotNoiseBase + Cr.shotNoisePerPow * pw, team), pw, -1);
      ctx.reqErr[i] = R[15];                                  // SHOT requests: CPU spin (actions.executeRequests)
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


/** R[o] = shot urgency f ∈ [0, 1] after ai.carrier.dryAfter_s without a shot (B3-fix-game). */
function dryR(state, team, Cr, R, o) {
  const dry = team === 0 ? state.aux.dry0 : state.aux.dry1, f = (dry - Cr.dryAfter_s) / Cr.dryRamp_s;
  R[o] = f < 0 ? 0 : f > 1 ? 1 : f;
}

/** Curled CPU shot at (shotX, gy): writes the aim to R[14], the spin to R[15] (ai/util.js curlAimR). */
function curlShot(ctx, p, gy, shotX, pw) {
  const S = ctx.T.gameplay.kicks.shot;
  R[16] = p.x; R[17] = p.y; R[18] = gy; R[19] = shotX;
  R[20] = (S.vxy_mps[0] + (S.vxy_mps[1] - S.vxy_mps[0]) * pw) * (S.attrBase + S.attrPerPoint * p.attr.shooting);
  curlAimR(ctx, ctx.T.ai.carrier.curlSpin, R, 16);
  R[14] = R[16]; R[15] = R[17];
}
