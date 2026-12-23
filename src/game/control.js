// control.js — human InputFrame → intents (SYNTHESIS §3.1, §3.3, §3.4 switching;
// §4.8 step 1). One fire button + 8/16 directions:
//
//   with the ball   tap fire (≤ tapMax_ticks, 9 = 0.15 s)  ground pass to the NEAREST team-mate
//                                                 in the ±45° cone of the stick (or facing);
//                                                 none there → nearest team-mate within
//                                                 tapFallbackMax_m (U1, D-U1-5)
//                   hold fire (→ holdMax 0.6 s)   driven kick ALONG THE STICK only, power
//                                                 linear in hold time, auto-release at holdMax;
//                                                 near the goal (shotRange_m) aimed at it
//                                                 (shotAimMargin_m) = SHOT, else STRONG PASS
//                                                 along the ground; the run slows to
//                                                 windupSpeedMul while winding up
//                   fire2 (B)                     lob along the stick
//                   SHOOT (U7)                    hold to charge, release = driven kick along the
//                                                 stick (shot when aimed at goal); never a pass;
//                                                 without the ball: slide tackle at once
//   SPRINT (U10)    held while moving in open play: top speed × sprintMul (pace) while the player's
//                   sprint energy (player.spr) lasts (sprintEnergy); nothing else changes (D-U10-2)
//   SPRINT ×2 (U16/R1, D-U16-R1-2) double tap (two presses within skill.tapWindow_s) with the ball at
//                   his feet in open play = a dribbling move (skills.js); the stick at the second press vs
//                   the run at the first press: ahead = KNOCK-ON (along the stick), side = CUT, back = DRAG-BACK
//   keeper holding  tap → throw, hold → punt; auto-release after keeper.holdAutoRelease_s
//   KEEPER (U11)    press: control of the team's goalkeeper (ctl.gk = 1); press again, B+Y / LB / RB or Y:
//                   back to the outfielder a switch would give. While selected and without the ball:
//                   the stick moves him (kept inside his penalty box), A = LOW dive along the stick
//                   (at the ball with the stick neutral), B = MID dive, SHOOT held = rush at the ball;
//                   no AI dive or positioning, but keeperSaves still catches what reaches him standing.
//                   A team-mate getting the ball, a restart we take or his own throw / punt ends it.
//   no ball (U4, D-U4-game-0; owner: "short click of space = switch, held click = tackle")
//                   press, ball in the air 0.4–2.4 m within reach → header / volley at once
//                   TAP (released within tapNoBall_ticks, 11 = 0.18 s; U4-fix-game) → switch to
//                   the team-mate nearest the ball other than him (the next-nearest when he is nearest)
//                   HOLD (still held on tick tapNoBall_ticks + 1) → slide tackle along the stick
//                   (a press during his own 'kick' counts from the end of the kick)
//                   (neutral stick: at the ball within lungeMax_m if not ours, else facing);
//                   fire2 (B) always switches — U57 (controls.tackleOnB, owner): B = slide tackle, X = header /
//                   volley only; LB / RB (B + Y) and Y switch
//   set piece taker the stick aims (throw-ins ±80° of square), tap / hold as above;
//                   auto-take after controls.autoTakeAfter_s
//   after any kick  the stick bends the ball for aftertouch.window_s (0.30 s); and
//                   for aftertouch.gesture_s (0.45 s) a CHANGE of stick direction is a
//                   gesture (U1, D-U1-6): opposite the kick → lob (shot / strong pass
//                   only), ±90° → curl toward that side (any human pass or shot)
//
// Switching (U3, D-U3-game-1, owner: "the controlled player should not change so
// quickly; space switches to the player nearest the ball, never automatically"):
//   at a pass  U6 (D-U6-game-1): a human pass with an intended receiver hands control to
//              him in the kick tick (actions.handOver; aftertouch off for that pass).
//   automatic  ONLY when a team-mate gains possession (receives a pass, wins the
//              ball, the keeper catches it, a restart taker): control goes to the
//              carrier. Also when the controlled keeper has released the ball (the
//              keeper is only human-controlled while he holds it) and after a
//              send-off: to the team-mate nearest the ball. Never while defending.
//   FIRE (no ball)  U4-fix-game (D-U4-fix-game-1): a TAP always switches (switching.tapAlways)
//              to the team-mate nearest the ball other than the controlled one, unless the
//              last switch is younger than switching.cooldown_s (tapAlways false = the U4
//              rule: only to a mate nearer by fireMargin_m). A HOLD slides (see above);
//              a press acts once (ctl.nbT = -2).
//              During 'foul' / 'sendoff' / 'reset' input is ignored.
//   FIRE2 (B)  switch to the team-mate nearest the ball (other than the current one).
// The legacy U1 automatic follow (min time-to-ball with hysteresis, the pass
// receiver after the gesture window) is kept behind ai.switching.auto = true.
//
// Single-player mode (U16 J1, D-U16-J1-1/2; ctl.solo, setup.humans[s] = { team, solo: true, player: k }):
//   the slot keeps formation slot k for the whole match — no auto / assisted switch, no KEEPER button, no
//   hand-over at a pass (common.setControl refuses any move); a picked keeper is always the selected keeper
//   (humanKeeper). Without the ball the switch buttons CALL for it (ctl.call / callT, controls.soloCall_s):
//   tap FIRE / B / LB / RB = PIDE (to feet), Y = PIDE AL HUECO (a through ball ahead of his run); the AI
//   carrier honours it (ai/carrier.js humanCaller). A held FIRE / SHOOT still slides. Sent off: he stands,
//   his team plays on (the user watches the rest of the match).
//
// State lives in state.ctl[slot] (fire hold time, previous buttons, aftertouch
// kicker, switch timer, set-piece aim). Allocation-free.

import { STEP as PATH_STEP, SAMPLES as PATH_SAMPLES } from './ai/intercept.js';
import { applyAftertouch } from '../engine/physics/ball.js';
import { TAU, sincosAt } from '../engine/math/dmath.js';
import { BALL_FLAGS, NUM_PLAYERS } from './state.js';
import { CX, CY, GOAL, LENGTH, PENALTY_BOX, defendedEnd, objInPenaltyBox } from './pitch.js';
import { startDive, diveHeadTarget, fkNear } from './actions.js';
import {
  REQ, cos, sin, atan2, wrapAngle, DEG, abs, clamp, dist, distToSeg, sqrt, isScripted, isGK, setControl,
  attackAngle, attackGoalY, planSpeed, otherSlot, RESTART_LOFT, RESTART_THRU, RESTART_SHOT
} from './common.js';
import { barFrac } from './kickplan.js';
import { canSkill, skillPick, startSkill, skillControl, stepoverSide, skillFromRequest, REQ_STICK, SK } from './skills.js';   // U16/R1 dribbling moves; U17/R2 stepover side
import { GD, duelBits, openOf, containWho, containMove, canShield, shieldMove, startAsk, askTick } from './duel.js';   // U92
import { keeperArcSpot } from './ai/keeper.js';   // U17 J2: the single-player keeper's assisted repositioning

// 16-direction stick LUT (dmath, built once at load: deterministic)
const DIRS = 16;
const LUT = new Float64Array(DIRS * 2);
for (let k = 0; k < DIRS; k++) { const a = (k * TAU) / DIRS; LUT[k * 2] = cos(a); LUT[k * 2 + 1] = sin(a); }
const SWITCH_MARGIN_S = 0.4;    // a candidate must be this much quicker to the ball
const SWITCH_KEEP_M = 4;        // never auto-switch away from a player this close to the ball

/** aux.atG flags (U1 aftertouch gestures). */
export const AT_G_LOBOK = 1, AT_G_LOBBED = 2, AT_G_CURLED = 4;
/** U9: a charge-bar kick — the stick held at the kick (the aim) is neutral for the aftertouch until it changes. */
export const AT_G_HOLD = 8;
/** U72: a human A pass: the men at the passer's feet do not stop it (actions.ballSkip). */
export const AT_G_CLEAR = 16;

/** U92 (D-U92-2): the stick (ctx.ivx/ivy) would take receiver i more than m from the ball by the time it is due. */
function offPath(ctx, p, i, m) {
  const t = ctx.ttb[i], k = ctx.ttk[i] * 3, dx = p.x + ctx.ivx[i] * t - ctx.path[k], dy = p.y + ctx.ivy[i] * t - ctx.path[k + 1];
  return dx * dx + dy * dy > m * m;
}

/** Allocate per-slot stick scratch on the sim context. */
export function initControl(ctx) {
  ctx.stickX = new Float64Array(2); ctx.stickY = new Float64Array(2);
  ctx.stickAng = new Float64Array(2); ctx.stickMag = new Float64Array(2);
  ctx.stickK = new Int8Array(2).fill(-1);          // 16-way direction index, −1 neutral
  // U9 (D-U9-2): the team-mate a switch would give slot s now (stick as held; −1 none). Presentation
  // (the HUD's NEXT marker) and tests read it; the sim itself recomputes at the switch.
  ctx.swNext = new Int8Array(2).fill(-1);
  ctx.open = new Uint8Array(2);                    // U92: slot s is containing and the carrier's ball is there to be won now (the HUD's mark)
  // U10: SPRINT this tick per player (0 not sprinting, 1 held + moving but no energy left, 2 boosted);
  // written by controlHumans, read by the mover (sim.movePlayers), fatigue and the dribble spring
  ctx.sprint = new Uint8Array(NUM_PLAYERS);
}

/**
 * U10 (owner round 10): the sprint top-speed multiplier of a player with pace (attr.speed) a:
 * player.sprint.speedMul + speedMulPerPoint·(a − 5), never below 1 (fast players sprint faster).
 */
export function sprintMul(SP, a) {
  const m = SP.speedMul + SP.speedMulPerPoint * (a - 5);
  return m < 1 ? 1 : m;
}

/**
 * U10: sprint energy (player.spr 0..1) after this tick's SPRINT flags (ctx.sprint): a boosted player
 * drains 1/drain_s per s; one not holding SPRINT (or standing) recharges 1/recharge_s per s × (rechargeMinMul
 * + (1 − rechargeMinMul)·stamina) (tired legs recover slower); held with no energy left: no change.
 */
