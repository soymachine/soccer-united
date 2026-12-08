// ai/roles.js — per-tick role assignment (SYNTHESIS §3.4). Roles are
// recomputed every tick from the state (no stored role memory, so rollback
// and replays stay exact) into the AI workspace ctx.aiw:
//   CHASE    quickest AI player to the ball (intercept solver ctx.ttb); a pass
//            receiver (RECEIVE) always goes for his pass. On a team with a
//            human, the quickest AI team-mate chases only if he is quicker
//            than the human's player (D-S6-5).
//   PRESS    second quickest, within pressRange of the opposing carrier
//            (human team: the quickest AI mate within 1.5×pressRange).
//   MARK     defending (or the ball loose and last played by the opponent):
//            outfield players whose formation spot is within markRange of
//            the ball take the free opponent nearest that spot (< markPick_m).
//   SUPPORT / RETURN  everyone else (ai/shape.js targets).
// Ties resolve by player index, but each team only ever looks at its own
// players, so neither team gets an index-order advantage here.

import { dist, isGK, humanSlotOf } from '../common.js';
import { formationTarget } from './shape.js';

export const ROLE = Object.freeze({ NONE: 0, CHASE: 1, PRESS: 2, MARK: 3, RECEIVE: 4 });
const _t = new Float64Array(2);

/** Allocate the AI workspace on a sim context. */
export function initAI(ctx) {
  ctx.aiw = {
    role: new Int8Array(22),
    markOf: new Int16Array(22),
    line: new Float64Array(2),      // defensive line depth per team (m from own goal), shape.prepareShape
    ballD: new Float64Array(2),     // ball depth per team (m from own goal)
    dfAvg: new Float64Array(2),     // mean home depth of the team's defenders (formation)
    tmp: new Float64Array(8),
  };
}

export function assignRoles(ctx, state, poss) {
  const A = ctx.AI.roles, b = state.ball, w = ctx.aiw, role = w.role, markOf = w.markOf;
  role.fill(0); markOf.fill(-1);
  const rcv = state.aux.passTo;
  for (let t = 0; t < 2; t++) {
    const hs = humanSlotOf(state, t);
    const hp = hs >= 0 ? state.players[state.ctrlOf[hs]] : null;
    const humanChasing = hp && !hp.sentOff && hp.act !== 'down' && hp.act !== 'getup' && hp.act !== 'slide' && !isGK(hp.id);
    const rcvMine = rcv >= 0 && state.players[rcv].team === t;
    if (rcvMine && state.players[rcv].ctrl < 0 && b.owner < 0) role[rcv] = ROLE.RECEIVE;
    if (poss === t) continue;
    // chaser + presser: the two quickest AI outfield players
    let c1 = -1, c2 = -1, t1 = 1e9, t2 = 1e9;
    for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
      const q = state.players[j];
      if (q.ctrl >= 0 || q.sentOff || q.act === 'down' || q.act === 'getup') continue;
      const tt = ctx.ttb[j];
      if (tt < t1) { c2 = c1; t2 = t1; c1 = j; t1 = tt; } else if (tt < t2) { c2 = j; t2 = tt; }
    }
    const hT = humanChasing ? ctx.ttb[hp.id] : 1e9;
    if (c1 >= 0 && (!humanChasing || t1 < hT) && !rcvMine) role[c1] = ROLE.CHASE;
    if (poss === 1 - t && c2 >= 0 && !hp) {
      const o = state.players[b.owner];
      if (dist(state.players[c2].x, state.players[c2].y, o.x, o.y) < A.pressRange_m) role[c2] = ROLE.PRESS;
    }
    if (hp && poss === 1 - t && c1 >= 0 && role[c1] === 0) {
      const o = state.players[b.owner];
      if (dist(state.players[c1].x, state.players[c1].y, o.x, o.y) < A.pressRange_m * 1.5) role[c1] = ROLE.PRESS;
    }
    // markers
    if (poss === 1 - t || (poss < 0 && b.lastTeam === 1 - t)) {
      let used = 0;
      for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
        const q = state.players[j];
        if (role[j] !== 0 || q.ctrl >= 0 || q.sentOff || q.role === 'FW') continue;
        formationTarget(ctx, state, j, poss, _t);
        if (dist(_t[0], _t[1], b.x, b.y) > A.markRange_m) continue;
        let best = -1, bd = A.markPick_m;
        for (let k = (1 - t) * 11 + 1; k < (1 - t) * 11 + 11; k++) {
          const o = state.players[k];
          if (o.sentOff || k === b.owner || (used & (1 << (k - (1 - t) * 11)))) continue;
          const d = dist(o.x, o.y, _t[0], _t[1]);
          if (d < bd) { bd = d; best = k; }
        }
        if (best >= 0) { role[j] = ROLE.MARK; markOf[j] = best; used |= 1 << (best - (1 - t) * 11); }
      }
    }
  }
}
