// ai/approach.js — U10 set-piece approach (owner: "on a throw-in, corner or free
// kick, the player who takes it should arrive running, and wait until the
// players are in position").
//
// A throw-in / corner / goal kick / free kick awarded in open play (ball out,
// offside; gameplay.setPiece.kinds) no longer places anybody: rules.award spots
// the ball, picks the taker (rules.chooseTaker: nearest, the controlled player
// within 4 m of that) and the fixed set (aux.fsMask: free-kick wall, the corner
// box players) and sets aux.spWait = 1. While it is non-zero this runs in sim
// step 2 (ai/team.js, after the human and AI intents) for both teams, human and
// CPU alike:
//   taker        runs (top speed, slowing in the last metres) to his spot
//                (foulseq.resetTarget: 0.6 m behind the ball facing the default
//                aim; a throw-in on the line at the ball). He may not take it.
//   fixed set    wall / corner box players, and opponents inside the restart
//                distance (2 m throw-in, wallDistance otherwise) run to their
//                spots (resetTarget = 1), human-controlled ones too.
//   everybody    else keeps his set-piece intent (setpiece.deadPhase / the stick).
// Ready = the taker is within takerTol_m of his spot AND (every fixed player is
// within settleTol_m, or waitMax_s has passed). takerMax_s is a stuck guard (the
// taker is put on the spot; never seen in the fun runs). On ready: the taker
// stands exactly on the spot facing the aim (a throw-in taker picks the ball up),
// phaseT restarts at 0 (controls.autoTakeAfter_s and the rules stuck guard count
// from here; the CPU taker's aux.takeT × cpuTakeMul too), spWait = 0. Players still on their way finish after
// the kick. The match clock is stopped while spWait > 0 (rules.js).
//
// A human press during the approach is not lost: control.js asks for the take as
// usual; it is queued here (spWait 2 = tap, 3 + p = power p) and played
// queueDelay_s after the arrival with the aim the stick has then.
//
// All inside the sim: deterministic (dmath via common.js, no PRNG), no
// allocation; the guest's prediction runs the same code. Kick-offs, penalties,
// restarts after a staged foul ('reset' walk, ai/foulseq.js) and the knockout
// shootout are not affected.

import { BALL_FLAGS } from '../state.js';
import { REQ, sqrt, atan2, isScripted, isFloored } from '../common.js';
import { resetTarget } from './foulseq.js';
import { setKind } from './setdraw.js';

const DRAWN_WAIT_S = 6;      // U67: a drawn set play is waited for a little longer (the match clock is stopped)

const _w = new Float64Array(3);
const DEF = Object.freeze({ takerTol_m: 0.15, settleTol_m: 1, waitMax_s: 3.5, takerMax_s: 7, queueDelay_s: 0.3, arriveGain: 5, cpuTakeMul: 0.5 });

/** gameplay.setPiece (defaults above). */
function params(ctx) { return ctx.T.gameplay.setPiece ?? DEF; }

/** True while the set piece may not be taken yet (the approach is on). */
export function approaching(state) { return state.aux.spWait > 0; }

/** Encode a take request (power pw: < 0 tap, else 0..1) as the spWait queue code (≥ 2). */
const queueCode = (pw) => (pw < 0 ? 2 : 3 + (pw > 1 ? 1 : pw));

/**
 * A set piece of an approach kind with spWait 0 whose taker is clearly off his spot (more than
 * 2·takerTol_m + 0.5 m): (re)start the approach (spWait = 1) and return true. This is how an
 * online guest whose prediction did not see the award (the phase came in a snapshot; aux is not
 * in it) still waits for the taker instead of predicting a kick from far away, and how a taker
 * bumped off his spot walks back to it. A ready taker stands exactly on the spot (finish).
 */
export function offSpot(ctx, state) {
  const S = ctx.T.gameplay.setPiece, r = state.restart;
  if (!S || !S.approach || !r || r.takerId < 0 || state.phase !== r.kind || state.half >= 5 || S.kinds.indexOf(r.kind) < 0) return false;
  const tp = state.players[r.takerId];
  if (tp.sentOff || isScripted(tp.act) || tp.act === 'kick' || tp.act === 'throwin') return false;
  if (resetTarget(ctx, state, r.takerId, _w) !== 1) return false;
  const dx = _w[0] - tp.x, dy = _w[1] - tp.y, tol = S.takerTol_m * 2 + 0.5;
  if (dx * dx + dy * dy <= tol * tol) return false;
  state.aux.spWait = 1;
  return true;
}

