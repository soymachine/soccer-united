// ai/referee.js — the referee (U3, D-U3-game-0/3): sim-owned positioning and
// act timeline. He is not a physics body (the ball and the players pass
// through him) and draws nothing from the match PRNG, so he never changes how a
// match plays; he is still sim state (hashed, FULL keyframe, snapshot) so host,
// guest and replays agree on where he stands and what he signals.
//
// Acts (state.REF_ACTS):
//   whistle  set by rules.js at a foul: he stops and faces the fouler for
//            referee.whistleHold_s, then goes on to `next` (yellow / red / point)
//   yellow / red  card raised toward `target` for referee.cardShow_s, then point
//   point    arm along `face` = the awarded team's attacking direction, until the
//            free kick / penalty is taken (phase back to play)
//   run / idle  locomotion (|v| > 0.6 m/s)
//
// Positioning ("diagonal system"): in open play he heads for a point on the
// pitch diagonal from (0.2·W, 0) to (0.8·W, L) at about the ball's depth
// (pulled a little toward the centre line), at most diagMaxOff_m across from
// the ball, at least keepAway_m from it, and moved sideways off the ball's
// predicted path (ctx.path, ai/intercept.js) when that path comes within
// pathClear_m of his spot. Dead balls: keepAway_m + 2 from the spot, toward the
// centre of the pitch. Speeds: jog jog_mps, sprint sprint_mps when more than
// sprintBeyond_m from the spot; acceleration accel_mps2.
//
// Deterministic: dmath through common.js, no PRNG, no allocation.

import { CX, CY, WIDTH, LENGTH } from '../pitch.js';
import { REF_ACTS, makeReferee } from '../state.js';
import { atan2, sqrt, clamp, attackAngle } from '../common.js';
import { SAMPLES } from './intercept.js';

const PATH_N = SAMPLES < 41 ? SAMPLES : 41;   // the next 2 s of the predicted ball path

const DEF = Object.freeze({
  whistleHold_s: 0.6, cardShow_s: 1.6, jog_mps: 4.2, sprint_mps: 7.2, sprintBeyond_m: 14, accel_mps2: 7,
  keepAway_m: 9, diagMaxOff_m: 16, pathClear_m: 3.5, centrePull: 0.2, centrePullMax_m: 10,
});
const RUN_V2 = 0.36;            // (0.6 m/s)² — run vs idle

/** Referee tuning (gameplay.referee, defaults above). */
function params(ctx) { return ctx.T.gameplay.referee ?? DEF; }

/** Make sure a state has a referee (pre-U3 states, codec-built states). */
export function ensureReferee(state) {
  if (!state.referee) state.referee = makeReferee();
  if (state.referee.next === undefined) state.referee.next = 0;
  return state.referee;
}

/**
 * rules.js at a foul: whistle now, then `nextAct` ('yellow' | 'red' | 'point'),
 * about player `by`.
 */
export function refereeFoul(state, by, nextAct) {
  const r = ensureReferee(state);
  r.act = 'whistle'; r.actT = 0; r.target = by;
  r.next = REF_ACTS.indexOf(nextAct);
}

const _t = new Float64Array(3);

/** One tick (sim step 7b, after rules): act timeline, then movement. */
export function stepReferee(ctx, state) {
  const R = params(ctx), r = ensureReferee(state), dt = ctx.dt, b = state.ball;
  r.actT += dt;
  const ph = state.phase;
  let still = false;
  // ---- act timeline ----
  if (r.act === 'whistle') {
    still = true;
    if (r.actT >= R.whistleHold_s) { r.act = REF_ACTS[r.next] ?? 'point'; r.actT = 0; r.next = 0; }
  } else if (r.act === 'yellow' || r.act === 'red') {
    still = true;
    if (r.actT >= R.cardShow_s) { r.act = 'point'; r.actT = 0; r.target = -1; }
  } else if (r.act === 'point') {
    if (ph === 'freekick' || ph === 'penalty') still = true;
    else { r.act = 'idle'; r.actT = 0; r.target = -1; }
  }
  if (r.act === 'whistle' || r.act === 'yellow' || r.act === 'red') {
    const q = r.target >= 0 ? state.players[r.target] : null;
    if (q) r.face = atan2(q.y - r.y, q.x - r.x);
  } else if (r.act === 'point' && state.restart) {
    r.face = attackAngle(state.restart.team, state.half);
  }
  // ---- movement ----
  if (still) { brake(r, R.accel_mps2 * dt); r.x += r.vx * dt; r.y += r.vy * dt; return; }
  target(ctx, state, R);
  const dx = _t[0] - r.x, dy = _t[1] - r.y, d = sqrt(dx * dx + dy * dy);
  let want = d > R.sprintBeyond_m ? R.sprint_mps : R.jog_mps;
  if (want > d * 2) want = d * 2;                     // settle on the spot
  let wx = 0, wy = 0;
  if (d > 0.3) { wx = (dx / d) * want; wy = (dy / d) * want; }
  const ax = wx - r.vx, ay = wy - r.vy, al = sqrt(ax * ax + ay * ay), amax = R.accel_mps2 * dt;
  if (al > amax) { r.vx += (ax / al) * amax; r.vy += (ay / al) * amax; } else { r.vx = wx; r.vy = wy; }
  r.x += r.vx * dt; r.y += r.vy * dt;
  const v2 = r.vx * r.vx + r.vy * r.vy;
  // face: along the run when moving fast, else watching the ball
  if (v2 > 6.25) r.face = atan2(r.vy, r.vx);
  else r.face = atan2(b.y - r.y, b.x - r.x);
  const loco = v2 > RUN_V2 ? 'run' : 'idle';
  if (r.act !== loco) { r.act = loco; r.actT = 0; }
}

