// ai/shape.js — team shape (SYNTHESIS §3.4): formation home positions moved
// with the ball, a shared defensive line, compact lines, wide play in attack,
// support spots that open a passing lane and timed forward runs.
//
// prepareShape() runs once per tick per team and stores the line depth in
// the AI workspace (ctx.aiw.line[t], metres from the team's own goal line).
// formationTarget() then gives every player's target:
//   x = home.x + (ball.x − CX)·follow[0]   (squeezed toward the middle when
//       defending, stretched a little in attack)
//   y = own goal + depth along the attack, depth = home.d + (ballDepth − 55)·follow[1]
//       ± attackShift / defendShift; defenders stand on the shared line
//       (never deeper than minLineDepth, goal-side of the ball when defending);
//       midfield and forwards stay between line + minGap and line + maxSpan.
// supportTarget() improves an attacker's spot: of three candidates (target,
// ±lateral) it takes the one whose lane from the ball is most open.
// Forward runs: every supportRunEvery_s one forward/midfielder (rotating by
// tick, so it is a pure function of the state) runs runDepth_m beyond his
// spot. Allocation-free.
//
// U5 tactics (docs/design/tactics.md §3.4.1, §3.4.4): every read goes through
// the team's view ctx.AIt[t] (block, line offset, compactness, widths) and the
// per-slot duty effects ctx.dutyFx (tactics.js DUTY_FX). Line modes: DROP
// (dropOff_m vs an uncovered carrier), TRAP (stepUp_m vs a covered carrier or
// a back pass, offside on; defenders lag by positioning). Rest defence:
// rest-defenders hold the line / line + minGap, the others push up; in
// possession duties move players (inside, wide, deeper, higher). Offside
// (aux.offRule): forwards and the runner hold offLine − holdMargin.

import { CX, CY, WIDTH, LENGTH, PITCH_SCALE } from '../pitch.js';
import { homeOf, formationOf } from '../teams.js';
import { clamp, attackSign, ownGoalY, attackGoalY, sincosAt, iqOf } from '../common.js';
import { laneMarginR } from './lanes.js';
import { FX, dutyRow } from '../tactics.js';
import { slotOf } from '../state.js';
import { Z, ZC, ATT, DEF } from '../zones.js';

const _h = new Float64Array(2);
const _sc = new Float64Array(2);     // sincosAt register
const _r = new Float64Array(5);      // laneMarginR argument register (no boxed doubles)
const _hm = new Float64Array(4);     // holdMargin / holdLimit register ([1] run-window weight, −1 none; [2] scratch; [3] early-run gate in)

/**
 * U73 (owner: "the players are very far apart"): on a pitch above squeeze.from (between LARGE and HUGE) the block closes up; HUGE
 * (squeeze.full) keeps `to` of its length (`toIn` with the ball). 1 = nothing. The formation is stretched with the pitch, the men are not.
 */
function squeezeOf(F, mine) {
  const Q = F.squeeze;
  if (!Q || !(PITCH_SCALE > Q.from + 1e-6)) return 1;
  const k = (PITCH_SCALE - Q.from) / (Q.full - Q.from);
  return 1 - (1 - (mine ? Q.toIn : Q.to)) * (k > 1 ? 1 : k);
}
/**
 * U73: the depth team t closes up around: the ball when it has it; without it, its own line while the ball is near its
 * goal (MF / FW come back to it), going over to the ball as it gets away (the line steps up).
 */
function squeezeAt(F, mine, line, ballD) {
  if (ballD <= line || !F.squeeze) return line;
  if (mine) return ballD;
  const Q = F.squeeze, k = (ballD / LENGTH - Q.stay) / (Q.go - Q.stay);
  return line + (ballD - line) * (k < 0 ? 0 : k > 1 ? 1 : k);
}