/** sim step 2 (ai/team.js), restart phases with aux.spWait ≠ 0. */
export function approachStep(ctx, state) {
  const aux = state.aux, r = state.restart;
  if (!r || r.takerId < 0 || state.phase !== r.kind) { aux.spWait = 0; return; }
  const S = params(ctx), w = aux.spWait;
  if (w < 0) { playQueued(ctx, state, S); return; }
  const ti = r.takerId, tp = state.players[ti];
  // a human press made during the approach: queue it (the auto-take of control.js is not a press)
  if (ctx.req[ti] === REQ.RESTART) {
    if (tp.ctrl >= 0 && state.phaseT < ctx.T.gameplay.controls.autoTakeAfter_s - ctx.dt) aux.spWait = queueCode(ctx.reqPow[ti]);
    ctx.req[ti] = REQ.NONE;
  }
  // ---- ready? ----
  const kt = resetTarget(ctx, state, ti, _w);
  let dx = _w[0] - tp.x, dy = _w[1] - tp.y;
  const arrived = kt === 1 && dx * dx + dy * dy <= S.takerTol_m * S.takerTol_m && !isScripted(tp.act);
  const keep = r.kind === 'freekick' && ctx.T.gameplay.match.wallMin > 0, wall = keep && aux.fsMask !== 0 ? S.wallWait_s ?? 0 : 0;   // U73: a kick near the area waits for its wall
  let ready = arrived && (state.phaseT >= Math.max(wall, setKind(ctx, state, 0) >= 0 || setKind(ctx, state, 1) >= 0 ? DRAWN_WAIT_S : S.waitMax_s) || settled(ctx, state, ti, S.settleTol_m));
  if (!ready && state.phaseT >= Math.max(S.takerMax_s, wall)) ready = true;        // stuck guard
  if (ready) { finish(ctx, state, ti); return; }
  // ---- intents: the taker and the fixed set run to their spots ----
  const n = state.players.length, gain = S.arriveGain;
  for (let i = 0; i < n; i++) {
    const p = state.players[i];
    if (p.sentOff) continue;
    if (i === ti) {
      ctx.req[i] = REQ.NONE;
      // control.js turned a human taker to his set-piece aim this tick: he is still running, so
      // give him back the facing of his run (the mover steers from the facing)
      if (p.ctrl >= 0 && p.vx * p.vx + p.vy * p.vy > 0.25) p.face = atan2(p.vy, p.vx);
    }
    if (isScripted(p.act)) { if (i === ti) { ctx.ivx[i] = 0; ctx.ivy[i] = 0; } continue; }
    if (resetTarget(ctx, state, i, _w) !== 1) continue;
    dx = _w[0] - p.x; dy = _w[1] - p.y;
    const d = sqrt(dx * dx + dy * dy);
    if (d < 0.02) { ctx.ivx[i] = 0; ctx.ivy[i] = 0; continue; }
    // top speed (the mover clamps the 1e3 m/s ask), slowing as d·gain in the last metres
    const v = d * gain < 1e3 ? d * gain : 1e3;
    ctx.ivx[i] = (dx / d) * v; ctx.ivy[i] = (dy / d) * v;
  }
}

/** Every fixed-target player (resetTarget 1, not the taker) within tol of his spot (floored ones are waited for by the timeout). */
function settled(ctx, state, ti, tol) {
  const n = state.players.length, t2 = tol * tol;
  for (let i = 0; i < n; i++) {
    if (i === ti) continue;
    const p = state.players[i];
    if (p.sentOff) continue;
    if (resetTarget(ctx, state, i, _w) !== 1) continue;
    const dx = _w[0] - p.x, dy = _w[1] - p.y;
    if (dx * dx + dy * dy > t2 || isFloored(p.act)) return false;
  }
  return true;
}

/** The approach is over: the taker on his spot (≤ takerTol_m away), facing the aim; a throw-in taker holds the ball. */
function finish(ctx, state, ti) {
  const aux = state.aux, r = state.restart, tp = state.players[ti], b = state.ball;
  resetTarget(ctx, state, ti, _w);
  tp.x = _w[0]; tp.y = _w[1]; tp.vx = 0; tp.vy = 0; tp.face = _w[2]; tp.actDir = _w[2];
  if (!isScripted(tp.act)) { tp.act = 'idle'; tp.actT = 0; }
  if (r.kind === 'throw') {
    tp.act = 'throwin'; tp.actT = 0;
    b.owner = ti; b.flags |= BALL_FLAGS.HELD; b.x = r.x; b.y = r.y; b.z = 1.7; b.vx = 0; b.vy = 0; b.vz = 0;
  }
  ctx.ivx[ti] = 0; ctx.ivy[ti] = 0; ctx.req[ti] = REQ.NONE;
  if (tp.ctrl >= 0) state.ctl[tp.ctrl].fireT = -1;                  // a half-made press does not carry over
  if (r.kind !== 'freekick' || !(ctx.T.gameplay.match.wallMin > 0)) aux.fsMask = 0;                        // U73: the wall keeps its men until the kick (setpiece.deadPhase)
  aux.spWait = aux.spWait >= 2 && tp.ctrl >= 0 ? -aux.spWait : 0;
  aux.takeT *= params(ctx).cpuTakeMul ?? 1;                        // the CPU taker's beat after arriving
  state.phaseT = 0;
}

/** Ready with a human press queued: play it queueDelay_s after the arrival, with the stick's aim now. */
function playQueued(ctx, state, S) {
  const aux = state.aux, r = state.restart, ti = r.takerId, tp = state.players[ti];
  if (tp.ctrl < 0) { aux.spWait = 0; return; }
  if (ctx.req[ti] === REQ.RESTART) { aux.spWait = 0; return; }       // pressed again: that one counts
  if (state.phaseT < S.queueDelay_s) return;
  const code = -aux.spWait;
  aux.spWait = 0;
  ctx.req[ti] = REQ.RESTART; ctx.reqDir[ti] = state.ctl[tp.ctrl].aim; ctx.reqPow[ti] = code === 2 ? -1 : code - 3; ctx.reqTo[ti] = -1;
}