export function sprintEnergy(ctx, state) {
  const SP = ctx.T.gameplay.player.sprint;
  if (!SP || SP.enabled === false) return;
  const dt = ctx.dt, dr = dt / SP.drain_s, rc = dt / SP.recharge_s, mm = SP.rechargeMinMul ?? 1;
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = state.players[i], f = ctx.sprint[i];
    if (f === 2) { const v = p.spr - dr; p.spr = v < 0 ? 0 : v; }
    else if (f === 0 && p.spr < 1) { const v = p.spr + rc * (mm + (1 - mm) * p.stamina); p.spr = v > 1 ? 1 : v; }
  }
}

/** Read both inputs into ctx.stick* (16-direction quantized, magnitude 0..1). */
export function readSticks(ctx, inputs) {
  for (let s = 0; s < 2; s++) {
    const inp = inputs ? inputs[s] : null;
    if (!inp || inp.mag === 0) { ctx.stickX[s] = 0; ctx.stickY[s] = 0; ctx.stickMag[s] = 0; ctx.stickK[s] = -1; continue; }
    const k = ((inp.ang + 8) >> 4) & (DIRS - 1), m = inp.mag / 15;
    ctx.stickK[s] = k;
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
  const b = state.ball, A = ctx.T.gameplay.aftertouch, gw = A.gesture_s ?? 0;
  const open = b.at.t < ctx.BP.atWindow;
  if (!open && !(b.at.t < gw)) return;
  let applied = false;
  for (let s = 0; s < 2; s++) {
    const c = state.ctl[s];
    if (!inputs?.[s] || c.atKicker < 0 || b.at.kicker !== c.atKicker) continue;
    if (b.at.t < gw && b.owner < 0) gesture(ctx, state, s, A);
    if (open) {
      // U1-fix-game: the continuous lift (stick against the kick) only after a shot or a strong
      // pass (aux.atG LOBOK), as the lob gesture; a tap pass keeps its curl and dip (a tap
      // followed by the opposite direction rose to 0.9 m)
      let sx = ctx.stickX[s], sy = ctx.stickY[s];
      // U9: the aim held through a bar kick's release does not dip / lift it (the bar set its height)
      if (state.aux.atG & AT_G_HOLD) { sx = 0; sy = 0; }
      if (!(state.aux.atG & AT_G_LOBOK)) {
        const f = sx * b.at.dx + sy * b.at.dy;
        if (f < 0) { sx -= f * b.at.dx; sy -= f * b.at.dy; }
      }
      applyAftertouch(b, sx, sy, ctx.BP, ctx.dt); applied = true;
    }
    break;
  }
  if (!applied) b.at.t += ctx.dt;
}

/**
 * U1 aftertouch gestures (D-U1-6). While at.t < aftertouch.gesture_s, a CHANGE
 * of the kicker's 16-way stick direction (vs the direction held at the kick,
 * or at the last change; releasing to neutral re-arms) is classified against
 * the kick direction d: s·d ≤ gestureBackDot → LOB (only after a shot or a
 * strong pass, aux.atG & LOBOK): vz = max(vz, lerp(gestureLobVz_mps, 1 − t/gesture_s)),
 * vxy × gestureLobSpeedMul; |s·n| ≥ gestureSideDot → CURL toward that side:
 * spin = ±gestureSpin (sign of s·n, n = left normal: positive spin bends left).
 * Each gesture fires once per kick; the continuous §3.3 aftertouch still runs.
 */
function gesture(ctx, state, s, A) {
  const aux = state.aux, b = state.ball, k = ctx.stickK[s];
  if (k === aux.atRef) return;
  aux.atRef = k;
  aux.atG &= ~AT_G_HOLD;
  if (k < 0) return;
  const ux = LUT[k * 2], uy = LUT[k * 2 + 1], dx = b.at.dx, dy = b.at.dy;
  const fwd = ux * dx + uy * dy, side = ux * dy - uy * dx;
  if (fwd <= A.gestureBackDot) {
    if ((aux.atG & (AT_G_LOBOK | AT_G_LOBBED)) !== AT_G_LOBOK) return;
    aux.atG |= AT_G_LOBBED;
    const w = 1 - b.at.t / A.gesture_s, L = A.gestureLobVz_mps;
    const vz = L[0] + (L[1] - L[0]) * (w < 0 ? 0 : w);
    if (b.vz < vz) b.vz = vz;
    b.vx *= A.gestureLobSpeedMul; b.vy *= A.gestureLobSpeedMul;
    if (b.z < 0) b.z = 0;
    b.spin *= 0.5;
  } else if (side >= A.gestureSideDot || side <= -A.gestureSideDot) {
    if (aux.atG & AT_G_CURLED) return;
    aux.atG |= AT_G_CURLED;
    b.spin = side > 0 ? A.gestureSpin : -A.gestureSpin;
  }
}

/** §4.8 step 1b — switching and intents for every human-controlled player. */
export function controlHumans(ctx, state, inputs) {
  const C = ctx.T.gameplay.controls, dt = ctx.dt, b = state.ball, SPR = ctx.T.gameplay.player.sprint, SKT = ctx.T.gameplay.skill;
  ctx.sprint.fill(0);
  for (let s = 0; s < 2; s++) {
    const c = state.ctl[s], inp = inputs ? inputs[s] : null;
    if (state.ctrlOf[s] < 0) continue;
    const fire = !!inp?.fire, fire2 = !!inp?.fire2;
    const press = fire && !c.prevFire, release = !fire && c.prevFire, press2 = fire2 && !c.prevFire2;
    c.prevFire = fire; c.prevFire2 = fire2;
    // U7 (owner: "a key other than Space to shoot"): SHOOT = a dedicated shot button
    const shoot = !!inp?.shoot, pressS = shoot && !c.prevShoot, releaseS = !shoot && c.prevShoot;
    c.prevShoot = shoot;
    // U9 (D-U9-1): THRU = through-pass button (pad Y, C / T); FIRE2 + THRU together = the pad's LB/RB
    // (switch only): with the ball it starts nothing, without the ball any of the three switches
    const thru = !!inp?.thru, pressT = thru && !c.prevThru;
    c.prevThru = thru;
    const pressLoft = press2 && !thru, pressThru = pressT && !fire2, pressSw = press2 || pressT;
    c.switchT += dt;
    // U16/R1 (D-U16-R1-2): SPRINT double tap = a dribbling move. sprT = s since the first press (−1 none),
    // sprA = his facing at that press (the run the move is judged against). Deterministic from the
    // per-tick SPRINT bit (no new input bit: works the same online / under rollback).
    let dbl = false;
    if (SKT && SKT.enabled !== false) {
      const spr = !!inp?.sprint, pressSpr = spr && !c.prevSpr;
      c.prevSpr = spr;
      if (c.sprT >= 0) { c.sprT += dt; if (c.sprT > SKT.tapWindow_s) c.sprT = -1; }
      if (pressSpr) {
        if (c.sprT >= 0) { dbl = true; c.sprT = -1; }
        else { c.sprT = 0; c.sprA = state.ctrlOf[s] >= 0 ? state.players[state.ctrlOf[s]].face : 0; }
      }
    }
    // U92: the duel buttons (guard held; asks on the press)
    const db = duelBits(inp?.skReq | 0), guard = (db & 1) !== 0, ask = db & 6 & ~c.prevAsk;
    c.prevAsk = db & 6;
    ctx.open[s] = 0;
    if (c.ask) askTick(ctx, state, s);
    if (c.solo) soloTick(ctx, state, s, !!inp?.keeper);   // U16 J1: single-player mode — no switching at all
    else {
      // U11 (D-U11-3): KEEPER button = select the goalkeeper / back to the outfield (ctl.gk)
      if (inp?.keeper || c.prevGk || c.gk || c.gkH) keeperSel(ctx, state, s, !!inp?.keeper);   // (own function: rare path)
      autoSwitch(ctx, state, s);
      if (c.assist && !c.gk) assistSwitch(ctx, state, s);
    }
    const i = state.ctrlOf[s], p = state.players[i];
    // U16 J1 (D-U16-J1-4): a sent-off single player watches the rest of the match (his team plays on, AI)
    if (c.solo && p.sentOff) { ctx.ivx[i] = 0; ctx.ivy[i] = 0; c.fireT = -1; c.nbT = -1; c.shootT = -1; c.loftT = -1; c.thruT = -1; continue; }
    const sx = ctx.stickX[s], sy = ctx.stickY[s], mag = ctx.stickMag[s];
    const ph = state.phase;
    // U92: guard state. A contained steal under way keeps its verdict (GOOD / BAD) until the act ends
    if (guard || c.gd !== GD.NONE) {
      if (!(c.gd >= GD.GOOD && p.act === 'steal')) c.gd = guard && ph === 'play' && !isGK(i) ? GD.ON : GD.NONE;
      // with the ball: how long he has been shielding; without it: what is left of the window for a steal
      if (c.gd !== GD.ON) c.gdT = 0; else if (b.owner === i) c.gdT += dt; else c.gdT = c.gdT > dt && b.owner >= 0 ? c.gdT - dt : 0;
    }
    // the asks: with the ball a run / support; without it a second man (LB / RB only ask while guarding: they switch)
    if (ask !== 0 && (b.owner === i || guard || !(inp && inp.fire2 && inp.thru)) && !(c.solo && b.owner !== i && b.owner >= 0 && state.players[b.owner].team === p.team)) startAsk(ctx, state, s, ask);
    let top = planSpeed(ctx.T, p) * 1.2;            // mover clamps to the real top speed
    // U10 (owner round 10): SPRINT held while moving in open play = a faster top speed (sprintMul, by pace)
    // while the player's sprint energy lasts (sprintEnergy); every control (steering, kicks, bars) is unchanged
    if (inp?.sprint && mag > 0 && SPR && SPR.enabled !== false && ph === 'play' && state.half < 5
      && !isScripted(p.act) && p.act !== 'kick' && !(b.owner === i && (b.flags & BALL_FLAGS.HELD))) {
      if (p.spr > 0) { ctx.sprint[i] = 2; top *= sprintMul(SPR, p.attr.speed); } else ctx.sprint[i] = 1;
    }
    ctx.ivx[i] = sx * top; ctx.ivy[i] = sy * top;
    if (c.solo && c.gk) keeperLimit(ctx, state, i);   // U17 J2: the single-player keeper stays in his box (a limited sweeper)

    if (ph === 'goal' || ph === 'halftime' || ph === 'end' || ph === 'shootout') { ctx.ivx[i] = 0; ctx.ivy[i] = 0; c.fireT = -1; c.nbT = -1; c.shootT = -1; c.loftT = -1; c.thruT = -1; continue; }
    if (state.half >= 5 && ph === 'play') { ctx.ivx[i] = 0; ctx.ivy[i] = 0; c.fireT = -1; c.nbT = -1; c.shootT = -1; c.loftT = -1; c.thruT = -1; continue; }   // shootout kick in flight (aftertouch still applies)
    // U4 (D-U4-game-1): staged foul — the human's player stands / walks back with everybody (ai/foulseq.js)
    if (ph === 'foul' || ph === 'sendoff' || ph === 'reset') { ctx.ivx[i] = 0; ctx.ivy[i] = 0; c.fireT = -1; c.nbT = -1; c.shootT = -1; c.loftT = -1; c.thruT = -1; continue; }

    // ---- set-piece taker ----
    if (ph !== 'play') {
      c.nbT = -1;
      if (!state.restart || state.restart.takerId !== i) { c.fireT = -1; c.shootT = -1; c.loftT = -1; c.thruT = -1; continue; }
      ctx.ivx[i] = 0; ctx.ivy[i] = 0;
      // U73: a free kick near the goal is aimed finely: the stick turns the line (slowly around the goal, quickly
      // away from it) instead of snapping to its 16 directions, and SHOOT waits until the taker is ready
      const near = fkNear(ctx.T, state, p.team), FK = ctx.T.gameplay.kicks.fkShot;
      if (mag > 0) c.aim = near ? turnAim(state, c.aim, ctx.stickAng[s], FK, dt) : clampAim(state, ctx.stickAng[s]);
      p.face = c.aim;
      // U39-fix (owner): a corner / free kick also takes the open-play B lofted pass and Y through pass (their
      // bars), and SHOOT = a shot (a corner's SHOOT was a power cross; the cross stays on a held A)
      const rk = state.restart.kind, open = rk === 'corner' || rk === 'freekick' || (rk === 'kickoff' && C.freeKickoff !== false);   // U57: + kick-off (owner)
      if (!open) { c.loftT = -1; c.thruT = -1; }
      else if (c.shootT < 0 && c.loftT < 0 && c.thruT < 0 && c.fireT < 0) { if (pressLoft) c.loftT = 0; else if (pressThru) c.thruT = 0; }
      else { if (c.loftT >= 0 && fire2 && !thru) c.loftT += dt; if (c.thruT >= 0 && thru && !fire2) c.thruT += dt; }
      if (c.loftT >= 0) {
        if (!fire2 || thru || c.loftT >= barMax(C)) { requestTo(ctx, i, REQ.RESTART, c.aim, barFrac(C, c.loftT), RESTART_LOFT); c.loftT = -1; c.fireT = -1; }
        continue;
      }
      if (c.thruT >= 0) {
        if (!thru || fire2 || c.thruT >= barMax(C)) { requestTo(ctx, i, REQ.RESTART, c.aim, barFrac(C, c.thruT), RESTART_THRU); c.thruT = -1; c.fireT = -1; }
        continue;
      }
      if (near && (pressS || c.shootT >= 0)) {     // U73: the lift by the bar (kicks.fkShot), its line on the pitch (hud.drawAim)
        if (state.aux.spWait > 0) { c.shootT = -1; continue; }
        if (pressS) c.shootT = 0; else if (shoot) c.shootT += dt;
        if (c.shootT >= 0 && (releaseS || c.shootT >= FK.barTime_s + (C.barHoldFull_s ?? 0.25))) {
          requestTo(ctx, i, REQ.RESTART, c.aim, fkFrac(FK, c.shootT), RESTART_SHOT); c.shootT = -1; c.fireT = -1;
        }
        continue;
      }
      // U7: SHOOT on a set piece = a driven kick with the power of the SHOOT hold
      if (pressS) c.shootT = 0; else if (shoot && c.shootT >= 0) c.shootT += dt;
      if (c.shootT >= 0 && (releaseS || c.shootT >= barMax(C, true))) {
        requestTo(ctx, i, REQ.RESTART, c.aim, shootPower(C, c.shootT), rk === 'corner' || (rk === 'kickoff' && open) ? RESTART_SHOT : -1); c.shootT = -1; c.fireT = -1; continue;
      }
      if (press) c.fireT = 0;
      else if (fire && c.fireT >= 0) c.fireT += dt;
      const auto = state.phaseT >= (near ? FK.autoTake_s : C.autoTakeAfter_s);
      if ((release && c.fireT >= 0) || c.fireT >= C.holdMax_s || auto) {
        const held = !isTap(C, c.fireT, dt);
        request(ctx, i, REQ.RESTART, c.aim, held ? holdPower(C, c.fireT, dt) : -1);
        c.fireT = -1;
      }
      continue;
    }

    if (isScripted(p.act)) { c.fireT = -1; c.nbT = fire ? -2 : -1; c.shootT = -1; c.loftT = -1; c.thruT = -1; continue; }
    // U4-fix-game (D-U4-fix-game-2): a press made during his own 'kick' is armed (nbT 0) but only
    // starts counting once the kick ends, so a hold right after a pass can still slide
    // U16/R1: during a dribbling move the move drives him (skills.skillControl); buttons are not read
    if (p.act === 'skill') {
      c.fireT = -1; c.shootT = -1; c.loftT = -1; c.thruT = -1; c.nbT = fire ? -2 : -1; ctx.sprint[i] = 0;
      skillControl(ctx, state, i, SPR && SPR.enabled !== false ? sprintMul(SPR, p.attr.speed) : 1);
      continue;
    }
    if (p.act === 'kick') { c.fireT = -1; c.shootT = -1; c.loftT = -1; c.thruT = -1; if (press) c.nbT = 0; else if (!fire) c.nbT = -1; continue; }
    const owns = b.owner === i;
    if (owns) c.nbT = fire ? -2 : -1;     // a press made with the ball never becomes a no-ball tap/hold

    // ---- keeper holding the ball ----
    if (owns && (b.flags & BALL_FLAGS.HELD)) {
      if (c.solo) { soloHands(ctx, state, s, i, c, C, dt, mag, fire, fire2, thru, shoot, press, release, pressS, pressLoft, pressThru); continue; }   // U17 J2
      c.loftT = -1; c.thruT = -1;
      if (press) c.fireT = 0;
      else if (fire && c.fireT >= 0) c.fireT += dt;
      const aim = mag > 0 ? ctx.stickAng[s] : attackAngle(p.team, state.half);
      if (pressS) { request(ctx, i, REQ.PUNT, aim, 1); c.fireT = -1; c.gk = 0; continue; }   // U7: SHOOT = punt
      if (release && c.fireT >= 0) { request(ctx, i, isTap(C, c.fireT, dt) ? REQ.GKTHROW : REQ.PUNT, aim, 1); c.fireT = -1; c.gk = 0; }
      else if (c.fireT >= C.holdMax_s) { request(ctx, i, REQ.PUNT, aim, 1); c.fireT = -1; c.gk = 0; }
      else if (state.aux.holdT >= ctx.T.gameplay.keeper.holdAutoRelease_s) { request(ctx, i, REQ.GKTHROW, aim, 1); c.fireT = -1; c.gk = 0; }
      continue;
    }

    // ---- outfield with the ball ----
    if (owns) {
      const aim = mag > 0 ? ctx.stickAng[s] : p.face;
      // U16/R1 (D-U16-R1-2): SPRINT double tap → a dribbling move picked by the stick vs the run
      // U56 (D-U56-2): or a right-stick request (InputFrame.skReq, held a few ticks by the input layer), judged
      // against his facing with the same bands; a double tap in the same tick wins
      const rq = SKT && SKT.enabled !== false && !dbl && db === 0 ? (inp?.skReq | 0) : 0;
      if ((dbl || rq) && c.shootT < 0 && c.loftT < 0 && c.thruT < 0 && canSkill(ctx, state, i)) {
        let sub, run, stick;
        if (dbl) {
          sub = skillPick(SKT, c.sprA, ctx.stickAng[s], mag); run = c.sprA; stick = ctx.stickAng[s];
          if (sub === SK.STEPOVER) sub |= stepoverSide(ctx, state, i, c.sprA);   // U17/R2: neutral stick = stepover
        } else { run = p.face; sub = skillFromRequest(ctx, state, i, rq, run); stick = REQ_STICK[0]; }
        if (sub) {
          c.fireT = -1; ctx.sprint[i] = 0;
          startSkill(ctx, state, i, sub, run, stick);
          skillControl(ctx, state, i, SPR && SPR.enabled !== false ? sprintMul(SPR, p.attr.speed) : 1);
          continue;
        }
      }
      if (c.gd === GD.ON && canShield(ctx)) shieldMove(ctx, i);   // U92
      if (C.passOnPress === false) { legacyWithBall(ctx, state, s, i, p, c, C, dt, aim, mag, fire, press, release, press2, pressS, releaseS, shoot); continue; }
      // U9 (D-U9-1, owner round 9): one charge at a time. SHOOT / B / Y: hold = charge bar
      // (controls.barTime_s), release (or barHoldFull_s at full) = the kick with the bar fraction f:
      //   SHOOT  a shot when aimed at the goal (f: low driven → very high, kicks.shotBar), else a
      //          driven ball along the stick (strong pass, same elevation curve)
      //   B      lofted pass, f = distance (kicks.loftPass), to the mate in the stick direction
      //          nearest the landing distance, landing ahead of him
      //   Y      through pass, f = how far ahead into space (kicks.thruPass)
      // FIRE (A) = the short ground pass at once on the press (no bar), auto-targeted (kicks.pass.human)
      // U10 (owner round 10: "while the bar charges, control must be the same as without"): charging
      // never slows, turns or poses the carrier (no 'windup' act, no speed factor); the kick goes on the
      // release along the stick / facing of that tick (keeper.js / camera.js read the SHOOT charge via
      // common.isWindingUp)
      if (c.shootT < 0 && c.loftT < 0 && c.thruT < 0) {
        if (pressS) c.shootT = 0;
        else if (pressLoft) c.loftT = 0;
        else if (pressThru) c.thruT = 0;
        else if (press || (c.fireT >= 0 && fire && c.fireT <= (C.passBuffer_s ?? 0.25))) {
          // a press made while our pass was on its way to him (fireT ≥ 0) plays it first time
          // (options: backFireChip = stick back toward the own goal + FIRE chips over the keeper, as before)
          const back = C.backFireChip && mag > 0 && cos(ctx.stickAng[s] - attackAngle(p.team, state.half)) < -0.5;
          if (back) request(ctx, i, REQ.CHIP, attackAngle(p.team, state.half), 0.5);
          else request(ctx, i, REQ.PASS, aim, -1);
          c.fireT = -1; continue;
        }
        c.fireT = -1;
        if (c.shootT < 0 && c.loftT < 0 && c.thruT < 0) continue;
      } else {
        c.fireT = -1;
        if (c.shootT >= 0 && shoot) c.shootT += dt;
        if (c.loftT >= 0 && fire2 && !thru) c.loftT += dt;
        if (c.thruT >= 0 && thru && !fire2) c.thruT += dt;
      }
      const max = barMax(C);
      if (c.shootT >= 0) {
        if (!shoot || c.shootT >= barMax(C, true)) { driven(ctx, state, i, aim, barFrac(C, c.shootT, true)); c.shootT = -1; continue; }
        continue;
      }
      if (c.loftT >= 0) {
        if (!fire2 || thru || c.loftT >= max) { request(ctx, i, REQ.LOFTPASS, aim, barFrac(C, c.loftT)); c.loftT = -1; continue; }
        c.aim = aim;   // U24 (D-U24-5): B is free too: the HUD's aim line follows the stick while B charges
      } else if (c.thruT >= 0) {
        // U24 (D-U24-5): Y is always on the ground (the U23 Y + SPRINT lob became the free B pass)
        if (!thru || fire2 || c.thruT >= max) { request(ctx, i, REQ.THRUPASS, aim, barFrac(C, c.thruT)); c.thruT = -1; continue; }
        c.aim = aim;   // U23 (D-U23-3): the HUD's aim line follows the stick while Y charges
      }
      continue;
    }

    // ---- U11: the selected keeper without the ball ----
    // U17 J2 (D-U17-J2-2): a single-player keeper out of his box (sweeping) has the outfield controls (no hands)
    if (c.gk && !(c.solo && !objInPenaltyBox(p, defendedEnd(p.team, state.half)))) { humanKeeper(ctx, state, s, i, press, pressLoft, pressSw && !pressLoft, shoot); continue; }

    // ---- no ball ----
    const armed = c.shootT < -1 ? c.shootT : -1;   // U72: a header asked for before the ball arrives (-2 - s left)
    c.shootT = -1; c.loftT = -1; c.thruT = -1;
    // U7: the stick held for the pass that handed control here (lockK) is not obeyed by the
    // receiver until it changes; meanwhile he runs onto the ball as with the stick neutral
    const waiting = b.owner < 0 && state.aux.passTo === i;
    if (c.lockK !== -2 && (!waiting || ctx.stickK[s] !== c.lockK)) c.lockK = -2;
    if (!waiting && c.tx >= 0) { c.tx = -1; c.ty = -1; }
    // receive assist (U1-fix-game): the intended receiver of our pass with the stick
    // neutral walks to his interception point on the predicted ball path, as the CPU
    // receiver does (he used to stop when control arrived and let the pass roll 1–2 m past)
    // U92 (D-U92-2): the ball all but there: the stick says where the first touch goes (duel.aimTouch), it no longer takes him off it
    const FT = ctx.T.gameplay.duel?.touch, aiming = waiting && mag > 0 && !!FT && FT.enabled && b.lastTeam === p.team && ctx.ttb[i] < FT.aim_s && offPath(ctx, p, i, FT.off_m);
    if ((mag === 0 || c.lockK !== -2 || aiming) && waiting) {
      if (mag > 0) { ctx.ivx[i] = 0; ctx.ivy[i] = 0; }
      // U9: a through pass's receiver runs at full speed onto the spot it was played to (ctl.tx/ty)
      const thr = c.tx >= 0, k = ctx.ttk[i] * 3;
      const ex = (thr ? c.tx : ctx.path[k]) - p.x, ey = (thr ? c.ty : ctx.path[k + 1]) - p.y, ed = sqrt(ex * ex + ey * ey);
      if (thr && ed > 0.2) { ctx.ivx[i] = (ex / ed) * top; ctx.ivy[i] = (ey / ed) * top; }
      else if (ed > 0.2) { const v = (ed * 4 < top ? ed * 4 : top) / ed; ctx.ivx[i] = ex * v; ctx.ivy[i] = ey * v; }
      if (c.solo && c.gk) keeperLimit(ctx, state, i);
    }
    // U4 (D-U4-game-1, owner: "a short tap of space = switch player, a held press = tackle"):
    //   press   a ball in the air within reach → header / volley at once (timing matters)
    //   hold    reaching the tap threshold (tapMax_ticks) → slide tackle at once
    //   tap     released within the threshold → switch to the team-mate nearest the ball
    const d = dist(p.x, p.y, b.x, b.y);
    // U6 (D-U6-game-1): the receiver of our pass in flight does not switch away or slide on a
    // tap / hold (a press with the ball in the air within reach still heads / volleys it)
    const rcv = b.owner < 0 && state.aux.passTo === i && b.lastTeam === p.team;
    // U9: FIRE pressed while our pass comes to him is buffered (fireT ≥ 0): a first-time pass on receipt
    if (rcv && press) c.fireT = 0; else if (rcv && fire && c.fireT >= 0) c.fireT += dt; else c.fireT = -1;
    // U7: SHOOT without the ball = header / volley when the ball is in the air within reach,
    // else a slide tackle at once (no tap threshold to wait for)
    // U92 (D-U92-1): CONTAIN: he closes the carrier's way by himself; the steal out of it is judged at the press
    const who = c.gd === GD.ON ? containWho(ctx, state, i) : -1;
    if (who >= 0) {
      containMove(ctx, state, s, i, who, top);
      if (openOf(ctx, state)) c.gdT = ctx.T.gameplay.duel.contain.latch_s;   // the window stays open long enough to react to
      ctx.open[s] = c.gdT > 0 && dist(p.x, p.y, b.x, b.y) <= ctx.T.gameplay.duel.contain.mark_m ? 1 : 0;
      if (pressS && canSteal(ctx, state, i, 1)) { c.gd = ctx.open[s] ? GD.GOOD : GD.BAD; request(ctx, i, REQ.STEAL, atan2(b.y - p.y, b.x - p.x), 1); c.nbT = fire ? -2 : -1; continue; }
    }
    if (pressS && canSteal(ctx, state, i)) { request(ctx, i, REQ.STEAL, atan2(b.y - p.y, b.x - p.x), 1); c.nbT = fire ? -2 : -1; continue; }   // U72: X at a carrier = standing steal
    if ((pressS || armed < -1) && !press && !pressLoft && !pressSw && headerWait(ctx, state, s, i, pressS ? -2 - (ctx.T.gameplay.header.human?.buffer_s ?? 0) : armed, top)) { c.nbT = fire ? -2 : -1; continue; }
    if (pressS) {
      const zc = b.z + ctx.BP.r;
      if (b.owner < 0 && ((zc >= C.airBallZ_m[0] && zc <= C.airBallZ_m[1] && d <= C.airBallDist_m) || diveHeadTarget(ctx, state, i) >= 0)) {   // U13: or a diving header
        const aim = mag > 0 ? ctx.stickAng[s] : atan2(attackGoalY(p.team, state.half) - p.y, CX - p.x);
        request(ctx, i, REQ.HEADER, aim, 1);
      } else if (!rcv && (!C.tackleOnB || c.solo)) holdTackle(ctx, state, s, i, d, mag);   // U57: X no longer slides (B does; single-player keeps it)
      c.nbT = fire ? -2 : -1;
      continue;
    }
    // U57 (owner): B without the ball = slide tackle (LB / RB = B + Y still switch, below). Single-player
    // mode keeps B = PIDE (its own help screen; hold FIRE / X slide there)
    if (C.tackleOnB && pressLoft && !c.solo) {
      if (!rcv) holdTackle(ctx, state, s, i, d, mag);
      c.nbT = fire ? -2 : -1;
      continue;
    }
    if (press) {
      const zc = b.z + ctx.BP.r;
      if (b.owner < 0 && ((zc >= C.airBallZ_m[0] && zc <= C.airBallZ_m[1] && d <= C.airBallDist_m) || diveHeadTarget(ctx, state, i) >= 0)) {   // U13: or a diving header
        const aim = mag > 0 ? ctx.stickAng[s] : atan2(attackGoalY(p.team, state.half) - p.y, CX - p.x);
        request(ctx, i, REQ.HEADER, aim, 1);
        c.nbT = -2;
      } else if (C.tackleOnB && C.instantSwitch !== false && !c.solo) {
        // U57 (owner: "the switch should be instant when we press"): B tackles now, so FIRE without the ball
        // no longer waits for the release (the tap / hold split) — it switches on the press
        c.nbT = -2;
        if (!rcv) { if (ctx.AI.switching.auto) manualSwitch(ctx, state, s); else tapSwitch(ctx, state, s, i, d); }
      } else c.nbT = 0;
    } else if (fire && c.nbT >= 0) {
      c.nbT += dt;
      if (!isTapN(C.tapNoBall_ticks ?? C.tapMax_ticks, c.nbT, dt)) { if (!rcv) holdTackle(ctx, state, s, i, d, mag); c.nbT = -2; }
    } else if (release && c.nbT >= 0) {
      c.nbT = -1;
      if (rcv) { /* waiting for our pass: a tap does not switch away from the receiver */ }
      else if (c.solo) startCall(state, c, 1);       // U16 J1: tap FIRE = PIDE (call for the ball)
      else if (ctx.AI.switching.auto) manualSwitch(ctx, state, s);
      else tapSwitch(ctx, state, s, i, d);
    } else if (!fire) c.nbT = -1;
    // U16 J1 (D-U16-J1-2): in single-player mode the switch buttons call for the ball: B / LB / RB = PIDE
    // (to feet), Y = PIDE AL HUECO (a through ball into the space ahead of the run)
    if (pressSw && !rcv && !(guard && (db & 6))) {   // U92: LB / RB while containing = a second man, not a switch
      if (c.solo) startCall(state, c, pressThru ? 2 : 1);
      else if (ctx.AI.switching.auto) manualSwitch(ctx, state, s); else switchNearest(ctx, state, s, true);
    }
  }
  // U9 (D-U9-2): who the next switch would give each slot (the HUD NEXT marker)
  for (let s = 0; s < 2; s++) {
    const cur = state.ctrlOf[s];
    ctx.swNext[s] = cur >= 0 && state.phase === 'play' && state.ball.owner !== cur && !ctx.AI.switching.auto && !state.ctl[s].solo ? bestMate(ctx, state, s, cur, true) : -1;
  }
}

/** U72: player i may try a standing steal: an opponent carries the ball (not in his hands) within steal.range_m. */
function canSteal(ctx, state, i, contained = 0) {
  const S = ctx.T.gameplay.steal, b = state.ball, p = state.players[i];
  return !!S && S.enabled && b.owner >= 0 && !(b.flags & BALL_FLAGS.HELD) && state.players[b.owner].team !== p.team
    && dist(p.x, p.y, b.x, b.y) <= (contained ? ctx.T.gameplay.duel.contain.steal_m : S.range_m);
}

/**
 * U72 (D-U72-4, owner: "it is very hard to hit the ball with the head"): the header of slot s's player i asked for
 * with `left` (-2 - s to go; kept in ctl.shootT). The first spot of the predicted ball (ctx.path) at heading height that he
 * reaches in time: he runs there by himself, and jumps header.human.lead_s before the ball (or at once for a diving
 * header he could not run to). False = nothing to wait for (somebody has the ball, or the time is up).
 */
function headerWait(ctx, state, s, i, left, top) {
  const G = ctx.T.gameplay, H = G.header, U = H.human, b = state.ball, p = state.players[i], c = state.ctl[s];
  if (!U || b.owner >= 0 || left >= -2) return false;
  const path = ctx.path, r = ctx.BP.r, hd = p.attr.heading;
  const zLo = G.controls.airBallZ_m[0], zHi = H.headZ_m[1] + H.jumpBoost_m * (0.7 + 0.06 * hd) - 0.1;
  const reach = 0.9 + (H.reachPerPoint_m ?? 0) * (hd - 5) + U.reach_m;
  let k = -1, kd = 0;
  for (let n = 0; n < PATH_SAMPLES && n * PATH_STEP <= U.buffer_s + 0.4; n++) {
    const z = path[n * 3 + 2], d = dist(p.x, p.y, path[n * 3], path[n * 3 + 1]);
    if (z + r >= zLo && z <= zHi && d <= 0.7 * reach + top * 0.8 * n * PATH_STEP) { k = n; kd = d; break; }
  }
  if (k < 0 && !(b.z > 0.5 || b.vz > 2)) return false;   // a ball on the ground: nothing to head
  const t = k * PATH_STEP;
  if (k >= 0 ? t <= U.lead_s : diveHeadTarget(ctx, state, i) >= 0) {
    request(ctx, i, REQ.HEADER, ctx.stickMag[s] > 0 ? ctx.stickAng[s] : atan2(attackGoalY(p.team, state.half) - p.y, CX - p.x), 1);
    return true;
  }
  if (k >= 0) {
    const v = kd > 0.25 ? (top < kd / t ? top : kd / t) / kd : 0;
    ctx.ivx[i] = (path[k * 3] - p.x) * v; ctx.ivy[i] = (path[k * 3 + 1] - p.y) * v;
  }
  c.shootT = left + ctx.dt < -2 ? left + ctx.dt : -1;
  return true;
}

/**
 * U16 J1 (D-U16-J1-1/2, single-player mode, ctl.solo): once per tick before the intents. Control never moves
 * (common.setControl refuses it; no auto / assisted switch, no KEEPER button); a keeper picked as the player
 * is always the selected keeper (ctl.gk 1: humanKeeper controls). The call for the ball (ctl.call / callT)
 * ends after controls.soloCall_s, out of open play, once he has the ball or our pass is on its way to him,
 * when the opponents have the ball, or when he is sent off.
 */
function soloTick(ctx, state, s, kp) {
  const c = state.ctl[s], i = state.ctrlOf[s], p = state.players[i], b = state.ball;
  c.prevGk = kp;
  c.gk = isGK(i) && !p.sentOff ? 1 : 0;
  if (c.gkH && p.act !== 'dive') c.gkH = 0;
  if (c.callT < 0) return;
  c.callT += ctx.dt;
  const o = b.owner;
  if (c.callT > (ctx.T.gameplay.controls.soloCall_s ?? 1.6) || state.phase !== 'play' || p.sentOff || o === i ||
      (o >= 0 && state.players[o].team !== p.team) || (o < 0 && state.aux.passTo === i)) { c.call = 0; c.callT = -1; }
}

/** U16 J1: slot c calls for the ball (1 = to feet, 2 = into space); open play only. ai/carrier.js reads it. */
function startCall(state, c, kind) {
  if (state.phase !== 'play' || state.half >= 5) return;
  c.call = c.gk ? 3 : kind; c.callT = 0;   // U17 J2: a keeper's call = a back pass (ai/backpass.js)
}

/**
 * U11 (D-U11-3, owner: "I'd like to select the keeper with a special button"): KEEPER pressed by slot s.
 * Not selected → control of the team's goalkeeper (ctl.gk = 1) in open play or at the other team's
 * restart (never in a shootout, a foul / send-off / walk-back, after a goal, nor when he is sent off or
 * the co-op partner has him). Selected → back to the outfielder a switch would give (unless the keeper
 * holds the ball: then he keeps it, and the gk flag ends with his throw / punt).
 */
/** U11: the KEEPER button edge (ctl.prevGk), drop ctl.gk when control moved on, gkH when the dive ended. */
function keeperSel(ctx, state, s, kp) {
  const c = state.ctl[s], pressK = kp && !c.prevGk;
  c.prevGk = kp;
  if (c.gk && !isGK(state.ctrlOf[s])) c.gk = 0;              // control moved on (a pass, a team-mate's ball, a restart)
  if (c.gkH && state.players[state.ctrlOf[s]].act !== 'dive') c.gkH = 0;
  if (pressK) keeperButton(ctx, state, s);
}

function keeperButton(ctx, state, s) {
  const c = state.ctl[s], cur = state.ctrlOf[s];
  if (cur < 0 || state.half >= 5) return;
  const team = state.players[cur].team, gk = team * 11, ph = state.phase, r = state.restart;
  if (c.gk) {
    c.gk = 0; c.gkH = 0;
    if (!(state.ball.owner === gk)) switchNearest(ctx, state, s, false);
    return;
  }
  if (!(ph === 'play' || (r && r.team !== team && ph !== 'foul' && ph !== 'sendoff' && ph !== 'reset' && ph !== 'goal' && ph !== 'halftime' && ph !== 'end' && ph !== 'shootout'))) return;
  const g = state.players[gk], o = state.ball.owner;
  if (g.sentOff || otherSlot(state, s, gk)) return;
  if (o >= 0 && o !== gk && state.players[o].team === team) return;   // our ball: control stays on the carrier (autoSwitch)
  setControl(state, s, gk);
  c.gk = 1;
}

/**
 * U11 (D-U11-3): the selected keeper without the ball (slot s, player i). The stick moves him at the
 * outfield top speed × keeper.humanMoveMul, held inside his penalty box (a push out of it, or behind his
 * goal line, is dropped). A (press) = LOW dive (ctl.gkH 1: catches 0..lowDiveZ_m), B (press) = MID
 * dive (gkH 2: midDiveZ_m), along the stick, at the ball with the stick neutral; SHOOT held = rush at
 * the ball (its intercept point); Y / LB / RB = back to the outfield (switchNearest). No AI dive: the
 * AI skips a human-controlled player; actions.keeperSaves still catches a ball within his standing reach.
 */
function humanKeeper(ctx, state, s, i, pressA, pressB, pressOut, shoot) {
  const K = ctx.T.gameplay.keeper, p = state.players[i], b = state.ball, c = state.ctl[s];
  c.shootT = -1; c.loftT = -1; c.thruT = -1; c.nbT = -1; c.fireT = -1;
  if (pressOut && c.solo) startCall(state, c, 3);   // U16 J1 / U17 J2: a single-player keeper never leaves his goal; Y / LB / RB = CALL (back pass)
  else if (pressOut) { c.gk = 0; c.gkH = 0; switchNearest(ctx, state, s, false); return; }
  if (state.phase !== 'play') { ctx.ivx[i] = 0; ctx.ivy[i] = 0; return; }   // the other team's restart: stand (no dives)
  const top = ctx.T.gameplay.player.topSpeed_mps * (K.humanMoveMul ?? 1);
  const mag = ctx.stickMag[s];
  let vx = ctx.stickX[s] * top, vy = ctx.stickY[s] * top;
  if (c.solo && mag === 0 && !shoot) {
    // U17 J2 (D-U17-J2-1): stick neutral — a pass to him: run to its intercept point; else (KEEPER ASSIST on) with the
    // ball far: walk to his arc spot (the CPU keeper's position without a shot), facing the ball once there
    if (b.owner < 0 && state.aux.passTo === i && b.lastTeam === p.team) {
      const k = ctx.ttk[i] * 3, dx = ctx.path[k] - p.x, dy = ctx.path[k + 1] - p.y, d = sqrt(dx * dx + dy * dy);
      if (d > 0.2) { vx = (dx / d) * top; vy = (dy / d) * top; }
    } else if (c.gkAuto && b.owner !== i && dist(p.x, p.y, b.x, b.y) > (K.soloAssistFar_m ?? 22)) {
      keeperArcSpot(ctx, state, i, GKT);
      const dx = GKT[0] - p.x, dy = GKT[1] - p.y, d = sqrt(dx * dx + dy * dy);
      if (d >= 0.15) { const v = (K.moveSpeed_mps < d * 6 ? K.moveSpeed_mps : d * 6) / d; vx = dx * v; vy = dy * v; }
      else p.face = atan2(b.y - p.y, b.x - p.x);
    }
  }
  if (shoot) {   // rush at the ball's intercept point
    const k = ctx.ttk[i] * 3, dx = ctx.path[k] - p.x, dy = ctx.path[k + 1] - p.y, d = sqrt(dx * dx + dy * dy);
    if (d > 0.2) { vx = (dx / d) * top; vy = (dy / d) * top; } else { vx = 0; vy = 0; }
  }
  // inside his box: drop a push across its edge or behind his goal line (judged where he will be in
  // 0.25 s at his current velocity, so his run's inertia does not carry him out of it)
  ctx.ivx[i] = vx; ctx.ivy[i] = vy;
  keeperLimit(ctx, state, i, c.solo);
  if (pressA || pressB) {
    const a = mag > 0 ? ctx.stickAng[s] : atan2(b.y - p.y, b.x - p.x);
    p.face = a;
    startDive(ctx, state, i, a);
    const m = K.humanDiveSpeedMul ?? 1;
    if (m !== 1) { p.vx *= m; p.vy *= m; }
    c.gkH = pressA ? 1 : 2;
    ctx.ivx[i] = 0; ctx.ivy[i] = 0;
  }
}

const GKT = new Float64Array(2);   // U17 J2: keeperArcSpot result

/**
 * U11 / U17 J2 (D-U17-J2-2): keep the human keeper i where he may go: drop a push of ctx.ivx/ivy across his box
 * edge or behind his goal line (judged where he will be in 0.25 s at his current velocity, so his run's inertia
 * does not carry him out). Single-player (`solo`, default: his slot's ctl.solo): while the ball is in the
 * opponents' half the box grows by keeper.soloSweep_m in depth and soloSweepSide_m a side (a limited sweeper);
 * with the ball back in our half the pushes away from the box are dropped again (he can always come back).
 */
function keeperLimit(ctx, state, i, solo = true) {
  const K = ctx.T.gameplay.keeper, p = state.players[i];
  const end = defendedEnd(p.team, state.half), gy = end === 0 ? 0 : LENGTH, into = end === 0 ? 1 : -1;
  const sweep = solo && (state.ball.y - CY) * into > 0;
  const hw = PENALTY_BOX.width / 2 - 0.3 + (sweep ? K.soloSweepSide_m ?? 0 : 0), dmax = PENALTY_BOX.depth + (sweep ? K.soloSweep_m ?? 0 : 0);
  const ax = p.x + p.vx * 0.25 - CX, depth = (p.y + p.vy * 0.25 - gy) * into;
  let vx = ctx.ivx[i], vy = ctx.ivy[i];
  if ((ax >= hw && vx > 0) || (ax <= -hw && vx < 0)) vx = 0;
  if ((depth >= dmax && vy * into > 0) || (depth <= 0.3 && vy * into < 0)) vy = 0;
  ctx.ivx[i] = vx; ctx.ivy[i] = vy;
}

/**
 * U17 J2 (D-U17-J2-3): the single-player keeper holding the ball (slot s, player i). The outfield charge bars:
 * B (hold) = lofted kick from the hands to the mate in the stick direction (bar = distance, REQ.LOFTPASS),
 * Y (hold) = rolled / thrown ground ball into the stick direction (REQ.THRUPASS), SHOOT (hold) = punt along the
 * stick (bar = power: keeper.soloPuntMin → 1). A / FIRE as before: tap = throw to the mate in the stick cone,
 * hold = punt at full power. No bar charging: the throw goes after keeper.holdAutoRelease_s.
 */
function soloHands(ctx, state, s, i, c, C, dt, mag, fire, fire2, thru, shoot, press, release, pressS, pressLoft, pressThru) {
  const p = state.players[i];
  const aim = mag > 0 ? ctx.stickAng[s] : attackAngle(p.team, state.half);
  if (c.shootT < 0 && c.loftT < 0 && c.thruT < 0) {
    if (pressS) c.shootT = 0; else if (pressLoft) c.loftT = 0; else if (pressThru) c.thruT = 0;
  } else {
    if (c.shootT >= 0 && shoot) c.shootT += dt;
    if (c.loftT >= 0 && fire2 && !thru) c.loftT += dt;
    if (c.thruT >= 0 && thru && !fire2) c.thruT += dt;
  }
  const max = barMax(C);
  if (c.shootT >= 0) {
    c.fireT = -1;
    if (!shoot || c.shootT >= barMax(C, true)) { request(ctx, i, REQ.PUNT, aim, barFrac(C, c.shootT, true)); c.shootT = -1; }
    return;
  }
  if (c.loftT >= 0) {
    c.fireT = -1;
    if (!fire2 || thru || c.loftT >= max) { request(ctx, i, REQ.LOFTPASS, aim, barFrac(C, c.loftT)); c.loftT = -1; }
    return;
  }
  if (c.thruT >= 0) {
    c.fireT = -1;
    if (!thru || fire2 || c.thruT >= max) { request(ctx, i, REQ.THRUPASS, aim, barFrac(C, c.thruT)); c.thruT = -1; }
    return;
  }
  if (press) c.fireT = 0;
  else if (fire && c.fireT >= 0) c.fireT += dt;
  if (release && c.fireT >= 0) { request(ctx, i, isTap(C, c.fireT, dt) ? REQ.GKTHROW : REQ.PUNT, aim, 1); c.fireT = -1; }
  else if (c.fireT >= C.holdMax_s) { request(ctx, i, REQ.PUNT, aim, 1); c.fireT = -1; }
  else if (c.fireT < 0 && state.aux.holdT >= ctx.T.gameplay.keeper.holdAutoRelease_s) request(ctx, i, REQ.GKTHROW, aim, 1);
}

/** U9: the charge auto-fires this long after the press (bar full + controls.barHoldFull_s). */
function barMax(C, shot = false) { return ((shot ? C.shotBarTime_s : 0) || (C.barTime_s ?? 0.55)) + (C.barHoldFull_s ?? 0.25); }

/**
 * Pre-U9 controls with the ball (controls.passOnPress false): tap FIRE = pass, hold FIRE = driven kick,
 * SHOOT = charge + release (hold time → power), B = instant lob. Kept for A/B tests and the QA tools.
 */
function legacyWithBall(ctx, state, s, i, p, c, C, dt, aim, mag, fire, press, release, press2, pressS, releaseS, shoot) {
  c.loftT = -1; c.thruT = -1;
  if (pressS) { c.shootT = 0; c.fireT = -1; }
  else if (shoot && c.shootT >= 0) c.shootT += dt;
  if (c.shootT >= 0) {
    if (releaseS || c.shootT >= C.holdMax_s) { driven(ctx, state, i, aim, shootPowerLegacy(C, c.shootT)); c.shootT = -1; return; }
    if (p.act === 'dribble' || p.act === 'run' || p.act === 'idle') p.act = 'windup';
    ctx.ivx[i] *= C.windupSpeedMul; ctx.ivy[i] *= C.windupSpeedMul;
    return;
  }
  if (press) c.fireT = 0;
  else if (fire && c.fireT >= 0) c.fireT += dt;
  if (press2) { request(ctx, i, REQ.LOB, aim, 0.5); c.fireT = -1; return; }
  if (release && c.fireT >= 0) {
    if (isTap(C, c.fireT, dt)) {
      const back = mag > 0 && cos(ctx.stickAng[s] - attackAngle(p.team, state.half)) < -0.5;
      if (back && C.backFireChip) request(ctx, i, REQ.CHIP, attackAngle(p.team, state.half), 0.5);
      else request(ctx, i, REQ.PASS, aim, -1);
    } else driven(ctx, state, i, aim, holdPower(C, c.fireT, dt));
    c.fireT = -1;
  } else if (c.fireT >= C.holdMax_s) { driven(ctx, state, i, aim, 1); c.fireT = -1; }
  if (c.fireT >= 0 && !isTap(C, c.fireT, dt)) {
    if (p.act === 'dribble' || p.act === 'run' || p.act === 'idle') p.act = 'windup';
    ctx.ivx[i] *= C.windupSpeedMul; ctx.ivy[i] *= C.windupSpeedMul;
  }
}

/**
 * fireT counts dt per held tick after the press tick, so the button was down
 * for round(fireT/dt) + 1 ticks; ≤ tapMax_ticks is a tap (U1: threshold in ticks).
 */
function isTap(C, fireT, dt) { return fireT < (C.tapMax_ticks - 0.5) * dt; }
/** Same with an explicit threshold (U4-fix-game: controls.tapNoBall_ticks for tap-switch / hold-slide). */
function isTapN(ticks, t, dt) { return t < (ticks - 0.5) * dt; }

/** U7: SHOOT key power on a set piece: shootMinPower at a tap → 1 with the bar full (U9: barTime_s). */
function shootPower(C, t) {
  const m = C.shootMinPower ?? 0.3;
  return m + (1 - m) * barFrac(C, t, true);
}
/** U7 SHOOT power (legacy controls): shootMinPower at a tap → 1 at holdMax. */
function shootPowerLegacy(C, t) {
  const m = C.shootMinPower ?? 0.3;
  return m + (1 - m) * clamp(t / C.holdMax_s, 0, 1);
}

/** Shot / pass / restart power from the hold time: 0 at the tap threshold → 1 at holdMax. */
function holdPower(C, t, dt) {
  const t0 = (C.tapMax_ticks - 1) * dt;
  return clamp((t - t0) / (C.holdMax_s - t0), 0, 1);
}

/**
 * Held fire with the ball (U1, D-U1-5): a driven kick along `aim` only. A SHOT
 * when the ball is within shotRange_m of the attacked goal centre and the aim
 * ray crosses the goal line within GOAL.halfWidth + shotAimMargin_m of the
 * centre; otherwise a STRONG PASS (REQ.PASS with power ≥ 0 = no auto-target).
 */
function driven(ctx, state, i, aim, pw) {
  request(ctx, i, isShotAim(ctx, state, i, aim) ? REQ.SHOT : REQ.PASS, aim, pw);
}

/** True if a driven kick from player i along `aim` counts as a shot (see driven). */
export function isShotAim(ctx, state, i, aim) {
  const C = ctx.T.gameplay.controls, p = state.players[i], b = state.ball;
  const gy = attackGoalY(p.team, state.half), dy0 = gy - b.y;
  const dx = CX - b.x;
  if (dx * dx + dy0 * dy0 > C.shotRange_m * C.shotRange_m) return false;
  const uy = sin(aim);
  if (uy * dy0 <= 1e-6) return false;
  const xAt = b.x + (cos(aim) * dy0) / uy;
  return abs(xAt - CX) <= GOAL.halfWidth + C.shotAimMargin_m;
}

function request(ctx, i, kind, dir, pow) { ctx.req[i] = kind; ctx.reqDir[i] = dir; ctx.reqPow[i] = pow; ctx.reqTo[i] = -1; }
function requestTo(ctx, i, kind, dir, pow, to) { ctx.req[i] = kind; ctx.reqDir[i] = dir; ctx.reqPow[i] = pow; ctx.reqTo[i] = to; }

/** Throw-in aim: within ±aimSpread of the perpendicular into the pitch. */
function clampAim(state, a) {
  const r = state.restart;
  if (!r || r.kind !== 'throw') return a;
  const perp = r.x < CX ? 0 : Math.PI, lim = 80 * DEG, d = wrapAngle(a - perp);
  return perp + (d > lim ? lim : d < -lim ? -lim : d);
}

/** U73: bar fraction of the free kick shot after t s (kicks.fkShot.barTime_s: slower than the open-play bar, there is time to aim). */
export function fkFrac(FK, t) { return clamp(t / FK.barTime_s, 0, 1); }

/** U73: turn the free kick's aim `a` toward the stick's direction `to`: aimSlow_degps within aimSlow_deg of the goal's centre, else aimFast_degps. */
function turnAim(state, a, to, FK, dt) {
  const r = state.restart, off = abs(wrapAngle(a - atan2(attackGoalY(r.team, state.half) - r.y, CX - r.x)));
  const step = (off < FK.aimSlow_deg * DEG ? FK.aimSlow_degps : FK.aimFast_degps) * DEG * dt, d = wrapAngle(to - a);
  return wrapAngle(a + (d > step ? step : d < -step ? -step : d));
}

/** Default set-piece aim for a taker (rules.js sets ctl.aim with it). */
export function defaultAim(state, team) {
  const r = state.restart, half = state.half;
  if (!r) return attackAngle(team, half);
  const gy = attackGoalY(team, half);
  switch (r.kind) {
    case 'throw': {
      const perp = r.x < CX ? 0 : Math.PI, att = attackAngle(team, half);
      return perp + 0.5 * wrapAngle(att - perp);
    }
    case 'corner': case 'penalty': return atan2(gy - r.y + (gy > 1 ? -11 : 11), CX - r.x);
    case 'freekick': return abs(gy - r.y) < 32 ? atan2(gy - r.y, CX - r.x) : attackAngle(team, half);
    default: return attackAngle(team, half);
  }
}

/**
 * Tap FIRE without the ball (U4-fix-game, D-U4-fix-game-1): switch to the team-mate nearest the
 * ball other than the controlled one (so the next-nearest when we are nearest: every tap visibly
 * does something), not within switching.cooldown_s of the last switch. switching.tapAlways false
 * = the U4 rule (D-U4-game-1): only when he is nearer than us, by fireMargin_m within lungeMax_m.
 */
function tapSwitch(ctx, state, s, i, d) {
  const SW = ctx.AI.switching, b = state.ball, p = state.players[i];
  if (state.ctl[s].switchT < SW.cooldown_s) return;
  // U8 (D-U8-3): every tap switches, to the quickest mate to the ball biased by the stick
  if (SW.tapAlways) { const k = bestMate(ctx, state, s, i, true); if (k >= 0) setControl(state, s, k); return; }
  const j = nearestMate(state, p.team, i, s);
  if (j < 0) return;
  const q = state.players[j], dj = dist(q.x, q.y, b.x, b.y);
  if (dj + (d <= SW.lungeMax_m ? SW.fireMargin_m : 0) < d) setControl(state, s, j);
}

/**
 * U4 (D-U4-game-1) FIRE held to the tap threshold without the ball: slide tackle now, along the
 * stick; with the stick neutral at the ball when it is within switching.lungeMax_m (and not a
 * team-mate's), else along the facing.
 */
function holdTackle(ctx, state, s, i, d, mag) {
  const b = state.ball, p = state.players[i];
  const ourBall = b.owner >= 0 && state.players[b.owner].team === p.team;
  let a = p.face;
  if (mag > 0) a = ctx.stickAng[s];
  else if (!ourBall && d <= ctx.AI.switching.lungeMax_m && d > 1e-6) a = atan2(b.y - p.y, b.x - p.x);
  request(ctx, i, REQ.SLIDE, a, 1);
}

/**
 * Switch candidate score (lower = better) of team-mate j for slot s (U9, D-U9-2, owner: "it is hard to
 * switch to the player closest to the action, above all on counter-attacks").
 *   base       ctx.ttb[j]: his time to the predicted ball path (intercept solver; an opponent's
 *              carrier is extrapolated along his run), as U8
 *   defending  (an opponent has the ball, or it is loose and they touched it last), switching.mode
 *              'action': a mate goal-side of the ball (between it and our goal, depth > 0 m) gains
 *              goalSide_s × (1 − his distance from the ball → goal-centre line / laneWidth_m) and
 *              depth bonus; a mate behind the play (depth < 0) pays behind_sPerM × min(−depth,
 *              behindCap_m) — the chasers a counter-attack leaves behind are what U8 kept giving
 * mode 'ttb' = the U8 score (time to ball only).
 */
function mateScore(ctx, state, s, j, defending, sgn, gx, gy) {
  const SW = ctx.AI.switching, q = state.players[j], b = state.ball;
  let sc = ctx.ttb[j];
  if (defending) {
    const depth = (q.y - b.y) * sgn;
    if (depth < 0) {
      const cap = SW.behindCap_m ?? 25, d = -depth;
      sc += (SW.behind_sPerM ?? 0.06) * (d < cap ? d : cap);
    } else {
      const lane = distToSeg(q.x, q.y, b.x, b.y, gx, gy), w = SW.laneWidth_m ?? 14;
      const k = lane < w ? 1 - lane / w : 0;
      sc -= (SW.goalSide_s ?? 0.6) * k * (depth < 3 ? depth / 3 : 1);
    }
  }
  return sc;
}

/** Is slot s's team defending (opponent ball, or a loose ball the opponents touched last)? */
function isDefending(ctx, state, team) {
  const b = state.ball;
  if (b.owner >= 0) return state.players[b.owner].team !== team;
  if (!(b.lastTeam >= 0 && b.lastTeam !== team)) return false;
  // U54 (D-U54-3): a loose ball one of us reaches first (ctx.ttb) is ours to take, not to defend: the switch
  // goes to the quickest mate to it, not to a goal-side defender (owner: "I try to switch to the mate about to
  // receive it and it gives me another one")
  if (ctx.AI.switching.looseTake_s > 0) {
    let us = 1e9, them = 1e9;
    for (let k = 0; k < NUM_PLAYERS; k++) {
      const q = state.players[k];
      if (q.sentOff) continue;
      if (q.team === team) { if (ctx.ttb[k] < us) us = ctx.ttb[k]; } else if (ctx.ttb[k] < them) them = ctx.ttb[k];
    }
    if (us < them) return false;
  }
  return true;
}

/**
 * The team-mate to switch to (U8 D-U8-3 + U9 D-U9-2): the lowest mateScore; with the stick held
 * (useStick) a mate in the stick direction from the controlled player gains switching.stickBonus_s
 * × cos, and mates behind it (cos < switching.stickMinCos) are only taken when no other is left.
 * Never the controlled player, the keeper, a sent-off / floored player or the other human slot's
 * player (co-op). −1 none.
 */
const _bm = new Float64Array(2);
function bestMate(ctx, state, s, skip, useStick) {
  const SW = ctx.AI.switching, p = state.players[skip], team = p.team, b = state.ball;
  const held = useStick && ctx.stickMag[s] > 0;
  // stick direction through the in-place sincos (same bits as cos / sin; cos(a) / sin(a) here returned
  // boxed doubles, ~0.5 kB/frame in the net loop, U9-fix)
  _bm[0] = ctx.stickAng[s]; sincosAt(_bm, 0);
  const ux = _bm[1], uy = _bm[0];
  const W = SW.stickBonus_s ?? 0.9, minCos = SW.stickMinCos ?? -0.2;
  const action = (SW.mode ?? 'action') === 'action';
  const defending = action && isDefending(ctx, state, team);
  const gy = defendedEnd(team, state.half) === 0 ? 0 : LENGTH, sgn = gy > b.y ? 1 : -1;
  let best = -1, bs = 1e18, any = -1, as = 1e18;
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === skip || q.sentOff || q.act === 'down' || q.act === 'getup' || q.act === 'roll' || otherSlot(state, s, j)) continue;
    let sc = action ? mateScore(ctx, state, s, j, defending, sgn, CX, gy) : ctx.ttb[j];
    if (sc < as) { as = sc; any = j; }
    if (held) {
      const dx = q.x - p.x, dy = q.y - p.y, dd = sqrt(dx * dx + dy * dy);
      const c = dd > 1e-6 ? (dx * ux + dy * uy) / dd : 0;
      if (c < minCos) continue;
      sc -= W * c;
    }
    if (sc < bs) { bs = sc; best = j; }
  }
  return best >= 0 ? best : any;
}