/** Shared defensive-line depth (m from own goal) for both teams this tick. */
export function prepareShape(ctx, state, poss) {
  const b = state.ball, w = ctx.aiw, aux = state.aux;
  for (let t = 0; t < 2; t++) {
    const F = ctx.AIt[t].formations;
    const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half);
    const slots = formationOf(ctx.T, state.form?.[t]).slots;
    let sum = 0, n = 0;
    for (let k = 1; k < 11; k++) if (slots[k].role === 'DF') { sum += slots[k].d; n++; }
    const homeLine = (n ? sum / n : 18) * PITCH_SCALE;   // slot frame → world m (U1)
    const ballD = (b.y - og) * sgn;                       // ball depth from this team's goal line
    let line = homeLine + (ballD - CY) * F.follow[1] + F.lineOffset_m;
    // U66 (D-U66-6): the phase the team's drawn positions follow (a loose ball: the side that had it last), and a
    // back line at the depth drawn for it with the ball at the centre
    const ph = poss === t || (poss < 0 && b.lastTeam === t) ? ATT : DEF;
    ctx.znPh[t] = ph;
    const zl = ctx.znOn[t] ? ctx.znLine[t * 2 + ph] : -1;
    if (zl >= 0) {
      const B = ctx.AI.formations;
      line = zl + (ballD - CY) * F.follow[1] + F.lineOffset_m;
      if (poss === t) line -= B.attackShift_m * B.lineAttackMul; else if (poss === 1 - t) line += B.defendShift_m;   // the team's shift below acts as an offset from the drawn line
    }
    let ls = 0;
    if (poss === t) line += F.attackShift_m * F.lineAttackMul;
    else if (poss === 1 - t) {
      line -= F.defendShift_m;
      // U5 line modes (§3.4.1): DROP vs an uncovered carrier, TRAP (step up) vs a covered one
      if ((F.dropOff_m > 0 || F.stepUp_m > 0) && b.owner >= 0 && state.players[b.owner].team === 1 - t) {
        const o = state.players[b.owner];
        let near = 1e9;
        for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
          const q = state.players[j];
          if (q.sentOff) continue;
          const dx = q.x - o.x, dy = q.y - o.y, d2 = dx * dx + dy * dy;
          if (d2 < near) near = d2;
        }
        _sc[0] = o.face; sincosAt(_sc, 0);
        const fwd = -_sc[0] * sgn;                         // cos(face − the carrier's attack angle)
        const covered = near < F.stepUpCover_m * F.stepUpCover_m || fwd < -0.2;
        // U5b (D-U5b-game-2): TRAP also steps up at the pass moment — the carrier has the ball under
        // control (trapAfter_s on it), head up (nobody within trapHeadUp_m, facing forward) and is
        // within trapReach_m of our line (a ball in behind is on): the whole line steps up together
        const headUp = F.trapHeadUp_m > 0 && !covered && fwd > 0.3 && near > F.trapHeadUp_m * F.trapHeadUp_m &&
          o.act === 'dribble' && o.actT >= F.trapAfter_s && ballD - line < F.trapReach_m;
        if (F.dropOff_m > 0 && !covered && !headUp && fwd > 0.3 && ballD < F.dropZone * LENGTH) { line -= F.dropOff_m; ls = -1; }
        if (F.stepUp_m > 0 && aux.offRule && (covered || headUp)) { line += F.stepUp_m; ls = 1; }
      }
    } else if (F.stepUp_m > 0 && aux.offRule && b.owner < 0 && aux.passTo >= 0 && state.players[aux.passTo].team === 1 - t &&
               b.vy * sgn > F.backPassVy_mps) {
      line += F.stepUp_m; ls = 1;                          // the opponent passed back: step up
    }
    w.lineState[t] = ls;
    const sq = zl >= 0 ? 1 : squeezeOf(F, poss === t);                 // U73 (a back line drawn by hand stays where it was drawn)
    w.sqAt[t] = squeezeAt(F, poss === t, line, ballD); w.sq[t] = sq;
    if (sq < 1) line = w.sqAt[t] + (line - w.sqAt[t]) * sq;
    if (poss !== t && line > ballD - F.lineBehindBall_m) line = ballD - F.lineBehindBall_m;   // goal-side of the ball
    let top = F.lineMax_m;
    if (poss === t && F.squeeze && F.squeeze.behind_m > 0 && PITCH_SCALE > F.squeeze.from + 1e-6) {   // U96: the back line follows its attack
      const Q = F.squeeze, near = ballD - Q.behind_m;
      if (top < Q.lineIn * LENGTH) top = Q.lineIn * LENGTH;
      if (zl < 0 && line < near) line = near;
    }
    if (line > top) line = top;
    // U54 (D-U54-1, owner: "even in a low block the defenders should not drop deeper than the edge of
    // the box"): the line stops at boxFloor_m (the box edge) while the ball is farther than boxFloor_m +
    // floorGap_m; a nearer ball takes it deeper, floorGap_m behind the ball (down to minLineDepth)
    if (F.boxFloor_m > 0) {
      const g = ballD - F.floorGap_m, bf = g < F.boxFloor_m ? g : F.boxFloor_m;
      if (line < bf) line = bf;
    }
    if (line < F.minLineDepth_m) line = F.minLineDepth_m;
    w.line[t] = line;
    w.ballD[t] = ballD;
    w.dfAvg[t] = zl >= 0 ? zl : homeLine;
    // U5: the offside line team t attacks (depth from t's own goal): the opponents' second-last
    // player (keeper counts, sent-off players do not), at least halfway, at least the ball
    let d1 = -1e9, d2 = -1e9, j1 = -1, j2 = -1;
    for (let j = (1 - t) * 11; j < (1 - t) * 11 + 11; j++) {
      const q = state.players[j];
      if (q.sentOff) continue;
      const d = (q.y - og) * sgn;
      if (d > d1) { d2 = d1; j2 = j1; d1 = d; j1 = j; } else if (d > d2) { d2 = d; j2 = j; }
    }
    let ol = d2 > CY ? d2 : CY;
    if (ballD > ol) ol = ballD;
    w.offLine[t] = ol;
    // U5b (D-U5b-game-2): how fast that line comes toward us (m/s, ≥ 0): the opponents stepping up.
    // Attackers read the line late (holdMargin: readLag), so a coordinated step-up catches them.
    const sv = ol === d2 && j2 >= 0 ? -state.players[j2].vy * sgn : 0;
    w.offLineV[t] = sv > 0 ? sv : 0;
  }
  // only a line stepping up as a unit (TRAP / back-pass step, lineState > 0) is misread: a flat
  // line's tick-to-tick drift fed the hold targets noise the net guest could not predict (p95)
  for (let t = 0; t < 2; t++) if (w.lineState[1 - t] <= 0) w.offLineV[t] = 0;
}

