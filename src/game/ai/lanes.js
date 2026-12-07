// ai/lanes.js — passing lanes and pass/dribble safety (SYNTHESIS §3.4).
//
// laneMargin() answers "who gets there first?" along a straight ball (or
// dribble) path: for every opponent it takes the closest point C of the path,
// the time the ball needs to reach C (distance / average speed) and the time
// the opponent needs (reaction + (distance − reach) / his top speed), and
// returns the smallest (opponent − ball) time as integer MILLISECONDS
// (an integer return is a small int in V8, so the hot per-tick callers never
// box a double). Positive = nobody can cut it out; negative = an opponent
// arrives first. The carrier and
// keeper code turn margins into success probabilities with a clamped linear
// map (ai.lanes.*). Allocation-free; dmath only.

import { CX, WIDTH } from '../pitch.js';
import { sqrt, clamp, isGK, isScripted, dist } from '../common.js';

/**
 * Smallest opponent-minus-ball time (integer ms, truncated; capped at
 * ±1e6) along (x0,y0)→(x1,y1) for a ball
 * moving at an average vAvg m/s. Opponents of `team` only; sent-off players
 * ignored; players on the floor react late (+downPenalty_s).
 * Convenience form of laneMarginR (the doubles go through the LR register).
 */
export function laneMargin(ctx, state, team, x0, y0, x1, y1, vAvg) {
  LR[0] = x0; LR[1] = y0; LR[2] = x1; LR[3] = y1; LR[4] = vAvg;
  return laneMarginR(ctx, state, team, LR, 0);
}
/** Register for laneMargin's double arguments. */
const LR = new Float64Array(5);

/**
 * laneMargin with its doubles in R[o..o+4] = x0, y0, x1, y1, vAvg (a
 * Float64Array): only Smis and objects cross the call, so a caller the JIT
 * does not inline it into boxes nothing (B3/sim-alloc-balance). Same
 * arithmetic, same bits as before (dist/planSpeed written inline).
 */
export function laneMarginR(ctx, state, team, R, o) {
  const L = ctx.T.ai.lanes, pl = ctx.T.gameplay.player;
  const x0 = R[o], y0 = R[o + 1], x1 = R[o + 2], y1 = R[o + 3], vAvg = R[o + 4];
  const ex = x1 - x0, ey = y1 - y0, l2 = ex * ex + ey * ey;
  let m = 1e9;
  const o0 = (1 - team) * 11;
  for (let k = o0; k < o0 + 11; k++) {
    const q = state.players[k];
    if (q.sentOff) continue;
    let t = l2 > 1e-9 ? ((q.x - x0) * ex + (q.y - y0) * ey) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const cx = x0 + ex * t, cy = y0 + ey * t;
    const tb = (t * sqrt(l2)) / vAvg;
    const reach = isGK(k) ? L.keeperReach_m : L.reach_m;
    const qx = cx - q.x, qy = cy - q.y;
    const d = sqrt(qx * qx + qy * qy) - reach;
    const react = L.react_s + (isScripted(q.act) ? L.downPenalty_s : 0);
    const to = react + (d > 0 ? d / (pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * q.attr.speed)) : 0);
    const mm = to - tb;
    if (mm < m) m = mm;
  }
  return m > 1000 ? 1000000 : (m * 1000) | 0;
}

/** Ground pass speed (m/s) for a distance, as actions.passToPlayer does. */
export function passSpeed(ctx, d) {
  const K = ctx.T.gameplay.kicks.pass;
  return clamp(K.v0PerM * d + K.v0Base_mps, K.v0Min_mps, K.v0Max_mps);
}

/**
 * Where a ground pass from (bx, by) to player j will be aimed (lead by his
 * velocity, two fixed-point iterations like actions.passToPlayer). Writes
 * out[o], out[o+1]; returns the pass speed.
 */
export function leadTarget(ctx, state, bx, by, j, out, o) {
  _lt[0] = bx; _lt[1] = by; leadTargetR(ctx, state, j, _lt, 0);
  out[o] = _lt[2]; out[o + 1] = _lt[3];
  return _lt[4];
}
const _lt = new Float64Array(5);
/** leadTarget in registers: (R[o], R[o + 1]) = ball → R[o + 2..o + 3] = target, R[o + 4] = pass speed. */
export function leadTargetR(ctx, state, j, R, o) {
  const q = state.players[j], K = ctx.T.gameplay.kicks.pass, bx = R[o], by = R[o + 1];
  let tx = q.x, ty = q.y, v0 = 8;
  for (let it = 0; it < 2; it++) {
    const dx = tx - bx, dy = ty - by, d = sqrt(dx * dx + dy * dy);
    const v = K.v0PerM * d + K.v0Base_mps;                     // = passSpeed(ctx, d)
    v0 = v < K.v0Min_mps ? K.v0Min_mps : v > K.v0Max_mps ? K.v0Max_mps : v;
    const t = d / (0.75 * v0);
    const x = q.x + q.vx * t;
    tx = x < 1 ? 1 : x > 67 ? 67 : x; ty = q.y + q.vy * t;
  }
  R[o + 2] = tx; R[o + 3] = ty; R[o + 4] = v0;
}

/** Margin (ms, from laneMargin) → success probability (ai.lanes.pBase + margin_s·pPerS, clamped). */
export function marginToP(ctx, ms) {
  const L = ctx.T.ai.lanes;
  return clamp(L.pBase + ms * 0.001 * L.pPerS, L.pClamp[0], L.pClamp[1]);
}

/** True if (x, y) is wide of the goal-mouth corridor (used by crossing). */
export const isWide = (x, w) => (x < CX ? x : WIDTH - x) < w;