/**
 * U9 (D-U9-3) assisted auto-switch (OPTIONS → SWITCH: ASSISTED; ctl.assist): on the tick the ball
 * comes loose (an opponent passes / shoots, a tackle or a loss knocks it free; not our own pass, whose
 * receiver already got control at the kick), control moves to the best-placed mate (mateScore, no
 * stick) if the stick is not pushed hard (< switching.assistMaxMag), the last switch is older than
 * assistCooldown_s, the controlled player is not within SWITCH_KEEP_M of the ball nor the receiver
 * of our pass, and the mate scores assistMargin_s better than him.
 */
function assistSwitch(ctx, state, s) {
  const c = state.ctl[s], b = state.ball, prev = c.asOwn;
  c.asOwn = b.owner;
  const cur = state.ctrlOf[s];
  if (cur < 0 || state.phase !== 'play' || state.half >= 5 || b.owner >= 0 || prev < 0) return;
  const SW = ctx.AI.switching, p = state.players[cur], team = p.team, aux = state.aux;
  if (aux.passTo >= 0 && state.players[aux.passTo].team === team) return;   // our pass: its receiver is ours already
  if (ctx.stickMag[s] >= (SW.assistMaxMag ?? 0.75) || c.switchT < (SW.assistCooldown_s ?? 0.6)) return;
  if (p.act === 'slide' && SW.neverDuringSlide) return;
  const keep = !(isGK(cur) || p.sentOff || p.act === 'down' || p.act === 'getup' || p.act === 'roll');
  if (keep && dist(p.x, p.y, b.x, b.y) < SWITCH_KEEP_M) return;
  const j = bestMate(ctx, state, s, cur, false);
  if (j < 0) return;
  const defending = isDefending(ctx, state, team);
  const gy = defendedEnd(team, state.half) === 0 ? 0 : LENGTH, sgn = gy > b.y ? 1 : -1;
  const sj = mateScore(ctx, state, s, j, defending, sgn, CX, gy);
  const sc = keep ? mateScore(ctx, state, s, cur, defending, sgn, CX, gy) : 1e9;
  if (sj + (SW.assistMargin_s ?? 0.3) < sc) setControl(state, s, j);
}