/**
 * U5: offside hold margin of player i (m): holdMargin + duty − (5 − positioning)·posErr − timing wobble.
 * The wobble is a deterministic triangle wave per player (period wobble_s, phase from i), amplitude
 * wobble_m·(1.2 − 0.08·positioning): forwards drift past the line now and then (mistimed runs; D-U5-game-7).
 */
function holdMargin(ctx, state, i, row) {
  const O = ctx.AIt[state.players[i].team].offside, pos = state.players[i].attr.positioning, Q = O.iq;
  if (Q) {   // U73 (owner: they must not stand offside outside a run): behind the line by safe_m, more against a high one
    const t = state.players[i].team, w = ctx.aiw, iq = iqOf(state.players[i]);
    _hm[0] = (Q.highTo * LENGTH - w.offLine[t]) / ((Q.highTo - 0.5) * LENGTH);        // 0 a deep line .. 1 a line on halfway
    if (_hm[0] < 0) _hm[0] = 0;
    // the wits (IQ) keep the distance: a sharp player holds all of it, a dull one forgets part and drifts (wobble)
    const per = O.wobblePeriod_ticks, ph = ((state.tick + i * 53) % per) / per, tri = ph < 0.5 ? 2 * ph : 2 - 2 * ph;
    _hm[0] = (Q.safe_m + Q.high_m * _hm[0]) * (0.4 + 0.06 * iq) + ctx.dutyFx[row + FX.holdMargin_m] - Q.drift_m * (1 - 0.1 * iq) * tri
      - w.offLineV[t] * Q.lag_s * (1 - 0.1 * iq);
    return;
  }
  const per = O.wobblePeriod_ticks, ph = ((state.tick + i * 53) % per) / per, tri = ph < 0.5 ? 2 * ph : 2 - 2 * ph;
  _hm[0] = O.holdMargin_m + ctx.dutyFx[row + FX.holdMargin_m] - (5 - pos) * O.posErr_m - O.wobble_m * (1.2 - 0.08 * pos) * tri   // register: no boxed return
    - ctx.aiw.offLineV[state.players[i].team] * O.readLag_s * (1.3 - 0.1 * pos);   // U5b: a line stepping up is read late
}

/** U5: is player i's run in window `slot` mistimed (goes past the line)? Deterministic hash (D-U5-game-7). */
function earlyRun(O, p, i, slot) {
  const h = ((Math.imul(slot + 1, 0x9E3779B1) ^ Math.imul(i + 1, 0x85EBCA77)) >>> 0) % 1000;
  return h < (O.iq ? O.iq.early_pm * (1.2 - 0.12 * iqOf(p)) : O.earlyRun_pm * (1.2 - 0.08 * p.attr.positioning));   // U73: the wits decide, and far fewer
}

