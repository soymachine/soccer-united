// control.js — human InputFrame → intents (SYNTHESIS §3.1, §3.3, §3.4 switching;
// §4.8 step 1). One fire button + 8/16 directions:
//
//   with the ball   tap fire (< tapMax 0.12 s)    ground pass through the ±35° cone
//                   hold fire (0.12–0.6 s)        shot, power linear in hold time,
//                                                 auto-release at holdMax; the run slows to
//                                                 windupSpeedMul while winding up
//                   back + tap fire               chip forward (stick against the attack)
//                   fire2 (B)                     lob along the stick
//   keeper holding  tap → throw, hold → punt; auto-release after keeper.holdAutoRelease_s
//   no ball         fire, ball in the air 0.4–2.4 m within 2.5 m → header / volley
//                   fire, ground ball within 3.5 m not ours       → slide tackle
//                   fire otherwise, or fire2                      → switch player
//   set piece taker the stick aims (throw-ins ±80° of square), tap / hold as above;
//                   auto-take after controls.autoTakeAfter_s
//   after any kick  the stick bends the ball for aftertouch.window_s (0.30 s)
//
// Switching (§3.4): the slot always controls its team's ball owner (the keeper
// too, while he holds it — the only time a human controls the keeper in open
// play). Otherwise it follows the minimum time-to-ball outfield player with
// hysteresis (switching.hysteresis_s), never during a slide; after a pass
// control moves to the receiver (actions.passToPlayer).
//
// State lives in state.ctl[slot] (fire hold time, previous buttons, aftertouch
// kicker, switch timer, set-piece aim). Allocation-free.

import { applyAftertouch } from '../engine/physics/ball.js';
import { TAU } from '../engine/math/dmath.js';
import { BALL_FLAGS } from './state.js';
import {
  REQ, cos, sin, atan2, wrapAngle, DEG, abs, clamp, dist, isScripted, isGK, setControl,
  attackAngle, attackGoalY, planSpeed,
} from './common.js';

// 16-direction stick LUT (dmath, built once at load: deterministic)
const DIRS = 16;
const LUT = new Float64Array(DIRS * 2);
for (let k = 0; k < DIRS; k++) { const a = (k * TAU) / DIRS; LUT[k * 2] = cos(a); LUT[k * 2 + 1] = sin(a); }
const SWITCH_MARGIN_S = 0.4;    // a candidate must be this much quicker to the ball
const SWITCH_KEEP_M = 4;        // never auto-switch away from a player this close to the ball

/** Allocate per-slot stick scratch on the sim context. */
export function initControl(ctx) {
  ctx.stickX = new Float64Array(2); ctx.stickY = new Float64Array(2);
  ctx.stickAng = new Float64Array(2); ctx.stickMag = new Float64Array(2);
}

/** Read both inputs into ctx.stick* (16-direction quantized, magnitude 0..1). */
export function readSticks(ctx, inputs) {
  for (let s = 0; s < 2; s++) {
    const inp = inputs ? inputs[s] : null;
    if (!inp || inp.mag === 0) { ctx.stickX[s] = 0; ctx.stickY[s] = 0; ctx.stickMag[s] = 0; continue; }
    const k = ((inp.ang + 8) >> 4) & (DIRS - 1), m = inp.mag / 15;
    ctx.stickX[s] = LUT[k * 2] * m; ctx.stickY[s] = LUT[k * 2 + 1] * m;
    ctx.stickAng[s] = (k * TAU) / DIRS; ctx.stickMag[s] = m;
  }
}

/**
 * §4.8 step 1a — aftertouch first: the slot whose player made the last kick
 * bends it with the stick while the window is open. Kicks nobody steers
 * (CPU kicks, or a human not touching the stick) still advance the window.
 */
export function controlAftertouch(ctx, state, inputs) {
  const b = state.ball;
  if (!(b.at.t < ctx.BP.atWindow)) return;
  let applied = false;
  for (let s = 0; s < 2; s++) {
    const c = state.ctl[s];
    if (!inputs?.[s] || c.atKicker < 0 || b.at.kicker !== c.atKicker) continue;
    applyAftertouch(b, ctx.stickX[s], ctx.stickY[s], ctx.BP, ctx.dt);
    applied = true;
    break;
  }
  if (!applied) b.at.t += ctx.dt;
}