/** Team-mate (outfield, on the pitch, not on the floor) nearest the ball, excluding `skip` (and slot s's co-op partner); −1 none. */
function nearestMate(state, team, skip, s = -1) {
  const b = state.ball;
  let best = -1, bd = 1e18;
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === skip || q.sentOff || q.act === 'down' || q.act === 'getup' || q.act === 'roll' || (s >= 0 && otherSlot(state, s, j))) continue;
    const dx = q.x - b.x, dy = q.y - b.y, d2 = dx * dx + dy * dy;
    if (d2 < bd) { bd = d2; best = j; }
  }
  return best;
}

/** FIRE2 / forced: control to the team-mate nearest the ball (other than the current one). */
function switchNearest(ctx, state, s, manual) {
  const cur = state.ctrlOf[s];
  if (manual && state.ctl[s].switchT < ctx.AI.switching.cooldown_s * 0.5) return;
  // U8 (D-U8-3): quickest to the ball (B: with the stick bias; automatic: the stick is ignored)
  const j = bestMate(ctx, state, s, cur, manual);
  if (j >= 0) setControl(state, s, j);
}

/**
 * Automatic control (U3): a set-piece taker of our team, our ball owner (the keeper
 * too, while he holds it), the keeper once he has let go → nearest to the ball.
 * Nothing else (no following the ball while defending). ai.switching.auto = true
 * restores the U1 follow (autoSwitchLegacy).
 */