/**
 * U5c (D-U5c-game-2): offside hold limit of player i (depth from his own goal) into _hm[0].
 * Normally offLine − holdMargin. In a mistimed run window (earlyRun hash) the limit
 * drifts smoothly past the line and back: offLine − holdMargin + (holdMargin + earlyDepth_m)·tri,
 * tri a triangle 0 → 1 → 0 over the run window, so the target never jumps (the U5 early run jumped
 * to offLine + earlyDepth and sprinted: a sudden move the online guest could not predict).
 * The run is weighted by the gate in _hm[3] (earlyGate, 0..1): a hard on/off gate (ball beyond 0.35·L,
 * forward near the line) flipped mid-window and made the target jump back by up to 12 m in a tick.
 * Sets aiw.early[i] while the limit is past the line.
 */
function holdLimit(ctx, state, i, row) {
  const t = state.players[i].team, O = ctx.AIt[t].offside, w = ctx.aiw;
  holdMargin(ctx, state, i, row);
  const hm = _hm[0];
  _hm[0] = w.offLine[t] - hm; _hm[1] = -1;
  if (!(_hm[3] > 0)) return;
  const win = Math.max(1, (ctx.AIt[t].roles.supportRunEvery_s / ctx.dt + 0.5) | 0), slot = (state.tick / win) | 0;   // Smis: no boxed doubles
  if (!earlyRun(O, state.players[i], i, slot)) return;
  // doubles kept in the _hm register, not in locals: this branch boxed ~7 HeapNumbers per aiThink
  // (ai.test allocation bound); same arithmetic and bits as tri/ol/far locals
  _hm[1] = (state.tick - slot * win) / win;                 // phase in the window
  _hm[1] = (_hm[1] < 0.5 ? 2 * _hm[1] : 2 - 2 * _hm[1]) * _hm[3];   // tri 0 → 1 → 0, times the gate
  // the run aims past the opponents' SHAPE line (their AI line target, a function of the ball and
  // their tactic) rather than past the live second-last defender: a line held by a human defender is
  // mispredicted online for a moment, and a run keyed to it moved the forward with that error
  _hm[2] = LENGTH - w.line[1 - t];
  if (_hm[2] < CY) _hm[2] = CY;
  _hm[0] += (_hm[2] + O.earlyDepth_m - _hm[0]) * _hm[1];
  if (_hm[0] > w.offLine[t]) w.early[i] = 1;
}

/**
 * U5c (D-U5c-game-2): smooth early-run gate into _hm[3] (0..1): a ramp on the ball's depth from team
 * t's goal (0.30·L → 0.40·L, 0.35 → 0.45 for a deep side: no mistimed runs in the own build-up, where a deep-holding forward was
 * caught 2× a match) times, when `useD`, a ramp on the forward's formation depth _hm[3] (in) between
 * offLine − 12 m and offLine − 4 m (a forward far from the line does not run past it). Ramps, not
 * on/off tests, so the gate never flips mid-window.
 */
function earlyGate(ctx, t, useD) {
  const w = ctx.aiw;
  // deep sides (forwards who wait, fwHold, or a block ≥ 4 m deeper than the base: LOW BLOCK, CERROJO,
  // CONTRAGOLPE, MID BLOCK) start later: their outlet run in 0.30–0.35·L was caught offside ~1.5× a
  // match and cost them their points
  const Ft = ctx.AIt[t].formations, deep = Ft.fwHold > 0 || Ft.defendShift_m > ctx.AI.formations.defendShift_m + 4;
  _hm[2] = (w.ballD[t] - (deep ? 0.35 : 0.30) * LENGTH) / (0.10 * LENGTH);
  if (_hm[2] < 0) _hm[2] = 0; else if (_hm[2] > 1) _hm[2] = 1;
  if (useD) {
    _hm[3] = (_hm[3] - (w.offLine[t] - 12)) / 8;
    if (_hm[3] < 0) _hm[3] = 0; else if (_hm[3] > 1) _hm[3] = 1;
    _hm[3] *= _hm[2];
  } else _hm[3] = _hm[2];
}

