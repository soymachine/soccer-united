// ai/intercept.js — ball path prediction and time-to-ball (SYNTHESIS §3.4:
// "intercept solver stepping 0.05 s up to 3 s").
//
// predictBall() fills ctx.path with the ball's predicted (x, y, z) every
// STEP seconds from now using a cheap model of the real physics (gravity,
// bounce, rolling deceleration; no drag/curl/collisions). An owned ball
// moves with its owner; a held ball stays put. timesToBall() then gives
// every player the first sample he can reach (ctx.ttb seconds, ctx.ttk
// sample index), used by AI roles (CHASE/PRESS) and human auto-switching.
// Both run once per tick; no allocation (typed arrays in ctx).

import { TEAM_SIZE } from '../state.js';
import { planSpeed, sqrt } from '../common.js';

export const STEP = 0.05;
export const SAMPLES = 61;            // 0..3 s
const REACT = 0.1;                    // s before a player gets going
const REACH = 0.6;                    // m: close enough to play the ball
const MAX_PLAY_Z = 2.4;               // m: ball bottom height a player can still reach (header)

/** Allocate the prediction buffers on a sim context. */
export function initIntercept(ctx) {
  ctx.path = new Float64Array(SAMPLES * 3);
  ctx.ttb = new Float64Array(TEAM_SIZE * 2);
  ctx.ttk = new Int16Array(TEAM_SIZE * 2);
}

/** Fill ctx.path with predicted ball positions (STEP spacing). */
export function predictBall(ctx, state) {
  const b = state.ball, P = ctx.BP, path = ctx.path;
  let x = b.x, y = b.y, z = b.z, vx = b.vx, vy = b.vy, vz = b.vz;
  if (b.owner >= 0) {
    const o = state.players[b.owner];
    vx = o.vx; vy = o.vy; vz = 0; z = 0;
    if (state.ball.flags & 2 /* HELD */) { vx = 0; vy = 0; }
  }
  const owned = b.owner >= 0;
  for (let k = 0; k < SAMPLES; k++) {
    path[k * 3] = x; path[k * 3 + 1] = y; path[k * 3 + 2] = z;
    if (owned) { x += vx * STEP; y += vy * STEP; continue; }
    if (z > 0 || vz > 0) {
      x += vx * STEP; y += vy * STEP;
      if (P.windOn !== 0) {   // U11: wind drift (as physics/ball.js, without drag)
        const zh = z * P.windInvH, f = (P.windLow + (1 - P.windLow) * (zh > 1 ? 1 : zh)) * STEP;
        vx += P.windX * f; vy += P.windY * f;
      }
      z += vz * STEP - 0.5 * P.g * STEP * STEP; vz -= P.g * STEP;
      if (z <= 0) {
        z = 0;
        if (-vz * P.bounceZ >= P.stopBounceVz) { vz = -vz * P.bounceZ; vx *= P.bounceXY; vy *= P.bounceXY; }
        else vz = 0;
      }
    } else {
      const s = sqrt(vx * vx + vy * vy);
      if (s > 1e-6) {
        let ns = s - (P.rollLin * s + P.rollConst) * STEP;
        if (ns < 0) ns = 0;
        const avg = 0.5 * (s + ns) / s;
        x += vx * avg * STEP; y += vy * avg * STEP;
        vx *= ns / s; vy *= ns / s;
      }
    }
  }
}

/**
 * Time (s) for every player to reach the predicted ball (ctx.ttb), and the
 * path sample index (ctx.ttk). Unreachable within the horizon: horizon +
 * remaining distance / speed. Sent-off players get 1e9.
 */
export function timesToBall(ctx, state) {
  const path = ctx.path, T = ctx.T, b = state.ball;
  // U22 (D-U22-B1): the intended receiver of a team-mate's loose ball goes for the first point he can CONTROL it
  // (ball ≤ dribble.firstTouch.maxZ_m: chest height, the descent or the bounce), not a header-height one
  const FT = T.gameplay.dribble.firstTouch, rcv = FT && FT.enabled && b.owner < 0 && state.aux.passTo >= 0 &&
    state.players[state.aux.passTo].team === b.lastTeam ? state.aux.passTo : -1, rcvZ = rcv >= 0 ? FT.maxZ_m : MAX_PLAY_Z;
  for (let i = 0; i < state.players.length; i++) {
    const p = state.players[i];
    if (p.sentOff) { ctx.ttb[i] = 1e9; ctx.ttk[i] = SAMPLES - 1; continue; }
    const v = planSpeed(T, p), zMax = i === rcv ? rcvZ : MAX_PLAY_Z;
    let found = -1;
    for (let k = 0; k < SAMPLES; k++) {
      if (path[k * 3 + 2] > zMax) continue;
      const dx = path[k * 3] - p.x, dy = path[k * 3 + 1] - p.y;
      const d = sqrt(dx * dx + dy * dy) - REACH;
      const t = k * STEP - REACT;
      if (d <= (t > 0 ? t * v : 0)) { found = k; break; }
    }
    if (found >= 0) { ctx.ttb[i] = found * STEP; ctx.ttk[i] = found; }
    else {
      const k = SAMPLES - 1, dx = path[k * 3] - p.x, dy = path[k * 3 + 1] - p.y;
      ctx.ttb[i] = k * STEP + sqrt(dx * dx + dy * dy) / v; ctx.ttk[i] = k;
    }
  }
}

/**
 * U26 (P3, owner: the CPU receiver crashes into the ball at full speed and it bounces off him; U25 academy
 * throw_own): the path sample where the pass receiver i can wait for the ball instead of meeting it at the
 * earliest point. The first sample at or after his earliest one (ctx.ttk) that he reaches at jog x his top
 * speed with slack_s to spare and at a controllable height (zMax), and before any opponent could reach the
 * ball (his earliest time ctx.ttb + safe_s). −1 = none (he goes for the earliest one).
 */
export function receiveSpot(ctx, state, i, RB) {
  // RB = ai roles.receive (read here: double arguments box a heap number per call, ai.test alloc budget)
  const path = ctx.path, p = state.players[i], v = planSpeed(ctx.T, p) * RB.jog, slack = RB.slack_s, zMax = RB.maxZ_m, safe = RB.safe_s;
  // an opponent who can reach the ball anywhere on its path before he would take it: no waiting
  let opp = 1e9;
  for (let j = (1 - p.team) * TEAM_SIZE, e = j + TEAM_SIZE; j < e; j++) if (ctx.ttb[j] < opp) opp = ctx.ttb[j];
  for (let k = ctx.ttk[i]; k < SAMPLES; k++) {
    if (k * STEP + safe > opp) return -1;
    if (path[k * 3 + 2] > zMax) continue;
    const dx = path[k * 3] - p.x, dy = path[k * 3 + 1] - p.y;
    const d = sqrt(dx * dx + dy * dy) - REACH, t = k * STEP - REACT - slack;
    if (d <= (t > 0 ? t * v : 0)) return k;
  }
  return -1;
}