function autoSwitch(ctx, state, s) {
  if (state.half >= 5) return;          // knockout shootout: rules.js gives the taker / the keeper
  if (ctx.AI.switching.auto) { autoSwitchLegacy(ctx, state, s); return; }
  const b = state.ball, cur = state.ctrlOf[s], p = state.players[cur], team = p.team;
  if (state.phase !== 'play') {
    const r = state.restart;
    // U8 co-op: the taker / carrier the other slot controls stays his
    if (r && r.team === team && r.takerId >= 0) { if (r.takerId !== cur && !otherSlot(state, s, r.takerId)) setControl(state, s, r.takerId); }
    else if (isGK(cur) && !(b.owner === cur) && !state.ctl[s].gk) switchNearest(ctx, state, s, false);   // U11: not a selected keeper
    return;
  }
  if (b.owner >= 0 && state.players[b.owner].team === team) {
    if (b.owner !== cur && !otherSlot(state, s, b.owner)) setControl(state, s, b.owner);
    return;
  }
  if (b.owner < 0 && ctx.AI.switching.looseTake_s > 0 && !state.ctl[s].gk) looseHandOver(ctx, state, s, cur);
  // the keeper is only controlled while he holds the ball (after his throw / punt, or a
  // restart he took): to the team-mate nearest the ball once the kick's gesture window is over
  if ((isGK(cur) && !state.ctl[s].gk && !(b.flags & BALL_FLAGS.HELD && b.owner === cur) && !(b.at.kicker === cur && b.at.t < (ctx.T.gameplay.aftertouch.gesture_s ?? 0))) || p.sentOff) {
    switchNearest(ctx, state, s, false);
  }
}

