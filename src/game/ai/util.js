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
import { approachAngle, PI, TAU } from '../../engine/math/dmath.js';
import { CX, GOAL, LENGTH } from '../pitch.js';
import { REQ, atan2, atan2R, sqrt, abs, clamp, wrapAngle, DEG, attackGoalY, planSpeed, humanSlotOf } from '../common.js';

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
  let v = full || d > sprint ? top * 1.2 : top * ctx.AI.roles.returnSpeedMul;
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
    // = approachAngle(p.face, atan2(ball − p), 0.25), without double arguments or returns
    _a[0] = b.y - p.y; _a[1] = b.x - p.x; atan2R(_a, 0);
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
  const pl = ctx.T.gameplay.player;                          // = planSpeed(T, p), inline (no double return)
  const top = pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * p.attr.speed);
  // U10: sprint < 0 = this team's roles.returnSprintBeyond_m, read here: it is a double on the
  // default (3/2) pitch, and a double argument (or a double phi with the argument) boxes a heap
  // number per call (ai.test aiThink budget, sim-cold-alloc)
  const far = sprint < 0 ? d > ctx.AIt[p.team].roles.returnSprintBeyond_m : d > sprint;
  let v = full || far ? top * 1.2 : top * ctx.AI.roles.returnSpeedMul;
  // U26 (D-U26-1): arrival brake roles.arriveK (2.5 = the pre-U26 literal; SIMULATION lowers it so a
  // player who is nearly in place walks), read here like returnSprintBeyond_m (no double argument)
  const ak = ctx.AI.roles.arriveK ?? 2.5;
  if (v > d * ak && !full) v = d * ak;
  ctx.ivx[i] = (dx / d) * v; ctx.ivy[i] = (dy / d) * v;
}
const _a = new Float64Array(2);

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
  const A = ctx.AI;
  return humanSlotOf(state, team) >= 0 ? (A.levels?.[A.matesLevel] ?? A.level) : A.level;
}

/** Aim noise (rad) with σ = (team level).aimSigma_deg × mul. */
export function aimNoise(ctx, state, mul = 1, team = -1) {
  const lv = team >= 0 ? levelOf(ctx, state, team) : ctx.AI.level;
  return gauss(state, lv.aimSigma_deg * DEG * mul);
}

/**
 * CPU curled shot (B3-fix-game; the CPU never used aftertouch, 0 curlers in 825 goals).
 * Aims outside target tx (on the side away from the goal centre) by the bend a ball
 * kicked at v m/s with spin s (0..1) picks up over the distance, and returns the spin
 * that bends it back. Reads R[o..o+4] = (bx, by, gy, tx, v), writes R[o] = aim angle,
 * R[o + 1] = spin (ball.spin units). The bend estimate is the physics' lateral accel
 * s·curlAccel·(v/curlRefSpeed) over the flight time at ~0.85 v, × curlDecay for spin decay.
 */
export function curlAimR(ctx, s, R, o) {
  const BP = ctx.BP, bx = R[o], by = R[o + 1], gy = R[o + 2], tx = R[o + 3], v = R[o + 4];
  const dx = tx - bx, dy = gy - by, d = sqrt(dx * dx + dy * dy), t = d / (0.85 * v);
  let bend = 0.5 * s * BP.curlAccel * (v / BP.curlRefSpeed) * t * t * ctx.AI.carrier.curlDecay;
  if (bend > ctx.AI.carrier.curlMaxBend_m) bend = ctx.AI.carrier.curlMaxBend_m;
  const side = tx >= CX ? 1 : -1;
  R[o + 4] = gy; R[o + 3] = tx + side * bend;
  R[o] = atan2(gy - by, R[o + 3] - bx);
  R[o + 1] = -side * (dy > 0 ? 1 : -1) * s;
}

/** Angle (rad) the goal mouth (inside the posts) subtends from (x, y) at line gy. */
export function mouthAngle(x, y, gy) {
  _mv[0] = x; _mv[1] = y; mouthAngleR(gy, _mv, 0);
  return _mv[2];
}

// ---------------------------------------------------------------------------
// Register forms (B3/sim-alloc-balance): the carrier scores ~40 options per
// decision; with doubles crossing these calls (args and returns) every call
// boxed 2–4 HeapNumbers. Inputs and results travel in a Float64Array R; only
// Smis and objects cross. Same arithmetic, same bits as the plain forms
// (which are now thin wrappers kept for the rare callers).
// ---------------------------------------------------------------------------
const _mv = new Float64Array(4);      // wrapper scratch
const _ma = new Float64Array(2);      // atan2R scratch (mouthAngleR)

/** R[o + 2] = mouth angle (rad) from (R[o], R[o + 1]) at goal line gy. */
export function mouthAngleR(gy, R, o) {
  const x = R[o], y = R[o + 1], hw = GOAL.halfWidth;
  _ma[0] = gy - y; _ma[1] = CX - hw - x; atan2R(_ma, 0);
  const a1 = _ma[0];
  _ma[0] = gy - y; _ma[1] = CX + hw - x; atan2R(_ma, 0);
  let a = a1 - _ma[0];
  if (!(a > -PI && a <= PI)) { a = a - TAU * Math.floor((a + PI) / TAU); if (a <= -PI) a += TAU; }   // = wrapAngle
  R[o + 2] = a < 0 ? -a : a;
}

