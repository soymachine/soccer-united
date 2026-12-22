// common.js — small deterministic helpers shared by the sim modules
// (sim, control, actions, rules, ai/*). dmath only, no allocation.

import { cos, sin, atan2, atan2To, sincosAt, wrapAngle, DEG } from '../engine/math/dmath.js';
import { CX, GOAL, LENGTH, WIDTH, attackedEnd, defendedEnd, goalLineY } from './pitch.js';
import { TEAM_SIZE } from './state.js';

export { cos, sin, atan2, wrapAngle, DEG, sincosAt };

// ---------------------------------------------------------------------------
// Register-file forms (B3/sim-alloc-balance). V8 boxes every double that is
// passed to or returned from a call it does not inline (a fresh HeapNumber,
// SYNTHESIS §4.1 "0 allocations per tick"); big callers run out of inlining
// budget, so hot sim code passes doubles through Float64Arrays instead:
//   atan2R(R, i):   R[i] = atan2(R[i], R[i + 1])        (y, x in; angle out)
//   sincosAt(R, i): R[i], R[i + 1] = sin, cos of R[i]   (dmath)
// Same dmath kernels, same bits as atan2()/sin()/cos().
// ---------------------------------------------------------------------------
/** R[i] = atan2(R[i], R[i + 1]); only an object and a Smi cross the call. */
export function atan2R(R, i) { atan2To(R[i], R[i + 1], R, i); }
export const sqrt = Math.sqrt;
export const abs = (v) => (v < 0 ? -v : v);
/** U73: a player's IQ, 0..10: how well he reads the play (the mean of positioning and vision). */
export const iqOf = (p) => (p.attr.positioning + p.attr.vision) * 0.5;
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerp2 = (r, t) => r[0] + (r[1] - r[0]) * t;   // [min, max] range at t

/** Request kinds an intent can carry (ctx.req[i]); see actions.js. */
export const REQ = Object.freeze({
  NONE: 0, PASS: 1, SHOT: 2, CHIP: 3, LOB: 4, CROSS: 5, SLIDE: 6, HEADER: 7, GKTHROW: 8, PUNT: 9,
  CLEAR: 10, RESTART: 11, LONG: 12,   // LONG: lofted long ball to team-mate reqTo (B2-fix-game)
  LOFTPASS: 13, THRUPASS: 14,         // U9 (D-U9-1): human charge-bar lofted / through pass (reqPow = bar fraction)
  STEAL: 15,                          // U72: standing steal (a foot at the carrier's ball)
});
/** U39-fix: a human corner / free-kick taker's REQ.RESTART kind, carried in ctx.reqTo (-2 = the CPU corner cross). */
export const RESTART_LOFT = -3, RESTART_THRU = -4, RESTART_SHOT = -5;

/** Acts during which the sim, not the mover, drives the player (scripted motion). */
export function isScripted(act) { return act === 'slide' || act === 'down' || act === 'getup' || act === 'dive' || act === 'header' || act === 'divehead' || act === 'roll' || act === 'steal'; }
/** On the floor (knocked down or getting up; U4; U13: rolling after a hard foul). */
export function isFloored(act) { return act === 'down' || act === 'getup' || act === 'roll'; }
/**
 * U10: player i telegraphs a shot: the 'windup' act (passOnPress false controls), or, in open play, a
 * human slot controlling him charges the SHOOT bar (U10: the charge keeps the dribble act and speed).
 * The CPU keeper reads it (ai/keeper.js), the camera leads along it.
 */
export function isWindingUp(state, i) {
  if (state.players[i].act === 'windup') return true;
  if (state.phase !== 'play') return false;
  const c = state.ctl;
  if (!c) return false;
  return (state.ctrlOf[0] === i && c[0].shootT >= 0) || (state.ctrlOf[1] === i && c[1].shootT >= 0);
}
/** Player cannot act (play the ball, tackle) right now. */
export function isBusy(p) { return p.sentOff || isScripted(p.act) || p.act === 'kick'; }

/** Unit vector of an angle into out[o], out[o+1]. */
export function dirOf(a, out, o = 0) { out[o] = cos(a); out[o + 1] = sin(a); return out; }

/** Horizontal distance. */
export function dist(ax, ay, bx, by) { const dx = bx - ax, dy = by - ay; return sqrt(dx * dx + dy * dy); }

/** Distance from point p to segment a→b (2D). */
export function distToSeg(px, py, ax, ay, bx, by) {
  const ex = bx - ax, ey = by - ay, l2 = ex * ex + ey * ey;
  let t = l2 > 1e-12 ? ((px - ax) * ex + (py - ay) * ey) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = ax + ex * t - px, dy = ay + ey * t - py;
  return sqrt(dx * dx + dy * dy);
}

/** y of the goal line a team attacks / defends this half; goal centre x is CX. */
export const attackGoalY = (team, half) => goalLineY(attackedEnd(team, half));
export const ownGoalY = (team, half) => goalLineY(defendedEnd(team, half));
/** +1 if the team attacks toward +y (down the screen) this half, else −1. */
export const attackSign = (team, half) => (attackedEnd(team, half) === 1 ? 1 : -1);
/** Attack direction angle (rad). */
export const attackAngle = (team, half) => (attackedEnd(team, half) === 1 ? Math.PI / 2 : -Math.PI / 2);

