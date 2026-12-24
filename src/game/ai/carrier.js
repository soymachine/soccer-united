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
//   THROUGH  U5-fix-game: a ball into the space behind the opponents' offside line for a
//            FW/MF on it, when that space is big (a high line): race receiver vs defenders
//
// "pass if pressed within passIfPressed_m" falls out of the scoring (pressure
// lowers the dribble keep chance); utilities get ±level.decisionNoise so
// easy CPUs pick worse options. Shot aim: the most open point of the mouth +
// aimSigma noise (bigger for harder shots); pass aim: + level.passSigma_deg.

import { rand } from '../../engine/math/prng.js';
import { CX, CY, WIDTH, LENGTH } from '../pitch.js';
import { PI, TAU } from '../../engine/math/dmath.js';
import { REQ, atan2, abs, clamp, sqrt, DEG, attackSign, attackAngle, attackGoalY, ownGoalY,
  openGoalR, isScripted, atan2R, sincosAt, planSpeed, iqOf } from '../common.js';
import { request, aimNoise, gauss, levelOf, posValueR, shotXGR, nearestOppR, gaussR, curlAimR, sprintNow } from './util.js';
import { laneMarginR, leadTargetR } from './lanes.js';
import { ROLE } from './roles.js';
import { FX, dutyRow } from '../tactics.js';
import { isStar } from '../traits.js';   // U83
import { canSkill, startSkill, skillIntent, SK, SK_MIRROR } from '../skills.js';   // U17/R2: CPU dribbling moves
import { topShot } from '../actions.js';   // U96

const _o = new Float64Array(4);

/**
 * U16 J1 (D-U16-J1-2): the single-player human of `team` calling for the ball: returns the player index and
 * writes the call kind (1 PIDE to feet, 2 PIDE AL HUECO) to HC[0]; −1 when nobody calls.
 */
const HC = new Int32Array(1);
export function humanCaller(state, team) {
  for (let s = 0; s < 2; s++) {
    const c = state.ctl[s], j = state.ctrlOf[s];
    if (!c.solo || c.call === 0 || j < 0) continue;
    const q = state.players[j];
    if (q.team !== team || q.sentOff) continue;
    HC[0] = c.call;
    return j;
  }
  HC[0] = 0;
  return -1;
}
function humanCallFresh(state, team) {
  for (let s = 0; s < 2; s++) {
    const c = state.ctl[s], j = state.ctrlOf[s];
    if (c.solo && c.call !== 0 && c.callT === 0 && j >= 0 && state.players[j].team === team) return true;
  }
  return false;
}