/**
 * Possession value (xG units) of having the ball at (x, y) for `team`:
 * vBase + vProg·progress + vMax·near²·(0.5 + 0.5·angle factor),
 * progress = 0 at the own goal line → 1 at the attacked one,
 * near = 1 − dGoal/valueRange (the quadratic term only inside valueRange).
 */
export function posValue(ctx, team, half, x, y) {
  _mv[0] = x; _mv[1] = y; posValueR(ctx, team, half, _mv, 0);
  return _mv[2];
}
/** R[o + 2] = posValue(ctx, team, half, R[o], R[o + 1]) (R[o + 2] is also used as scratch). */
export function posValueR(ctx, team, half, R, o) {
  const U = ctx.AI.utility, gy = attackGoalY(team, half), x = R[o], y = R[o + 1];
  const dx = CX - x, dy = gy - y, d = sqrt(dx * dx + dy * dy);
  const prog = 1 - (dy < 0 ? -dy : dy) / LENGTH;          // 0 at the own goal line, 1 at the attacked one
  const near = 1 - d / U.valueRange_m;
  if (near <= 0) { R[o + 2] = U.vBase + U.vProg * prog; return; }
  mouthAngleR(gy, R, o);
  const f = R[o + 2] / U.mouthRef_rad, angF = f < 0 ? 0 : f > 1 ? 1 : f;
  R[o + 2] = U.vBase + U.vProg * prog + U.vMax * near * near * (0.5 + 0.5 * angF);
}

/**
 * Shot xG from (x, y): base(dist) × angle factor × (open-cone weight), 0
 * beyond carrier.shootRange_m. `open` is the open fraction of the mouth.
 */
export function shotXG(ctx, team, half, x, y, open) {
  _mv[0] = x; _mv[1] = y; _mv[3] = open; shotXGR(ctx, team, half, _mv, 0);
  return _mv[2];
}
/** R[o + 2] = shotXG(ctx, team, half, R[o], R[o + 1], open = R[o + 3]). */
export function shotXGR(ctx, team, half, R, o) {
  const U = ctx.AI.utility, gy = attackGoalY(team, half), x = R[o], y = R[o + 1], open = R[o + 3];
  const dx = CX - x, dy = gy - y, d = sqrt(dx * dx + dy * dy);
  if (d > ctx.AI.carrier.shootRange_m) { R[o + 2] = 0; return; }
  let bf = U.xgAt0 - d / U.xgFalloff_m;
  // long range fades out faster than the linear model (B3-fix-game): measured AI-vs-AI conversion
  // was 17 % at 20–25 m and 1 % at 25–30 m, but the linear xG still rated them 0.16–0.12, so
  // ~90 % of CPU shots came from 20 m+ and long shots were half of all goals
  if (d > U.xgLongFrom_m) { const f = 1 - (d - U.xgLongFrom_m) / U.xgLongFade_m; bf *= f < 0 ? 0 : f; }
  const base = bf < 0 ? 0 : bf > 1 ? 1 : bf;
  mouthAngleR(gy, R, o);
  const f = R[o + 2] / U.mouthRef_rad, angF = f < 0 ? 0 : f > 1 ? 1 : f;
  R[o + 2] = base * angF * (U.xgBlockedW + (1 - U.xgBlockedW) * open);
}

/** R[o] = (gauss(state, sigma) / sigma): multiply by sigma at the call site (same bits as gauss). */
export function gaussR(state, R, o) {
  R[o] = (rand(state) + rand(state) + rand(state) - 1.5) * 2;
}

/** R[o + 2] = nearestOpp(state, team, R[o], R[o + 1]). */
export function nearestOppR(state, team, R, o) {
  const x = R[o], y = R[o + 1];
  let best = 1e9;
  const o0 = (1 - team) * 11;
  for (let k = o0; k < o0 + 11; k++) {
    const q = state.players[k];
    if (q.sentOff) continue;
    const dx = q.x - x, dy = q.y - y, d = dx * dx + dy * dy;
    if (d < best) best = d;
  }
  R[o + 2] = sqrt(best);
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

/** SPRINT this tick for CPU player i (runSprint / turbo): boost while p.spr lasts, else hold (no recharge). */
export function sprintNow(ctx, state, i) {
  const SP = ctx.T.gameplay.player.sprint, p = state.players[i];
  if (!SP || SP.enabled === false || state.phase !== 'play') return;
  // out of energy: like a human still holding SPRINT (1 = no boost, no recharge), so he does not flick
  // between sprint and run every tick as the energy recharges a hair (and rebuild his mover params)
  if (p.spr <= 0) { ctx.sprint[i] = 1; return; }
  ctx.sprint[i] = 2;
  const m0 = SP.speedMul + SP.speedMulPerPoint * (p.attr.speed - 5), m = m0 < 1 ? 1 : m0;
  ctx.ivx[i] *= m; ctx.ivy[i] *= m;
}