/** U66: row of player i's drawn spot in this tick's phase (ctx.zn offset), or −1: the formation decides. */
export function zoneRow(ctx, state, i) {
  const t = i < 11 ? 0 : 1;
  if (ctx.znOn[t] === 0) return -1;
  const o = ((t * 11 + slotOf(state, i)) * 2 + ctx.znPh[t]) * ZC;
  return ctx.zn[o] > 0 ? o : -1;
}
/** U66: is the point (x, y) more than slack m outside player i's drawn zone o? HOLD takes no slack, ROAM twice as much + 6 m. */
export function outsideZone(ctx, state, i, o, x, y, slack) {
  const r = ctx.zn, t = i < 11 ? 0 : 1, sgn = attackSign(t, state.half), fr = r[o + Z.free];
  const s = fr === 1 ? 0 : fr === 2 ? slack * 2 + 6 : slack;
  const d = (y - ownGoalY(t, state.half)) * sgn, ax = sgn < 0 ? x : WIDTH - x;   // zone frame: own right = +x
  return ax < r[o + Z.x0] - s || ax > r[o + Z.x1] + s || d < r[o + Z.d0] - s || d > r[o + Z.d1] + s;
}
/** U66: hold the point out[0..1] inside player i's drawn zone o (+ slack m; ROAM + 10). */
export function clampZone(ctx, state, i, o, out, slack) {
  const r = ctx.zn, t = i < 11 ? 0 : 1, sgn = attackSign(t, state.half), og = ownGoalY(t, state.half);
  const s = r[o + Z.free] === 2 ? slack + 10 : slack;
  let ax = sgn < 0 ? out[0] : WIDTH - out[0], d = (out[1] - og) * sgn;
  if (ax < r[o + Z.x0] - s) ax = r[o + Z.x0] - s; else if (ax > r[o + Z.x1] + s) ax = r[o + Z.x1] + s;
  if (d < r[o + Z.d0] - s) d = r[o + Z.d0] - s; else if (d > r[o + Z.d1] + s) d = r[o + Z.d1] + s;
  out[0] = clamp(sgn < 0 ? ax : WIDTH - ax, 2, WIDTH - 2);
  out[1] = clamp(og + sgn * d, 2, LENGTH - 2);
}
/**
 * U66 (D-U66-6): the target of a player with a drawn spot. With the ball on the centre spot it is the spot itself;
 * it follows the ball as the formation does (formations.follow), the team's axes (block, line, width) move it by
 * their difference from the balanced team, and it never leaves the zone. Without the ball the back line stays one
 * line (w.line: goal side of the ball, box edge, trap); with it anybody ahead of the offside line comes back to it.
 */
function drawnTarget(ctx, state, i, o, out) {
  const p = state.players[i], b = state.ball, t = p.team, w = ctx.aiw, r = ctx.zn, F = ctx.AIt[t].formations, B = ctx.AI.formations;
  const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half), att = ctx.znPh[t] === ATT, fr = r[o + Z.free], line = w.line[t];
  let tx = (sgn < 0 ? r[o + Z.x] : WIDTH - r[o + Z.x]), d = r[o + Z.d];
  tx = CX + (tx - CX) * (att ? F.attackWidthMul / B.attackWidthMul : F.defendWidthMul / B.defendWidthMul);
  tx += (b.x - CX) * (F.follow[0] + (att ? 0 : F.bascula)) * (fr === 1 ? 0.5 : fr === 2 ? 1.3 : 1);
  d += (w.ballD[t] - CY) * F.follow[1] * (att ? 1 : F.followMulOut);
  if (att) d += F.attackShift_m - B.attackShift_m; else d -= F.defendShift_m - B.defendShift_m;
  if (!att && r[o + Z.line] > 0) {
    d = line + (r[o + Z.d] - w.dfAvg[t]);
    if (w.lineState[t] > 0) d -= (1 - p.attr.positioning / 10) * F.trapLag_m;
  } else if (!att) {
    // never behind his own back line, and no farther from it than he was drawn: the block stays together
    const gap = r[o + Z.d] - w.dfAvg[t];
    if (d < line + gap * 0.6) d = line + gap * 0.6;
  }
  out[0] = tx; out[1] = og + sgn * d;
  clampZone(ctx, state, i, o, out, 0);
  if (att && state.aux.offRule && state.aux.passTo !== i) {
    holdMargin(ctx, state, i, dutyRow(state, i));
    const lim = w.offLine[t] - _hm[0];
    if ((out[1] - og) * sgn > lim) out[1] = og + sgn * lim;
  }
  return out;
}