/** Carrier intents for AI player i (owns the ball, not HELD). */
export function carrier(ctx, state, i) {
  const p = state.players[i];
  const interval = Math.max(1, Math.round(levelOf(ctx, state, p.team).decisionInterval_s * ctx.AIt[p.team].carrier.tempoMul * (ctx.AI.carrier.decideMul ?? 1) / ctx.dt));   // U5 tempo; U27 P4 decideMul (SIMULATION)
  // U16 J1: a fresh call of the single-player human (ctl.callT 0) is read at once, not at the next decision tick
  // U22 (D-U22-B1): a thigh / chest control ('trap') is his dribble for the decision timing
  // U27 P4 (D-U27-1, SIMULATION): an unpressed receiver first controls and looks up for carrier.receiveHold_s
  // (no opponent within holdFreeR_m): no decision, he carries the ball at holdSpeedMul × his top speed, then
  // decides at once when the hold ends (0 = off: arcade decides on the first tick as before)
  const C = ctx.AI.carrier, H = C.receiveHold_s ?? 0;
  let hold = false;
  if (H > 0 && p.act === 'dribble' && p.actT < H) { R[0] = p.x; R[1] = p.y; nearestOppR(state, p.team, R, 0); hold = R[2] > C.holdFreeR_m; }
  // U32 P19 (D-U32-1, SIMULATION: carrier.pressedDecide_m > 0): an opponent that close: he decides at the
  // level's own rate (without decideMul), not 1.5 s later when the ball is already gone
  let iv = interval;
  if (!hold && C.pressedDecide_m > 0) { R[0] = p.x; R[1] = p.y; nearestOppR(state, p.team, R, 0); if (R[2] < C.pressedDecide_m) iv = Math.max(1, Math.round(interval / (C.decideMul ?? 1))); }
  if (!hold && ((p.act !== 'dribble' && p.act !== 'trap') || p.actT < ctx.dt * 1.5 || (H > 0 && p.actT >= H && p.actT < H + ctx.dt * 1.5)
    || (state.tick + i * 7) % iv === 0 || humanCallFresh(state, p.team))) decide(ctx, state, i);
  if (ctx.req[i] !== REQ.NONE) return;
  if (p.act === 'skill') { skillIntent(ctx, state, i); return; }   // U17/R2: decide just started a dribbling move
  // run along the committed dribble direction (p.actDir), steering off the lines
  // (planSpeed and sin/cos/atan2 inline / through the _o register: no double crosses a call per tick)
  const pl = ctx.T.gameplay.player, top = pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * p.attr.speed) * (hold ? C.holdSpeedMul : 1.2);
  _o[0] = p.actDir; sincosAt(_o, 0);
  const nx = p.x + _o[1] * 3, ny = p.y + _o[0] * 3;
  if (nx < 1.5 || nx > WIDTH - 1.5 || ny < 1.5 || ny > LENGTH - 1.5) {
    _o[0] = CY - p.y; _o[1] = CX - p.x; atan2R(_o, 0); p.actDir = _o[0]; sincosAt(_o, 0);
  }
  ctx.ivx[i] = _o[1] * top; ctx.ivy[i] = _o[0] * top;
  // U54 (D-U54-2): a carrier with space runs with the ball at a sprint (like a human holding SPRINT): no
  // opponent within roles.turbo.carryFree_m and the dribble heading toward the goal he attacks
  const TB = ctx.AIt[p.team].roles.turbo;
  if (!hold && TB && TB.carryFree_m > 0 && levelOf(ctx, state, p.team).turbo !== 0 && _o[0] * attackSign(p.team, state.half) > 0.5) {
    R[0] = p.x; R[1] = p.y; nearestOppR(state, p.team, R, 0);
    if (R[2] > TB.carryFree_m) sprintNow(ctx, state, i);
  }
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
  const p = state.players[i], b = state.ball, team = p.team, half = state.half, lvl = levelOf(ctx, state, team);
  const A = ctx.AIt[team], Cr = A.carrier, U = A.utility, L = ctx.AI.lanes, O = A.offside, fx = ctx.dutyFx;
  const sgn = attackSign(team, half), gy = attackGoalY(team, half), og = ownGoalY(team, half);
  const att = attackAngle(team, half);
  const noise = lvl.decisionNoise * (1.4 - 0.08 * p.attr.vision);              // U5 vision
  // U5 offside (§3.4.5): receivers deeper than offLine + (10 − vision)·visionTol are skipped
  // U5b (D-U5b-game-2): a line stepping up is read late by the passer too (readLag × (1.3 − 0.1·vision))
  const mis = ctx.aiw.offLineV[team] * O.readLag_s * (1.3 - 0.1 * p.attr.vision);
  const offLim = state.aux.offRule ? ctx.aiw.offLine[team] + (10 - p.attr.vision) * O.visionTol_m + mis : 1e9;
  // U5 directness / counter window (after the opponent's loss)
  const lt = team === 0 ? state.aux.lossT1 : state.aux.lossT0;
  const bx = b.x, by = b.y;
  // U5c (D-U5c-game-3): a patient side (negative fwdBonus) is patient in its own build-up only; beyond
  // fwdPatientTo·L from its own goal it plays forward like everyone else (it shot 1.5 times a match)
  const fb = U.fwdBonus < 0 && (by - og) * sgn > U.fwdPatientTo * LENGTH ? 0 : U.fwdBonus;
  const fwdB = fb + (state.tick - lt < Cr.counter_s / ctx.dt ? U.counterBonus : 0);
  R[0] = bx; R[1] = by; posValueR(ctx, 1 - team, half, R, 0);
  const vOppHere = R[2];
  R[0] = p.x; R[1] = p.y; nearestOppR(state, team, R, 0);
  const pressD = R[2];
  const depth = (by - og) * sgn;
  // pressure 0..1: an opponent within passIfPressed_m makes holding the ball costly, passing cheaper
  const pf = (Cr.passIfPressed_m - pressD) / Cr.passIfPressed_m, press = pf < 0 ? 0 : pf > 1 ? 1 : pf;

  // U16 J1 (D-U16-J1-2): the single-player human's call: PIDE (1) = + humanCallBonus on a pass to him whose
  // lane chance is ≥ humanCallMinP (never a suicidal pass); PIDE AL HUECO (2) = a through ball into the space
  // ahead of his run (humanCallThrough below)
  const hc = humanCaller(state, team), hck = HC[0];

  // ---- shoot ----
  let bestU = -1e9, bestK = 0, bestArg = 0;
  const gdx = CX - bx, gdy = gy - by, dGoal = sqrt(gdx * gdx + gdy * gdy);
  let shotX = CX;
  // U89 (D-U89-2): each man knows from how far he can score; a side that has not shot for long tries from farther out
  const SR = Cr.shotSense;
  if (SR) { dryR(state, team, Cr, R, 13); R[13] = SR.from_m + SR.perPoint_m * p.attr.shooting + SR.dry_m * R[13]; }
  if (dGoal <= Cr.shootRange_m && (!SR || dGoal <= R[13])) {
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
  // U89 (D-U89-1): what each mate could do next, so a pass is worth the move after it, as far as the passer's wits see
  const NX = U.next, w2 = NX ? NX.w * clamp((iqOf(p) - NX.fromIq) / (10 - NX.fromIq), 0, 1) : 0;
  if (w2 > 0) onward(ctx, state, team, half, og, sgn, offLim);
  const wall = w2 > 0 || ctx.AIt[team].roles.combo ? state.aux.kickId : -1, CB = ctx.AIt[team].roles.combo;
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    if (j === i) continue;
    const q = state.players[j];
    if (q.sentOff || isScripted(q.act)) continue;
    const qdx = q.x - bx, qdy = q.y - by, d0 = sqrt(qdx * qdx + qdy * qdy);
    if (d0 < Cr.passMin_m || d0 > Cr.passMax_m) continue;
    if ((q.y - og) * sgn > offLim) continue;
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
    let gain = R[2] + U.openBonus * free;
    // U5: directness (forward progress), the playmaker in our half
    if (fwd > 0) gain += fwdB * fwd * 0.1;
    if (depth < LENGTH / 2) gain += fx[dutyRow(state, j) + FX.regBonus];
    if (U.starBonus !== undefined && isStar(q.attr) && q.role !== 'DF' && fwd > -4) gain += U.starBonus * (0.4 + 0.6 * free);   // U83: they look for their star
    if (w2 > 0) { R[0] = tx; R[1] = ty; R[2] = gain; nextR(team, j, NX, R); gain += w2 * R[2]; }
    if (CB && j === wall && state.aux.kickT < CB.back_s && ctx.aiw.role[j] === ROLE.RUN) gain += CB.bonus * (0.3 + 0.7 * free) * iqOf(p) * 0.14;   // the wall gives it back
    if (ctx.aiw.call[j] !== 0) gain += U.callBonus;            // U15: a winger calling for it
    if (j === hc && hck === 1 && p0 >= (U.humanCallMinP ?? 0.45)) gain += U.humanCallBonus ?? 0.15;   // U16 J1: PIDE
    gaussR(state, R, 10);
    const u = p0 * gain - (1 - p0) * vOppHere * U.lossMul - U.passCost * (1 - U.pressPassRelief * press) + R[10] * noise;
    if (u > bestU) { bestU = u; bestK = 2; bestArg = j; }
  }

  // ---- through ball (U5-fix-game, D-U5-fix-game-2): into the space behind a high line ----
  // U55 (D-U55-1, owner: a line held at the box edge leaves space behind it): utility.throughShort — a short
  // through ball into the pocket between a low line and the keeper (space minSpace_m .. throughMinSpace_m):
  // lead ≥ lead_m, stopping keeper_m short of the goal line; the race with the keeper decides it
  const offL = ctx.aiw.offLine[team], space = LENGTH - offL, TS = U.throughShort;
  const shortOn = TS !== undefined && TS.minSpace_m > 0 && space < U.throughMinSpace_m && space >= TS.minSpace_m && LENGTH - depth >= TS.passerMin_m;   // from outside the box: inside it he shoots
  if ((shortOn || space >= U.throughMinSpace_m) && depth > LENGTH * U.throughMinDepth) {
    const plT = ctx.T.gameplay.player, lf = U.throughLeadFrac * space, kM = shortOn ? TS.keeper_m : U.throughKeeper_m;
    const lMin = shortOn ? TS.lead_m : U.throughLead_m;
    let lead = lf > lMin ? lf : lMin;
    if (lead > space - kM) lead = space - kM;
    const sF = shortOn ? TS.gainMul : 1 + U.throughSpaceMul * (space - U.throughMinSpace_m) / U.throughMinSpace_m;
    for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
      const q = state.players[j];
      if (j === i || q.sentOff || q.role === 'DF' || isScripted(q.act)) continue;
      const dq = (q.y - og) * sgn;
      if (dq > offL - 0.3 + mis || dq > offLim || dq < offL - U.throughNear_m) continue;   // onside (as the passer reads it), near the line
      for (let c = 0; c < 6; c++) {                       // 6 targets: lead × {1, 0.6}, x ± throughSide_m (the emptiest wins)
        const td = offL + (c < 3 ? lead : 0.6 * lead);
        const cx0 = q.x + (CX - q.x) * 0.2 + ((c % 3) - 1) * U.throughSide_m;
        const tx = cx0 < 3 ? 3 : cx0 > WIDTH - 3 ? WIDTH - 3 : cx0, ty = og + sgn * td;
        const ddx = tx - bx, ddy = ty - by, d = sqrt(ddx * ddx + ddy * ddy);
        if (d < Cr.passMin_m || d > Cr.passMax_m * 1.3) continue;
        // over the top (throughLoft 1; flight time clamp(d / throughFlight_mps, throughT_s)) or along the
        // ground at the CPU pass speed (throughLoft 0: the lane must be open too) — actions.throughBall
        // U5b (D-U5b-game-1): the ground through ball is driven (× throughSpeedMul of the CPU pass table)
        const K = ctx.T.gameplay.kicks.pass, gv = K.v0PerM * d + K.v0Base_mps, v0 = (gv < K.v0Min_mps ? K.v0Min_mps : gv > K.v0Max_mps ? K.v0Max_mps : gv) * U.throughSpeedMul;
        const tf = d / U.throughFlight_mps;
        const tb = U.throughLoft > 0 ? (tf < U.throughT_s[0] ? U.throughT_s[0] : tf > U.throughT_s[1] ? U.throughT_s[1] : tf) : d / (0.75 * v0);
        const rdx = tx - q.x, rdy = ty - q.y, topQ = plT.topSpeed_mps * (plT.speedAttrBase + plT.speedAttrPerPoint * q.attr.speed);
        const qf = (q.vy * sgn) / topQ;                       // a runner already going forward has a start
        let tA = sqrt(rdx * rdx + rdy * rdy) / topQ + 0.2 - U.throughRunStart_s * (qf < 0 ? 0 : qf > 1 ? 1 : qf);
        if (tb > tA) tA = tb;
        let tD = 1e9;
        for (let k = (1 - team) * 11; k < (1 - team) * 11 + 11; k++) {
          const o2 = state.players[k];
          if (o2.sentOff) continue;
          const ex = tx - o2.x, ey = ty - o2.y, back = -(o2.vy * sgn) > 3;   // already running back toward his goal: no turn
          const tt = sqrt(ex * ex + ey * ey) / (plT.topSpeed_mps * (plT.speedAttrBase + plT.speedAttrPerPoint * o2.attr.speed)) + (k === (1 - team) * 11 || back ? 0 : U.throughTurn_s);
          if (tt < tD) tD = tt;
        }
        const pr = 0.5 + (tD - tA) * U.throughPerS;
        const pc = U.throughPClamp;
        let p0 = pr < pc[0] ? pc[0] : pr > pc[1] ? pc[1] : pr;
        if (U.throughLoft <= 0) {
          R[5] = bx; R[6] = by; R[7] = tx; R[8] = ty; R[9] = v0 * L.ballSpeedFrac;
          const pp = L.pBase + laneMarginR(ctx, state, team, R, 5) * 0.001 * L.pPerS;
          if (pp < p0) p0 = pp < pc[0] ? pc[0] : pp;
        }
        // the runner carries it on unopposed: value where he gets to (throughCarry_m on, ≤ throughKeeper_m from goal)
        const vd = td + U.throughCarry_m > LENGTH - kM ? LENGTH - kM : td + U.throughCarry_m;
        R[0] = tx + (CX - tx) * 0.3; R[1] = og + sgn * vd; posValueR(ctx, team, half, R, 0);
        const gain = R[2] * sF + U.throughBonus + fwdB * (ty - by) * sgn * 0.1 +
          (ctx.aiw.call[j] !== 0 ? U.callThroughBonus : 0);       // U15: the runner asked for it
        gaussR(state, R, 10);
        const u = p0 * gain - (1 - p0) * vOppHere * U.lossMul - U.passCost * (1 - U.pressPassRelief * press) + R[10] * noise;
        if (u > bestU) { bestU = u; bestK = 7; bestArg = j; R[22] = tx; R[23] = ty; }
      }
    }
  }

  // ---- U16 J1: PIDE AL HUECO — a through ball into the space ahead of the calling human's run ----
  if (hc >= 0 && hck === 2 && hc !== i) {
    const u = humanCallThrough(ctx, state, i, hc, vOppHere, press, noise);
    if (u > bestU) { bestU = u; bestK = 7; bestArg = hc; R[22] = R[0]; R[23] = R[1]; }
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
    const kf = U.keepBase + m * 0.001 * U.keepPerS + (p.attr.dribbling - 5) * U.keepPerDribble;   // U5 dribbling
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
      // U5: a switch needs vision ≥ offside.switchVision; offside receivers are skipped
      const sw = (qdx < 0 ? -qdx : qdx) >= (Cr.switchMinDx_m ?? 1e9) && fwd >= -(Cr.switchBack_m ?? 0) && p.attr.vision >= O.switchVision;
      if ((fwd < Cr.longMinFwd_m && !sw) || d0 > Cr.longMax_m || d0 < Cr.passMin_m) continue;
      if ((q.y - og) * sgn > offLim) continue;
      R[0] = q.x; R[1] = q.y; nearestOppR(state, team, R, 0);
      const lf = (R[2] - U.longFreeMin_m) / U.longFreeRange_m + (q.attr.heading - 5) * U.pLPerHeading;   // U5 heading
      let pL = lf < U.longPClamp[0] ? U.longPClamp[0] : lf > U.longPClamp[1] ? U.longPClamp[1] : lf;
      // U41 (P42, D-U41-1, SIM only): an opponent who reaches the landing point (actions.longBall: the mate's
      // position + his run × flight time × lead) within longLand_s of the ball contests it: pL × longContestMul
      if (U.longLand_s !== undefined) { R[0] = q.x; R[1] = q.y; R[2] = q.vx; R[3] = q.vy; if (longContested(ctx, state, team, R, U.longLand_s)) pL *= U.longContestMul; }
      R[0] = q.x; R[1] = q.y; posValueR(ctx, team, half, R, 0);
      const vMine = R[2];
      R[0] = q.x; R[1] = q.y; posValueR(ctx, 1 - team, half, R, 0);
      gaussR(state, R, 10);
      // U5b (D-U5b-game-1): a negative longCost (direct build-up / directness) is a bonus paid on arrival (× pL)
      const lc = U.longCost >= 0 ? U.longCost * (1 - U.longPressRelief * press) : U.longCost * pL;
      let u = pL * vMine - (1 - pL) * R[2] * U.lossMul - lc + R[10] * noise;
      if (fwd > 0) u += pL * fwdB * fwd * 0.1;   // U5b (D-U5b-game-1): directness is paid on arrival (× pL), as for a pass
      if (sw) u += U.switchBonus;
      u += fx[dutyRow(state, j) + FX.targetBonus];
      if (u > longU) { longU = u; longJ = j; }
    }
    if (longJ >= 0 && longU > bestU) { bestU = longU; bestK = 6; bestArg = longJ; }
  }

  // ---- cross ----
  const edge = p.x < WIDTH - p.x ? p.x : WIDTH - p.x;
  if (abs(gy - p.y) < Cr.crossZone_m && edge < Cr.crossTouchline_m) {
    let inBox = 0, head = 0, tb = 0;
    for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
      const q = state.players[j];
      if (j !== i && !q.sentOff && abs(gy - q.y) < 16.5 && abs(q.x - CX) < 20) {
        inBox++; head += q.attr.heading;
        const v = fx[dutyRow(state, j) + FX.targetBonus]; if (v > tb) tb = v;
      }
    }
    gaussR(state, R, 10);
    // U5: the value of a cross grows with the heading of the men in the box (× mean/5) and a target man
    const u = U.crossBase + U.crossPerMate * (inBox < 4 ? inBox : 4) * (inBox > 0 ? head / inBox / 5 : 1) + tb + R[10] * noise;
    if (u > bestU) { bestU = u; bestK = 4; }
  }

  // ---- clear (own third only) ----
  if (depth < LENGTH / 3) { gaussR(state, R, 10); if (U.clearValue + R[10] * noise > bestU) { bestU = U.clearValue; bestK = 5; } }

  // U17/R2 (D-U17-R2-4): take the defender on with a dribbling move instead of the pass / dribble when
  // that option is not clearly better (within skill.cpu.uGap of the plain dribble)
  // (the doubles go through the register R[21]: no boxed double crosses the call)
  if ((bestK === 3 || bestK === 2) && lvl.skillRate > 0) { R[21] = bestU - dribU; if (cpuSkill(ctx, state, i, lvl, Cr)) return; }

  if (ctx.probe !== undefined) ctx.probe.decide(ctx, state, i, bestK, depth);   // U55: QA probe hook (tools only; never set in play)
  switch (bestK) {
    case 1: {
      const pw = clamp(Cr.shotPowerBase + dGoal * Cr.shotPowerPerM + 0.2 * rand(state), 0.5, 1);
      R[14] = atan2(gy - b.y, shotX - b.x); R[15] = 0;
      // curled shot (B3-fix-game): from curlMin_m out, curlChance·shooting/5 of shots are aimed
      // outside the target and bent back in with curlSpin (the CPU's aftertouch); its own
      // function so the rare branch does not deopt decide (alloc gate)
      if (dGoal > Cr.curlMin_m && rand(state) < Cr.curlChance * p.attr.shooting * 0.2) curlShot(ctx, p, gy, shotX, pw);
      // U27 P6 (D-U27-3): miss-hit / pressure error of the strike itself, on top of the level's aim noise:
      // σ = (base + perM beyond fromM + press × (1 − nearest opponent / pressR)) × (attrBase − attrPerPoint·shooting)
      const SE = Cr.shotErr;
      if (SE) {
        R[0] = b.x; R[1] = b.y; nearestOppR(state, team, R, 0);
        let sg = SE.base_deg, sp = 0;
        if (dGoal > SE.fromM) sg += (dGoal - SE.fromM) * SE.perM_deg;
        if (R[2] < SE.pressR_m) { sp = SE.press_deg * (1 - R[2] / SE.pressR_m); sg += sp; }
        gaussR(state, R, 22);
        const am = (SE.attrBase - SE.attrPerPoint * p.attr.shooting) * DEG;
        R[14] += R[22] * sg * am;
        // U49 (P57 A, D-U49-1, SIM only: shotErr.pressOut absent in arcade): pressOut of the pressure part of
        // the error goes toward the aimed post (out, not at the keeper): its inward share is turned outward.
        // Same draw. A CCW turn moves the crossing point by −sign(gy − y) in x; out = sign(shotX − CX).
        if (SE.pressOut !== undefined && sp > 0 && shotX !== CX) {
          const ep = R[22] * sp * am, out = (shotX > CX ? 1 : -1) * (gy > b.y ? -1 : 1);
          R[14] += SE.pressOut * ((ep < 0 ? -ep : ep) * out - ep);
        }
      }
      request(ctx, i, REQ.SHOT, R[14] + aimNoise(ctx, state, Cr.shotNoiseBase + Cr.shotNoisePerPow * pw, team), pw, -1);
      ctx.reqErr[i] = R[15];                                  // SHOT requests: CPU spin (actions.executeRequests)
      return;
    }
    case 2:
      request(ctx, i, REQ.PASS, att, -1, bestArg);
      ctx.reqErr[i] = gauss(state, lvl.passSigma_deg * passErr(Cr, p.attr.passing) * DEG);   // U5 passing
      return;
    case 4: request(ctx, i, REQ.CROSS, 0, 1, -1); return;
    case 7: {
      // through ball: a PASS request to bestArg with the distance to the point in space as the power
      // (> 0 marks it; actions.throughBall), aimed at (R[22], R[23])
      const ddx = R[22] - b.x, ddy = R[23] - b.y;
      request(ctx, i, REQ.PASS, atan2(ddy, ddx), sqrt(ddx * ddx + ddy * ddy), bestArg);   // pw = d > 0: over the top
      ctx.reqErr[i] = gauss(state, lvl.passSigma_deg * passErr(Cr, p.attr.passing) * DEG);
      return;
    }
    case 6:
      request(ctx, i, REQ.LONG, att, 1, bestArg);
      ctx.reqErr[i] = gauss(state, lvl.passSigma_deg * passErr(Cr, p.attr.passing) * DEG);
      return;
    case 5: {
      // hoof upfield, angled toward the near touchline (away from the middle of the own box)
      // U42 (P44, D-U42-2, SIM only): carrier.clearAngle_deg [lo, hi] (arcade: 20..45, same single draw)
      const side = b.x < CX ? -1 : 1, CA = Cr.clearAngle_deg, r = rand(state);
      request(ctx, i, REQ.CLEAR, att + side * (CA ? CA[0] + (CA[1] - CA[0]) * r : 20 + 25 * r) * DEG * (sgn > 0 ? -1 : 1), 1, -1);
      return;
    }
    default:
      p.actDir = dribA;
  }
}