/**
 * U54 (D-U54-3, owner: "I should always control at least the player who gets the ball or is about to"):
 * a loose ball (after a clearance, a deflection, a header, an opponent's pass) that one of our team-mates
 * will reach first (ctx.ttb below every opponent's) within switching.looseTake_s goes to him at once, so a
 * CPU team-mate no longer heads / volleys / passes it on his own before the user can switch to him.
 * Not when the controlled player is that quick himself (within looseMargin_s), is in a slide / header /
 * dive / on the floor, is still steering his own kick (aftertouch gesture window), is the receiver of our
 * pass, can reach the ball with a diving header, or got control less than looseHold_s ago.
 */
function looseHandOver(ctx, state, s, cur) {
  const SW = ctx.AI.switching, b = state.ball, p = state.players[cur], team = p.team;
  if (b.flags & BALL_FLAGS.HELD) return;
  if (p.act === 'slide' || p.act === 'header' || p.act === 'dive' || p.act === 'kick') return;
  if (b.at.kicker === cur && b.at.t < (ctx.T.gameplay.aftertouch.gesture_s ?? 0)) return;
  if (state.aux.passTo === cur && b.lastTeam === team) return;     // our pass to him: he stays the receiver
  if (diveHeadTarget(ctx, state, cur) >= 0) return;                // the ball passes within his diving header
  if (state.ctl[s].switchT < (SW.looseHold_s ?? 0.6)) return;     // no A → B → A: a just-switched player keeps it a moment
  let j = -1, tj = 1e9, to = 1e9;
  const kid = state.aux.kickT < (SW.looseKickGap_s ?? 0.4) ? state.aux.kickId : -1;   // who just kicked it: not "about to win it"
  for (let k = 0; k < NUM_PLAYERS; k++) {
    const q = state.players[k];
    if (q.sentOff || k === kid) continue;
    const t = ctx.ttb[k];
    if (q.team !== team) { if (t < to) to = t; continue; }
    if (k === cur || isGK(k) || q.act === 'down' || q.act === 'getup' || q.act === 'roll' || otherSlot(state, s, k)) continue;
    if (t < tj) { tj = t; j = k; }
  }
  if (j < 0 || tj > SW.looseTake_s || tj >= to) return;
  const down = isGK(cur) || p.sentOff || p.act === 'down' || p.act === 'getup' || p.act === 'roll';
  if (!down && ctx.ttb[cur] <= tj + (SW.looseMargin_s ?? 0.15)) return;
  setControl(state, s, j);
}