/** §4.8 step 1b — switching and intents for every human-controlled player. */
export function controlHumans(ctx, state, inputs) {
  const C = ctx.T.gameplay.controls, dt = ctx.dt, b = state.ball;
  for (let s = 0; s < 2; s++) {
    const c = state.ctl[s], inp = inputs ? inputs[s] : null;
    if (state.ctrlOf[s] < 0) continue;
    const fire = !!inp?.fire, fire2 = !!inp?.fire2;
    const press = fire && !c.prevFire, release = !fire && c.prevFire, press2 = fire2 && !c.prevFire2;
    c.prevFire = fire; c.prevFire2 = fire2;
    c.switchT += dt;

    autoSwitch(ctx, state, s);
    const i = state.ctrlOf[s], p = state.players[i];
    const sx = ctx.stickX[s], sy = ctx.stickY[s], mag = ctx.stickMag[s];
    const top = planSpeed(ctx.T, p) * 1.2;          // mover clamps to the real top speed
    ctx.ivx[i] = sx * top; ctx.ivy[i] = sy * top;

    const ph = state.phase;
    if (ph === 'goal' || ph === 'halftime' || ph === 'end') { ctx.ivx[i] = 0; ctx.ivy[i] = 0; c.fireT = -1; continue; }

    // ---- set-piece taker ----
    if (ph !== 'play') {
      if (!state.restart || state.restart.takerId !== i) { c.fireT = -1; continue; }
      ctx.ivx[i] = 0; ctx.ivy[i] = 0;
      if (mag > 0) c.aim = clampAim(state, ctx.stickAng[s]);
      p.face = c.aim;
      if (press) c.fireT = 0;
      else if (fire && c.fireT >= 0) c.fireT += dt;
      const auto = state.phaseT >= C.autoTakeAfter_s;
      if ((release && c.fireT >= 0) || c.fireT >= C.holdMax_s || auto) {
        const held = c.fireT >= C.tapMax_s;
        request(ctx, i, REQ.RESTART, c.aim, held ? holdPower(C, c.fireT) : -1);
        c.fireT = -1;
      }
      continue;
    }

    if (isScripted(p.act) || p.act === 'kick') { c.fireT = -1; continue; }
    const owns = b.owner === i;

    // ---- keeper holding the ball ----
    if (owns && (b.flags & BALL_FLAGS.HELD)) {
      if (press) c.fireT = 0;
      else if (fire && c.fireT >= 0) c.fireT += dt;
      const aim = mag > 0 ? ctx.stickAng[s] : attackAngle(p.team, state.half);
      if (release && c.fireT >= 0) { request(ctx, i, c.fireT < C.tapMax_s ? REQ.GKTHROW : REQ.PUNT, aim, 1); c.fireT = -1; }
      else if (c.fireT >= C.holdMax_s) { request(ctx, i, REQ.PUNT, aim, 1); c.fireT = -1; }
      else if (state.aux.holdT >= ctx.T.gameplay.keeper.holdAutoRelease_s) { request(ctx, i, REQ.GKTHROW, aim, 1); c.fireT = -1; }
      continue;
    }

    // ---- outfield with the ball ----
    if (owns) {
      const aim = mag > 0 ? ctx.stickAng[s] : p.face;
      if (press) c.fireT = 0;
      else if (fire && c.fireT >= 0) c.fireT += dt;
      if (press2) { request(ctx, i, REQ.LOB, aim, 0.5); c.fireT = -1; continue; }
      if (release && c.fireT >= 0) {
        if (c.fireT < C.tapMax_s) {
          const back = mag > 0 && cos(ctx.stickAng[s] - attackAngle(p.team, state.half)) < -0.5;
          if (back && C.backFireChip) request(ctx, i, REQ.CHIP, attackAngle(p.team, state.half), 0.5);
          else request(ctx, i, REQ.PASS, aim, -1);
        } else request(ctx, i, REQ.SHOT, aim, holdPower(C, c.fireT));
        c.fireT = -1;
      } else if (c.fireT >= C.holdMax_s) { request(ctx, i, REQ.SHOT, aim, 1); c.fireT = -1; }
      if (c.fireT >= C.tapMax_s) {
        if (p.act === 'dribble' || p.act === 'run' || p.act === 'idle') p.act = 'windup';
        // winding up a shot slows the run (B2-fix-game: at full speed the shooter ran ~4 m into the keeper)
        ctx.ivx[i] *= C.windupSpeedMul; ctx.ivy[i] *= C.windupSpeedMul;
      }
      continue;
    }

    // ---- no ball ----
    c.fireT = -1;
    if (press) {
      const d = dist(p.x, p.y, b.x, b.y), zc = b.z + ctx.BP.r;
      const ourBall = b.owner >= 0 && state.players[b.owner].team === p.team;
      if (b.owner < 0 && zc >= C.airBallZ_m[0] && zc <= C.airBallZ_m[1] && d <= C.airBallDist_m) {
        const aim = mag > 0 ? ctx.stickAng[s] : atan2(attackGoalY(p.team, state.half) - p.y, 34 - p.x);
        request(ctx, i, REQ.HEADER, aim, 1);
      } else if (!ourBall && b.z < C.airBallZ_m[0] && d <= C.slideTriggerDist_m) {
        request(ctx, i, REQ.SLIDE, mag > 0 ? ctx.stickAng[s] : atan2(b.y - p.y, b.x - p.x), 1);
      } else manualSwitch(ctx, state, s);
    } else if (press2) manualSwitch(ctx, state, s);
  }
}