/** Formation target (world m) of player i into out[0..1]; poss = team in possession or −1. */
export function formationTarget(ctx, state, i, poss, out) {
  const zo = zoneRow(ctx, state, i);
  if (zo >= 0) { ctx.aiw.early[i] = 0; return drawnTarget(ctx, state, i, zo, out); }   // U66
  const p = state.players[i], b = state.ball, t = p.team, w = ctx.aiw, F = ctx.AIt[t].formations, fx = ctx.dutyFx;
  const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half), row = dutyRow(state, i);
  w.early[i] = 0;
  homeOf(ctx.T, state, i, _h, 0);
  const homeD = (_h[1] - og) * sgn;
  let tx = _h[0] + (b.x - CX) * F.follow[0];
  if (poss === t) tx = CX + (tx - CX) * F.attackWidthMul;
  else tx = CX + (tx - CX) * F.defendWidthMul;
  // U15 basculación (owner): against the ball the whole block slides further to the ball's side
  // (bascula × the ball's offset on top of follow[0]) and closes up around that side (basculaNarrow):
  // short spaces near the ball shrink, the far flank is left more open
  if (poss === 1 - t && F.bascula > 0) {
    const ox = (b.x - CX) * F.bascula, ax = CX + (b.x - CX) * (F.follow[0] + F.bascula);
    tx = ax + (tx + ox - ax) * F.basculaNarrow;
  }
  const line = w.line[t], sq = w.sq[t];
  // U5 rest defence (§3.4.4): in possession a rest-defender holds back, the others push up
  const rest = fx[row + FX.isRest] > 0, mine = poss === t;
  let d;
  if (p.role === 'DF' && (rest || !mine)) {
    d = line + (homeD - w.dfAvg[t]) * 0.5;               // full-backs a little higher than the centre-backs
    if (!mine) {
      d -= fx[row + FX.swDrop_m];                        // libero behind the line
      if (w.lineState[t] > 0) d -= (1 - p.attr.positioning / 10) * F.trapLag_m;   // trap: a slow reader lags
    }
  } else if (mine && rest) {
    d = line + F.minGap_m * sq;                          // MF / FW kept back as rest defence
  } else {
    d = homeD + (w.ballD[t] - CY) * F.follow[1] * (mine ? 1 : F.followMulOut);   // U5: block depth only out of possession
    if (mine) {
      d += p.role === 'DF' ? F.attackShift_m * 0.8 : F.attackShift_m + (p.role === 'FW' ? F.forwardExtra_m : 0);
      // U5b (D-U5b-game-1): in our counter window (the opponent just lost it) the MF / FW break
      // ahead of the ball (counterShift_m), so the counter has men up the pitch to play to
      if (F.counterShift_m > 0 && p.role !== 'DF') {
        const lt = t === 0 ? state.aux.lossT1 : state.aux.lossT0;
        if (state.tick - lt < ctx.AIt[t].carrier.counter_s / ctx.dt) d += F.counterShift_m;
      }
    }
    else if (poss === 1 - t) d -= F.defendShift_m;
    if (!mine) d += fx[row + FX.outD_m];
    if (sq < 1) d = w.sqAt[t] + (d - w.sqAt[t]) * sq;    // U73
    // U5 compactness (axis compact) acts out of possession only (spanMulOut / gapMulOut; D-U5-game-9)
    const gap = (mine ? F.minGap_m : F.minGap_m * F.gapMulOut) * sq, span = (mine ? F.maxSpan_m : F.maxSpan_m * F.spanMulOut) * sq;
    if (d < line + gap) d = line + gap;
    if (d > line + span && !(F.fwHold > 0 && p.role === 'FW')) d = line + span;   // U5b: forwards who wait stay up (the outlet)
    // U5-fix-game (D-U5-fix-game-1): a compact block drops its midfield with the line (two banks)
    // U5b (D-U5b-game-3): only while the ball is within mfGapZone·L of our goal (the block compresses
    // as the ball comes; further away the midfield keeps its height and its outlets)
    if (!mine && F.mfGapOut_m > 0 && p.role === 'MF' && d > line + F.mfGapOut_m && w.ballD[t] < F.mfGapZone * LENGTH) d = line + F.mfGapOut_m;
    if (!mine && F.fwHold > 0 && p.role === 'FW') {
      if (d < F.fwHoldFrac * LENGTH - 5) d = F.fwHoldFrac * LENGTH - 5;
      // U5b (D-U5b-game-1): the outlet waits on the shoulder of the opponents' last line (fwShoulder_m
      // short of it), so a won ball can be played straight in behind
      if (F.fwShoulder_m > 0) {
        const sh = w.offLine[t] - F.fwShoulder_m - w.offLineV[t] * ctx.AIt[t].offside.readLag_s;
        if (d < sh) d = sh;
      }
    }
    // forwards in possession play off the opponents' last line (U1-ai-space, D-U1-ai-4): at
    // least up to fwOnLine_m short of it, however far back the own block is. With the
    // maxSpan clamp alone they stopped ~30 m from goal while the defending line sat at 6 m,
    // and the space in between (the box!) stayed empty.
    if (poss === t && p.role === 'FW' && F.fwOnLine_m != null) {
      let oppLine = LENGTH - w.line[1 - t] - F.fwOnLine_m;
      if (sq < 1 && oppLine > w.ballD[t] + F.squeeze.ahead_m) oppLine = w.ballD[t] + F.squeeze.ahead_m;   // U73: on a big pitch no farther than this from the ball
      if (d < oppLine) d = oppLine;
    }
  }
  if (mine) {
    // U5 duties with the ball: inside / to the touchline / inner lane, deeper or higher
    const ie = fx[row + FX.inEdge_m], ix = fx[row + FX.inX];
    if (ie > 0) tx = tx < CX ? ie : WIDTH - ie;
    else if (fx[row + FX.inHalf] > 0) tx = tx < CX ? CX - 0.22 * WIDTH : CX + 0.22 * WIDTH;
    if (ix !== 0) tx += (CX - tx) * ix;
    d += fx[row + FX.inD_m];
    // U73: midfielders and full-backs outside a run keep onside too
    if (state.aux.offRule && p.role !== 'FW' && state.aux.passTo !== i && ctx.AIt[t].offside.iq) {
      holdMargin(ctx, state, i, row);
      if (d > w.offLine[t] - _hm[0]) d = w.offLine[t] - _hm[0];
    }
    // offside (§3.4.4): forwards hold the line (the receiver of a pass in flight is free)
    if (state.aux.offRule && p.role === 'FW' && state.aux.passTo !== i) {
      // U5c (D-U5c-game-2): a mistimed run is a smooth drift past the line, not a jump + sprint
      // mistimed runs only in a settled attack (ball in the opponents' half): a counter's outlet waits
      // on the shoulder (fwShoulder) and is not thrown away offside
      _hm[3] = d; earlyGate(ctx, t, 1); holdLimit(ctx, state, i, row);
      if (_hm[1] > 0) d += (_hm[0] - d) * _hm[1];        // in the run window he drifts up to the moving limit
      if (d > _hm[0]) d = _hm[0];
    }
  }
  if (d < F.minLineDepth_m) d = F.minLineDepth_m;
  if (d > LENGTH - 7) d = LENGTH - 7;
  out[0] = clamp(tx, 2, WIDTH - 2);
  out[1] = clamp(og + sgn * d, 2, LENGTH - 2);
  return out;
}