/**
 * U17/R2 (D-U17-R2-4, gameplay.skill.cpu): the CPU carrier i, having chosen to dribble, takes on the
 * defender 2–4 m ahead of him with a dribbling move. Geometry first (no PRNG draw unless there is a
 * duel), then one roll with chance rate × (1 + perDribble·(dribbling − 5)). The move is picked to punish
 * the defender's stance: committing (closing fast / very near) → CUT past him to the open side; standing
 * → STEPOVER (feint to the other side, a CPU defender may bite) or CUT; a slower defender with space
 * behind him → KNOCK-ON; a defender coming from the side → ROULETTE away from him; boxed in → DRAG-BACK.
 * Own function: rare path (a duel at a decision tick), the decide loop keeps its shape.
 */
function cpuSkill(ctx, state, i, lvl, Cr) {
  const S = ctx.T.gameplay.skill, C = S && S.cpu, p = state.players[i];
  if (!C || R[21] >= C.uGap || p.attr.dribbling < C.minDribble || !canSkill(ctx, state, i)) return false;
  const og = ownGoalY(p.team, state.half), sgn = attackSign(p.team, state.half);
  if ((p.y - og) * sgn < C.minDepth * LENGTH) return false;
  R[13] = C.cone_deg * DEG; sincosAt(R, 13);
  const cc = R[14];
  R[11] = p.face; sincosAt(R, 11);
  const ux = R[12], uy = R[11];
  // the defender: the nearest opponent minD..maxD ahead within the cone (U18/R3: up to knockMaxD_m for a
  // knock-on only: a fast man with a defender standing off him pushes it past and races)
  const kmax = C.knockMaxD_m ?? C.maxD_m, dmax = kmax > C.maxD_m ? kmax : C.maxD_m;
  let j = -1, dj = 1e9, latj = 0;
  for (let k = (1 - p.team) * 11; k < (1 - p.team) * 11 + 11; k++) {
    const q = state.players[k];
    if (q.sentOff) continue;
    const dx = q.x - p.x, dy = q.y - p.y, d = sqrt(dx * dx + dy * dy);
    if (d < C.minD_m || d > dmax || d >= dj) continue;
    if ((dx * ux + dy * uy) < cc * d || dy * sgn < C.goalSide * d) continue;   // ahead of his run and goal-side of him
    j = k; dj = d; latj = -dx * uy + dy * ux;                  // + = on his right ((−sin f, cos f))
  }
  if (j < 0) return false;
  const q = state.players[j];
  // U18/R3: no move at a man already sliding in / on the floor / in a move (nothing to read; the slide
  // decides the duel, and a foul it draws was not the move's)
  if (isScripted(q.act) || q.act === 'skill') return false;
  // a knock-on needs pace: the faster man, already running at ≥ knockMinRun of his top speed along his facing
  const far = dj > C.maxD_m, fast = p.attr.speed >= (C.knockMinSpeed ?? 0) && p.attr.speed >= q.attr.speed + C.knockPace &&
    p.vx * ux + p.vy * uy >= (C.knockMinRun ?? 0) * planSpeed(ctx.T, p);
  if (far && !fast) return false;                                  // beyond maxD_m: a knock-on or nothing
  const r0 = lvl.skillRate * (Cr.skillMul ?? 1) * (1 + C.perDribble * (p.attr.dribbling - 5)) * (p.attr.dribbling > 10 ? C.starMul ?? 1 : 1);   // U83: a star dribbler takes his man on
  if (rand(state) >= r0) return false;
  // open sides: the point side_m to that side and sideAhead_m on, in the pitch, no opponent within space_m
  let open = 0;                                                    // bit 0 = his right (+), bit 1 = his left (−)
  for (let sd = 0; sd < 2; sd++) {
    const sg = sd === 0 ? 1 : -1;
    const tx = p.x - uy * sg * C.side_m + ux * C.sideAhead_m, ty = p.y + ux * sg * C.side_m + uy * C.sideAhead_m;
    if (tx < 1.5 || tx > WIDTH - 1.5 || ty < 1.5 || ty > LENGTH - 1.5) continue;
    R[0] = tx; R[1] = ty; nearestOppR(state, p.team, R, 0);
    if (R[2] >= C.space_m) open |= 1 << sd;
  }
  let sub = 0, stick = p.face;
  if (open === 0) {
    if (far) return false;
    if ((p.y - og) * sgn > LENGTH * 0.5) { sub = SK.DRAGBACK; stick = p.face + PI; }
    else return false;
  } else {
    // the open side; both open: away from the side the defender leans to
    const sd = open === 3 ? (latj > 0 ? 1 : 0) : open === 1 ? 0 : 1, sg = sd === 0 ? 1 : -1, mir = sd === 1 ? SK_MIRROR : 0;
    const dx = p.x - q.x, dy = p.y - q.y;
    const closing = (q.vx * dx + q.vy * dy) / dj;
    const qs2 = q.vx * q.vx + q.vy * q.vy;
    // U18/R3: space for a knock-on where the push goes (knockLook_m on along the knock, knockAng_deg to the
    // open side): no other opponent within knockSpace_m of it, the defender himself ≥ knockSpaceJ_m from it
    let behind = 0;
    if (fast && dj >= C.knockMinD_m) {
      R[13] = p.face + sg * C.knockAng_deg * DEG; sincosAt(R, 13);
      const kx = p.x + R[14] * C.knockLook_m, ky = p.y + R[13] * C.knockLook_m;
      if (kx > 3 && kx < WIDTH - 3 && ky > 3 && ky < LENGTH - 3) {
        behind = 1e9;
        for (let k = (1 - p.team) * 11; k < (1 - p.team) * 11 + 11; k++) {
          const o2 = state.players[k];
          if (o2.sentOff) continue;
          const ex = o2.x - kx, ey = o2.y - ky, e2 = (ex * ex + ey * ey) * (k === j ? C.knockSpace_m * C.knockSpace_m / (C.knockSpaceJ_m * C.knockSpaceJ_m) : 1);
          if (e2 < behind) behind = e2;
        }
      }
    }
    // ... and not running back along his run faster than knockAway_mps (a recovering man just races him)
    const knock = behind >= C.knockSpace_m * C.knockSpace_m && q.vx * ux + q.vy * uy < (C.knockAway_mps ?? 1e9);
    if (far) {
      if (!knock || rand(state) >= C.knockFarP) return false;
      sub = SK.KNOCKON; stick = p.face + sg * C.knockAng_deg * DEG;                  // stands off: push it past him and race
    } else if (closing > C.commit_mps || dj < C.cutD_m) {
      // he commits: past him on the open side, or spin away from a man coming from the other side
      const rl = (C.rouletteLat ?? 0.5) * dj;
      sub = (latj > rl || latj < -rl) && (latj > 0) === (sg < 0) && rand(state) < C.rouletteP ? SK.ROULETTE | mir : SK.CUT | mir;
    } else if ((qs2 < C.still_mps * C.still_mps || closing < 0) && rand(state) < C.stepoverP) {
      sub = SK.STEPOVER | (mir ^ SK_MIRROR);                                          // he waits: feint the other way
    } else if (knock && rand(state) < C.knockP) {
      sub = SK.KNOCKON; stick = p.face + sg * C.knockAng_deg * DEG;                  // past him into the space behind
    } else sub = SK.CUT | mir;
  }
  startSkill(ctx, state, i, sub, p.face, stick, true);
  return true;
}


