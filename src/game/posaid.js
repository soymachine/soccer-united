// posaid.js — U17 J2 (D-U17-J2-6): the single-player "position aid" (OPTIONS POSITION AID, default on).
//
//   posAid(ctx, state, slot, out) → true and out[0..1] = the spot (world m) the solo player of `slot` would hold
//   now if the CPU played him: his formation target (ai/shape.formationTarget, the shape of this tick: the sim
//   context ran prepareShape in its last step), or for a keeper his arc spot (ai/keeper.keeperArcSpot); out[2] =
//   his distance to it (m). False when there is nothing to show (no solo slot, sent off, not open play, he has
//   the ball, a keeper holding it).
//
// Presentation only: called by the play scene after a sim step on the context that stepped it. formationTarget
// writes only aiw.early[i] (a scratch the AI rewrites for every player it moves; never read for a human-run one)
// and keeperArcSpot only its own scratch, so the match is unchanged (tests/u17-solo.test.mjs checks the hash).

import { isGK } from './common.js';
import { formationTarget } from './ai/shape.js';
import { keeperArcSpot } from './ai/keeper.js';

export function posAid(ctx, state, slot, out) {
  const c = state.ctl?.[slot], i = state.ctrlOf[slot];
  if (!c || !c.solo || i < 0 || !ctx || !ctx.aiw || state.phase !== 'play') return false;
  const p = state.players[i], b = state.ball;
  if (p.sentOff || b.owner === i) return false;
  if (isGK(i)) keeperArcSpot(ctx, state, i, out);
  else {
    // the same possession as ai/team.js aiThink (a pass in flight to a team-mate keeps the passing side's shape)
    const poss = b.owner >= 0 ? state.players[b.owner].team : state.aux.passTo >= 0 ? state.players[state.aux.passTo].team : -1;
    formationTarget(ctx, state, i, poss, out);
  }
  const dx = out[0] - p.x, dy = out[1] - p.y;
  out[2] = Math.sqrt(dx * dx + dy * dy);
  return true;
}