/**
 * Attacking support spot for player i (team in possession, not the carrier):
 * formation target, pushed forward on a timed run, then nudged sideways to
 * the most open lane from the ball. Writes out[0..1].
 */
export function supportTarget(ctx, state, i, out) {
  const p = state.players[i], b = state.ball, t = p.team, A = ctx.AIt[t].roles;
  formationTarget(ctx, state, i, t, out);
  const zo = zoneRow(ctx, state, i);
  if (zo >= 0 && ctx.zn[zo + Z.free] === 1) return out;   // U66 HOLD: he stays on his spot
  const sgn = attackSign(t, state.half), gy = attackGoalY(t, state.half), og = ownGoalY(t, state.half);
  // timed forward run: one FW/MF per window, rotating over the slots (U5: weighted by duty runW)
  const win = Math.max(1, Math.round(A.supportRunEvery_s / ctx.dt));
  const slot = Math.floor(state.tick / win);
  const inWin = state.tick - slot * win;
  const row = dutyRow(state, i), runT = A.runTime_s / ctx.dt;
  // U6 (D-U6-game-3): "run in behind" / "late runs" also run in a window of their own (every 2nd window, phase by player)
  const own = ctx.dutyFx[row + FX.runFree] > 0 && ((state.tick + i * 53) % (2 * win)) < runT;
  if (p.role !== 'DF' && ((inWin < runT && runnerOf(ctx, state, t, slot) === i) || own)) {
    out[1] += sgn * (A.runDepth_m + ctx.dutyFx[row + FX.runDepthAdd_m]);
    out[0] = CX + (out[0] - CX) * 0.7;
    // offside: the run starts ON the line (the pass is led beyond it; the receiver is then free);
    // U5c: a forward in a mistimed-run window is held to the same smoothly moving limit (holdLimit).
    if (state.aux.offRule && state.aux.passTo !== i) {
      if (p.role === 'FW') earlyGate(ctx, t, 0); else _hm[3] = 0;
      holdLimit(ctx, state, i, row);
      const lim = _hm[0];
      if ((out[1] - og) * sgn > lim) out[1] = og + sgn * lim;
    }
  }
  // U55 (D-U55-5, owner: movement that beats a low block) — roles.pin, FIJAR LA LÍNEA: in possession with the ball
  // beyond from·L, a forward stands on the opponents' last line (fw_m short of it, onside) and a midfielder whose
  // spot is ahead of the ball takes the pocket between the lines (mf_m short of it); never pulled back
  if (zo >= 0) clampZone(ctx, state, i, zo, out, 6);       // U66: a run may leave the zone by a few metres
  else if (A.pin !== undefined && A.pin.from > 0 && p.role !== 'DF' && state.aux.passTo !== i) pinLine(ctx, state, i, out);
  if ((gy - out[1]) * sgn < 6) out[1] = gy - sgn * 6;
  // lateral options: keep the one with the best lane from the ball
  const L = ctx.AI.lanes;
  let bx = out[0], bm = -1e9;
  for (let k = -1; k <= 1; k++) {
    const x = clamp(out[0] + k * A.supportShift_m, 2, WIDTH - 2);
    _r[0] = b.x; _r[1] = b.y; _r[2] = x; _r[3] = out[1]; _r[4] = L.supportSpeed_mps;
    const m = laneMarginR(ctx, state, t, _r, 0) - (k === 0 ? 0 : A.supportStay_s * 1000);
    if (m > bm) { bm = m; bx = x; }
  }
  out[0] = bx;
  if (zo >= 0) clampZone(ctx, state, i, zo, out, 3);       // U66
  return out;
}