/**
 * U16 J1 (D-U16-J1-2) PIDE AL HUECO: utility of a ground through ball from carrier i into the space
 * humanCallLead_m ahead of the calling human j (along his run when he moves faster than 1.5 m/s, else toward
 * the attacked goal), kept humanCallEdge_m inside the lines. p = min(race: j vs the quickest opponent to the
 * spot, the lane chance); below humanCallMinP the option is not offered (−1e9). Value = p·(V(spot) +
 * humanCallBonus) − (1 − p)·Vopp(here)·lossMul − passCost. Writes the spot to R[0], R[1].
 */
function humanCallThrough(ctx, state, i, j, vOppHere, press, noise) {
  const U = ctx.AIt[state.players[i].team].utility, L = ctx.AI.lanes, Cr = ctx.AIt[state.players[i].team].carrier;
  const p = state.players[i], q = state.players[j], b = state.ball, team = p.team, half = state.half, sgn = attackSign(team, half);
  const plT = ctx.T.gameplay.player, lead = U.humanCallLead_m ?? 9, edge = U.humanCallEdge_m ?? 3;
  const sp = sqrt(q.vx * q.vx + q.vy * q.vy);
  let ux = 0, uy = sgn;
  if (sp > 1.5) { ux = q.vx / sp; uy = q.vy / sp; }
  let tx = q.x + ux * lead, ty = q.y + uy * lead;
  tx = tx < edge ? edge : tx > WIDTH - edge ? WIDTH - edge : tx;
  ty = ty < edge ? edge : ty > LENGTH - edge ? LENGTH - edge : ty;
  const ddx = tx - b.x, ddy = ty - b.y, d = sqrt(ddx * ddx + ddy * ddy);
  if (d < Cr.passMin_m || d > Cr.passMax_m * 1.3) return -1e9;
  const K = ctx.T.gameplay.kicks.pass, gv = K.v0PerM * d + K.v0Base_mps;
  const v0 = (gv < K.v0Min_mps ? K.v0Min_mps : gv > K.v0Max_mps ? K.v0Max_mps : gv) * U.throughSpeedMul;
  const tb = d / (0.75 * v0);
  const rdx = tx - q.x, rdy = ty - q.y;
  let tA = sqrt(rdx * rdx + rdy * rdy) / (plT.topSpeed_mps * (plT.speedAttrBase + plT.speedAttrPerPoint * q.attr.speed));
  if (tb > tA) tA = tb;
  let tD = 1e9;
  for (let k = (1 - team) * 11; k < (1 - team) * 11 + 11; k++) {
    const o2 = state.players[k];
    if (o2.sentOff) continue;
    const ex = tx - o2.x, ey = ty - o2.y;
    const tt = sqrt(ex * ex + ey * ey) / (plT.topSpeed_mps * (plT.speedAttrBase + plT.speedAttrPerPoint * o2.attr.speed)) + (k === (1 - team) * 11 ? 0 : U.throughTurn_s);
    if (tt < tD) tD = tt;
  }
  const pc = U.throughPClamp, pr = 0.5 + (tD - tA) * U.throughPerS;
  let p0 = pr < pc[0] ? pc[0] : pr > pc[1] ? pc[1] : pr;
  R[5] = b.x; R[6] = b.y; R[7] = tx; R[8] = ty; R[9] = v0 * L.ballSpeedFrac;
  const pp = L.pBase + laneMarginR(ctx, state, team, R, 5) * 0.001 * L.pPerS;
  if (pp < p0) p0 = pp < pc[0] ? pc[0] : pp;
  if (p0 < (U.humanCallMinP ?? 0.45)) return -1e9;
  R[0] = tx; R[1] = ty; posValueR(ctx, team, half, R, 0);
  const val = R[2];
  gaussR(state, R, 10);
  const u = p0 * (val + (U.humanCallBonus ?? 0.15)) - (1 - p0) * vOppHere * U.lossMul - U.passCost * (1 - U.pressPassRelief * press) + R[10] * noise;
  R[0] = tx; R[1] = ty;
  return u;
}