function brake(r, dv) {
  const s = sqrt(r.vx * r.vx + r.vy * r.vy);
  if (s <= dv) { r.vx = 0; r.vy = 0; return; }
  const k = (s - dv) / s; r.vx *= k; r.vy *= k;
}

/** Spot the referee heads for → _t[0..1]. */
function target(ctx, state, R) {
  const b = state.ball, ph = state.phase;
  let bx = b.x, by = b.y;
  if (state.restart && ph !== 'play' && ph !== 'goal') { bx = state.restart.x; by = state.restart.y; }
  let tx, ty;
  if (ph === 'goal' || ph === 'kickoff' || ph === 'halftime' || ph === 'end') {
    tx = CX - 12; ty = CY - 4;                         // beside the centre circle
  } else {
    // a point on the diagonal (0.2·W, 0) → (0.8·W, L) at about the ball's depth, pulled toward the centre line
    const pull = clamp((CY - by) * R.centrePull, -R.centrePullMax_m, R.centrePullMax_m);
    ty = by + pull;
    const diag = WIDTH * (0.2 + (0.6 * ty) / LENGTH);
    tx = bx + clamp(diag - bx, -R.diagMaxOff_m, R.diagMaxOff_m);
    // at least keepAway (dead balls: + 2 m) from the ball
    const keep = R.keepAway_m + (ph === 'play' ? 0 : 2);
    let ex = tx - bx, ey = ty - by, el = sqrt(ex * ex + ey * ey);
    if (el < 1e-6) { ex = CX - bx; ey = CY - by; el = sqrt(ex * ex + ey * ey); if (el < 1e-6) { ex = -1; ey = 0; el = 1; } }
    if (el < keep) { tx = bx + (ex / el) * keep; ty = by + (ey / el) * keep; }
    // off the ball's predicted path (open play): step sideways from the nearest path point
    _t[0] = tx; _t[1] = ty;
    if (ph === 'play' && ctx.path) clearPath(ctx, R);     // (tx, ty) through _t: no boxed double arguments
    tx = _t[0]; ty = _t[1];
  }
  _t[0] = clamp(tx, 2, WIDTH - 2); _t[1] = clamp(ty, 6, LENGTH - 6);
}

/** Move the spot _t[0..1] out to pathClear_m from the nearest sample of the predicted ball path → _t[0..1]. */
function clearPath(ctx, R) {
  const P = ctx.path, n = PATH_N, tx = _t[0], ty = _t[1];
  let best = 1e18, k = -1;
  for (let i = 0; i < n; i += 3) {                   // every 3rd sample is enough (≤ 0.15 s apart)
    const dx = tx - P[i * 3], dy = ty - P[i * 3 + 1], d2 = dx * dx + dy * dy;
    if (d2 < best) { best = d2; k = i; }
  }
  if (k < 0 || best >= R.pathClear_m * R.pathClear_m) return;
  // path direction at k → move perpendicular, to the side the spot already is on
  const k2 = k + 1 < n ? k + 1 : k, k1 = k2 === k ? (k > 0 ? k - 1 : k) : k;
  let ux = P[k2 * 3] - P[k1 * 3], uy = P[k2 * 3 + 1] - P[k1 * 3 + 1];
  const ul = sqrt(ux * ux + uy * uy);
  if (ul < 1e-6) { ux = 1; uy = 0; } else { ux /= ul; uy /= ul; }
  const px = P[k * 3], py = P[k * 3 + 1];
  let side = (tx - px) * -uy + (ty - py) * ux;
  const s = side >= 0 ? 1 : -1;
  _t[0] = px - uy * s * R.pathClear_m; _t[1] = py + ux * s * R.pathClear_m;
}