/** U1 automatic control (owner, keeper with the ball, set-piece taker, min time-to-ball). */
function autoSwitchLegacy(ctx, state, s) {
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
  if (p.act === 'slide' && ctx.AI.switching.neverDuringSlide) return;
  // our pass in flight (U1-fix-game, D-U1-fix-1): the slot stays on the kicker while the
  // aftertouch gesture window is open (the stick still bends / lifts the kick), then moves
  // to the intended receiver. Switching at the kick made every arrow pressed to steer the
  // receiver a ±90° gesture that curled the pass away from him (2.8–6.9 m off target).
  const rc = state.aux.passTo;
  if (b.owner < 0 && rc >= 0 && rc !== cur && b.at.kicker === cur && state.players[rc].team === team &&
      ctx.AI.switching.toReceiverAfterPass) {
    if (b.at.t < (ctx.T.gameplay.aftertouch.gesture_s ?? 0)) return;
    setControl(state, s, rc);
    return;
  }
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
  const curT = leaveGK || p.act === 'down' || p.act === 'getup' || p.act === 'roll' ? 1e9 : ctx.ttb[cur];
  if (curT < 1e9 && dist(p.x, p.y, b.x, b.y) < SWITCH_KEEP_M) return;
  if (leaveGK || (curT - bt > SWITCH_MARGIN_S && state.ctl[s].switchT >= ctx.AI.switching.hysteresis_s)) setControl(state, s, best);
}

/** Manual switch: the quickest-to-ball team-mate other than the current player. */
function manualSwitch(ctx, state, s) {
  if (state.half >= 5) return;          // knockout shootout: no switching
  const cur = state.ctrlOf[s], team = state.players[cur].team;
  let best = -1, bt = 1e9;
  for (let j = team * 11 + 1; j < team * 11 + 11; j++) {
    if (j === cur || state.players[j].sentOff) continue;
    if (ctx.ttb[j] < bt) { bt = ctx.ttb[j]; best = j; }
  }
  if (best >= 0) setControl(state, s, best);
}

