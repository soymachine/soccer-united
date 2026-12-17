// ai/backpass.js — U17 J2 (D-U17-J2-4): the single-player keeper's CALL for a back pass.
//
// In single-player mode the human keeper's CALL (Y / LB / RB, or a FIRE tap out of his box) sets ctl.call = 3
// for controls.soloCall_s (control.js startCall). The CPU carrier of his team then plays the ball back to him
// at once, but only when it is safe (else the call just runs out; the CPU carrier's own decision is untouched):
//   - open play, the carrier has the ball at his feet (not a keeper, not busy), in our own half;
//   - the keeper is on the pitch, in his box, keeper.soloBackPassMin_m .. soloBackPassMax_m from the ball;
//   - no opponent within keeper.soloBackPassFree_m of the keeper;
//   - the lane chance (ai/lanes laneMargin → marginToP, the CPU's own pass-risk model) ≥ soloBackPassMinP.
// Called from ai/team.js aiThink before the carrier logic (ai/carrier.js is not touched). Deterministic: no
// PRNG draw, reads the state only; the pass is a normal CPU pass to the keeper (actions.passToPlayer).

import { REQ, atan2, sqrt, isGK, isBusy, ownGoalY, attackSign } from '../common.js';
import { LENGTH, defendedEnd, objInPenaltyBox } from '../pitch.js';
import { laneMargin, marginToP } from './lanes.js';
import { request, nearestOpp } from './util.js';

/** The calling single-player keeper of `team` (ctl.call 3), else −1. */
export function keeperCaller(state, team) {
  for (let s = 0; s < 2; s++) {
    const c = state.ctl[s], j = state.ctrlOf[s];
    if (!c.solo || c.call !== 3 || j < 0 || !isGK(j)) continue;
    const q = state.players[j];
    if (q.team === team && !q.sentOff) return j;
  }
  return -1;
}

/**
 * Is a back pass from carrier i to keeper g safe now (the rules above)? Pure: reads the state only.
 */
export function backPassSafe(ctx, state, i, g) {
  const K = ctx.T.gameplay.keeper, p = state.players[i], q = state.players[g], b = state.ball;
  if (state.phase !== 'play' || b.owner !== i || isGK(i) || isBusy(p) || p.act === 'kick' || p.act === 'skill') return false;
  if ((b.y - ownGoalY(p.team, state.half)) * attackSign(p.team, state.half) >= LENGTH / 2) return false;   // our half only
  if (!objInPenaltyBox(q, defendedEnd(q.team, state.half))) return false;
  const dx = q.x - b.x, dy = q.y - b.y, d = sqrt(dx * dx + dy * dy);
  if (d < (K.soloBackPassMin_m ?? 8) || d > (K.soloBackPassMax_m ?? 40)) return false;
  if (nearestOpp(state, q.team, q.x, q.y) < (K.soloBackPassFree_m ?? 10)) return false;
  const vAvg = ctx.T.gameplay.kicks.gkThrow.v_mps * ctx.AI.lanes.ballSpeedFrac;
  return marginToP(ctx, laneMargin(ctx, state, p.team, b.x, b.y, q.x, q.y, vAvg)) >= (K.soloBackPassMinP ?? 0.8);
}

/** AI carrier i: honour his keeper's CALL with a back pass when safe. True when the pass was requested. */
export function keeperCallPass(ctx, state, i) {
  const g = keeperCaller(state, state.players[i].team);
  if (g < 0 || !backPassSafe(ctx, state, i, g)) return false;
  const b = state.ball, q = state.players[g];
  if (ctx.reqErr) ctx.reqErr[i] = 0;    // a clean ball (no CPU pass error)
  request(ctx, i, REQ.PASS, atan2(q.y - b.y, q.x - b.x), -1, g);
  return true;
}
