// common.js — small deterministic helpers shared by the sim modules
// (sim, control, actions, rules, ai/*). dmath only, no allocation.

import { cos, sin, atan2, wrapAngle, DEG } from '../engine/math/dmath.js';
import { CX, GOAL, LENGTH, WIDTH, attackedEnd, defendedEnd, goalLineY } from './pitch.js';
import { TEAM_SIZE } from './state.js';

export { cos, sin, atan2, wrapAngle, DEG };
export const sqrt = Math.sqrt;
export const abs = (v) => (v < 0 ? -v : v);
export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerp2 = (r, t) => r[0] + (r[1] - r[0]) * t;   // [min, max] range at t

/** Request kinds an intent can carry (ctx.req[i]); see actions.js. */
export const REQ = Object.freeze({
  NONE: 0, PASS: 1, SHOT: 2, CHIP: 3, LOB: 4, CROSS: 5, SLIDE: 6, HEADER: 7, GKTHROW: 8, PUNT: 9,
  CLEAR: 10, RESTART: 11, LONG: 12,   // LONG: lofted long ball to team-mate reqTo (B2-fix-game)
});

/** Acts during which the sim, not the mover, drives the player (scripted motion). */
export function isScripted(act) { return act === 'slide' || act === 'down' || act === 'dive' || act === 'header'; }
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
  if (old >= 0 && state.players[old].ctrl === s) state.players[old].ctrl = -1;
  state.ctrlOf[s] = idx;
  if (idx >= 0) state.players[idx].ctrl = s;
  const c = state.ctl?.[s];
  if (c) { c.switchT = 0; c.fireT = -1; }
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
  let open = 0, best = -1, bestScore = -1e9;
  const hw = GOAL.halfWidth - 0.6;
  for (let k = 0; k < 8; k++) {
    const tx = CX - hw + (2 * hw * k) / 7;
    let clear = true;
    for (let j = 0; j < state.players.length; j++) {
      const q = state.players[j];
      if (q.team === team || q.sentOff) continue;
      if (distToSeg(q.x, q.y, x, y, tx, gy) < block) { clear = false; break; }
    }
    if (clear) {
      open++;
      // prefer far-from-keeper targets
      const gk = state.players[gkOf(1 - team)];
      const sc = abs(tx - gk.x);
      if (sc > bestScore) { bestScore = sc; best = tx; }
    }
  }
  out[o] = best < 0 ? CX : best;
  return open / 8;
}