/** R[o] = shot urgency f ∈ [0, 1] after ai.carrier.dryAfter_s without a shot (B3-fix-game). */
/** CPU pass error factor by passing: carrier.passErr [base, perPoint, min] (absent: 1.5 − 0.1·passing, U5). */
export function passErr(Cr, a) {
  const E = Cr.passErr;
  if (!E) return 1.5 - 0.1 * a;
  const v = E[0] - E[1] * a;
  return v < E[2] ? E[2] : v;
}

// U89: the mates' next step. NV[k] = the value of having the ball where mate k stands × how free he is (0: offside, out)
const NV = new Float64Array(11), NP = new Float64Array(22);
function onward(ctx, state, team, half, og, sgn, offLim) {
  for (let k = 1; k < 11; k++) {
    const q = state.players[team * 11 + k];
    NP[2 * k] = q.x; NP[2 * k + 1] = q.y; NV[k] = 0;
    if (q.sentOff || isScripted(q.act) || (q.y - og) * sgn > offLim) continue;
    R[0] = q.x; R[1] = q.y; nearestOppR(state, team, R, 0);
    const f = (R[2] - 1.5) / 5, free = f < 0 ? 0 : f > 1 ? 1 : f;
    posValueR(ctx, team, half, R, 0);
    NV[k] = R[2] * free;
  }
}
/** R[2] = how much more than R[2] the best mate reachable from (R[0], R[1]) would give (≥ 0), excluding receiver j. */
function nextR(team, j, NX, R) {
  let best = 0;
  for (let k = 1; k < 11; k++) {
    if (team * 11 + k === j || NV[k] <= R[2]) continue;
    const dx = NP[2 * k] - R[0], dy = NP[2 * k + 1] - R[1], d2 = dx * dx + dy * dy;
    if (d2 < 36 || d2 > NX.reach_m * NX.reach_m) continue;
    if (NV[k] - R[2] > best) best = NV[k] - R[2];
  }
  R[2] = best;
}