/** Shot / restart power from the hold time: 0 at tapMax → 1 at holdMax. */
function holdPower(C, t) { return clamp((t - C.tapMax_s) / (C.holdMax_s - C.tapMax_s), 0, 1); }

function request(ctx, i, kind, dir, pow) { ctx.req[i] = kind; ctx.reqDir[i] = dir; ctx.reqPow[i] = pow; ctx.reqTo[i] = -1; }

/** Throw-in aim: within ±aimSpread of the perpendicular into the pitch. */
function clampAim(state, a) {
  const r = state.restart;
  if (!r || r.kind !== 'throw') return a;
  const perp = r.x < 34 ? 0 : Math.PI, lim = 80 * DEG, d = wrapAngle(a - perp);
  return perp + (d > lim ? lim : d < -lim ? -lim : d);
}

/** Default set-piece aim for a taker (rules.js sets ctl.aim with it). */
export function defaultAim(state, team) {
  const r = state.restart, half = state.half;
  if (!r) return attackAngle(team, half);
  const gy = attackGoalY(team, half);
  switch (r.kind) {
    case 'throw': {
      const perp = r.x < 34 ? 0 : Math.PI, att = attackAngle(team, half);
      return perp + 0.5 * wrapAngle(att - perp);
    }
    case 'corner': case 'penalty': return atan2(gy - r.y + (gy > 1 ? -11 : 11), 34 - r.x);
    case 'freekick': return abs(gy - r.y) < 32 ? atan2(gy - r.y, 34 - r.x) : attackAngle(team, half);
    default: return attackAngle(team, half);
  }
}

/** Automatic control (owner, keeper with the ball, set-piece taker, min time-to-ball). */
function autoSwitch(ctx, state, s) {
  const b = state.ball, cur = state.ctrlOf[s], p = state.players[cur], team = p.team;
  // set-piece taker of our team
  if (state.phase !== 'play') {
    const r = state.restart;
    if (r && r.team === team && r.takerId >= 0 && r.takerId !== cur) setControl(state, s, r.takerId);
    return;
  }
  // our ball owner (incl. the keeper holding it)
  if (b.owner >= 0 && state.players[b.owner].team === team) {
    if (b.owner !== cur) setControl(state, s, b.owner);
    return;
  }
  if (p.act === 'slide' && ctx.T.ai.switching.neverDuringSlide) return;
  // pending pass to a team-mate: stay on the receiver
  if (state.aux.passTo >= 0 && state.players[state.aux.passTo].team === team && state.aux.passTo === cur) return;
  // the keeper is only controlled while he holds the ball; leave him at once
  const leaveGK = isGK(cur) || p.sentOff;
  let best = -1, bt = 1e9;
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    const q = state.players[j];
    if (q.sentOff) continue;
    if (ctx.ttb[j] < bt) { bt = ctx.ttb[j]; best = j; }
  }
  if (best < 0 || best === cur) return;
  const curT = leaveGK || p.act === 'down' ? 1e9 : ctx.ttb[cur];
  if (curT < 1e9 && dist(p.x, p.y, b.x, b.y) < SWITCH_KEEP_M) return;
  if (leaveGK || (curT - bt > SWITCH_MARGIN_S && state.ctl[s].switchT >= ctx.T.ai.switching.hysteresis_s)) setControl(state, s, best);
}

/** Manual switch: the quickest-to-ball team-mate other than the current player. */
function manualSwitch(ctx, state, s) {
  const cur = state.ctrlOf[s], team = state.players[cur].team;
  let best = -1, bt = 1e9;
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    if (j === cur || state.players[j].sentOff) continue;
    if (ctx.ttb[j] < bt) { bt = ctx.ttb[j]; best = j; }
  }
  if (best >= 0) setControl(state, s, best);
}