/** Index of a team's keeper (slot 0). */
export const gkOf = (team) => team * TEAM_SIZE;
export const isGK = (i) => i % TEAM_SIZE === 0;

/** Top speed (m/s) of a player for planning (no ball, no option multipliers). */
export function planSpeed(T, p) {
  const pl = T.gameplay.player;
  return pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * p.attr.speed);
}

/** Clamp a point to the field of play with a margin (m), in place on out[o..o+1]. */
export function clampToPitch(out, o, margin) {
  out[o] = clamp(out[o], margin, WIDTH - margin);
  out[o + 1] = clamp(out[o + 1], margin, LENGTH - margin);
  return out;
}

/** Move human control of slot s to player idx (updates p.ctrl, ctrlOf, ctl timers). */
export function setControl(state, s, idx) {
  const old = state.ctrlOf[s];
  if (old === idx) return;
  // U16 J1 (D-U16-J1-1): a single-player slot never changes player (restart takers, keeper catches, pass
  // hand-overs, send-offs: every switch in the sim goes through here)
  if (old >= 0 && state.ctl?.[s]?.solo) return;
  const o = idx >= 0 ? state.players[idx].ctrl : -1;
  if (old >= 0 && state.players[old].ctrl === s) state.players[old].ctrl = -1;
  state.ctrlOf[s] = idx;
  if (idx >= 0) state.players[idx].ctrl = s;
  const c = state.ctl?.[s];
  if (c) { c.switchT = 0; c.fireT = -1; }
  // U8 co-op (both slots on one team): idx was the other slot's player → that slot takes ours
  // (a swap; never two slots on one player). Two slots on different teams never meet here.
  if (o >= 0 && o !== s && state.ctrlOf[o] === idx) {
    state.ctrlOf[o] = old;
    if (old >= 0) state.players[old].ctrl = o;
    const co = state.ctl?.[o];
    if (co) { co.switchT = 0; co.fireT = -1; }
  }
}

/** U8 co-op: true if player j is controlled by a human slot other than s. */
export const otherSlot = (state, s, j) => { const c = state.players[j].ctrl; return c >= 0 && c !== s; };

/**
 * The one human slot of `team` that should take control of player idx (restart taker, keeper
 * catch): the slot already on him, else the one whose player is nearest him; −1 none. With
 * one slot per team this is that slot (U8 co-op: never both slots).
 */
export function slotFor(state, team, idx) {
  let best = -1, bd = 1e18;
  const q = state.players[idx];
  for (let s = 0; s < 2; s++) {
    const c = state.ctrlOf[s];
    if (c < 0 || state.players[c].team !== team) continue;
    if (c === idx) return s;
    const p = state.players[c], dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy;
    if (d2 < bd) { bd = d2; best = s; }
  }
  return best;
}

/** Human slot (0/1) controlling a team, or −1. */
export function humanSlotOf(state, team) {
  for (let s = 0; s < 2; s++) { const i = state.ctrlOf[s]; if (i >= 0 && state.players[i].team === team) return s; }
  return -1;
}

/**
 * Angle of the open part of the goal mouth from (x, y): samples 8 points
 * across the mouth of the goal at line gy and counts those whose path is not
 * blocked (an opponent body within `block` m of the line). Returns the open
 * fraction 0..1 and writes the best open target x into out[o].
 */
export function openGoal(state, team, x, y, gy, block, out, o) {
  _og[0] = x; _og[1] = y; _og[2] = block;
  openGoalR(state, team, gy, _og, 0);
  out[o] = _og[3];
  return _og[4];
}
const _og = new Float64Array(5);
/**
 * openGoal in registers (B3/sim-alloc-balance): (R[o], R[o + 1]) = shooter,
 * R[o + 2] = block distance → R[o + 3] = best open target x, R[o + 4] = open
 * fraction. The segment distance is written inline (88 tests per call).
 */
export function openGoalR(state, team, gy, R, o) {
  const x = R[o], y = R[o + 1], block = R[o + 2];
  let open = 0, best = -1, bestScore = -1e9;
  const hw = GOAL.halfWidth - 0.6;
  const gk = state.players[gkOf(1 - team)];
  for (let k = 0; k < 8; k++) {
    const tx = CX - hw + (2 * hw * k) / 7;
    let clear = true;
    // = distToSeg(q, (x, y) → (tx, gy)) < block for any opponent q
    const ex = tx - x, ey = gy - y, l2 = ex * ex + ey * ey;
    for (let j = 0; j < state.players.length; j++) {
      const q = state.players[j];
      if (q.team === team || q.sentOff) continue;
      let t = l2 > 1e-12 ? ((q.x - x) * ex + (q.y - y) * ey) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x + ex * t - q.x, dy = y + ey * t - q.y;
      if (sqrt(dx * dx + dy * dy) < block) { clear = false; break; }
    }
    if (clear) {
      open++;
      // prefer far-from-keeper targets
      const sc = tx - gk.x < 0 ? gk.x - tx : tx - gk.x;
      if (sc > bestScore) { bestScore = sc; best = tx; }
    }
  }
  R[o + 3] = best < 0 ? CX : best;
  R[o + 4] = open / 8;
}