function dryR(state, team, Cr, R, o) {
  const dry = team === 0 ? state.aux.dry0 : state.aux.dry1, f = (dry - Cr.dryAfter_s) / Cr.dryRamp_s;
  R[o] = f < 0 ? 0 : f > 1 ? 1 : f;
}

/** Curled CPU shot at (shotX, gy): writes the aim to R[14], the spin to R[15] (ai/util.js curlAimR). */
function curlShot(ctx, p, gy, shotX, pw) {
  const S = ctx.T.gameplay.kicks.shot;
  R[16] = p.x; R[17] = p.y; R[18] = gy; R[19] = shotX;
  R[20] = topShot(S, (S.vxy_mps[0] + (S.vxy_mps[1] - S.vxy_mps[0]) * pw) * (S.attrBase + S.attrPerPoint * p.attr.shooting) * (S.powerMul ?? 1));
  curlAimR(ctx, ctx.AI.carrier.curlSpin, R, 16);
  R[14] = R[16]; R[15] = R[17];
}

/**
 * U41 (P42): would an opponent reach the landing point of a long ball to a mate at R[0..1] running R[2..3]
 * no later than the ball's flight time + slack s? (react 0.12 s + distance − 1 m reach over his top speed)
 */
function longContested(ctx, state, team, R, slack) {
  const K = ctx.T.gameplay.kicks.long, pl = ctx.T.gameplay.player;
  const t = (2 * K.vz_mps * ctx.BP.aimVzK) / ctx.BP.g, lx = R[0] + R[2] * t * K.lead, ly = R[1] + R[3] * t * K.lead;
  for (let k = (1 - team) * 11; k < (1 - team) * 11 + 11; k++) {
    const o = state.players[k];
    if (o.sentOff) continue;
    const dx = lx - o.x, dy = ly - o.y, d = sqrt(dx * dx + dy * dy) - 1;
    if (0.12 + (d > 0 ? d : 0) / (pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * o.attr.speed)) <= t + slack) return true;
  }
  return false;
}
