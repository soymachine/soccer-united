// ai/util.js — small helpers shared by the CPU modules (ai/*.js): intents,
// movement, difficulty noise and the possession-value model used by the
// carrier utility scoring (SYNTHESIS §3.4).
//
// Possession value V(team, x, y) is an "expected goals of this possession"
// estimate in [0.02, ~0.47]: tiny in the own half, rising quadratically
// toward the attacked goal and weighted by the goal-mouth angle. Shots are
// scored in the same unit (xG), so "shoot now", "pass to j" and "dribble on"
// compare directly. Everything is dmath + the match PRNG; no allocation.

import { rand } from '../../engine/math/prng.js';
import { approachAngle, atan2To, PI, TAU } from '../../engine/math/dmath.js';
import { CX, GOAL, LENGTH } from '../pitch.js';
import { REQ, atan2, sqrt, abs, clamp, wrapAngle, DEG, attackGoalY, planSpeed, humanSlotOf } from '../common.js';

export { REQ };

/** Set the request (action) intent of player i. */
export function request(ctx, i, kind, dir, pow, to) {
  ctx.req[i] = kind; ctx.reqDir[i] = dir; ctx.reqPow[i] = pow; ctx.reqTo[i] = to;
}

/**
 * Move toward (tx, ty): sprint when `full` or farther than `sprint` m, else
 * jog (returnSpeedMul) and arrive smoothly; face the ball when there.
 */
export function moveTo(ctx, state, i, tx, ty, full, sprint) {
  const p = state.players[i], b = state.ball;
  const dx = tx - p.x, dy = ty - p.y, d = sqrt(dx * dx + dy * dy);
  if (d < 0.4) {
    ctx.ivx[i] = 0; ctx.ivy[i] = 0;
    p.face = approachAngle(p.face, atan2(b.y - p.y, b.x - p.x), 0.25);
    return;
  }
  const top = planSpeed(ctx.T, p);
  let v = full || d > sprint ? top * 1.2 : top * ctx.T.ai.roles.returnSpeedMul;
  if (v > d * 2.5 && !full) v = d * 2.5;
  ctx.ivx[i] = (dx / d) * v; ctx.ivy[i] = (dy / d) * v;
}

/**
 * moveTo with the target in t[0], t[1] (a Float64Array): no double crosses
 * the call (V8 boxes double arguments of non-inlined calls; B2-fix-game).
 */
export function moveToT(ctx, state, i, t, full, sprint) {
  const p = state.players[i], b = state.ball;
  const dx = t[0] - p.x, dy = t[1] - p.y, d = sqrt(dx * dx + dy * dy);
  if (d < 0.4) {
    ctx.ivx[i] = 0; ctx.ivy[i] = 0;
    // = approachAngle(p.face, atan2(ball − p), 0.25), without double returns
    atan2To(b.y - p.y, b.x - p.x, _a, 0);
    const to = _a[0], from = p.face;
    let dd = to - from;
    if (!(dd > -PI && dd <= PI)) { dd -= TAU * Math.floor((dd + PI) / TAU); if (dd <= -PI) dd += TAU; }
    if (dd > 0.25 || dd < -0.25) {
      let f = from + (dd > 0 ? 0.25 : -0.25);
      if (!(f > -PI && f <= PI)) { f -= TAU * Math.floor((f + PI) / TAU); if (f <= -PI) f += TAU; }
      p.face = f;
    } else p.face = to;
    return;
  }
  const top = planSpeed(ctx.T, p);
  let v = full || d > sprint ? top * 1.2 : top * ctx.T.ai.roles.returnSpeedMul;
  if (v > d * 2.5 && !full) v = d * 2.5;
  ctx.ivx[i] = (dx / d) * v; ctx.ivy[i] = (dy / d) * v;
}
const _a = new Float64Array(1);

/** ≈ gaussian noise (sum of 3 uniforms) with standard deviation sigma (same unit). */
export function gauss(state, sigma) {
  return (rand(state) + rand(state) + rand(state) - 1.5) * 2 * sigma;
}

/**
 * Difficulty level that drives `team`'s AI players: the selected level
 * (T.ai.level) for a CPU team; ai.matesLevel for the AI team-mates of a
 * human, so a harder CPU never also makes the human's own side sharper.
 */
export function levelOf(ctx, state, team) {
  const A = ctx.T.ai;
  return humanSlotOf(state, team) >= 0 ? (A.levels?.[A.matesLevel] ?? A.level) : A.level;
}

/** Aim noise (rad) with σ = (team level).aimSigma_deg × mul. */
export function aimNoise(ctx, state, mul = 1, team = -1) {
  const lv = team >= 0 ? levelOf(ctx, state, team) : ctx.T.ai.level;
  return gauss(state, lv.aimSigma_deg * DEG * mul);
}

/** Angle (rad) the goal mouth (inside the posts) subtends from (x, y) at line gy. */
export function mouthAngle(x, y, gy) {
  const hw = GOAL.halfWidth;
  return abs(wrapAngle(atan2(gy - y, CX - hw - x) - atan2(gy - y, CX + hw - x)));
}

/**
 * Possession value (xG units) of having the ball at (x, y) for `team`:
 * vBase + vProg·progress + vMax·near²·(0.5 + 0.5·angle factor),
 * progress = 0 at the own goal line → 1 at the attacked one,
 * near = 1 − dGoal/valueRange (the quadratic term only inside valueRange).
 */
export function posValue(ctx, team, half, x, y) {
  const U = ctx.T.ai.utility, gy = attackGoalY(team, half);
  const dx = CX - x, dy = gy - y, d = sqrt(dx * dx + dy * dy);
  const prog = 1 - abs(dy) / LENGTH;                     // 0 at the own goal line, 1 at the attacked one
  const near = 1 - d / U.valueRange_m;
  if (near <= 0) return U.vBase + U.vProg * prog;
  const angF = clamp(mouthAngle(x, y, gy) / U.mouthRef_rad, 0, 1);
  return U.vBase + U.vProg * prog + U.vMax * near * near * (0.5 + 0.5 * angF);
}

/**
 * Shot xG from (x, y): base(dist) × angle factor × (open-cone weight), 0
 * beyond carrier.shootRange_m. `open` is the open fraction of the mouth.
 */
export function shotXG(ctx, team, half, x, y, open) {
  const U = ctx.T.ai.utility, gy = attackGoalY(team, half);
  const dx = CX - x, dy = gy - y, d = sqrt(dx * dx + dy * dy);
  if (d > ctx.T.ai.carrier.shootRange_m) return 0;
  const base = clamp(U.xgAt0 - d / U.xgFalloff_m, 0, 1);
  const angF = clamp(mouthAngle(x, y, gy) / U.mouthRef_rad, 0, 1);
  return base * angF * (U.xgBlockedW + (1 - U.xgBlockedW) * open);
}

/** Distance (m) from (x, y) to the nearest opponent of `team` (outfield and keeper). */
export function nearestOpp(state, team, x, y) {
  let best = 1e9;
  const o0 = (1 - team) * 11;
  for (let k = o0; k < o0 + 11; k++) {
    const o = state.players[k];
    if (o.sentOff) continue;
    const dx = o.x - x, dy = o.y - y, d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  return sqrt(best);
}
