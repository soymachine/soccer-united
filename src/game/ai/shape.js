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

import { CX, CY, WIDTH, LENGTH, PITCH_SCALE } from '../pitch.js';
import { homeOf, formationOf } from '../teams.js';
import { clamp, attackSign, ownGoalY, attackGoalY } from '../common.js';
import { laneMarginR } from './lanes.js';

const _h = new Float64Array(2);
const _r = new Float64Array(5);      // laneMarginR argument register (no boxed doubles)

/** Shared defensive-line depth (m from own goal) for both teams this tick. */
export function prepareShape(ctx, state, poss) {
  const F = ctx.T.ai.formations, b = state.ball, w = ctx.aiw;
  for (let t = 0; t < 2; t++) {
    const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half);
    const slots = formationOf(ctx.T, state.form?.[t]).slots;
    let sum = 0, n = 0;
    for (let k = 1; k < 11; k++) if (slots[k].role === 'DF') { sum += slots[k].d; n++; }
    const homeLine = (n ? sum / n : 18) * PITCH_SCALE;   // slot frame → world m (U1)
    const ballD = (b.y - og) * sgn;                       // ball depth from this team's goal line
    let line = homeLine + (ballD - CY) * F.follow[1];
    if (poss === t) line += F.attackShift_m * F.lineAttackMul;
    else if (poss === 1 - t) line -= F.defendShift_m;
    if (poss !== t && line > ballD - F.lineBehindBall_m) line = ballD - F.lineBehindBall_m;   // goal-side of the ball
    if (line > F.lineMax_m) line = F.lineMax_m;
    if (line < F.minLineDepth_m) line = F.minLineDepth_m;
    w.line[t] = line;
    w.ballD[t] = ballD;
    w.dfAvg[t] = homeLine;
  }
}

/** Formation target (world m) of player i into out[0..1]; poss = team in possession or −1. */
export function formationTarget(ctx, state, i, poss, out) {
  const F = ctx.T.ai.formations, p = state.players[i], b = state.ball, t = p.team, w = ctx.aiw;
  const sgn = attackSign(t, state.half), og = ownGoalY(t, state.half);
  homeOf(ctx.T, state, i, _h, 0);
  const homeD = (_h[1] - og) * sgn;
  let tx = _h[0] + (b.x - CX) * F.follow[0];
  if (poss === t) tx = CX + (tx - CX) * F.attackWidthMul;
  else tx = CX + (tx - CX) * F.defendWidthMul;
  const line = w.line[t];
  let d;
  if (p.role === 'DF') {
    d = line + (homeD - w.dfAvg[t]) * 0.5;               // full-backs a little higher than the centre-backs
  } else {
    d = homeD + (w.ballD[t] - CY) * F.follow[1];
    if (poss === t) d += F.attackShift_m + (p.role === 'FW' ? F.forwardExtra_m : 0);
    else if (poss === 1 - t) d -= F.defendShift_m;
    if (d < line + F.minGap_m) d = line + F.minGap_m;
    if (d > line + F.maxSpan_m) d = line + F.maxSpan_m;
    // forwards in possession play off the opponents' last line (U1-ai-space, D-U1-ai-4): at
    // least up to fwOnLine_m short of it, however far back the own block is. With the
    // maxSpan clamp alone they stopped ~30 m from goal while the defending line sat at 6 m,
    // and the space in between (the box!) stayed empty.
    if (poss === t && p.role === 'FW' && F.fwOnLine_m != null) {
      const oppLine = LENGTH - w.line[1 - t] - F.fwOnLine_m;
      if (d < oppLine) d = oppLine;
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
  const A = ctx.T.ai.roles, p = state.players[i], b = state.ball, t = p.team;
  formationTarget(ctx, state, i, t, out);
  const sgn = attackSign(t, state.half), gy = attackGoalY(t, state.half);
  // timed forward run: one FW/MF per window, rotating over the slots
  const win = Math.max(1, Math.round(A.supportRunEvery_s / ctx.dt));
  const slot = Math.floor(state.tick / win);
  const inWin = state.tick - slot * win;
  if (p.role !== 'DF' && inWin < A.runTime_s / ctx.dt && runnerOf(state, t, slot) === i) {
    out[1] += sgn * A.runDepth_m;
    out[0] = CX + (out[0] - CX) * 0.7;
  }
  if ((gy - out[1]) * sgn < 6) out[1] = gy - sgn * 6;
  // lateral options: keep the one with the best lane from the ball
  const L = ctx.T.ai.lanes;
  let bx = out[0], bm = -1e9;
  for (let k = -1; k <= 1; k++) {
    const x = clamp(out[0] + k * A.supportShift_m, 2, WIDTH - 2);
    _r[0] = b.x; _r[1] = b.y; _r[2] = x; _r[3] = out[1]; _r[4] = L.supportSpeed_mps;
    const m = laneMarginR(ctx, state, t, _r, 0) - (k === 0 ? 0 : A.supportStay_s * 1000);
    if (m > bm) { bm = m; bx = x; }
  }
  out[0] = bx;
  return out;
}

/** The forward runner for a run window: rotates over the team's FW/MF players (not sent off). */
function runnerOf(state, t, slot) {
  let n = 0;
  for (let k = t * 11 + 1; k < t * 11 + 11; k++) { const q = state.players[k]; if (!q.sentOff && q.role !== 'DF') n++; }
  if (n === 0) return -1;
  let want = ((slot * 3) % n + n) % n;
  for (let k = t * 11 + 10; k > t * 11; k--) {      // forwards first (highest slots)
    const q = state.players[k];
    if (q.sentOff || q.role === 'DF') continue;
    if (want-- === 0) return k;
  }
  return -1;
}
