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
import { sqrt, clamp, isGK, isScripted, planSpeed, dist } from '../common.js';

/**
 * Smallest opponent-minus-ball time (integer ms, truncated; capped at
 * ±1e6) along (x0,y0)→(x1,y1) for a ball
 * moving at an average vAvg m/s. Opponents of `team` only; sent-off players
 * ignored; players on the floor react late (+downPenalty_s).
 */
export function laneMargin(ctx, state, team, x0, y0, x1, y1, vAvg) {
  const L = ctx.T.ai.lanes, T = ctx.T;
  const ex = x1 - x0, ey = y1 - y0, l2 = ex * ex + ey * ey;
  let m = 1e9;
  const o0 = (1 - team) * 11;
  for (let k = o0; k < o0 + 11; k++) {
    const o = state.players[k];
    if (o.sentOff) continue;
    let t = l2 > 1e-9 ? ((o.x - x0) * ex + (o.y - y0) * ey) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const cx = x0 + ex * t, cy = y0 + ey * t;
    const tb = (t * sqrt(l2)) / vAvg;
    const reach = isGK(k) ? L.keeperReach_m : L.reach_m;
    const d = dist(o.x, o.y, cx, cy) - reach;
    const react = L.react_s + (isScripted(o.act) ? L.downPenalty_s : 0);
    const to = react + (d > 0 ? d / planSpeed(T, o) : 0);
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
  const q = state.players[j];
  let tx = q.x, ty = q.y, v0 = 8;
  for (let it = 0; it < 2; it++) {
    const d = dist(bx, by, tx, ty);
    v0 = passSpeed(ctx, d);
    const t = d / (0.75 * v0);
    tx = clamp(q.x + q.vx * t, 1, 67); ty = q.y + q.vy * t;
  }
  out[o] = tx; out[o + 1] = ty;
  return v0;
}

/** Margin (ms, from laneMargin) → success probability (ai.lanes.pBase + margin_s·pPerS, clamped). */
export function marginToP(ctx, ms) {
  const L = ctx.T.ai.lanes;
  return clamp(L.pBase + ms * 0.001 * L.pPerS, L.pClamp[0], L.pClamp[1]);
}

/** True if (x, y) is wide of the goal-mouth corridor (used by crossing). */
export const isWide = (x, w) => (x < CX ? x : WIDTH - x) < w;