/** U55 (D-U55-5) FIJAR LA LÍNEA: push support target out up to the line (FW) / the pocket (MF ahead of the ball). */
function pinLine(ctx, state, i, out) {
  const p = state.players[i], t = p.team, PN = ctx.AIt[t].roles.pin;
  const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half), ballD = (state.ball.y - og) * sgn;
  if (ballD <= PN.from * LENGTH) return;
  const offL = ctx.aiw.offLine[t], d = (out[1] - og) * sgn;
  if (p.role === 'FW') {
    _hm[0] = PN.fw_m;
    if (state.aux.offRule && ctx.AIt[t].offside.iq) { holdMargin(ctx, state, i, dutyRow(state, i)); if (_hm[0] < PN.fw_m) _hm[0] = PN.fw_m; }   // U73
    if (offL - _hm[0] > d) out[1] = og + sgn * (offL - _hm[0]);
  }
  else if (d > ballD && offL - PN.mf_m > d) out[1] = og + sgn * (offL - PN.mf_m);
}

/**
 * The forward runner for a run window: rotates over the team's FW/MF players (not sent off).
 * U5: weighted by the duty runW (tickets = round(2·runW); 0 = never runs); with every
 * weight 1 it is exactly the U4 rotation.
 */
function runnerOf(ctx, state, t, slot) {
  let n = 0, tk = 0, plain = true;
  for (let k = t * 11 + 1; k < t * 11 + 11; k++) {
    const q = state.players[k];
    if (q.sentOff || q.role === 'DF') continue;
    n++;
    const rw = ctx.dutyFx[dutyRow(state, k) + FX.runW];
    if (rw !== 1) plain = false;
    tk += Math.round(2 * rw);
  }
  if (n === 0) return -1;
  if (!plain) { if (tk === 0) return -1; n = tk; }
  let want = ((slot * 3) % n + n) % n;
  for (let k = t * 11 + 10; k > t * 11; k--) {      // forwards first (highest slots)
    const q = state.players[k];
    if (q.sentOff || q.role === 'DF') continue;
    want -= plain ? 1 : Math.round(2 * ctx.dutyFx[dutyRow(state, k) + FX.runW]);
    if (want < 0) return k;
  }
  return -1;
}
