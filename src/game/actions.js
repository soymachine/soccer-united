// actions.js — what players do to the ball (SYNTHESIS §3.1–§3.3, §4.8 steps 4
// and 6): kicks (pass with the targeting cone, shot with goal assist, chip,
// lob/cross, clearance, keeper throw/punt, throw-in and every set-piece kick),
// the dribble spring, slide tackles and fouls, headers/volleys, keeper dives,
// saves and catches, and possession (trap, dribble loss, auto-steal).
//
// Requests come from control.js (humans) and ai/* (CPU) as intents on the sim
// context: ctx.req[i] (REQ kind), ctx.reqDir[i] (aim angle, rad),
// ctx.reqPow[i] (0..1, or −1 = tap) and ctx.reqTo[i] (receiver, −1 = choose,
// −2 = AI cross into the box). They are executed in player index order.
//
// Deterministic: dmath + the match PRNG (state.rngState) only, consumed in a
// fixed order. Allocation-free except event records.

import { kickBall } from '../engine/physics/ball.js';
import { rand } from '../engine/math/prng.js';
import { BALL_FLAGS, AT_NEVER } from './state.js';
import { CX, GOAL, LENGTH, WIDTH, defendedEnd, attackedEnd, inPenaltyBox, objInPenaltyBox, penaltySpot } from './pitch.js';
import { emit } from './events.js';
import { levelOf } from './ai/util.js';
import { rollV0ForArrival, rollV0ForTime, solveLoft } from './kickplan.js';
import { pow as dpow } from '../engine/math/dmath.js';
import { STEP as PATH_STEP, SAMPLES as PATH_SAMPLES } from './ai/intercept.js';
import {
  REQ, cos, sin, atan2, wrapAngle, DEG, sqrt, abs, clamp, lerp, lerp2, dist, distToSeg, isScripted, isBusy, isFloored,
  attackGoalY, attackAngle, isGK, setControl, slotFor, planSpeed, sincosAt, RESTART_LOFT, RESTART_THRU, RESTART_SHOT
} from './common.js';
import { GD, aimTouch, bodyMul, shielding } from './duel.js';   // U92
import { skillDribble, stepSkill, coolSkill, skillStealMul, skillDuel } from './skills.js';   // U16/R1 dribbling moves

const HELD = BALL_FLAGS.HELD;
const TAN12 = 0.21255656167002213;          // tan(12°), shot goal-assist cone
const KICK_ACT_S = 0.25;                     // 'kick' act duration (follow-through)
const AT_G_CLEAR = 16;                         // U72: aux.atG flag of a human A pass (control.js AT_G_CLEAR)
const KICKER_IGNORE_S = 0.25;                // the kicker cannot touch the ball again for this long
const _ps = new Float64Array(4);             // scratch (penalty spot, open-goal target)
const _sc = new Float64Array(2);             // sincosAt register (per-tick paths: no boxed doubles)

// ---------------------------------------------------------------------------
// Kicks
// ---------------------------------------------------------------------------

/**
 * Launch the ball from player i. Clears possession/HELD, records the touch,
 * opens the aftertouch window (human kickers: their slot may bend it), marks
 * shots for the statistics, ends a set piece (ctx.taken) and emits 'kick'.
 */
export function kick(ctx, state, i, vx, vy, vz, type, power, atMult = 1) {
  const b = state.ball, p = state.players[i], aux = state.aux, BP = ctx.BP;
  b.flags &= ~HELD;
  b.owner = -1;
  // U6 (D-U6-game-5): ball physics options / retune. A lofted kick aimed at a spot (CPU long ball,
  // cross, through ball: power < 0) already solved its flight with the live gravity; every other
  // kick is scaled: × speedMul, and a free lofted one (vz ≥ loftVz) × loftK (same path, sooner)
  if (!(power < 0 && (type === 'lob' || type === 'cross' || type === 'chip'))) {
    let m = BP.speedMul;
    if (vz >= BP.loftVz) { vz *= BP.loftK; m *= BP.loftK; }
    vx *= m; vy *= m;
  }
  kickBall(b, vx, vy, vz, atMult, i);
  b.lastTouch = i; b.lastTeam = p.team;
  aux.kickId = i; aux.kickT = 0; aux.passTo = -1; aux.shot = 0;
  aux.noDirect = type === 'throwin' || (aux.indir && state.phase === 'freekick') ? i + 1 : 0;   // U78: an indirect free kick
  if (aux.bpRule) bpMark(state, i, type);   // U21: back-pass rule (setup.rules.backPass)
  ctx.kickBy = i;
  // U5 (D-U5-design-4): positions frozen at the kick; a kick (header, volley, first-time pass) by a
  // team-mate frozen offside is itself the offence (ctx.offHit, rules.offsideCheck), not a new snapshot
  if (aux.offRule) {
    if (aux.offMask && p.team === aux.offTeam && ((aux.offMask >> (i - p.team * 11)) & 1)) ctx.offHit = i;
    else offsideSnapshot(state, i, ctx.T.gameplay.offside?.tolerance_m ?? 0.3);
  }
  // shot statistics: a shot-type kick heading at the mouth (±2 m) within 40 m
  if (type === 'shot' || type === 'volley' || type === 'header' || type === 'penalty') {
    const gy = attackGoalY(p.team, state.half), dy = gy - b.y;
    if (vy * dy > 0 && abs(dy) < 40) {
      const xAt = b.x + (vx * dy) / vy;
      if (abs(xAt - CX) < GOAL.halfWidth + 2) {
        aux.shot = p.team + 1;
        if (p.team === 0) { aux.shots0++; aux.dry0 = 0; } else { aux.shots1++; aux.dry1 = 0; }
      }
    }
  }
  p.act = 'kick'; p.actT = 0;
  // U1 aftertouch gestures (control.js gesture): the kicker's stick direction now is the
  // reference a gesture must change from; lob permission is granted by the caller (lobOk)
  aux.atG = 0; aux.atRef = -1;
  if (p.ctrl >= 0) { state.ctl[p.ctrl].atKicker = i; if (ctx.stickK) aux.atRef = ctx.stickK[p.ctrl]; }
  if (state.phase !== 'play') ctx.taken = 1;
  ctx.kickEv = emit(ctx.events, state.tick, 'kick', 'by', i, 'team', p.team, 'type', type, 'power', power, 'to', -1);
}

/**
 * U21 (E-ENG, MANAGER-EVENTS.md §4.2): back-pass rule. A deliberate foot kick by an outfield player —
 * every kick type but a shot / volley / header / penalty (a shot at goal, a header) and a throw-in or
 * keeper throw (hands) — bans his keeper from handling that ball (aux.bpBan = team + 1, bpBy = kicker);
 * any other kick lifts the ban. Only called with aux.bpRule.
 */
function bpMark(state, i, type) {
  const aux = state.aux;
  aux.bpT = 0;
  if (isGK(i) || type === 'shot' || type === 'volley' || type === 'header' || type === 'penalty' || type === 'throwin' || type === 'gkthrow') { aux.bpBan = 0; aux.bpBy = -1; return; }
  aux.bpBan = state.players[i].team + 1; aux.bpBy = i;
}

/**
 * U21: may team t's keeper NOT take the current ball in his hands (back-pass rule)? The ban of the last
 * deliberate foot kick holds while the ball's last touch is that kicker or the keeper himself (a touch
 * by anyone else — an opponent, a team-mate's deflection — lifts it). False when the rule is off.
 */
export function bpBanned(state, t) {
  const aux = state.aux;
  if (!aux.bpRule || aux.bpBan !== t + 1) return false;
  const lt = state.ball.lastTouch;
  return lt === aux.bpBy || lt === t * 11;
}

/**
 * U5c-game (D-U5c-game-1): a CPU curled shot is aimed outside the post and bent back in by its spin
 * (ai/util.js curlAimR, ≤ ai.carrier.curlMaxBend_m), so kick()'s straight-line test (mouth ± 2 m)
 * missed most of them: ~5 CPU shots a match were never counted (nor reset the shot urgency, nor
 * armed the shot-block rule). Counted here when the straight line crosses within the mouth ± 2 m +
 * the maximum bend and the spin bends it back toward the goal. Called once, right after the spin is set.
 */
function curledShotStat(ctx, state, i) {
  const b = state.ball, p = state.players[i], aux = state.aux;
  if (aux.shot !== 0 || b.spin === 0 || b.vy === 0) return;
  const gy = attackGoalY(p.team, state.half), dy = gy - b.y;
  if (b.vy * dy <= 0 || abs(dy) >= 40) return;
  const off = b.x + (b.vx * dy) / b.vy - CX;
  if (abs(off) >= GOAL.halfWidth + 2 + ctx.AI.carrier.curlMaxBend_m) return;
  // positive spin curls toward the kicker's left; the bend must point back at the middle of the mouth
  if ((b.spin > 0 ? 1 : -1) * (dy > 0 ? 1 : -1) * (off > 0 ? 1 : -1) >= 0) return;
  aux.shot = p.team + 1;
  if (p.team === 0) { aux.shots0++; aux.dry0 = 0; } else { aux.shots1++; aux.dry1 = 0; }
}

/**
 * Offside positions frozen at a kick by player i (U5, D-U5-design-4; docs/design/tactics.md §4.1):
 * team-mates (not sent off, not the kicker) in the opponents' half, beyond the ball and beyond
 * the second-last opponent (keeper counts) by more than tol go to aux.offMask (bit = index −
 * 11·team). Throw-ins, goal kicks and corners are exempt (mask cleared). Deterministic, no allocation.
 */
export function offsideSnapshot(state, i, tol) {
  const aux = state.aux, p = state.players[i], t = p.team, ph = state.phase;
  aux.offMask = 0; aux.offTeam = -1; aux.offBy = -1;
  if (ph === 'throw' || ph === 'goalkick' || ph === 'corner') return 0;
  const half = state.half, sgn = attackedEnd(t, half) === 1 ? 1 : -1, og = sgn > 0 ? 0 : LENGTH;
  // deepest and second deepest opponents (depth from t's own goal line)
  let d1 = -1e9, d2 = -1e9;
  for (let j = (1 - t) * 11; j < (1 - t) * 11 + 11; j++) {
    const q = state.players[j];
    if (q.sentOff) continue;
    const d = (q.y - og) * sgn;
    if (d > d1) { d2 = d1; d1 = d; } else if (d > d2) d2 = d;
  }
  const bd = (state.ball.y - og) * sgn, half2 = LENGTH / 2;
  let mask = 0;
  for (let j = t * 11; j < t * 11 + 11; j++) {
    if (j === i) continue;
    const q = state.players[j];
    if (q.sentOff) continue;
    const d = (q.y - og) * sgn;
    if (d > half2 && d > bd + tol && d > d2 + tol) mask |= 1 << (j - t * 11);
  }
  if (mask) { aux.offMask = mask; aux.offTeam = t; aux.offBy = i; }
  return mask;
}

/** U5 (D-U5-design-10): team `from` lost the ball now (counter-press / counter windows). */
function noteLoss(state, from) {
  if (from === 0) state.aux.lossT0 = state.tick; else if (from === 1) state.aux.lossT1 = state.tick;
}

/** Kick along an angle with horizontal speed v and vertical speed vz. */
export function kickAlong(ctx, state, i, ang, v, vz, type, power, atMult = 1) {
  kick(ctx, state, i, cos(ang) * v, sin(ang) * v, vz, type, power, atMult);
}

/**
 * Pass scorer (§3.1): best team-mate inside ±cone of `ang`, between passMin
 * and maxDist: score = ang/cone + dist/40·w.dist + risk·w.risk − fwd·w.fwd
 * (lowest wins). risk = how close the nearest opponent is to the pass line
 * (1 at 0 m, 0 beyond 3 m); fwd = progress toward the attacked goal / 40.
 * Keepers are never chosen. Returns the player index or −1.
 */
export function choosePass(ctx, state, i, ang, coneDeg, maxDist) {
  const C = ctx.T.gameplay.controls, w = C.passScore, p = state.players[i];
  const sgn = attackedEnd(p.team, state.half) === 1 ? 1 : -1;
  const cone = coneDeg * DEG;
  let best = -1, bestS = 1e9;
  for (let j = 0; j < state.players.length; j++) {
    const q = state.players[j];
    if (j === i || q.team !== p.team || q.sentOff || isGK(j) || isScripted(q.act)) continue;
    const dx = q.x - p.x, dy = q.y - p.y, d = sqrt(dx * dx + dy * dy);
    if (d < C.passMin_m || d > maxDist) continue;
    const da = abs(wrapAngle(atan2(dy, dx) - ang));
    if (da > cone) continue;
    let risk = 0;
    for (let k = 0; k < state.players.length; k++) {
      const o = state.players[k];
      if (o.team === p.team || o.sentOff) continue;
      const r = 1 - distToSeg(o.x, o.y, p.x, p.y, q.x, q.y) / 3;
      if (r > risk) risk = r;
    }
    const s = da / cone + (d / 40) * w.dist + risk * w.risk - ((dy * sgn) / 40) * w.fwd;
    if (s < bestS) { bestS = s; best = j; }
  }
  return best;
}

/**
 * Ground pass to team-mate j, leading him by his velocity:
 * v0 = clamp(v0PerM·d + v0Base, v0Min, v0Max) (§3.2; humans use the faster
 * kicks.pass.human table, B2-fix-game). Human passers hand
 * control to the receiver. Optional speed range / vz override (throw-ins).
 */
export function passToPlayer(ctx, state, i, j, type = 'pass', vMin = 0, vMax = 0, vz = 0) {
  const p = state.players[i], q = state.players[j], b = state.ball, K = passTable(ctx, p);
  const lo = vMin || K.v0Min_mps, hi = vMax || K.v0Max_mps;
  let tx = q.x, ty = q.y, v0 = lo;
  // U7 (owner: "the short pass does not go toward the nearest mate, he cannot reach it"): a human
  // pass hands control to the receiver at the kick, so his CPU run is not continued — the human
  // table leads him by `lead` (0 = to his feet; he then runs onto the ball line, control.js)
  const lead = K.lead ?? 1;
  // U9 (D-U9-1): a human short pass arrives at kicks.pass.human.arrive_mps (rolling model, the live ball)
  const arrive = type === 'pass' && !vMin && !vMax && K.arrive_mps > 0 ? K.arrive_mps : 0;
  for (let it = 0; it < 2; it++) {         // lead the receiver (two fixed-point iterations)
    const d = dist(b.x, b.y, tx, ty);
    v0 = arrive > 0 ? clamp(rollV0ForArrival(ctx.BP, d, arrive) / ctx.BP.speedMul, lo, hi) : clamp(K.v0PerM * d + K.v0Base_mps, lo, hi);
    const t = (d / (0.75 * v0)) * lead;
    tx = clamp(q.x + q.vx * t, 1, WIDTH - 1); ty = q.y + q.vy * t;   // U1: was clamp(…, 1, 67)
  }
  if (arrive > 0 && K.shift_m > 0) { openLane(state, i, K, tx, ty, _ln); tx = _ln[0]; ty = _ln[1]; }   // U72
  // CPU pass error (ai level.passSigma_deg, drawn by the AI into ctx.reqErr)
  const err = p.ctrl < 0 && ctx.reqErr ? ctx.reqErr[i] : 0;
  kickAlong(ctx, state, i, atan2(ty - b.y, tx - b.x) + err, v0, vz, type, -1);
  state.aux.passTo = j;
  // a human passer's control moves to j once the aftertouch gesture window closes (control.js autoSwitch)
}

/**
 * U5-fix-game (D-U5-fix-game-2): CPU ball over the top — lofted along `ang` to land d metres
 * away (in the space behind the opponents' line) for team-mate j: flight time
 * t = clamp(d / ai.utility.throughFlight_mps, throughT_s), vz = g·t/2, vxy = throughLand·d/t (it lands
 * short and runs on into the space);
 * j is the intended receiver (aux.passTo → RECEIVE).
 */
function throughBall(ctx, state, i, j, ang, d) {
  const U = ctx.AI.utility, tf = d / U.throughFlight_mps, err = ctx.reqErr ? ctx.reqErr[i] : 0;
  if (U.throughLoft > 0) {
    // U6: under a stronger gravity: same flight time (aimedLoft 'timing') or same path, aimVK faster
    const t = (tf < U.throughT_s[0] ? U.throughT_s[0] : tf > U.throughT_s[1] ? U.throughT_s[1] : tf) / ctx.BP.aimVK;
    kickAlong(ctx, state, i, ang + err, (d * U.throughLand) / t, 0.5 * ctx.BP.g * t, 'lob', -1);
  } else {
    const K = passTable(ctx, state.players[i]);
    kickAlong(ctx, state, i, ang + err, clamp(K.v0PerM * d + K.v0Base_mps, K.v0Min_mps, K.v0Max_mps) * (U.throughSpeedMul ?? 1), 0, 'pass', -1);
  }
  state.aux.passTo = j;
}

/**
 * U1 tap pass target (D-U1-5): the NEAREST team-mate inside ±passCone_deg of
 * `ang` (score d·(1 + tapAngW·angle/cone)·(1 + tapRiskW·blocked), passMin_m..passMax_m);
 * if the cone is empty, the best (same risk-weighted distance) team-mate within
 * ±tapFallbackCone_deg of `ang` and tapFallbackMax_m (tapFallbackBackMax_m when he
 * is more than 90° off the stick). blocked = an opponent within tapRiskLane_m of
 * the pass line (U1-fix-game, D-U1-fix-2: 15 % of taps went > 90° back, up to
 * 30 m, and 43 % never reached a team-mate). Keepers and scripted (down/sliding)
 * players are skipped. −1 if nobody qualifies.
 */
export function tapTarget(ctx, state, i, ang) {
  const C = ctx.T.gameplay.controls, p = state.players[i], cone = C.passCone_deg * DEG;
  const fbCone = C.tapFallbackCone_deg * DEG, riskW = C.tapRiskW;
  let best = -1, bestS = 1e9, near = -1, nearS = 1e9;
  for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === i || q.sentOff || isScripted(q.act)) continue;
    const dx = q.x - p.x, dy = q.y - p.y, d = sqrt(dx * dx + dy * dy);
    if (d < C.passMin_m || d > C.passMax_m) continue;
    const da = abs(wrapAngle(atan2(dy, dx) - ang));
    if (da > fbCone) continue;
    const risk = laneBlocked(C, state, p, dx, dy, d) ? 1 + riskW : 1;
    if (da > cone) {
      if (d > (da > 0.5 * Math.PI ? C.tapFallbackBackMax_m : C.tapFallbackMax_m)) continue;
      const sc = d * risk;
      if (sc < nearS) { nearS = sc; near = j; }
      continue;
    }
    const sc = d * (1 + (C.tapAngW * da) / cone) * risk;
    if (sc < bestS) { bestS = sc; best = j; }
  }
  return best >= 0 || C.tapFallback === false ? best : near;   // U9: tapFallback false = the cone only
}

/** An opponent of p within tapRiskLane_m of the segment p → p + (dx, dy) (between 10 % and 95 % of it). */
function laneBlocked(C, state, p, dx, dy, d) {
  const o0 = (1 - p.team) * 11, ux = dx / d, uy = dy / d, w = C.tapRiskLane_m;
  for (let k = o0; k < o0 + 11; k++) {
    const o = state.players[k];
    if (o.sentOff) continue;
    const ox = o.x - p.x, oy = o.y - p.y, al = ox * ux + oy * uy;
    if (al < 0.1 * d || al > 0.95 * d) continue;
    const pe = ox * uy - oy * ux;
    if (pe < w && pe > -w) return true;
  }
  return false;
}

/**
 * U1 strong pass (held fire away from goal, D-U1-5): a driven ground ball
 * exactly along `ang`, speed lerp(kicks.strongPass.vxy_mps, pw), vz
 * lerp(kicks.strongPass.vz_mps, pw). No auto-target; the team-mate nearest
 * the line (within strongReceiverCone_deg, ahead) is marked as the receiver
 * (aux.passTo, and the human's control moves to him). Lob-able by gesture.
 */
export function strongPass(ctx, state, i, ang, pw, vz = -1) {
  const K = ctx.T.gameplay.kicks.strongPass, C = ctx.T.gameplay.controls, p = state.players[i];
  kickAlong(ctx, state, i, ang, lerp2(K.vxy_mps, pw), vz >= 0 ? vz : lerp2(K.vz_mps, pw), 'pass', pw);
  lobOk(state);
  const cone = C.strongReceiverCone_deg * DEG, b = state.ball;
  // U6-fix (D-U6-fix-game-2): cone 12° → 22.5° (half an 8-way key sector); among the mates in the
  // cone the one nearest the LINE wins (lateral offset + a quarter of the distance), not the nearest man
  let best = -1, bd = 1e9;
  for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === i || q.sentOff || isScripted(q.act)) continue;
    const dx = q.x - b.x, dy = q.y - b.y, d = sqrt(dx * dx + dy * dy);
    if (d < C.passMin_m || d > C.passMax_m * 1.5) continue;
    const da = abs(wrapAngle(atan2(dy, dx) - ang));
    if (da > cone) continue;
    const score = d * sin(da) + 0.25 * d;
    if (score < bd) { bd = score; best = j; }
  }
  if (best >= 0) state.aux.passTo = best;   // control moves to him after the gesture window (control.js autoSwitch)
}

/** The last (human) kick may be lobbed by the opposite-direction gesture (control.js). */
function lobOk(state) { state.aux.atG |= 1; }

/** Pass speed table for player p: kicks.pass, or kicks.pass.human for a human passer. */
function passTable(ctx, p) {
  const K = ctx.T.gameplay.kicks.pass;
  return p.ctrl >= 0 && K.human ? K.human : K;
}

/**
 * Shot direction with goal assist for human shooters (§3.2: ±12° within 30 m): if the aim ray
 * crosses the goal line within halfWidth + tan12°·dist of the centre, it is
 * pulled inside the posts (0.5 m in).
 */
export function assistedAim(ctx, state, i, ang) {
  const S = ctx.T.gameplay.kicks.shot, p = state.players[i], b = state.ball;
  if (p.ctrl < 0) return ang;                      // assist is for humans; the CPU aims with level.aimSigma
  const gy = attackGoalY(p.team, state.half), dy0 = gy - b.y;
  const d = dist(b.x, b.y, CX, gy);
  if (d > S.goalAssistRange_m) return ang;
  const dx = cos(ang), dy = sin(ang);
  if (dy * dy0 <= 1e-6) return ang;
  const xAt = b.x + (dx * dy0) / dy;
  if (abs(xAt - CX) > GOAL.halfWidth + TAN12 * d) return ang;
  let tx = clamp(xAt, CX - GOAL.halfWidth + 0.5, CX + GOAL.halfWidth - 0.5);
  // away from the keeper (B3-fix-game): a shot aimed within assistAway_m of the defending
  // keeper's x is nudged by assistAway_m toward the wider side of the mouth, so a roughly aimed
  // shot goes for the gap instead of into his hands (with the keeper no longer over-diving,
  // the scripted human's centre shots scored 0.1–0.2 goals per match)
  const k = state.players[(1 - p.team) * 11];
  if (S.assistAway_m && abs(tx - k.x) < S.assistAway_m) {
    const lg = k.x - (CX - GOAL.halfWidth), rg = CX + GOAL.halfWidth - k.x;
    tx = clamp(rg >= lg ? k.x + S.assistAway_m : k.x - S.assistAway_m, CX - GOAL.halfWidth + 0.5, CX + GOAL.halfWidth - 0.5);
  }
  return atan2(dy0, tx - b.x);
}

/** Shot with power p ∈ [0,1] (§3.2): vxy 18→32 × (0.8 + 0.04·shooting), vz 1.5→4. */
export function shoot(ctx, state, i, ang, pw, type = 'shot', atMult = 1, vxyO = -1, vzO = -1) {
  const S = ctx.T.gameplay.kicks.shot, p = state.players[i];
  const X = S.still !== undefined && S.still !== null && (type === 'penalty' || state.phase === 'freekick') ? S.still : S;   // U89: a dead ball keeps the power it had
  let v = (vxyO >= 0 ? vxyO : lerp2(S.vxy_mps, pw)) * (X.attrBase + X.attrPerPoint * p.attr.shooting) * (type === 'penalty' ? 1 : X.powerMul ?? 1);   // U57: powerMul (not penalties: 20/20 corner penalties scored with it)
  if (X === S && type !== 'penalty') v = topShot(S, v);
  let a = assistedAim(ctx, state, i, ang);
  // human shot spread (B3-fix-game): σ = lerp(humanSpread_deg, power) × (spreadAttrBase −
  // spreadAttrPerPoint·shooting), one draw, after the goal assist. A hard shot inside the post
  // is no longer certain, so the critic's 100 % cells (same input → goal on every seed) are gone;
  // the CPU has its own aim noise (ai/carrier.js aimNoise)
  if (p.ctrl >= 0 && S.humanSpread_deg) {
    const sg = lerp2(S.humanSpread_deg, pw) * (S.spreadAttrBase - S.spreadAttrPerPoint * p.attr.shooting) * DEG;
    a += (rand(state) + rand(state) + rand(state) - 1.5) * 2 * sg;
  }
  kickAlong(ctx, state, i, a, v, vzO >= 0 ? vzO : lerp2(S.vz_mps, pw), type, pw, atMult);
}

/** U96 (D-U96-1): the hardest shots are held back: over top.from_mps only top.keep of the excess stays. */
export function topShot(S, v) { const K = S.top; return K && v > K.from_mps ? K.from_mps + (v - K.from_mps) * K.keep : v; }

/** Lofted ball to a point with launch vz: flight time 2·vz/g, vxy = d/t (×1.08 for drag). */
export function loftTo(ctx, state, i, tx, ty, vz, vMin, vMax, type) {
  const cross = type === 'cross';   // U6-fix: crosses have their own blend (ball.aimedLoftCross)
  const b = state.ball, g = ctx.BP.g, k = cross ? ctx.BP.aimVKc : ctx.BP.aimVK;   // U6: same time (vz × g/gRef) or same path (× loftK); 1 at gravityRef
  vz *= cross ? ctx.BP.aimVzKc : ctx.BP.aimVzK; vMin *= k; vMax *= k;
  const d = dist(b.x, b.y, tx, ty), t = (2 * vz) / g;
  kickAlong(ctx, state, i, atan2(ty - b.y, tx - b.x), clamp((d / t) * 1.08, vMin, vMax), vz, type, -1);
}

/**
 * Long ball (CPU direct play, B2-fix-game): lofted at kicks.long.vz to where
 * team-mate j will be after the flight (his velocity × flight time),
 * with the CPU pass aim error. passTo = j.
 */
export function longBall(ctx, state, i, j) {
  const L = ctx.T.gameplay.kicks.long, q = state.players[j], b = state.ball;
  if (j < 0 || q.sentOff) return;
  const k = ctx.BP.aimVK, vz = L.vz_mps * ctx.BP.aimVzK, t = (2 * vz) / ctx.BP.g;   // U6: same time or same path (see loftTo)
  const tx = clamp(q.x + q.vx * t * L.lead, 2, WIDTH - 2),   // U1: was 66
    ty = q.y + q.vy * t * L.lead;
  const err = state.players[i].ctrl < 0 && ctx.reqErr ? ctx.reqErr[i] : 0;
  const d = dist(b.x, b.y, tx, ty);
  kickAlong(ctx, state, i, atan2(ty - b.y, tx - b.x) + err, clamp((d / t) * 1.08, L.vxy_mps[0] * k, L.vxy_mps[1] * k), vz, 'lob', -1);
  state.aux.passTo = j;
}

/** AI cross / corner delivery: toward the penalty spot of the attacked end ± spread. */
export function crossIntoBox(ctx, state, i, vz) {
  const M = ctx.T.gameplay.match, p = state.players[i];
  penaltySpot(attackedEnd(p.team, state.half), _ps);
  const off = (rand(state) - 0.5) * 2 * M.cornerSpotSpread_m;
  const deep = (rand(state) - 0.3) * 4 * (attackedEnd(p.team, state.half) === 1 ? 1 : -1);
  loftTo(ctx, state, i, _ps[0] + off, _ps[1] + deep, vz, 10, 26, 'cross');
}

// ---------------------------------------------------------------------------
// U9 (D-U9-1, owner round 9): human charge-bar kicks. f = bar fraction 0..1 (control.js barFrac).
// ---------------------------------------------------------------------------
/** The bar mapping is on (controls.passOnPress, the default; false = the U7 hold-power controls). */
function barOn(C) { return C.passOnPress !== false; }

/** f^e on [0, 1] (bar elevation curves; exact for e = 1, 2). */
function curve(f, e) {
  if (!(f > 0)) return 0;
  if (f >= 1) return 1;
  return e === 1 ? f : e === 2 ? f * f : e === 1.5 ? f * sqrt(f) : dpow(f, e);
}

/** Elevation (launch vz, m/s) of a SHOOT-bar kick: kicks.shotBar.vz_mps over f^vzExp (low at the start, very high at the end). */
export function barVz(ctx, f) {
  const B = ctx.T.gameplay.kicks.shotBar;
  return lerp2(B.vz_mps, curve(f, B.vzExp ?? 1.5));
}

/** SHOOT bar shot (owner: "start = low ground shot, end = very high shot"): speed kicks.shotBar.vxy_mps and elevation by f. */
export function barShot(ctx, state, i, ang, f) {
  const B = ctx.T.gameplay.kicks.shotBar;
  shoot(ctx, state, i, ang, f, 'shot', 1, lerp2(B.vxy_mps, f), barVz(ctx, f));
  state.aux.atG |= 8;   // control.AT_G_HOLD: the aim held at the release is not aftertouch
}

/** SHOOT bar away from goal: a driven ball along the stick (strong pass speeds), with the shot bar's elevation. */
export function barDrive(ctx, state, i, ang, f) {
  strongPass(ctx, state, i, ang, f, barVz(ctx, f));
  state.aux.atG |= 8;   // control.AT_G_HOLD
}

const _lp = new Float64Array(2);
/**
 * B: lofted pass. The bar sets the landing distance d = kicks.loftPass.dist_m over f. The receiver is
 * the team-mate within ±cone_deg of the stick whose distance is nearest d (within snap_m of it); the
 * ball lands ahead of him (his run × flight time × lead, + ahead_m along the pass) and is solved on
 * the live ball (kickplan.solveLoft: gravity, drag) with launch vz = vz_mps over f. Nobody → pure
 * direction + distance (the mate nearest the landing point still becomes the receiver: lobReceiver).
 */
export function loftPass(ctx, state, i, ang, f) {
  const L = ctx.T.gameplay.kicks.loftPass, p = state.players[i], b = state.ball, BP = ctx.BP;
  // U24 (D-U24-5): free B = the U23 driven lob along the stick, the bar = the distance (thruPlan with loftPass)
  if (L.free) { freeThru(ctx, state, i, ang, f, true, L); return; }
  const D = lerp2(L.dist_m, f), vz = lerp2(L.vz_mps, f), cone = (L.cone_deg ?? 30) * DEG, snap = L.snap_m ?? 12;
  let best = -1, bs = 1e9;
  for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === i || q.sentOff || isScripted(q.act)) continue;
    const dx = q.x - b.x, dy = q.y - b.y, d = sqrt(dx * dx + dy * dy);
    if (d < 6) continue;
    const da = abs(wrapAngle(atan2(dy, dx) - ang));
    if (da > cone) continue;
    const off = abs(d - D);
    if (off > snap) continue;
    const sc = off + (da / cone) * (L.angW_m ?? 6);
    if (sc < bs) { bs = sc; best = j; }
  }
  let tx = b.x + cos(ang) * D, ty = b.y + sin(ang) * D;
  if (best >= 0) {
    const q = state.players[best];
    let t = 1.2;
    for (let it = 0; it < 2; it++) {
      const lx = q.x + q.vx * t * (L.lead ?? 0.8), ly = q.y + q.vy * t * (L.lead ?? 0.8);
      const ex = lx - b.x, ey = ly - b.y, el = sqrt(ex * ex + ey * ey) || 1;
      tx = lx + (ex / el) * (L.ahead_m ?? 1.5); ty = ly + (ey / el) * (L.ahead_m ?? 1.5);
      solveLoft(BP, vz, dist(b.x, b.y, tx, ty), _lp);
      t = _lp[1];
    }
  }
  tx = clamp(tx, 1, WIDTH - 1);
  const d = dist(b.x, b.y, tx, ty);
  solveLoft(BP, vz, d, _lp);
  kickAlong(ctx, state, i, atan2(ty - b.y, tx - b.x), _lp[0], vz, 'lob', -1);   // power −1: the solved flight, no kick scaling
  state.aux.atG |= 8;   // control.AT_G_HOLD: the aim held at the release does not dip / lift it
  if (best >= 0) state.aux.passTo = best;
  else if (p.ctrl >= 0) lobReceiver(ctx, state, i);
}

/**
 * Y: through pass along the ground. The receiver is the team-mate within ±cone_deg of the stick
 * (most advanced toward the attacked goal wins ties, score = angle/cone − fwdW·progress); the target
 * is ahead = kicks.thruPass.ahead_m over f in front of him (his run blended with the attack direction),
 * and the ball speed makes it get there when he does (kickplan.rollV0ForTime with his top speed),
 * clamped to v_mps. Nobody → a ground ball along the stick at lerp(free_mps, f).
 */
const _tp = new Float64Array(5), _tl = new Float64Array(2);
/**
 * U23 (D-U23-1/2, owner: "the through ball should be free, the power decides where it goes"): plan of a
 * free through pass by player i along ang with bar f. The end point (out[0], out[1]) is
 * kicks.thruPass.dist_m over f along the stick (kept inside the pitch). The receiver (out[4], −1 none) is
 * the team-mate (not i, not the keeper) who reaches that point first (distance / his top speed), within
 * rcvMax_s. On the ground (hi false) the ball is timed to get there when he does (react_s + his run,
 * kickplan.rollV0ForTime × vMul, at least arrive_mps there: a dying ball is cut, D-U22-A1), with nobody
 * it arrives at arrive_mps; out[2] = kick speed before speedMul, out[3] = 0. Lofted (hi: SPRINT held at
 * the release) it first lands at loft.land × the distance, its flight timed to the receiver's run (vz = g·t/2
 * clamped to loft.vz_mps; nobody: vz over f), and rolls on (out[2] = the solved horizontal speed, out[3] = vz). Shared by the kick and the HUD aim line.
 */
export function thruPlan(T, BP, state, i, ang, f, hi, out = _tp, R = T.gameplay.kicks.thruPass) {
  // U57 (owner: "35 % more base power"): R.powerMul scales the bar's distance and the speed clamp (the timed
  // speed follows the longer distance); R.freeKickMul does it for a free kick's lofted ball only
  let mul = R.powerMul ?? 1;
  if (R.freeKickMul && state.phase !== 'play' && state.restart?.kind === 'freekick') mul *= R.freeKickMul;
  const b = state.ball, p = state.players[i];
  let D = lerp2(R.dist_m, f) * mul;
  // U66 (D-U66-4): a fine passer's lofted ball bends a little toward the mate it is meant for
  if (hi && R.assist && p.attr.passing >= R.assist.from) {
    _as[0] = ang; _as[1] = D;
    if (loftAssist(state, i, R.assist)) { ang = _as[0]; D = _as[1]; }
  }
  const tx = clamp(b.x + cos(ang) * D, 1, WIDTH - 1), ty = clamp(b.y + sin(ang) * D, 1, LENGTH - 1);
  const d = dist(b.x, b.y, tx, ty);
  let best = -1, bt = R.rcvMax_s ?? 3;
  for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === i || q.sentOff || isScripted(q.act)) continue;
    const t = dist(q.x, q.y, tx, ty) / planSpeed(T, q);
    if (t < bt) { bt = t; best = j; }
  }
  out[0] = tx; out[1] = ty; out[4] = best;
  if (hi) {
    // a driven lob timed to the runner: flight ≈ react_s + his run (vz = g·t/2), within loft.vz_mps (high
    // enough to clear a defender, low enough not to hang); nobody → vz over the bar
    const H = R.loft || {}, VZ = H.vz_mps ?? T.gameplay.kicks.loftPass.vz_mps;
    const vz = best >= 0 ? clamp(0.5 * BP.g * ((R.react_s ?? 0.2) + bt), VZ[0], VZ[1]) : lerp2(VZ, f);
    solveLoft(BP, vz, d * (H.land ?? 0.9), _tl);
    out[2] = _tl[0]; out[3] = vz;
  } else if (R.weighted) {
    // U24 (D-U24-1): a weighted ball: kicked so it dies at the spot (still rolling at stop_mps there)
    out[2] = clamp(rollV0ForArrival(BP, d, R.stop_mps ?? 1), 0, R.v_mps[1]); out[3] = 0;
  } else {
    const va = rollV0ForArrival(BP, d, lerp2(R.arrive_mps, f));
    const vt = best >= 0 ? rollV0ForTime(BP, d, (R.react_s ?? 0.2) + bt) * (R.vMul ?? 1) : 0;
    out[2] = clamp(vt > va ? vt : va, R.v_mps[0] * mul, R.v_mps[1] * mul); out[3] = 0;
  }
  return out;
}

const _as = new Float64Array(2);
/**
 * U66 (D-U66-4, owner: "a player with a high passing value, 85 to 100, could make a small adjustment on a free
 * lofted pass to steer it to a likely receiver, if there is one"): kicks.loftPass.assist. _as = [angle, distance]
 * of the ball as aimed. The likely receiver: the mate whose spot when the ball lands (his run over flight_s,
 * + ahead_m along the pass) lies nearest the aimed one, within cone_deg and span_m. The ball is steered toward
 * that spot by at most turn_deg and shift_m (each [at passing `from`, at 10]): a nudge, the stick and the bar still
 * decide; nobody near the aim → untouched. No PRNG; the HUD aim line reads the same plan, so it shows the nudge.
 */
function loftAssist(state, i, A) {
  const b = state.ball, p = state.players[i], k = clamp((p.attr.passing - A.from) / (10 - A.from), 0, 1);
  let bs = 1, ba = 0, bd = 0, found = false;
  for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === i || q.sentOff || isScripted(q.act)) continue;
    const t = A.flight_s, ex = q.x + q.vx * t - b.x, ey = q.y + q.vy * t - b.y, d = sqrt(ex * ex + ey * ey);
    if (d < A.min_m) continue;
    const da = wrapAngle(atan2(ey, ex) - _as[0]), dd = d + A.ahead_m - _as[1];
    const ua = da / (A.cone_deg * DEG), ud = dd / A.span_m, sc = ua * ua + ud * ud;
    if (sc < bs) { bs = sc; ba = da; bd = dd; found = true; }
  }
  if (!found) return false;
  const ma = lerp2(A.turn_deg, k) * DEG, md = lerp2(A.shift_m, k);
  _as[0] += clamp(ba, -ma, ma); _as[1] += clamp(bd, -md, md);
  return true;
}

/**
 * U24 (1b, owner: the aim line should show the pass the ball really makes): does the planned receiver j
 * meet the ball at (x, y, z) t seconds after the kick? As the receiver AI does, he reacts after react_s and
 * then runs at his top speed (planSpeed) toward the bar spot (tx, ty), stopping there; he meets the ball
 * when it is inside his trap reach (gameplay.dribble.trapRcvDist_m) and at most line.maxZ_m high. Pure:
 * the HUD steps the planned ball and asks this per sample, so the X sits where he is expected to take it,
 * and a ball that runs past him shows its whole path instead.
 */
export function thruMeet(T, state, j, t, x, y, z, tx, ty, R = T.gameplay.kicks.thruPass) {
  const L = T.gameplay.kicks.thruPass.line || {};
  if (j < 0 || z > (L.maxZ_m ?? 1.5)) return false;
  const q = state.players[j], run = t - (R.react_s ?? 0.2), ux = tx - q.x, uy = ty - q.y, d = sqrt(ux * ux + uy * uy);
  const m = run <= 0 || d < 1e-6 ? 0 : Math.min(1, planSpeed(T, q) * run / d);
  const px = q.x + ux * m, py = q.y + uy * m, dx = x - px, dy = y - py, reach = T.gameplay.dribble.trapRcvDist_m ?? 1.35;
  return dx * dx + dy * dy <= reach * reach;
}

export function thruPass(ctx, state, i, ang, f, hi = false) {
  const R = ctx.T.gameplay.kicks.thruPass, p = state.players[i], b = state.ball, BP = ctx.BP;
  if (R.free) { freeThru(ctx, state, i, ang, f, hi); return; }
  const ahead = lerp2(R.ahead_m, f), cone = (R.cone_deg ?? 35) * DEG;
  const att = attackAngle(p.team, state.half), ax = cos(att), ay = sin(att);
  let best = -1, bs = 1e9;
  for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === i || q.sentOff || isScripted(q.act)) continue;
    const dx = q.x - b.x, dy = q.y - b.y, d = sqrt(dx * dx + dy * dy);
    if (d < 4 || d > (R.maxDist_m ?? 45)) continue;
    const da = abs(wrapAngle(atan2(dy, dx) - ang));
    if (da > cone) continue;
    const sc = da / cone - (R.fwdW ?? 0.5) * ((dx * ax + dy * ay) / 40) + (d / 40) * (R.distW ?? 0.3);
    if (sc < bs) { bs = sc; best = j; }
  }
  // U14 (owner: "even at a full bar the through ball barely goes 3-4 m"): the passer, still running,
  // caught his own slow pass right after the kicker window; he now leaves it for kickerIgnore_s
  if (best < 0) {
    kickAlong(ctx, state, i, ang, lerp2(R.free_mps, f * f) / BP.speedMul, 0, 'pass', -1);
    state.aux.atG |= 8;
    state.aux.noOwnId = i; state.aux.noOwnT = R.kickerIgnore_s ?? 0.25;
    if (p.ctrl >= 0) lobReceiver(ctx, state, i);
    return;
  }
  const q = state.players[best], sp = sqrt(q.vx * q.vx + q.vy * q.vy);
  let ux = ax, uy = ay;
  if (sp > (R.runMin_mps ?? 2)) {
    const w = R.runW ?? 0.5;
    ux = (q.vx / sp) * w + ax * (1 - w); uy = (q.vy / sp) * w + ay * (1 - w);
    const ul = sqrt(ux * ux + uy * uy) || 1; ux /= ul; uy /= ul;
  }
  const tx = clamp(q.x + ux * ahead, 1, WIDTH - 1), ty = clamp(q.y + uy * ahead, 1, LENGTH - 1);
  const tr = (R.react_s ?? 0.2) + dist(q.x, q.y, tx, ty) / planSpeed(ctx.T, q);
  // U14: the bar also sets a speed floor (vFloor_mps over f², so it only bites near a full bar): a full bar is always a firm ball
  const lo = R.vFloor_mps ? lerp2(R.vFloor_mps, f * f) : R.v_mps[0];
  const v0 = clamp(rollV0ForTime(BP, dist(b.x, b.y, tx, ty), tr) * (R.vMul ?? 1), lo > R.v_mps[0] ? lo : R.v_mps[0], R.v_mps[1]) / BP.speedMul;
  kickAlong(ctx, state, i, atan2(ty - b.y, tx - b.x), v0, 0, 'pass', -1);
  state.aux.passTo = best;
  state.aux.noOwnId = i; state.aux.noOwnT = R.kickerIgnore_s ?? 0.25;
  // the human receiver runs onto the planned spot (control.js receive assist), not to the first touch
  if (p.ctrl >= 0) { const c = state.ctl[p.ctrl]; c.tx = tx; c.ty = ty; }
}

/**
 * U23 (D-U23-1/2): the free through pass (kicks.thruPass.free): the ball goes where the stick and the bar
 * say (thruPlan), along the ground or lofted (hi). The receiver is the team-mate (not the passer, not the
 * keeper) who reaches the end point first (distance / his top speed), if he can within rcvMax_s; a human's
 * receiver runs onto that point (control.js receive assist, ctl.tx / ty). Nobody → a loose ball.
 */
function freeThru(ctx, state, i, ang, f, hi, R = ctx.T.gameplay.kicks.thruPass) {
  const p = state.players[i], b = state.ball, BP = ctx.BP;
  const P = thruPlan(ctx.T, BP, state, i, ang, f, hi, _tp, R), tx = P[0], ty = P[1], best = P[4];
  const a = atan2(ty - b.y, tx - b.x);
  if (hi) kickAlong(ctx, state, i, a, P[2], P[3], 'lob', -1);   // (solved flight: no kick scaling)
  else kickAlong(ctx, state, i, a, P[2] / BP.speedMul, 0, 'pass', -1);
  state.aux.atG |= 8;   // control.AT_G_HOLD
  state.aux.noOwnId = i; state.aux.noOwnT = R.kickerIgnore_s ?? 0.25;
  if (best < 0) return;
  state.aux.passTo = best;
  if (p.ctrl >= 0) { const c = state.ctl[p.ctrl]; c.tx = tx; c.ty = ty; }
}

// ---------------------------------------------------------------------------
// Requests (§4.8 step 4)
// ---------------------------------------------------------------------------

/** Execute every pending request in player index order, then clear them. */
export function executeRequests(ctx, state) {
  const K = ctx.T.gameplay.kicks, C = ctx.T.gameplay.controls;
  for (let i = 0; i < state.players.length; i++) {
    const k = ctx.req[i];
    if (k === REQ.NONE) continue;
    ctx.req[i] = REQ.NONE;
    const p = state.players[i], b = state.ball, ang = ctx.reqDir[i], pw = ctx.reqPow[i], tap = k === REQ.PASS && p.ctrl >= 0 && pw < 0;
    if (p.sentOff) continue;
    const owns = b.owner === i;
    switch (k) {
      case REQ.PASS: {
        if (!owns) break;
        const human = p.ctrl >= 0 && ctx.reqTo[i] < 0;
        if (human && pw >= 0) { if (barOn(C)) barDrive(ctx, state, i, ang, pw); else strongPass(ctx, state, i, ang, pw); break; }      // U1: held fire, no auto-target (U9: SHOOT bar)
        if (p.ctrl < 0 && ctx.reqTo[i] >= 0 && pw > 0) { throughBall(ctx, state, i, ctx.reqTo[i], ang, pw); break; }   // U5-fix-game
        const j = ctx.reqTo[i] >= 0 ? ctx.reqTo[i]
          : human ? tapTarget(ctx, state, i, ang) : choosePass(ctx, state, i, ang, C.passCone_deg, C.passMax_m);
        if (j >= 0) passToPlayer(ctx, state, i, j);
        else kickAlong(ctx, state, i, ang, passTable(ctx, p).free_mps, 0, 'pass', -1);
        break;
      }
      case REQ.SHOT:
        if (owns) {
          if (p.ctrl >= 0 && barOn(C)) barShot(ctx, state, i, ang, pw); else shoot(ctx, state, i, ang, pw);   // U9: SHOOT bar
          if (p.ctrl < 0 && ctx.reqErr[i] !== 0) { b.spin = ctx.reqErr[i]; curledShotStat(ctx, state, i); }   // CPU curl (ai/carrier.js; kickBall cleared the spin)
          lobOk(state);
        }
        break;
      case REQ.CHIP: if (owns) { kickAlong(ctx, state, i, ang, lerp2(K.chip.vxy_mps, 0.5), lerp2(K.chip.vz_mps, 0.5), 'chip', pw); if (p.ctrl >= 0) lobReceiver(ctx, state, i); } break;
      case REQ.LOB: if (owns) { kickAlong(ctx, state, i, ang, lerp2(K.lob.vxy_mps, pw), lerp2(K.lob.vz_mps, pw), 'lob', pw); if (p.ctrl >= 0) lobReceiver(ctx, state, i); } break;
      case REQ.CROSS: if (owns) crossIntoBox(ctx, state, i, K.cross.vz_mps); break;
      case REQ.LONG: if (owns) longBall(ctx, state, i, ctx.reqTo[i]); break;
      case REQ.LOFTPASS: if (owns) loftPass(ctx, state, i, ang, pw); break;     // U9 (D-U9-1)
      case REQ.THRUPASS: if (owns) thruPass(ctx, state, i, ang, pw); break;   // U24: always on the ground (the lob is the free B)
      case REQ.CLEAR: if (owns) kickAlong(ctx, state, i, ang, lerp2(K.hoof.vxy_mps, rand(state)), K.hoof.vz_mps[0], 'clear', -1); break;
      case REQ.GKTHROW: {
        if (!owns) break;
        const j = ctx.reqTo[i] >= 0 ? ctx.reqTo[i] : choosePass(ctx, state, i, ang, 60, 32);
        if (j >= 0) {
          const q = state.players[j];
          kickAlong(ctx, state, i, atan2(q.y - b.y, q.x - b.x), K.gkThrow.v_mps, K.gkThrow.vz_mps, 'gkthrow', -1);
          state.aux.passTo = j;
        } else kickAlong(ctx, state, i, ang, K.gkThrow.v_mps, K.gkThrow.vz_mps, 'gkthrow', -1);
        break;
      }
      case REQ.PUNT: {
        if (!owns) break;
        // U17 J2 (D-U17-J2-3): the single-player keeper's SHOOT bar (pw < 1) = a weaker punt (keeper.soloPuntMin at an empty bar)
        const pm = pw >= 0 && pw < 1 ? (ctx.T.gameplay.keeper.soloPuntMin ?? 1) + (1 - (ctx.T.gameplay.keeper.soloPuntMin ?? 1)) * pw : 1;
        if (pm === 1) kickAlong(ctx, state, i, ang, K.punt.v_mps, K.punt.vz_mps, 'punt', -1);
        else kickAlong(ctx, state, i, ang, K.punt.v_mps * pm, K.punt.vz_mps * pm, 'punt', -1);
        break;
      }
      case REQ.SLIDE: if (!robbed(state, i) && !isBusy(p) && !owns) startSlide(ctx, state, i, ang); break;
      case REQ.STEAL: if (!isBusy(p) && !owns) startSteal(ctx, state, i); break;   // U72
      case REQ.HEADER: if (!isBusy(p) && b.owner < 0) startHeader(ctx, state, i, ang); break;
      case REQ.RESTART:
        if (state.restart && state.restart.takerId === i && state.phase === state.restart.kind) restartKick(ctx, state, i, ang, pw);
        break;
      default: break;
    }
    if (state.aux.kickId === i && state.aux.kickT === 0 && ctx.kickBy === i) {
      if (ctx.kickEv && ctx.kickEv.by === i) ctx.kickEv.to = state.aux.passTo;      // U6: every kick names its intended receiver (-1 none)
      if (p.ctrl >= 0) handOver(ctx, state, i);
      if (tap) state.aux.atG |= AT_G_CLEAR;
    }
  }
}

/**
 * U6 (D-U6-game-1, owner: "when we pass, the receiver must become user-controlled"): a human
 * kick with an intended team-mate receiver (aux.passTo; any pass type, restarts and keeper
 * throws included) hands the slot's control to the receiver in the kick tick, so the AI never
 * moves him (no first-time return) and the stick runs him onto the ball. The pass loses its
 * aftertouch (the stick now steers the receiver; U1-fix D-U1-fix-1 curled passes away when
 * both shared it); a button still held from the kick never becomes a no-ball tap/hold.
 * A receiver already controlled by the other human slot (co-op) keeps him.
 */
function handOver(ctx, state, i) {
  const r = state.aux.passTo, p = state.players[i];
  if (r < 0 || r === i || !(ctx.T.gameplay.controls.passSwitchAtKick ?? true) || ctx.AI.switching.auto) return;
  const q = state.players[r], s = p.ctrl;
  if (q.team !== p.team || q.sentOff || (q.ctrl >= 0 && q.ctrl !== s)) return;
  if (state.ctl[s].solo) return;   // U16 J1: single-player mode — the kicker keeps control (and his aftertouch)
  setControl(state, s, r);
  const c = state.ctl[s];
  c.atKicker = -1; c.nbT = -2;
  c.lockK = ctx.stickK[s];   // U7: the stick held for the pass does not steer the receiver (control.js)
  state.aux.atG = 0;
}

/**
 * Human lob / chip / held throw-in (U6): the team-mate nearest the landing point (ahead of the kicker)
 * is the receiver. U6-fix (D-U6-fix-game-2): within lobReceiverFar_m (30) when nobody is within
 * lobReceiver_m (12), so an aerial human ball always has a user-run receiver (no AI header back).
 */
function lobReceiver(ctx, state, i) {
  const C = ctx.T.gameplay.controls;
  lobReceiverIn(ctx, state, i, C.lobReceiver_m ?? 12);
  if (state.aux.passTo < 0 || state.aux.passTo === i) lobReceiverIn(ctx, state, i, C.lobReceiverFar_m ?? 30);
}
function lobReceiverIn(ctx, state, i, maxD) {
  const b = state.ball, p = state.players[i];
  const v = sqrt(b.vx * b.vx + b.vy * b.vy), t = (2 * (b.vz > 0 ? b.vz : 0) + (b.z > 0 ? 1 : 0)) / ctx.BP.g;
  const lx = b.x + b.vx * t * 0.9, ly = b.y + b.vy * t * 0.9;
  let best = -1, bd = maxD * maxD;
  for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
    const q = state.players[j];
    if (j === i || q.sentOff || isScripted(q.act)) continue;
    if ((q.x - p.x) * b.vx + (q.y - p.y) * b.vy <= 0 || v < 1e-6) continue;
    const dx = q.x - lx, dy = q.y - ly, d2 = dx * dx + dy * dy;
    if (d2 < bd) { bd = d2; best = j; }
  }
  if (best >= 0) state.aux.passTo = best;
}

/** Restart pass receiver: the AI's chosen mate (ctx.reqTo ≥ 0), else the pass cone. */
function pick(ctx, state, i, ang, cone, maxD) {
  const j = ctx.reqTo[i];
  if (j >= 0 && state.players[j].team === state.players[i].team && !state.players[j].sentOff) return j;
  return choosePass(ctx, state, i, ang, cone, maxD);
}

/** Set-piece kick by the taker (§3.5). pw < 0 = tap. */
/**
 * U73 (owner: free kicks near the box that can end in goal, over the wall and under the bar, or far over it):
 * the free kick shot, kicks.fkShot. Within near_m of the goal the SHOOT bar f sets the lift: vz_mps over f^vzExp, from
 * a low drive into the wall to a ball far over the bar; the speed grows with the distance (v_mps over dist_m), so the
 * same middle of the bar clears the wall and drops under the bar from anywhere.
 */
export function fkNear(T, state, team) {
  const F = T.gameplay.kicks.fkShot, r = state.restart;
  if (!F || !r || r.kind !== 'freekick' || r.team !== team || state.half >= 5) return false;
  const gy = attackGoalY(team, state.half);
  return dist(r.x, r.y, CX, gy) < F.near_m && abs(gy - r.y) > F.minDepth_m;
}
/** The launch of that shot with the bar at f: out[0] = horizontal speed, out[1] = vz (real speeds, m/s). Shared by the kick and the HUD line. */
export function fkPlan(T, state, team, f, out) {
  const F = T.gameplay.kicks.fkShot, b = state.ball;
  const k = clamp((dist(b.x, b.y, CX, attackGoalY(team, state.half)) - F.dist_m[0]) / (F.dist_m[1] - F.dist_m[0]), 0, 1);
  out[0] = lerp2(F.v_mps, k); out[1] = lerp2(F.vz_mps, curve(f, F.vzExp));
  return out;
}
const _fk = new Float64Array(2);
/** CPU: the bar that brings the ball to the goal line z metres high (bisection on the drag-free arc, its time lengthened by the drag). */
export function fkBar(ctx, state, team, z) {
  const b = state.ball, d = dist(b.x, b.y, CX, attackGoalY(team, state.half));
  let lo = 0, hi = 1;
  for (let n = 0; n < 14; n++) {
    const m = 0.5 * (lo + hi);
    fkPlan(ctx.T, state, team, m, _fk);
    const t = (d / _fk[0]) * (1 + 0.5 * ctx.BP.drag * d);
    if (_fk[1] * t - 0.5 * (ctx.BP.g + ctx.BP.dipG) * t * t < z) lo = m; else hi = m;
  }
  return 0.5 * (lo + hi);
}
function fkShot(ctx, state, i, ang, f) {
  const F = ctx.T.gameplay.kicks.fkShot, p = state.players[i], b = state.ball;
  fkPlan(ctx.T, state, p.team, f, _fk);
  let a = ang, v = _fk[0], vz = _fk[1];
  if (p.ctrl >= 0) {      // the foot decides how close to the line it goes (the CPU has its own noise, ai/setpiece.js)
    const k = F.skill[0] - F.skill[1] * (p.attr.shooting > 10 ? 10 : p.attr.shooting);   // U83: a star's lift does not make free kicks easy
    a += (rand(state) + rand(state) + rand(state) - 1.5) * 2 * lerp2(F.spread_deg, f) * k * DEG;
    vz *= 1 + (rand(state) + rand(state) + rand(state) - 1.5) * 2 * F.spreadVz * k;
  }
  kickAlong(ctx, state, i, a, v, vz, 'shot', f);
  b.vx = cos(a) * v; b.vy = sin(a) * v; b.vz = vz; b.flags |= BALL_FLAGS.DIP;      // as planned: kick() scales lofted balls (BP.loftK)
}

export function restartKick(ctx, state, i, ang, pw) {
  const K = ctx.T.gameplay.kicks, A = ctx.T.gameplay.aftertouch, b = state.ball, p = state.players[i];
  const tap = pw < 0, pp = tap ? 0 : pw, ai = p.ctrl < 0;
  // U39-fix (owner): a human corner / free kick takes the open-play B lofted pass, Y through pass and SHOOT shot
  const mode = ctx.reqTo[i], rk = state.restart.kind;
  if (mode === RESTART_SHOT && fkNear(ctx.T, state, p.team)) { fkShot(ctx, state, i, ang, pp); return; }   // U73
  if (!ai && (rk === 'corner' || rk === 'freekick' || rk === 'kickoff') && mode <= RESTART_LOFT) {   // U57: + kick-off
    if (mode === RESTART_LOFT) loftPass(ctx, state, i, ang, pp);
    else if (mode === RESTART_THRU) thruPass(ctx, state, i, ang, pp);
    else { shoot(ctx, state, i, ang, pp); lobOk(state); }
    return;
  }
  switch (state.restart.kind) {
    case 'kickoff': {
      const j = tap ? pick(ctx, state, i, ang, 180, 25) : -1;
      if (j >= 0) passToPlayer(ctx, state, i, j);
      else kickAlong(ctx, state, i, ang, 16 + 6 * pp, 4 + 4 * pp, 'pass', pp);
      break;
    }
    case 'throw': {
      b.z = 1.5;                                   // from the hands
      const j = tap ? pick(ctx, state, i, ang, K.throwIn.aimSpread_deg, 25) : -1;
      if (j >= 0) {
        // U25 (R0 academy throw_own: 30 % of own-half throws went out, the ball bounced off the receiver's
        // body back over the line): to a mate the speed follows the distance (toMate), not always v_mps max
        const TI = K.throwIn, M = TI.toMate, d = dist(b.x, b.y, state.players[j].x, state.players[j].y);
        const v = M ? clamp(M.base_mps + M.perM * d, TI.tap_mps, TI.v_mps[1]) : 0;
        passToPlayer(ctx, state, i, j, 'throwin', M ? v : TI.tap_mps, M ? v : TI.v_mps[1], TI.vz_mps[0]);
      }
      else {
        kickAlong(ctx, state, i, ang, tap ? K.throwIn.tap_mps : lerp2(K.throwIn.v_mps, pp), lerp2(K.throwIn.vz_mps, pp), 'throwin', pp);
        if (!ai) lobReceiver(ctx, state, i);       // U6-fix: a free human throw gets a receiver too
      }
      if (state.aux.noDirect === 0) state.aux.noDirect = i + 1;
      break;
    }
    case 'corner': {
      if (ai || ctx.reqTo[i] === -2) { crossIntoBox(ctx, state, i, K.lob.vz_mps[1]); break; }
      const j = tap ? pick(ctx, state, i, ang, 45, 25) : -1;
      if (j >= 0) passToPlayer(ctx, state, i, j);
      else kickAlong(ctx, state, i, ang, lerp(14, 24, pp), lerp(6, 10, pp), 'cross', pp);
      break;
    }
    case 'goalkick': {
      const j = tap ? pick(ctx, state, i, ang, 70, 30) : -1;
      if (j >= 0) passToPlayer(ctx, state, i, j);
      else kickAlong(ctx, state, i, ang, K.punt.v_mps * (0.8 + 0.2 * pp), K.hoof.vz_mps[0], 'punt', pp);
      break;
    }
    case 'freekick': {
      const j = tap ? pick(ctx, state, i, ang, 45, 35) : -1;
      if (j >= 0) passToPlayer(ctx, state, i, j);
      else if (tap) kickAlong(ctx, state, i, ang, 14, 0, 'pass', -1);
      else {
        shoot(ctx, state, i, ang, pp);
        if (ai && ctx.reqErr[i] !== 0) { b.spin = ctx.reqErr[i]; curledShotStat(ctx, state, i); }   // CPU curled free kick (ai/setpiece.js); U6-fix: counted like an open-play curl
        lobOk(state);
      }
      break;
    }
    case 'penalty': {
      shoot(ctx, state, i, ang, tap ? 0.4 : pp, 'penalty', A.penaltyMul);
      // AI keeper guesses at the kick: 1/3 left, 1/3 stay, 1/3 right (§3.5)
      const G = ctx.T.gameplay.match.penaltyKeeperAiGuess, r = rand(state);
      state.aux.penDive = r < G[0] ? -1 : r < G[0] + G[1] ? 0 : 1;
      break;
    }
    default: kickAlong(ctx, state, i, ang, 14, 0, 'pass', -1);
  }
}

// ---------------------------------------------------------------------------
// Acts with scripted motion (slide, header, dive, down) — §4.8 step 4
// ---------------------------------------------------------------------------

/**
 * Knock a player down for `dur` s in all: act 'down' (actDir = dur while down), whose last
 * foulSeq.getup_s become the act 'getup' (actDir = its duration; U4, D-U4-game-0).
 */
export function knockDown(p, dur) { p.act = 'down'; p.actT = 0; p.actDir = dur; }

/** Start a slide tackle along ang: v0 = max(v, slideMinV) + slideBoost (§3.2). */
export function startSlide(ctx, state, i, ang) {
  const Tk = ctx.T.gameplay.tackle, p = state.players[i], bit = 1 << i;
  const v0 = (sqrt(p.vx * p.vx + p.vy * p.vy) > Tk.slideMinV_mps ? sqrt(p.vx * p.vx + p.vy * p.vy) : Tk.slideMinV_mps) + Tk.slideBoost_mps;
  p.act = 'slide'; p.actT = 0; p.actDir = ang; p.face = ang;
  p.vx = cos(ang) * v0; p.vy = sin(ang) * v0;
  state.aux.slideBall &= ~bit; state.aux.slideBody &= ~bit;
  emit(ctx.events, state.tick, 'tackle', 'by', i, 'victim', -1, 'won', 0, 'slide', 1);
}

/**
 * Start a header (or volley) aimed at ang. U13 (D-U13-2): when the predicted ball path passes
 * ahead of him beyond his standing / jumping header reach but within a diving reach
 * (diveHeadTarget), a DIVING HEADER ('divehead') at the interception point instead.
 */
export function startHeader(ctx, state, i, ang) {
  const p = state.players[i];
  state.aux.actHit &= ~(1 << i);
  const k = diveHeadTarget(ctx, state, i);
  if (k >= 0) { startDiveHead(ctx, state, i, ang, k); return; }
  p.act = 'header'; p.actT = 0; p.actDir = ang;
  p.vx *= 0.3; p.vy *= 0.3;
  headerStep(ctx, state, i);
}

/**
 * U13: a jumping header steps into the ball: when the predicted ball passes him (within
 * jumpTime_s + 0.1 s, at header height) out of his standing reach, he moves toward that closest
 * sample at up to header.stepSpeed_mps (no fall; replaces the pre-U13 lunge for balls a dive
 * does not reach, so the near misses are still headed).
 */
function headerStep(ctx, state, i) {
  const G = ctx.T.gameplay, H = G.header, p = state.players[i], path = ctx.path, r = ctx.BP.r;
  const vmax = (p.ctrl >= 0 && H.human ? H.human.step_mps : H.stepSpeed_mps) ?? 0;
  if (!(vmax > 0) || state.ball.owner >= 0) return;
  const sr = 0.9 + (H.reachPerPoint_m ?? 0) * (p.attr.heading - 5), zLo = G.controls.airBallZ_m[0];
  let n = ((H.jumpTime_s + 0.1) / PATH_STEP + 1e-9) | 0, bk = -1, bd = 1e9;
  if (n > PATH_SAMPLES - 1) n = PATH_SAMPLES - 1;
  for (let k = 1; k <= n; k++) {
    const dx = path[k * 3] - p.x, dy = path[k * 3 + 1] - p.y, d2 = dx * dx + dy * dy;
    if (path[k * 3 + 2] + r >= zLo && d2 < bd) { bd = d2; bk = k; }
  }
  if (bk < 0) return;
  const d = sqrt(bd);
  if (d <= sr) return;
  const v0 = (d - 0.6 * sr) / (bk * PATH_STEP), v = v0 < vmax ? v0 : vmax, a = atan2(path[bk * 3 + 1] - p.y, path[bk * 3] - p.x);
  p.vx = cos(a) * v; p.vy = sin(a) * v;
}

/**
 * U13 (D-U13-2): the diving-header target of player i, a ctx.path sample index (the predicted
 * ball, PATH_STEP s apart), or −1. −1 when a standing header reaches the ball (a sample within
 * header.jumpTime_s inside the standing reach at header height) or no sample up to dive.flight_s
 * ahead has the ball (flying at ≥ dive.minBallSpeed_mps) centre in dive.z_m, minGain_m beyond the standing reach, within
 * min(maxDist_m, headFwd_m + reach_m + speed_mps·t) of him. Pure (reads ctx.path, no PRNG).
 */
export function diveHeadTarget(ctx, state, i) {
  const G = ctx.T.gameplay, H = G.header, D = H.dive, b = state.ball;
  if (!D || !D.enabled || b.owner >= 0 || (b.flags & HELD)) return -1;
  const p = state.players[i], path = ctx.path, r = ctx.BP.r, hd = p.attr.heading;
  const sr = 0.9 + (H.reachPerPoint_m ?? 0) * (hd - 5);
  const top = H.headZ_m[1] + H.jumpBoost_m * (0.7 + 0.06 * hd), zLo = G.controls.airBallZ_m[0];
  const reach = D.headFwd_m + D.reach_m + (D.reachPerPoint_m ?? 0) * (hd - 5);
  let n = (D.flight_s / PATH_STEP + 1e-9) | 0;
  if (n > PATH_SAMPLES - 1) n = PATH_SAMPLES - 1;
  // a ball flying past (cross, pass, shot), not a loose ball bouncing at his feet
  const fast = b.vx * b.vx + b.vy * b.vy >= D.minBallSpeed_mps * D.minBallSpeed_mps;
  let best = -1;
  for (let k = 0; k <= n; k++) {
    const t = k * PATH_STEP, dx = path[k * 3] - p.x, dy = path[k * 3 + 1] - p.y, z = path[k * 3 + 2], zc = z + r;
    const d = sqrt(dx * dx + dy * dy);
    if (t <= H.jumpTime_s && d <= sr && zc >= zLo && z <= top) return -1;      // a standing header gets it
    if (best < 0 && k > 0 && zc >= D.z_m[0] && zc <= D.z_m[1] && d > sr + D.minGain_m && d <= D.maxDist_m && d <= reach + D.speed_mps * t && fast) best = k;
  }
  return best;
}

/** U13: launch a diving header at ctx.path sample k (face = flight direction, actDir = header aim). */
function startDiveHead(ctx, state, i, ang, k) {
  const D = ctx.T.gameplay.header.dive, p = state.players[i], path = ctx.path;
  const dx = path[k * 3] - p.x, dy = path[k * 3 + 1] - p.y, d = sqrt(dx * dx + dy * dy), a = atan2(dy, dx);
  // speed that brings the head (headFwd_m ahead) to within half the head reach of the ball on time
  const t = k * PATH_STEP;
  let v = (d - D.headFwd_m - 0.5 * D.reach_m) / (t > 0.05 ? t : 0.05);
  v = v < D.minSpeed_mps ? D.minSpeed_mps : v > D.speed_mps ? D.speed_mps : v;
  p.act = 'divehead'; p.actT = 0; p.actDir = ang; p.face = a;
  p.vx = cos(a) * v; p.vy = sin(a) * v;
}

/**
 * U13 (D-U13-3): the fouled player tumbles along his running direction (ux, uy unit) at speed v:
 * act 'roll' for foulRoll.time_s (actDir keeps his whole down time), then 'down' / 'getup'.
 */
export function startRoll(ctx, q, ux, uy, v) {
  const R = ctx.T.gameplay.foulRoll;
  const s = v * R.speedMul < R.maxSpeed_mps ? v * R.speedMul : R.maxSpeed_mps;
  q.act = 'roll'; q.actT = 0; q.face = atan2(uy, ux);
  q.vx = ux * s; q.vy = uy * s;
}

/** Advance every scripted act and act timer by one tick. */
export function stepActs(ctx, state) {
  const dt = ctx.dt, G = ctx.T.gameplay, Tk = G.tackle, H = G.header, Kp = G.keeper;
  // Acts that can play the ball (slide, header) resolve in player order and
  // the first contact of the tick wins (ctx.actBall). The team that goes first
  // alternates every tick, so neither side wins contested 50/50s by index
  // (B3/sim-alloc-balance: a fixed 0..21 order let the later team overwrite
  // the earlier contact, worth ~+20 % goals to team 1; D-B3-SAB-2).
  const n = state.players.length, rot = state.tick & 1 ? n >> 1 : 0;
  for (let k = 0; k < n; k++) {
    const i = k + rot < n ? k + rot : k + rot - n;
    const p = state.players[i];
    if (p.sentOff) continue;
    p.actT += dt;
    if (p.skCd > 0) coolSkill(p, dt);             // U16/R1: dribbling-move cooldown
    switch (p.act) {
      case 'kick': if (p.actT >= KICK_ACT_S) p.act = 'idle'; break;
      case 'trap': if (p.actT >= (G.dribble.firstTouch?.act_s ?? 0.25)) { p.act = 'idle'; p.actT = 0; } break;   // U22 (D-U22-B1): thigh / chest control
      case 'skill': stepSkill(ctx, state, i); break;   // U16/R1: end of a dribbling move (skills.js)
      case 'slide': {
        const s = sqrt(p.vx * p.vx + p.vy * p.vy), ns = s - Tk.slideDecel_mps2 * dt;
        const k = ns > 0 && s > 1e-9 ? ns / s : 0;
        p.vx *= k; p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt;
        toApron(p);
        slideContacts(ctx, state, i);
        if (p.actT >= Tk.slideDuration_s) knockDown(p, Tk.downTime_s);
        break;
      }
      case 'down': {
        // U4 (D-U4-game-0): the last getup_s of the knock-down is the 'getup' act (same total time)
        p.vx *= 0.85; p.vy *= 0.85; p.x += p.vx * dt; p.y += p.vy * dt;
        toApron(p);
        const gu = G.foulSeq ? G.foulSeq.getup_s : 0, rest = p.actDir - p.actT;
        if (rest <= gu) {
          if (rest > 0) { p.act = 'getup'; p.actT = 0; p.actDir = rest; p.vx = 0; p.vy = 0; }
          else { p.act = 'idle'; p.actT = 0; p.actDir = p.face; p.vx = 0; p.vy = 0; }
        }
        break;
      }
      case 'getup':
        if (p.actT >= p.actDir) { p.act = 'idle'; p.actT = 0; p.actDir = p.face; p.vx = 0; p.vy = 0; }
        break;
      case 'header':
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.vx * p.vx + p.vy * p.vy > 9) { p.vx *= 0.97; p.vy *= 0.97; } else { p.vx *= 0.8; p.vy *= 0.8; }   // U13: a header step keeps going
        headerContact(ctx, state, i, false);
        if (p.actT >= H.jumpTime_s) p.act = 'idle';
        break;
      case 'divehead':                                // U13: flight, then on the chest ('down' → 'getup')
        p.x += p.vx * dt; p.y += p.vy * dt;
        toApron(p);
        headerContact(ctx, state, i, true);
        if (p.actT >= H.dive.flight_s) knockDown(p, H.dive.down_s);
        break;
      case 'roll': {                                  // U13: tumbling after a hard foul, then 'down'
        const R = G.foulRoll, s = sqrt(p.vx * p.vx + p.vy * p.vy), ns = s - R.decel_mps2 * dt;
        const k = ns > 0 && s > 1e-9 ? ns / s : 0;
        p.vx *= k; p.vy *= k; p.x += p.vx * dt; p.y += p.vy * dt;
        toApron(p);
        if (p.actT >= R.time_s) { const rest = p.actDir - p.actT; knockDown(p, rest > 0 ? rest : 0); }
        break;
      }
      case 'steal':                                   // U72
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.actT < G.steal.hit_s[1] && !(state.aux.actHit & (1 << i)) && state.ball.owner >= 0 && state.players[state.ball.owner].team !== p.team) lunge(ctx, state, p);
        else { p.vx *= 0.88; p.vy *= 0.88; }
        toApron(p);
        if (p.actT >= G.steal.hit_s[0] && p.actT <= G.steal.hit_s[1]) stealContact(ctx, state, i);
        if (p.act === 'steal' && p.actT >= G.steal.dur_s + stealLate(ctx, state, i)) { p.act = 'idle'; p.actT = 0; }
        break;
      case 'dive':
        p.x += p.vx * dt; p.y += p.vy * dt;
        if (p.actT >= Kp.diveTime_s) knockDown(p, Kp.diveGround_s);
        break;
      case 'catch': if (p.actT >= 0.3) p.act = state.ball.owner === i ? 'hold' : 'idle'; break;
      case 'hold': case 'throwin': if (state.ball.owner !== i) p.act = 'idle'; break;
      case 'celebrate': if (state.phase !== 'goal') p.act = 'idle'; break;
      default: break;
    }
  }
}

/**
 * U9-fix: a sliding / floored player stops at the edge of the 2.5 m apron around the pitch (the
 * bound sim.movePlayers clamps everyone to; it ran before stepActs, so a slide went past it).
 * Called every slide / down tick (no first-time branch in stepActs); the clamp itself is rare.
 */
function toApron(p) {
  const x = p.x, y = p.y;
  if (x < -2.5 || x > WIDTH + 2.5 || y < -2.5 || y > LENGTH + 2.5) apronStop(p);
}
function apronStop(p) {
  if (p.x < -2.5) { p.x = -2.5; if (p.vx < 0) p.vx = 0; } else if (p.x > WIDTH + 2.5) { p.x = WIDTH + 2.5; if (p.vx > 0) p.vx = 0; }
  if (p.y < -2.5) { p.y = -2.5; if (p.vy < 0) p.vy = 0; } else if (p.y > LENGTH + 2.5) { p.y = LENGTH + 2.5; if (p.vy > 0) p.vy = 0; }
}

/**
 * U72: bodies the ball passes this tick (bit mask, ctx.BP.skip): the man who has just been tackled or robbed (the ball
 * comes off the tackle, not off his shins), and, for kicks.pass.human.clear_s after a human A pass, everybody but the
 * receiver who stands within clear_m of where the ball was kicked (owner: "it does not even get half way").
 */
export function ballSkip(ctx, state) {
  const aux = state.aux, b = state.ball, Tk = ctx.T.gameplay.tackle;
  let m = 0;
  if (aux.noOwnT > 0 && aux.noOwnId >= 0 && Tk.ballReach_m > 0 && b.lastTouch >= 0 && b.lastTeam !== state.players[aux.noOwnId].team) {
    const act = state.players[b.lastTouch].act;    // (only off a slide / steal: noOwn also marks a keeper who got fingertips to a shot)
    if (act === 'slide' || act === 'steal') m |= 1 << aux.noOwnId;
  }
  if (aux.noOwnT > 0 && aux.noOwnId >= 0 && b.owner >= 0 && state.players[b.owner].ctrl >= 0 && state.players[b.owner].team !== state.players[aux.noOwnId].team) {
    m |= 1 << aux.noOwnId;                          // a human has just taken it off him: it does not bounce back off his legs
  }
  const K = ctx.T.gameplay.kicks.pass.human, i = aux.kickId;
  if ((aux.atG & AT_G_CLEAR) && i >= 0 && b.owner < 0 && b.lastTouch === i && aux.kickT < K.clear_s) {
    const p = state.players[i];
    for (let j = 0; j < state.players.length; j++) {
      const q = state.players[j], dx = q.x - p.x, dy = q.y - p.y;
      if (j !== i && j !== aux.passTo && dx * dx + dy * dy < K.clear_m * K.clear_m) m |= 1 << j;
    }
  }
  return m;
}

/**
 * U72: the man who has just lost the ball to a slide or a steal (aux.noOwnId, while noOwnT) is off balance: he moves at
 * tackle.victimMul of what he wants. He used to run off at top speed glued to the ball, as if he still had it.
 */
function wrongFooted(ctx, state) {
  const aux = state.aux, b = state.ball, v = aux.noOwnId, k = ctx.T.gameplay.tackle.victimMul ?? 1, l = b.owner >= 0 ? b.owner : b.lastTouch;
  if (!(k < 1) || !(aux.noOwnT > 0) || v < 0 || l < 0 || isGK(v) || state.phase !== 'play') return;
  const q = state.players[l], act = q.act;
  if (q.team === state.players[v].team || !(act === 'slide' || act === 'steal' || (b.owner === l && q.ctrl >= 0))) return;
  ctx.ivx[v] *= k; ctx.ivy[v] *= k;
}

/**
 * U72: a CPU opponent needs kicks.pass.human.read_s to read a human A pass; until then he goes on with the run he was in
 * (he used to turn onto the ball's line on the very tick of the kick: 45 % of the passes were cut out). The nearest men still
 * take a ball that comes within their reach.
 */
export function readPass(ctx, state) {
  wrongFooted(ctx, state);
  const aux = state.aux, b = state.ball, rd = ctx.T.gameplay.kicks.pass.human.read_s, i = aux.kickId;
  if (!(rd > 0) || !(aux.atG & AT_G_CLEAR) || i < 0 || b.owner >= 0 || b.lastTouch !== i || aux.kickT >= rd || state.phase !== 'play') return;
  const o0 = (1 - state.players[i].team) * 11;
  for (let j = o0 + 1; j < o0 + 11; j++) {
    const q = state.players[j];
    if (q.ctrl < 0 && !isScripted(q.act)) { ctx.ivx[j] = q.vx; ctx.ivy[j] = q.vy; }
  }
}

const _ln = new Float64Array(2);
/**
 * U72: the spot (out) a human A pass to (tx, ty) is played to: beside the receiver, up to K.shift_m, when an opponent
 * stands within K.lane_m of the straight line; the smallest shift that leaves the line open. (tx, ty) when none is better.
 */
function openLane(state, i, K, tx, ty, out) {
  const b = state.ball, p = state.players[i], dx = tx - b.x, dy = ty - b.y, d = sqrt(dx * dx + dy * dy) || 1;
  let best = 1e9;
  out[0] = tx; out[1] = ty;
  for (let k = 0; k < 9; k++) {
    const s = ((k & 1 ? 1 : -1) * ((k + 1) >> 1) * K.shift_m) / 4, x = tx - (dy / d) * s, y = ty + (dx / d) * s;
    if (x < 1 || x > WIDTH - 1) continue;
    let c = 0.25 * (s < 0 ? -s : s);
    for (let j = (1 - p.team) * 11; j < (1 - p.team) * 11 + 11; j++) {
      const o = state.players[j], ox = o.x - b.x, oy = o.y - b.y;
      if (o.sentOff || ox * dx + oy * dy < 0 || ox * ox + oy * oy < K.clear_m * K.clear_m) continue;
      const g = K.lane_m - distToSeg(o.x, o.y, b.x, b.y, x, y);
      if (g > 0) c += 2 * g;
    }
    if (c < best - 1e-9) { best = c; out[0] = x; out[1] = y; }
  }
}

/** U72: CPU player i has just lost the ball to a human (steal.noOwn_s / tackle.knockNoOwn_s): he does not slide at once to get it back. */
function robbed(state, i) {
  const aux = state.aux, l = state.ball.owner >= 0 ? state.ball.owner : state.ball.lastTouch;
  return aux.noOwnT > 0 && aux.noOwnId === i && state.players[i].ctrl < 0 && l >= 0 && state.players[l].ctrl >= 0 && state.players[l].team !== state.players[i].team;
}

/** U92 (D-U92-1): the verdict of a steal pressed out of a contain (ctl.gd GOOD / BAD), 0 = an ordinary steal. */
function stealTiming(state, p) { const g = p.ctrl >= 0 ? state.ctl[p.ctrl].gd : 0; return g >= GD.GOOD ? g : 0; }
/** U92: a contained steal that missed leaves him beaten this much longer. */
function stealLate(ctx, state, i) {
  const p = state.players[i];
  return stealTiming(state, p) && state.aux.actHit & (1 << i) ? ctx.T.gameplay.duel?.contain?.miss_s ?? 0 : 0;
}

/** U72 (D-U72-3): a standing steal by player i: he lunges at the carrier's ball (see gameplay.steal). */
function startSteal(ctx, state, i) {
  const p = state.players[i];
  p.act = 'steal'; p.actT = 0;
  lunge(ctx, state, p);
  state.aux.actHit &= ~(1 << i);
}

/** U72: his lunge follows the ball: velocity = the ball's + what closes the gap in 0.1 s, at most lungeMul x his top speed. */
function lunge(ctx, state, p) {
  const S = ctx.T.gameplay.steal, b = state.ball, dx = b.x - p.x, dy = b.y - p.y, d = sqrt(dx * dx + dy * dy) || 1, g = (d - 0.5) / (0.1 * d);
  const vx = b.vx + dx * g, vy = b.vy + dy * g, v = sqrt(vx * vx + vy * vy), top = planSpeed(ctx.T, p) * S.lungeMul, k = v > top ? top / v : 1;
  p.vx = vx * k; p.vy = vy * k;
  p.actDir = atan2(dy, dx); p.face = p.actDir;
}

/** U72: chance of a standing steal by q on carrier o: where he stands to him, defender against attacker, the move he is in, legs. */
export function stealChance(ctx, o, q) {
  const S = ctx.T.gameplay.steal, ST = ctx.T.gameplay.player.stamina, SM = ST && ST.enabled ? ST.tackleTiredMul ?? 0 : 0;
  const dx = q.x - o.x, dy = q.y - o.y, d = sqrt(dx * dx + dy * dy) || 1, c = (dx * cos(o.face) + dy * sin(o.face)) / d;   // 1 = in front of him
  let pr = S.base + (c > 0 ? S.front * c : -S.behind * c) + S.perPoint * (q.attr.tackling - o.attr.dribbling);
  if (o.skCd > 0) pr *= skillStealMul(ctx, o);
  if (SM > 0) pr *= (1 - SM * (1 - q.stamina)) * (1 + SM * (1 - o.stamina));
  return clamp(pr, S.clamp[0], S.clamp[1]);
}

/** U92 (D-U92-1): won round the carrier's body the ball may lie beyond dribble.ownDist_m: it comes within it, or he would lose it at once. */
function toFeet(ctx, p, b) {
  const m = ctx.T.gameplay.dribble.ownDist_m * 0.8, dx = b.x - p.x, dy = b.y - p.y, d = sqrt(dx * dx + dy * dy);
  if (d > m) { b.x = p.x + dx * m / d; b.y = p.y + dy * m / d; }
}

/** U92 (D-U92-1): a well-timed steal, and the carrier has just let the ball go (a sharp turn, a heavy touch): it is his if he reaches it. */
function stealLoose(ctx, state, i) {
  const p = state.players[i], b = state.ball, CT = ctx.T.gameplay.duel?.contain;
  if (!CT || stealTiming(state, p) !== GD.GOOD || b.lastTeam === p.team || b.z > ctx.T.gameplay.dribble.ownMaxZ_m) return;
  if (b.vx * b.vx + b.vy * b.vy > CT.loose_mps * CT.loose_mps || dist(p.x, p.y, b.x, b.y) > ctx.T.gameplay.steal.reach_m) return;
  const v = b.lastTouch;
  state.aux.actHit |= 1 << i;
  gain(state, i); toFeet(ctx, p, b);
  if (v < 0) return;
  state.aux.noOwnId = v; state.aux.noOwnT = ctx.T.gameplay.steal.noOwn_s;
  emit(ctx.events, state.tick, 'tackle', 'by', i, 'victim', v, 'won', 1, 'slide', 0);
}

/** U72: the foot of a standing steal meets the ball (one try per act). */
function stealContact(ctx, state, i) {
  const G = ctx.T.gameplay, S = G.steal, p = state.players[i], b = state.ball, aux = state.aux, bit = 1 << i, v = b.owner;
  if (state.phase !== 'play' || ctx.foulBy >= 0 || (aux.actHit & bit) || (b.flags & HELD)) return;
  if (v < 0) { stealLoose(ctx, state, i); return; }
  const o = state.players[v];
  if (o.team === p.team || (dist(p.x, p.y, b.x, b.y) > S.reach_m && dist(p.x, p.y, o.x, o.y) > S.bodyReach_m)) return;
  aux.actHit |= bit;
  const tm = stealTiming(state, p), CT = G.duel?.contain;   // U92
  let pr = stealChance(ctx, o, p) * bodyMul(ctx, state, o, p);
  if (tm && CT) pr = clamp(pr + (tm === GD.GOOD ? CT.good : -CT.bad), 0.05, 0.96);
  if (rand(state) < pr) {
    if (rand(state) < S.pokeP && tm !== GD.GOOD) {
      const a = p.actDir + (rand(state) - 0.5) * 1.6, s = lerp2(S.poke_mps, rand(state));
      noteLoss(state, o.team);
      b.owner = -1; kickBall(b, cos(a) * s, sin(a) * s, 0.5, 0, i); b.at.t = AT_NEVER;
      b.lastTouch = i; b.lastTeam = p.team; aux.passTo = -1; aux.shot = 0; aux.noDirect = 0;
    } else { gain(state, i); if (tm === GD.GOOD) toFeet(ctx, p, b); }   // (gain ends the act: he has it at his feet)
    aux.noOwnId = v; aux.noOwnT = S.noOwn_s;
    emit(ctx.events, state.tick, 'tackle', 'by', i, 'victim', v, 'won', 1, 'slide', 0);
    return;
  }
  p.vx *= 0.2; p.vy *= 0.2;
  const dx = p.x - o.x, dy = p.y - o.y, c = (dx * cos(o.face) + dy * sin(o.face)) / (sqrt(dx * dx + dy * dy) || 1);
  const pf = ((c < -0.5 ? S.foulBehind : c < 0.5 ? S.foulSide : 0) - G.tackle.foulPerTackling * p.attr.tackling * 0.5) * (G.tackle.refereeMul[aux.ref] ?? 1);
  if (!(pf > 0) || rand(state) >= pf) return;
  ctx.foulBy = i; ctx.foulOn = v; ctx.foulX = o.x; ctx.foulY = o.y; ctx.foulKind = 1; ctx.foulPoss = 1; ctx.foulSub = c < -0.5 ? 3 : 2;
  ctx.foulSev = G.tackle.sevBase * 0.5 + G.tackle.sevRand * rand(state);
  knockDown(o, G.player.fallAfterFoul_s);
  b.owner = -1;
  emit(ctx.events, state.tick, 'tackle', 'by', i, 'victim', v, 'won', 0, 'slide', 0);
}

/**
 * Slide hitbox (capsule p → p + dir·hitboxLength, r hitboxRadius): ball first
 * or body (foul check). The body test reaches further (+0.36 m) than the ball
 * test (+ball radius), so a slide that meets the man and the ball on the same
 * tick, or the ball within tackle.ballFirstSlack_m of the hitbox, counts as
 * ball-first (B2-fix-game: side slides were 85 % fouls because the body was
 * always "first").
 */
function slideContacts(ctx, state, i) {
  if (state.phase !== 'play') return;              // U4: a slide finishing during the foul stoppage touches nothing
  const Tk = ctx.T.gameplay.tackle, p = state.players[i], b = state.ball, aux = state.aux, bit = 1 << i;
  const dx = cos(p.actDir), dy = sin(p.actDir);
  const ex = p.x + dx * Tk.hitboxLength_m, ey = p.y + dy * Tk.hitboxLength_m;
  const ballOk = !(aux.slideBall & bit) && !(ctx.actBall >= 0) && !(b.flags & HELD) && b.z < 0.5 && !((ballSkip(ctx, state) >> i) & 1);   // U72: (a clean A pass has already gone)
  const ballD = ballOk ? distToSeg(b.x, b.y, p.x, p.y, ex, ey) : 1e9;
  if (ballD < Tk.hitboxRadius_m + ctx.BP.r + (Tk.ballReach_m ?? 0)) { if (slideWinBall(ctx, state, i)) return; }
  if (aux.slideBody & bit) return;
  for (let j = 0; j < state.players.length; j++) {
    const q = state.players[j];
    if (q.team === p.team || q.sentOff || isFloored(q.act) || q.act === 'slide') continue;
    if (distToSeg(q.x, q.y, p.x, p.y, ex, ey) >= Tk.hitboxRadius_m + (Tk.bodyHitExtra_m ?? 0.36)) continue;
    aux.slideBody |= bit;
    if (aux.slideBall & bit) return;               // won the ball first: fair
    const along = dx * cos(q.face) + dy * sin(q.face);
    const behind = along > 0.5 ? 1 : 0;             // sliding into his back
    const side = along >= -0.5 && along <= 0.5 ? 1 : 0;
    const ref = Tk.refereeMul[aux.ref] ?? 1, tck = Tk.foulPerTackling * p.attr.tackling;
    // a slide aimed through the ball (it lies on the rest of the slide's path, or within
    // ballFirstSlack_m of the hitbox) wins it unless the clip is called (foulBase + foulThroughBehind from behind)
    if (ballOk && (b.owner === j || b.owner < 0) && (ballD < Tk.hitboxRadius_m + Tk.ballFirstSlack_m || slideReaches(ctx, p, b, dx, dy))) {
      if (rand(state) >= (Tk.foulBase + Tk.foulThroughBehind * behind - tck) * ref) { slideWinBall(ctx, state, i); return; }
    }
    const pf = (Tk.foulBase + Tk.foulBodyFirst * (side ? Tk.foulSideMul : 1) + Tk.foulBehind * behind - tck) * ref;
    if (rand(state) < pf) {
      const sp = sqrt(p.vx * p.vx + p.vy * p.vy);
      ctx.foulBy = i; ctx.foulOn = j; ctx.foulX = q.x; ctx.foulY = q.y; ctx.foulKind = 0;
      ctx.foulPoss = b.owner === j || aux.passTo === j || dist(b.x, b.y, q.x, q.y) < 2 ? 1 : 0;
      // U3 (D-U3-game-2): late = the ball was not there to win (gone / not on the slide's path)
      const late = ballOk && (ballD < Tk.hitboxRadius_m + Tk.ballFirstSlack_m || slideReaches(ctx, p, b, dx, dy)) ? 0 : 1;
      ctx.foulSev = Tk.sevBase + Tk.sevBehind * behind + Tk.sevLate * late + sp / Tk.sevSpeedDiv_mps + Tk.sevRand * rand(state);   // yellow > yellowSeverity, red > redSeverity or 2nd yellow
      knockDown(q, ctx.T.gameplay.player.fallAfterFoul_s);
      if (b.owner === j) b.owner = -1;
    } else if (b.owner === j) {
      // fair body challenge: the ball spills loose
      noteLoss(state, 1 - p.team);
      b.owner = -1; b.vx = q.vx * 0.5 + cos(p.actDir) * (Tk.spill_mps ?? 3); b.vy = q.vy * 0.5 + sin(p.actDir) * (Tk.spill_mps ?? 3);
      if (Tk.spillVz_mps > 0) b.vz = Tk.spillVz_mps;   // U72: it jumps off the challenge
      b.lastTouch = i; b.lastTeam = p.team;
      aux.noOwnId = j; aux.noOwnT = Tk.knockNoOwn_s ?? 0.3;
      emit(ctx.events, state.tick, 'tackle', 'by', i, 'victim', j, 'won', 1, 'slide', 1);
    }
    return;
  }
}

/** True if the ball lies on the rest of the slide's path (stopping distance + hitbox, within the hitbox radius). */
function slideReaches(ctx, p, b, dx, dy) {
  const Tk = ctx.T.gameplay.tackle;
  const rx = b.x - p.x, ry = b.y - p.y, s = rx * dx + ry * dy, perp = abs(rx * dy - ry * dx);
  const v2 = p.vx * p.vx + p.vy * p.vy, rest = v2 / (2 * Tk.slideDecel_mps2) + Tk.hitboxLength_m;
  return s > 0 && s < rest && perp < Tk.hitboxRadius_m + ctx.BP.r;
}

/** Slide meets the ball: knock it 8–12 m/s, steered ±60° by the stick (human) or toward the attack (AI). False for a team-mate's ball. */
function slideWinBall(ctx, state, i) {
  const p = state.players[i], b = state.ball, aux = state.aux, bit = 1 << i;
  aux.slideBall |= bit;
  const victim = b.owner;
  if (b.owner >= 0 && state.players[b.owner].team === p.team && b.owner !== i) return false;  // never tackle a team-mate
  ctx.actBall = i;
  const K = ctx.T.gameplay.kicks.tackleKnock;
  let steer = p.actDir;
  if (p.ctrl >= 0 && ctx.stickMag[p.ctrl] > 0) steer = ctx.stickAng[p.ctrl];
  else if (p.ctrl < 0) steer = attackAngle(p.team, state.half) + (rand(state) - 0.5) * 2 * K.steer_deg * DEG;
  const lim = K.steer_deg * DEG, da = wrapAngle(steer - p.actDir);
  const a = p.actDir + (da > lim ? lim : da < -lim ? -lim : da);
  const v = lerp2(K.v_mps, rand(state)), vz = lerp2(K.vz_mps, rand(state));
  if (b.lastTeam >= 0 && b.lastTeam !== p.team) noteLoss(state, b.lastTeam);
  // U5-game (D-U5-game-14): a loose ball slid away the very tick an opponent kicked it is not his
  // to collect again in the same tick (was: pass event, then the passer dribbling on with it)
  const justKicked = victim < 0 && ctx.kickBy >= 0 && ctx.kickBy !== i ? ctx.kickBy : -1;   // tick-local (no hidden aux: guest prediction agrees)
  b.owner = -1;
  kickBall(b, cos(a) * v, sin(a) * v, vz, 0, i);
  b.at.t = AT_NEVER;
  b.lastTouch = i; b.lastTeam = p.team;
  aux.kickId = i; aux.kickT = 0; aux.passTo = -1; aux.shot = 0; aux.noDirect = 0;
  if (victim >= 0 && victim !== i) { aux.noOwnId = victim; aux.noOwnT = ctx.T.gameplay.tackle.knockNoOwn_s ?? 0.3; }
  else if (justKicked >= 0) { aux.noOwnId = justKicked; aux.noOwnT = 0.3; }
  emit(ctx.events, state.tick, 'tackle', 'by', i, 'victim', victim, 'won', 1, 'slide', 1);
  return true;
}

/**
 * U72: the ball is within a human's (longer) heading reach but still coming nearer: he waits for it, so that it meets his
 * head and not the air beside him, unless it would drop under head height or the jump would end first.
 */
function meetsBetter(ctx, p, b, H) {
  const dt = ctx.dt, dx = b.x - p.x, dy = b.y - p.y, d = dx * dx + dy * dy;
  if (d < 0.35 * 0.35 || p.actT > H.jumpTime_s - 3 * dt) return false;
  const nx = dx + (b.vx - p.vx) * dt, ny = dy + (b.vy - p.vy) * dt;
  return nx * nx + ny * ny < d - 1e-4 && b.z + b.vz * dt > H.headZ_m[0];
}

/** Header / volley contact during a 'header' act (one contact per act). */
function headerContact(ctx, state, i, diving) {
  const G = ctx.T.gameplay, p = state.players[i], b = state.ball, aux = state.aux, bit = 1 << i;
  if (state.phase !== 'play') return;              // U4: dead ball during the foul stoppage
  if ((aux.actHit & bit) || ctx.actBall >= 0 || b.owner >= 0 || (b.flags & HELD)) return;
  const H = G.header, hd = p.attr.heading;
  if (diving) {
    // U13: the head leads the flying body by dive.headFwd_m (contact along body → head, the ball
    // would otherwise hit the flying body first); the ball low enough to be headed
    const D = H.dive, zc = b.z + ctx.BP.r;
    const hx = p.x + cos(p.face) * D.headFwd_m, hy = p.y + sin(p.face) * D.headFwd_m;
    if (distToSeg(b.x, b.y, p.x, p.y, hx, hy) > D.reach_m + (D.reachPerPoint_m ?? 0) * (hd - 5) || zc > D.z_m[1] + 0.25 || zc < D.z_m[0] - 0.2) return;
  } else if (dist(p.x, p.y, b.x, b.y) > 0.9 + (H.reachPerPoint_m ?? 0) * (hd - 5) + (p.ctrl >= 0 ? H.human?.reach_m ?? 0 : 0) || b.z > H.headZ_m[1] + H.jumpBoost_m * (0.7 + 0.06 * hd) - ctx.BP.r) return;   // U5 heading reach
  else if (p.ctrl >= 0 && H.human && meetsBetter(ctx, p, b, H)) return;   // U72
  // U5-fix-game (D-U5-fix-game-5): an aerial duel — an opponent in a header act within duel_m:
  // this contact happens with p = clamp(0.5 + duelPerPoint·(heading − his heading)); else the duel is lost
  if (H.duelPerPoint > 0 && !diving) {
    for (let j = (1 - p.team) * 11; j < (1 - p.team) * 11 + 11; j++) {
      const q = state.players[j];
      if (q.sentOff || q.act !== 'header' || (aux.actHit & (1 << j))) continue;
      const dx = q.x - p.x, dy = q.y - p.y;
      if (dx * dx + dy * dy > H.duel_m * H.duel_m) continue;
      const pw = clamp(0.5 + H.duelPerPoint * (hd - q.attr.heading), 0.1, 0.9);
      if (rand(state) >= pw) { aux.actHit |= bit; return; }
      break;
    }
  }
  aux.actHit |= bit; ctx.actBall = i;
  const t0 = p.actT;
  if (p.ctrl >= 0 && ctx.stickMag[p.ctrl] > 0) p.actDir = ctx.stickAng[p.ctrl];   // U72: the stick at the contact aims it
  const aim = assistedAim(ctx, state, i, p.actDir);
  if (b.z < G.controls.volleyMaxZ_m - ctx.BP.r && !diving) {
    const S = G.kicks.shot, V = G.kicks.volley;
    const sp = (rand(state) - 0.5) * 2 * V.spread_deg * DEG;
    const v = topShot(S, lerp2(S.vxy_mps, 0.7) * V.shotMul * (S.attrBase + S.attrPerPoint * p.attr.shooting) * (S.powerMul ?? 1));
    kickAlong(ctx, state, i, aim + sp, v, 1 + rand(state), 'volley', 0.7);
  } else {
    const Hk = G.kicks.header;
    // header accuracy (headers only; a volley keeps its own shooting spread): ± headErr_deg·(10 − heading)/5, heading 10 = exact
    const herr = H.headErr_deg > 0 ? (rand(state) - 0.5) * 2 * H.headErr_deg * DEG * (10 - hd) / 5 : 0;
    const toGoal = dist(b.x, b.y, CX, attackGoalY(p.team, state.half));
    const vz = toGoal < 22 ? lerp(Hk.vz_mps[0], 1, rand(state)) : lerp(1, Hk.vz_mps[1], rand(state));
    kickAlong(ctx, state, i, aim + herr, lerp2(Hk.v_mps, rand(state)) * (1 + (H.powerPerPoint ?? 0) * (hd - 5)) * (toGoal < 22 ? Hk.powerMul ?? 1 : 1), vz, 'header', 0.6);   // U57: a header at goal × powerMul
  }
  if (diving) { p.act = 'divehead'; p.actT = t0; }  // U13: the flight goes on (kick() set 'kick', actT 0)
  else p.act = 'header';                           // keep the header act running (kick() set 'kick')
  aerialFoul(ctx, state, i);
}

/**
 * Aerial challenge in the box (B3/sim-alloc-balance): a defender who wins a
 * header inside his own box through an attacker also jumping for it (within
 * 1.2 m, in a header act) climbs on him with tackle.aerialFoulP → penalty.
 */
function aerialFoul(ctx, state, i) {
  const p = state.players[i], P = ctx.T.gameplay.tackle.aerialFoulP ?? 0;
  if (P <= 0 || !objInPenaltyBox(p, defendedEnd(p.team, state.half))) return;
  for (let j = (1 - p.team) * 11 + 1; j < (1 - p.team) * 11 + 11; j++) {
    const q = state.players[j], dx = q.x - p.x, dy = q.y - p.y;
    if (q.sentOff || q.act !== 'header' || dx * dx + dy * dy > 1.44) continue;
    if (rand(state) < P) {
      ctx.foulBy = i; ctx.foulOn = j; ctx.foulX = q.x; ctx.foulY = q.y; ctx.foulSev = 0.2 * rand(state);
      ctx.foulKind = 2; ctx.foulPoss = 0;
      knockDown(q, ctx.T.gameplay.player.fallAfterFoul_s);
    }
    return;
  }
}

// ---------------------------------------------------------------------------
// Keeper: dives, saves, catches (§3.2 Keeper)
// ---------------------------------------------------------------------------

/** Start a keeper dive along ang (7.5 m/s for diveTime, then diveGround on the floor). */
export function startDive(ctx, state, i, ang) {
  const K = ctx.T.gameplay.keeper, p = state.players[i];
  p.act = 'dive'; p.actT = 0; p.actDir = ang;
  const v = K.diveSpeed_mps * (K.diveAttrBase + K.diveAttrPerPoint * p.attr.keeping);   // better keepers dive further
  p.vx = cos(ang) * v; p.vy = sin(ang) * v;
}

/**
 * Keeper saves, before the ball moves (step 4): a ball whose path this tick
 * passes within reach of a keeper inside his own box (standing: bodyReach,
 * jump catch up to jumpCatchZ; diving: bodyReach + 0.2, up to 1.9 m) is
 * caught (p = clamp(catchBase − v/catchSpeedDiv − off/catchOffDiv) × keeping)
 * or parried (0.5·v at 30–70° out). Slow balls are simply gathered. A ball
 * beyond edgeFrom·reach may slip past (edgeMiss × edge fraction × v/edgeRefSpeed).
 */
export function keeperSaves(ctx, state) {
  const K = ctx.T.gameplay.keeper, b = state.ball, aux = state.aux, dt = ctx.dt;
  // U11: a diving keeper meets a carrier's ball at his feet (smother; its own function)
  if (b.owner >= 0 && !(b.flags & HELD) && state.phase === 'play' && ctx.foulBy < 0 && K.smotherBase !== undefined) { keeperSmother(ctx, state); return; }
  if (b.owner >= 0 || (b.flags & HELD) || state.phase !== 'play' || ctx.foulBy >= 0) return;   // U4: no catch on a foul tick (the whistle wins)
  for (let t = 0; t < 2; t++) {
    const i = t * 11, p = state.players[i];
    if (p.sentOff || isFloored(p.act) || p.act === 'kick') continue;
    if (aux.bpRule && bpBanned(state, t)) continue;   // U21: a back pass is played with the feet (possession), never caught / parried
    if (aux.kickId === i && aux.kickT < 0.4) continue;
    if (aux.noOwnId === i && aux.noOwnT > 0) continue;
    const end = defendedEnd(t, state.half);
    if (!objInPenaltyBox(p, end)) continue;
    const diving = p.act === 'dive';
    let R = (K.bodyReach_m + (diving ? K.diveBodyExtra_m ?? 0.2 : 0)) * (K.reachAttrBase + K.reachAttrPerPoint * p.attr.keeping);
    let zMax = diving ? K.diveCatchZ_m ?? 1.9 : K.jumpCatchZ_m - 0.6;   // KEEPER-DIVE: diveCatchZ_m (was 1.9)
    // U11: a human keeper's dive has the height he chose (ctl.gkH: 1 low = 0..lowDiveZ_m, 2 mid = midDiveZ_m[0..1])
    let zMin = -1;
    if (diving && p.ctrl >= 0) { const h = state.ctl[p.ctrl].gkH; if (h === 1) zMax = K.lowDiveZ_m; else if (h === 2) { zMin = K.midDiveZ_m[0]; zMax = K.midDiveZ_m[1]; } }
    // U73: a leaping dive reaches balls up to leapZ_m, with less reach the higher they are (above diveCatchZ_m)
    if (diving && K.leapZ_m > zMax && b.z > zMax && (p.ctrl < 0 || state.ctl[p.ctrl].gkH === 0)) { R *= 1 - K.leapLoss * ((b.z - zMax) / (K.leapZ_m - zMax)); zMax = K.leapZ_m; }
    // U74: a ball along the ground at a diving keeper: both arms are stretched on the grass (view: 'dive_low')
    if (diving && K.lowReach_m > 0 && b.z < K.lowEdgeZ_m) R += K.lowReach_m;
    if (b.z > zMax || b.z < zMin) continue;
    // = distToSeg(p, ball → ball + v·dt), inline (per-tick path: no boxed double arguments)
    const ex = (b.x + b.vx * dt) - b.x, ey = (b.y + b.vy * dt) - b.y, l2 = ex * ex + ey * ey;   // (not v·dt: same bits as before)
    let u = l2 > 1e-12 ? ((p.x - b.x) * ex + (p.y - b.y) * ey) / l2 : 0;
    u = u < 0 ? 0 : u > 1 ? 1 : u;
    const fx = b.x + ex * u - p.x, fy = b.y + ey * u - p.y;
    let off = sqrt(fx * fx + fy * fy);
    if (off > R) continue;
    // U11 (owner: "stop the ground balls that come straight at him"): the save is judged on the ball's
    // closest approach to him over this tick and the next offLook_ticks (relative motion), not on the
    // first point of this tick's segment inside his reach: at 25 m/s that point was always near the
    // edge of his reach, so a shot straight at him rolled the fingertip miss (~11 % of them went in)
    const look = K.offLook_ticks ?? 0;
    if (look > 0) {
      const rx = (b.vx - p.vx) * dt * (1 + look), ry = (b.vy - p.vy) * dt * (1 + look), r2 = rx * rx + ry * ry;
      let w = r2 > 1e-12 ? ((p.x - b.x) * rx + (p.y - b.y) * ry) / r2 : 0;
      w = w < 0 ? 0 : w > 1 ? 1 : w;
      const gx = b.x + rx * w - p.x, gy = b.y + ry * w - p.y, o2 = sqrt(gx * gx + gy * gy);
      if (o2 < (K.offLookMax_m ?? 9)) off = o2 < off ? o2 : off;   // only a ball really at his body (offLookMax_m)
    }
    const v = sqrt(b.vx * b.vx + b.vy * b.vy + b.vz * b.vz);
    const shot = aux.shot === 2 - t;                 // a shot by the other team
    // reflex (B3-fix-game): a shot reaching the keeper within reflex_s of the kick finds his hands
    // still coming up: beyond reach × (reflexReachMin + (1 − reflexReachMin)·kickT/reflex_s) it
    // beats him unless one reflexSaveP roll comes up (then the save below as usual). Close-range
    // finishes now beat him more often than 20 m+ shots he has watched all the way, and are not
    // certain either way (the critic's 100 % cells)
    if (shot && aux.kickT < K.reflex_s && off > R * (K.reflexReachMin + (1 - K.reflexReachMin) * (aux.kickT / K.reflex_s)) &&
        rand(state) >= K.reflexSaveP) {
      aux.noOwnId = i; aux.noOwnT = 0.2;
      return;
    }
    // fingertips (S6b): a fast ball near the edge of reach can squeeze past (one roll per ball)
    // U3-fix-game (D-U3-fix-game-3): a ball slower than edgeMinV_mps never squeezes past him (a
    // 10 m/s roller straight at him used to 'fingertip' off his body ~16 % of the time and the
    // rebound was scored); faster shots keep the B3 fingertip rule (the save-rate balance)
    const edge = v >= (K.edgeMinV_mps ?? 6) ? (off - K.edgeFrom * R) / (R * (1 - K.edgeFrom)) : 0;
    // a shot he has watched for longer than edgeSeen_s is met with firmer hands (B3-fix-game):
    // the fingertip chance falls as edgeSeen_s / kickT, so 20 m+ shots slip past less often
    const seenF = shot && aux.kickT > K.edgeSeen_s ? K.edgeSeen_s / aux.kickT : 1;
    // U15 (owner: low shots slipped under a diving keeper): a diving keeper's body lies along the
    // grass, so a ball below lowEdgeZ_m squeezes past his fingertips less often (× lowEdgeMul)
    const lowF = diving && b.z < (K.lowEdgeZ_m ?? 0) ? K.lowEdgeMul ?? 1 : 1;
    const fk = (b.flags & BALL_FLAGS.DIP) !== 0;     // U73: a free kick at goal: firmer hands
    if (edge > 0 && v >= 6 && K.edgeMiss > 0 && rand(state) < edge * K.edgeMiss * (fk ? K.fkEdge : 1) * seenF * lowF * clamp(v / K.edgeRefSpeed_mps, 0, 1.5)) {
      aux.noOwnId = i; aux.noOwnT = 0.2;
      return;
    }
    // near-post power (U1-fix-game, D-U1-fix-5): a keeper covering his near post (within
    // nearPostBeatDist_m of it) can be beaten by a hard shot: p = nearPostBeat·clamp((v − 20)/12, 0, 1)
    // (the near-post cover had made near-post shots 100 % saves, which felt scripted)
    if (shot && !fk && nearPostBeaten(K, state, p, v)) {
      aux.noOwnId = i; aux.noOwnT = 0.2;
      return;
    }
    let pc = v < 6 ? 1 : clamp(K.catchBase - v / K.catchSpeedDiv_mps - off / K.catchOffDiv_m, K.catchClamp[0], K.catchClamp[1]);
    // U11: a low ball straight into his body (≤ bodyBlockZ_m, within bodyBlock_m) is gathered more often
    if (b.z <= (K.bodyBlockZ_m ?? 0) && off < (K.bodyBlock_m ?? 0)) pc += (K.bodyCatchBonus ?? 0) * (1 - off / K.bodyBlock_m);
    pc *= 0.8 + 0.04 * p.attr.keeping;
    if (shot) { if (t === 0) aux.saves0++; else aux.saves1++; if (t === 0) aux.onTgt1++; else aux.onTgt0++; }
    if (v < 6 || rand(state) < pc) {
      catchBall(ctx, state, i);
      if (shot || v >= 6) emit(ctx.events, state.tick, 'save', 'gk', i, 'team', t, 'catch', 1);
    } else {
      // parry, to the side the ball was going: tipped round the post for a corner
      // (parryOutChance, B3/sim-alloc-balance), else 0.5·v back into play 30–70° from the goal line
      if (rand(state) < (K.parryOutChance ?? 0)) deflectBehind(state, end, K.parryOut, sqrt(b.vx * b.vx + b.vy * b.vy));
      else {
        const into = end === 1 ? -1 : 1;
        const side = b.vx > 0 ? 1 : b.vx < 0 ? -1 : (rand(state) < 0.5 ? -1 : 1);
        const ang = lerp2(K.parryAngle_deg, rand(state)) * DEG;          // from the goal line
        const s = K.parrySpeedMul * sqrt(b.vx * b.vx + b.vy * b.vy);
        b.vx = side * cos(ang) * s; b.vy = into * sin(ang) * s; b.vz = 1.5 + 1.5 * rand(state);
      }
      b.spin = 0; b.at.t = AT_NEVER; b.flags &= ~BALL_FLAGS.DIP;
      b.lastTouch = i; b.lastTeam = t;
      aux.kickId = i; aux.kickT = 0; aux.noOwnId = i; aux.noOwnT = 0.5; aux.shot = 0; aux.noDirect = 0;
      emit(ctx.events, state.tick, 'save', 'gk', i, 'team', t, 'catch', 0);
    }
    return;
  }
}

/**
 * U11: keeper smother. A diving keeper (inside his box) whose reach (bodyReach + diveBodyExtra, by
 * keeping) meets an opposing carrier's ball below smotherZ_m, once per dive (aux.noOwn on a miss):
 * one roll r — r < pWin = clamp(smotherBase + smotherPerPoint·(keeping − carrier dribbling)) he
 * claims it (in his hands, a 'tackle' event won by him); r < pWin + smotherFoulP·(1 − 0.06·(keeping − 5))
 * a foul (the carrier goes down; in the box = a penalty, rules.js); else the striker gets past (the
 * keeper cannot gather for the rest of his dive and time on the floor).
 */
function keeperSmother(ctx, state) {
  const K = ctx.T.gameplay.keeper, b = state.ball, aux = state.aux, o = state.players[b.owner];
  const i = (1 - o.team) * 11, p = state.players[i];
  if (p.act !== 'dive' || p.sentOff || b.z > K.smotherZ_m || (aux.noOwnId === i && aux.noOwnT > 0)) return;
  if (!objInPenaltyBox(p, defendedEnd(p.team, state.half))) return;
  const R = (K.bodyReach_m + (K.diveBodyExtra_m ?? 0.2)) * (K.reachAttrBase + K.reachAttrPerPoint * p.attr.keeping);
  const dx = b.x - p.x, dy = b.y - p.y;
  if (dx * dx + dy * dy > R * R) return;
  const kp = p.attr.keeping, victim = b.owner;
  const pw = clamp(K.smotherBase + K.smotherPerPoint * (kp - o.attr.dribbling), K.smotherClamp[0], K.smotherClamp[1]);
  const pf = K.smotherFoulP * (1 - 0.06 * (kp - 5));
  const r = rand(state);
  if (r < pw) {
    catchBall(ctx, state, i);
    emit(ctx.events, state.tick, 'tackle', 'by', i, 'victim', victim, 'won', 1, 'slide', 0);
  } else if (r < pw + pf) {
    ctx.foulBy = i; ctx.foulOn = victim; ctx.foulX = o.x; ctx.foulY = o.y;
    ctx.foulSev = 0.1 + 0.5 * rand(state); ctx.foulKind = 3; ctx.foulPoss = 1;
    knockDown(o, ctx.T.gameplay.player.fallAfterFoul_s);
    b.owner = -1;
  } else { aux.noOwnId = i; aux.noOwnT = K.diveTime_s - p.actT + K.diveGround_s; }
}

/** keeperSaves: keeper p stands within nearPostBeatDist_m of the post nearer the shooter; one roll scaled by the shot speed. */
function nearPostBeaten(K, state, p, v) {
  const aux = state.aux, b = state.ball;
  if (!(K.nearPostBeat > 0) || v < 20 || aux.kickId < 0) return false;
  const post = state.players[aux.kickId].x < CX ? CX - GOAL.halfWidth : CX + GOAL.halfWidth;
  const dp = post - p.x;
  if (dp > K.nearPostBeatDist_m || dp < -K.nearPostBeatDist_m) return false;
  const k = (v - 20) / 12;
  return rand(state) < K.nearPostBeat * (k > 1 ? 1 : k);
}

/**
 * Send the ball out of play over goal line `end`, wide of the post on the side
 * it was already travelling (a parry tipped round the post, a shot deflected
 * off a defender) at D.speedMul × speed (m/s, the incoming ball): D = { angle_deg: [min, max] from the goal line, speedMul,
 * vz_mps: [min, max] }. The angle is kept between 1.15 × the angle that
 * reaches the touchline first (else it is a throw-in) and 0.8 × the angle
 * that hits the post + 1 m; the loft takes it over heads, so it ends as a corner.
 */
export function deflectBehind(state, end, D, speed) {
  const b = state.ball;
  const side = b.vx > 0 ? 1 : b.vx < 0 ? -1 : (rand(state) < 0.5 ? -1 : 1);
  let ang = lerp2(D.angle_deg, rand(state)) * DEG;
  const h = end === 1 ? LENGTH - b.y : b.y, L = side * (CX + side * (GOAL.halfWidth + 1) - b.x);
  if (L > 0 && h > 0) { const lim = 0.8 * atan2(h, L); if (ang > lim) ang = lim; }
  if (h > 0) { const lo = 1.15 * atan2(h, side > 0 ? WIDTH - b.x : b.x); if (ang < lo) ang = lo; }
  const s = D.speedMul * speed;
  b.vx = side * cos(ang) * s; b.vy = (end === 1 ? 1 : -1) * sin(ang) * s;
  b.vz = lerp2(D.vz_mps, rand(state));
}

/** Keeper i takes the ball in his hands (HELD). A human on his team takes control of him. */
export function catchBall(ctx, state, i) {
  const b = state.ball, p = state.players[i], aux = state.aux;
  if (b.lastTeam >= 0 && b.lastTeam !== p.team) noteLoss(state, b.lastTeam);
  b.owner = i; b.flags |= HELD; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0; b.at.t = AT_NEVER;
  b.lastTouch = i; b.lastTeam = p.team;
  p.act = 'catch'; p.actT = 0; p.vx = 0; p.vy = 0;
  aux.holdT = 0; aux.shot = 0; aux.passTo = -1; aux.noDirect = 0;
  // U8 co-op: one slot takes the keeper (the nearest), not both
  const ks = slotFor(state, p.team, i);
  if (ks >= 0) setControl(state, ks, i);
}

// ---------------------------------------------------------------------------
// Dribble (before the ball step) and possession (after it) — §3.2 Dribble
// ---------------------------------------------------------------------------

/**
 * Dribble spring for the owner: target = p + facing·lead(speed),
 * v_ball = v_p + (target − ball)·stiffness. Lead 0.65 m still → 0.95 m at top speed.
 */
export function dribble(ctx, state) {
  const b = state.ball;
  if (b.owner < 0 || (b.flags & HELD)) return;
  const D = ctx.T.gameplay.dribble, p = state.players[b.owner];
  if (isScripted(p.act)) return;
  if (p.act === 'skill') { skillDribble(ctx, state, b.owner); return; }   // U16/R1: the move's scripted target
  // planSpeed, clamp and sin/cos written inline / through _sc: no double crosses a call (per-tick path)
  const pl = ctx.T.gameplay.player, top = pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * p.attr.speed);
  const s = sqrt(p.vx * p.vx + p.vy * p.vy), f = s / top;
  let lead = D.leadStill_m + (D.leadTop_m - D.leadStill_m) * (f < 0 ? 0 : f > 1 ? 1 : f);
  if (ctx.sprint[b.owner] === 2) lead += D.sprintLead_m ?? 0;   // U10: sprinting (negative: the spring trails further at sprint speed, ownDist_m)
  _sc[0] = p.face; sincosAt(_sc, 0);
  const tx = p.x + _sc[1] * lead, ty = p.y + _sc[0] * lead;
  b.vx = p.vx + (tx - b.x) * D.stiffness_hz;
  b.vy = p.vy + (ty - b.y) * D.stiffness_hz;
  if (b.z < 0.05) { b.z = 0; b.vz = 0; }
  b.at.t = AT_NEVER;
}

/** Dribble loss on a sharp reverse at speed (§3.2): ball runs on at 1.4·v, 0.25 s no-own. */
export function loseOnReverse(ctx, state, i) {
  const D = ctx.T.gameplay.dribble, p = state.players[i], b = state.ball, dvx = ctx.ivx[i], dvy = ctx.ivy[i];
  const s = sqrt(p.vx * p.vx + p.vy * p.vy), ds = sqrt(dvx * dvx + dvy * dvy);
  const pl = ctx.T.gameplay.player, top = pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * p.attr.speed);
  if (ds < 1e-6 || s < D.loseSpeedFrac * top * pl.withBallMul) return;
  // U16/R1 (D-U16-R1-2): a human who has just tapped SPRINT may be flicking the stick back for a
  // drag-back (the second tap comes within skill.tapWindow_s): the reverse does not lose the ball then
  if (p.ctrl >= 0 && state.ctl[p.ctrl].sprT >= 0) return;
  const c = (p.vx * dvx + p.vy * dvy) / (s * ds);
  _sc[0] = D.loseReverse_deg * DEG; sincosAt(_sc, 0);
  if (c > _sc[1]) return;
  b.owner = -1;
  b.vx = p.vx * (1 + D.loseImpulseMul); b.vy = p.vy * (1 + D.loseImpulseMul);
  state.aux.noOwnId = i; state.aux.noOwnT = D.noOwnAfterLose_s;
}

/**
 * Possession after the ball moved (§4.8 step 6): HELD balls follow the
 * holder; an owner loses the ball beyond ownDist or above ownMaxZ; a loose
 * ball is trapped by the nearest eligible player within trapDist if the
 * relative speed allows (else physics already deflected it); a keeper in his
 * box gathers balls up to head height; auto-steal every 0.1 s.
 */
export function possession(ctx, state) {
  const G = ctx.T.gameplay, D = G.dribble, b = state.ball, aux = state.aux, dt = ctx.dt;
  aux.kickT += dt;
  if (aux.noOwnT > 0) aux.noOwnT -= dt;
  if (b.owner >= 0) {
    const o = state.players[b.owner];
    if (b.flags & HELD) {
      _sc[0] = o.face; sincosAt(_sc, 0);
      b.x = o.x + _sc[1] * 0.3; b.y = o.y + _sc[0] * 0.3; b.z = o.act === 'throwin' ? 1.7 : 0.9;
      b.vx = 0; b.vy = 0; b.vz = 0;
      aux.holdT += dt;
      return;
    }
    const ox = b.x - o.x, oy = b.y - o.y;
    if (o.sentOff || isScripted(o.act) || b.z > D.ownMaxZ_m || sqrt(ox * ox + oy * oy) > D.ownDist_m) b.owner = -1;
  }
  if (state.phase !== 'play' || ctx.foulBy >= 0) return;   // U4: a foul this tick: the whistle wins (no gather / steal)
  aux.dry0 += dt; aux.dry1 += dt;                    // open play since each team's last shot
  if (b.owner < 0) {
    let best = -1, bd = 1e9;
    // scan from team 0 on even ticks, team 1 on odd ones: an exact distance tie goes to
    // the team scanned first, so neither team index wins every tie (B3-fix-game, as stepActs)
    const n = state.players.length, j0 = (state.tick & 1) * 11;
    // U11 (D-U11-recv-1, owner: "the pass goes very close to him and he does not take it"): a team-mate of
    // the last toucher reaches a loose ball farther and higher (trapMateDist_m / trapMateMaxZ_m:
    // a stretched foot, a thigh / chest stop) and the intended receiver of the pass farther still
    // (trapRcvDist_m), same rule for both teams and every controller; opponents keep trapDist_m /
    // ownMaxZ_m, so interceptions are unchanged. Defaults equal to trapDist / ownMaxZ = U10 rule.
    // U22 (D-U22-B1): with dribble.firstTouch a team-mate reaches up to its maxZ_m, not the player who touched it
    // last (his own shot back off the keeper's body, keeper probe: he 'controlled' it at 0.9 m)
    const FT = D.firstTouch, ftOn = !!(FT && FT.enabled), mZ0 = D.trapMateMaxZ_m ?? D.ownMaxZ_m, mZ = ftOn ? FT.maxZ_m : mZ0, MT = D.mateTouch;
    const mD = D.trapMateDist_m ?? D.trapDist_m, rD = D.trapRcvDist_m ?? mD;
    for (let k = 0; k < n; k++) {
      const j = k + j0 < n ? k + j0 : k + j0 - n;
      const q = state.players[j];
      if (q.sentOff || isScripted(q.act)) continue;
      if (aux.kickId === j && aux.kickT < KICKER_IGNORE_S) continue;
      if (aux.noOwnId === j && aux.noOwnT > 0) continue;
      if (((ctx.BP.skip >> j) & 1) || (q.ctrl >= 0 && b.z > 0.4 && state.ctl[q.ctrl].shootT < -1)) continue;   // U72: a clean A pass; a header is on its way
      const qx = b.x - q.x, qy = b.y - q.y, d = sqrt(qx * qx + qy * qy);
      const gkBox = isGK(j) && objInPenaltyBox(q, defendedEnd(q.team, state.half)) && !(aux.bpRule && bpBanned(state, q.team));   // U21: back pass → trapped as a team-mate
      const mate = q.team === b.lastTeam;
      if (gkBox ? (d > 1.0 || b.z > 2.0) : (d > (mate ? (j === aux.passTo ? rD : mD) : D.trapDist_m) || b.z > (mate ? (j === b.lastTouch ? mZ0 : MT && cushions(state, j) ? MT.maxZ_m : mZ) : D.ownMaxZ_m))) continue;
      if (d < bd) { bd = d; best = j; }
    }
    if (best >= 0) {
      const q = state.players[best];
      if (isGK(best) && objInPenaltyBox(q, defendedEnd(q.team, state.half)) && !(aux.bpRule && bpBanned(state, q.team))) {
        const shot = aux.shot === 2 - q.team;
        if (shot) { if (q.team === 0) { aux.saves0++; aux.onTgt1++; } else { aux.saves1++; aux.onTgt0++; } }
        catchBall(ctx, state, best);
        if (shot) emit(ctx.events, state.tick, 'save', 'gk', best, 'team', q.team, 'catch', 1);
      } else {
        const rvx = b.vx - q.vx, rvy = b.vy - q.vy;
        // U6 (D-U6-game-2): the intended (human) receiver of a team-mate's pass is set for it and cushions a
        // faster ball (+trapRcvBonus_mps); without it 14–22 m/s human passes bounced off a waiting
        // receiver back toward the passer (46 of 148 passes in 3 matches: "he passes it back to me")
        // U22 (D-U22-B1): a team-mate's ball off the ground (above firstTouch.footZ_m) gets the graded first touch
        const ft = ftOn && b.lastTeam === q.team && b.lastTouch !== best && b.z > FT.footZ_m && !isGK(best);
        let thr = lerp2(D.trapRelSpeedByAttr_mps, clamp((touchSkill(D, q, ft) - 1) / 9, 0, 1));
        // (human-controlled receivers only: the CPU's slower pass table is tuned without it, fun gate)
        // U89 (D-U89-3): the man a ball in the air was meant for kills it, the better his touch the harder a ball
        if (best === aux.passTo && b.lastTeam === q.team && FT && b.z > FT.footZ_m && D.trapLongByAttr_mps) thr += lerp2(D.trapLongByAttr_mps, clamp((touchSkill(D, q, ft) - 1) / 9, 0, 1));
        if (best === aux.passTo && b.lastTeam === q.team && q.ctrl >= 0) thr += D.trapRcvBonus_mps ?? 0;
        // U57 (owner: "sometimes he does not control a ground pass"): a team-mate's ground pass (at foot height,
        // not his own touch) is cushioned by the intended receiver whoever controls him, and by a human-controlled
        // mate who is not the named receiver (a switch during the pass): +trapGround_mps. Measured before
        // (u22-feel --recv): CPU ground passes reached the receiver at 17.6 m/s vs a 15 m/s threshold, 69 %
        // bounced off at the first reach.
        else if (D.trapGround_mps > 0 && b.lastTeam === q.team && b.lastTouch !== best && b.z <= (FT ? FT.footZ_m : D.ownMaxZ_m) && (best === aux.passTo || q.ctrl >= 0)) thr += D.trapGround_mps;
        const soft = !!MT && ftOn && b.lastTouch !== best && !isGK(best) && cushions(state, best);   // U96
        if (soft) thr += MT.add_mps;
        if (aux.bpRule && isGK(best) && bpBanned(state, q.team)) thr += G.keeper.bpTrapBonus_mps ?? 0;   // U21: a keeper set for a back pass
        if (ft || (soft && rvx * rvx + rvy * rvy > thr * thr)) {
          if (firstTouch(ctx, state, best, thr, rvx * rvx + rvy * rvy, soft)) return;
        } else if (rvx * rvx + rvy * rvy <= thr * thr) {
          if (ctx.T.gameplay.tackle.contestRange_m > 0 && contestFoul(ctx, state, best)) return;
          const own = b.lastTouch === best, iv = sqrt(b.vx * b.vx + b.vy * b.vy), ivx = iv > 0.1 ? b.vx / iv : 0, ivy = iv > 0.1 ? b.vy / iv : 0;
          gain(state, best, D.ownMaxZ_m);   // U11: a thigh / chest stop (ball above ownMaxZ_m) drops it at his feet
          if (!own) aimTouch(ctx, state, best, sqrt(rvx * rvx + rvy * rvy), ivx, ivy);   // U92 (D-U92-2)
        }
      }
    }
  }
  autoSteal(ctx, state);
}

/**
 * U96 (D-U96-2, owner: "the ball is not even hard and bounces off the receiver, very frustrating"): j takes a team-mate's ball
 * with a cushion: a person plays on his side, and the pass is meant for him or he is the man that person controls.
 */
function cushions(state, j) {
  const q = state.players[j], b = state.ball;
  if (b.lastTeam !== q.team) return false;
  if (q.ctrl >= 0) return true;
  if (j !== state.aux.passTo) return false;
  for (let s = 0; s < 2; s++) { const c = state.ctrlOf[s]; if (c >= 0 && state.players[c].team === q.team) return true; }
  return false;
}

/** Ball-control skill 1..10: dribbling, blended with vision (dribble.firstTouch.visionW) for a team-mate's first touch (U22). */
function touchSkill(D, q, ft) {
  const w = ft ? D.firstTouch.visionW ?? 0 : 0;
  return w > 0 ? q.attr.dribbling * (1 - w) + q.attr.vision * w : q.attr.dribbling;
}

/**
 * U22 (D-U22-B1, owner: "the good player controls it with the thigh, the chest or the foot; the poor one lets it
 * get away, more or less far, instead of the same rebound for everybody"): first touch of player j on a loose
 * ball in the air (above dribble.firstTouch.footZ_m, at most maxZ_m) last played by his own team, within his
 * reach. Difficulty q = relative speed / his threshold thr (trapRelSpeedByAttr by skill, + the receiver bonus)
 * + thighPen (up to chestZ_m) or chestPen, × (1 ± jitter) (one PRNG draw). q ≤ 1: controlled at his feet (the
 * 'trap' act shows the thigh / chest stop). Ground balls keep the U11 rule (controlled or the body rebound). 1 < q ≤ qMax: a heavy touch: the ball leaves him at lerp(esc_mps) along its line (± spread_deg),
 * he cannot touch it for noOwn_s; still his ball (lastTeam, passTo kept: he goes after it). q > qMax: no touch (the
 * body collision as before). True = the ball was played (stop the possession scan).
 */
function firstTouch(ctx, state, j, thr, rv2, soft = false) {
  const D = ctx.T.gameplay.dribble, FT = D.firstTouch, b = state.ball, q = state.players[j], aux = state.aux;
  const rv = sqrt(rv2), part = b.z > FT.chestZ_m ? 2 : b.z > FT.footZ_m ? 1 : 0, MT = soft ? D.mateTouch : null;   // 0: at his feet (U96)
  let d = rv / thr + (part === 2 ? FT.chestPen : part === 1 ? FT.thighPen : 0);
  const jit = FT.jitter ?? 0;
  if (jit > 0) d *= 1 + jit * (2 * rand(state) - 1);
  if (d > (FT.qMax ?? 2) && !soft) return false;
  if (d <= 1) {
    if (ctx.T.gameplay.tackle.contestRange_m > 0 && contestFoul(ctx, state, j)) return true;   // (as the U11 gain)
    gain(state, j, D.ownMaxZ_m);   // (a thigh / chest stop drops it at his feet)
    if (part > 0) { q.act = 'trap'; q.actT = 0; q.actDir = part; }
    return true;
  }
  // heavy touch: along the ball's line (his facing for a dead ball), rotated by ±spread_deg
  const bs = sqrt(b.vx * b.vx + b.vy * b.vy);
  _sc[0] = bs > 0.5 ? atan2(b.vy, b.vx) + (2 * rand(state) - 1) * (FT.spread_deg ?? 0) * DEG : q.face; sincosAt(_sc, 0);
  const e = clamp((d - 1) / ((FT.qMax ?? 2) - 1), 0, 1), v = lerp2(MT ? MT.esc_mps : FT.esc_mps, e);
  b.vx = _sc[1] * v; b.vy = _sc[0] * v; b.vz = 0; b.spin = 0; b.at.t = AT_NEVER;
  if (b.z > D.ownMaxZ_m) b.z = D.ownMaxZ_m;
  b.lastTouch = j; b.lastTeam = q.team;
  aux.noOwnId = j; aux.noOwnT = MT ? MT.noOwn_s : FT.noOwn_s ?? 0.25;
  if (part > 0) { q.act = 'trap'; q.actT = 0; q.actDir = part + 4; }   // + 4: a heavy touch (the view: same pose, the ball leaves)
  return true;
}

/**
 * Auto-steal (every tackle.autoStealInterval_s): an opponent within range of
 * the carrier takes the ball with a tackling-vs-passing chance. Its own small
 * function (B3/sim-alloc-balance): the rare branches below deopt only this,
 * which V8 re-optimises quickly, not the whole of possession.
 */
function autoSteal(ctx, state) {
  const G = ctx.T.gameplay, Tk = G.tackle, b = state.ball, aux = state.aux;
  const every = Math.round(Tk.autoStealInterval_s / ctx.dt);
  if (state.phase !== 'play' || b.owner < 0 || (b.flags & HELD) || state.tick % every !== 0) return;
  const o = state.players[b.owner];
  // U3-fix-game (D-U3-fix-game-1): the steal is rolled first, and body contact counts
  // (an opponent within tackle.bodyStealRange_m of the carrier, × bodyStealBehindMul from
  // behind): running into the carrier mostly wins the ball; the foul roll comes after
  // and needs a charge (challengeFoul)
  const BR2 = (Tk.bodyStealRange_m ?? 0) * (Tk.bodyStealRange_m ?? 0), CR2 = Tk.challengeRange_m * Tk.challengeRange_m;
  _sc[0] = o.face; sincosAt(_sc, 0);
  const fx = _sc[1], fy = _sc[0];
  let near = 0;                       // opponents within challengeRange_m (challengeFoul only runs then)
  const ST = ctx.T.gameplay.player.stamina, SM = ST && ST.enabled ? ST.tackleTiredMul ?? 0 : 0;
  for (let j = 0; j < state.players.length; j++) {
    const q = state.players[j];
    if (q.team === o.team || q.sentOff || isBusy(q) || q.act === 'skill') continue;   // U17/R2: a bitten defender (stepover) cannot steal
    if (o.ctrl >= 0 && j === aux.noOwnId && aux.noOwnT > 0 && G.duel) continue;   // U92 (D-U92-1): the man a person has just robbed needs a moment to go back in
    const cx = q.x - o.x, cy = q.y - o.y, c2 = cx * cx + cy * cy;
    if (c2 <= CR2) near++;
    const qx = b.x - q.x, qy = b.y - q.y;
    let mul = 1;
    if (qx * qx + qy * qy > Tk.autoStealRange_m * Tk.autoStealRange_m) {
      if (c2 > BR2 || c2 < 1e-9) continue;
      if ((cx * fx + cy * fy) / sqrt(c2) < -0.5) mul = Tk.bodyStealBehindMul ?? 1;
    }
    let pr = clamp(Tk.autoStealBase + Tk.autoStealPerPoint * (q.attr.tackling - o.attr.dribbling), Tk.autoStealClamp[0], Tk.autoStealClamp[1]) * mul;
    if (q.ctrl < 0) pr *= levelOf(ctx, state, q.team).stealMul;
    if (o.skCd > 0) pr *= skillStealMul(ctx, o);   // U16/R1: a dribbling move's risk / advantage window
    pr *= bodyMul(ctx, state, o, q);               // U92: shielding, his body, a directed touch
    if (ctx.push[q.team] > 0) pr *= 1 + ctx.push[q.team] * ctx.T.gameplay.duel.push.steal;   // U92
    if (SM > 0) pr *= (1 - SM * (1 - q.stamina)) * (1 + SM * (1 - o.stamina));   // U5-fix-game: tired legs (D-U5-fix-game-4)
    if (rand(state) < pr) { stealWin(ctx, state, j); return; }
  }
  if (near > 0 && CR2 > 0) challengeFoul(ctx, state, o);
}

/** autoSteal won by j (its own function: the rare branch does not deopt autoSteal). */
function stealWin(ctx, state, j) {
  const G = ctx.T.gameplay, Tk = G.tackle, b = state.ball, aux = state.aux, q = state.players[j];
  const victim = b.owner, o = state.players[victim];
  // a challenge on a carrier inside the challenger's own box is clumsy now and then:
  // keeper.rushFoulP for the keeper, tackle.boxStealFoulP for outfielders → penalty (B3/sim-alloc-balance)
  if (objInPenaltyBox(o, defendedEnd(q.team, state.half)) &&
      rand(state) < (isGK(j) ? G.keeper.rushFoulP : Tk.boxStealFoulP ?? 0)) {
    ctx.foulBy = j; ctx.foulOn = victim; ctx.foulX = o.x; ctx.foulY = o.y;
    ctx.foulSev = 0.1 + 0.6 * rand(state); ctx.foulKind = 3; ctx.foulPoss = 1;
    knockDown(o, G.player.fallAfterFoul_s);
    b.owner = -1;
    return;
  }
  gain(state, j);
  aux.noOwnId = victim; aux.noOwnT = 0.3;
  emit(ctx.events, state.tick, 'tackle', 'by', j, 'victim', victim, 'won', 1, 'slide', 0);
}

/**
 * Contested reception (U3, D-U3-game-2): player g is about to take a loose ball while the
 * intended receiver of the other team's pass (aux.passTo) is within tackle.contestRange_m
 * of him. Coming through the receiver's back or side to get it (g behind the receiver
 * relative to the receiver's view of the ball) is a foul with
 *   p = (ctBase + ctBehind·behind + ctSide·side − foulPerTackling·tackling) × referee
 * (× level chFoulMul for the CPU). True = foul called (the ball stays loose, the receiver goes down).
 */
function contestFoul(ctx, state, g) {
  const G = ctx.T.gameplay, Tk = G.tackle, b = state.ball, r = state.aux.passTo;
  if (r < 0 || isGK(g)) return false;
  const q = state.players[g], v = state.players[r];
  if (v.team === q.team || v.sentOff || isBusy(v)) return false;
  const dx = q.x - v.x, dy = q.y - v.y, d2 = dx * dx + dy * dy;
  if (d2 > Tk.contestRange_m * Tk.contestRange_m || d2 < 1e-9) return false;
  // receiver's view of the ball: g on the far side of him from the ball = through his back
  let bx = b.x - v.x, by = b.y - v.y;
  const bl = sqrt(bx * bx + by * by);
  if (bl < 1e-6) { _sc[0] = v.face; sincosAt(_sc, 0); bx = _sc[1]; by = _sc[0]; } else { bx /= bl; by /= bl; }
  const d = sqrt(d2), c = (dx * bx + dy * by) / d;
  const behind = c < -0.5 ? 1 : 0, side = c >= -0.5 && c <= 0.5 ? 1 : 0;
  let pf = (Tk.ctBase + Tk.ctBehind * behind + Tk.ctSide * side - Tk.foulPerTackling * q.attr.tackling) * (Tk.refereeMul[state.aux.ref] ?? 1);
  if (q.ctrl < 0) pf *= levelOf(ctx, state, q.team).chFoulMul ?? 1;
  // U34 P26 (D-U34-2, SIMULATION: tackle.boxFoulMul): the same care in the own box as challengeFoul
  if (pf > 0 && Tk.boxFoulMul !== undefined && objInPenaltyBox(v, defendedEnd(q.team, state.half))) pf *= Tk.boxFoulMul;
  if (!(pf > 0) || rand(state) >= pf) return false;
  const sp = sqrt(q.vx * q.vx + q.vy * q.vy);
  ctx.foulBy = g; ctx.foulOn = r; ctx.foulX = v.x; ctx.foulY = v.y; ctx.foulKind = 1; ctx.foulPoss = 1; ctx.foulSub = 5;
  ctx.foulSev = Tk.sevBase * 0.5 + Tk.sevBehind * behind + sp / Tk.sevSpeedDiv_mps + Tk.sevRand * rand(state);
  knockDown(v, G.player.fallAfterFoul_s);
  emit(ctx.events, state.tick, 'tackle', 'by', g, 'victim', r, 'won', 0, 'slide', 0);
  return true;
}

/**
 * Standing challenge fouls (U3, D-U3-game-2; U3-fix-game D-U3-fix-game-1): every autoSteal
 * interval (after the steal roll), an opponent within tackle.challengeRange_m of the carrier o
 * commits a foul (trip / push / clip) only when he CHARGES in: his closing speed
 *   closing = (his velocity toward the carrier) − max(0, the carrier's velocity away from him)
 * (the carrier running into a standing defender is not the defender's charge) must exceed
 * tackle.chMinClosing_mps; then, with ch = (closing − chMinClosing) / (chChargeRef − chMinClosing) ∈ (0, 1],
 *   p = ((chBase + chBehind·behind + chSide·side + chCharge)·ch − foulPerTackling·tackling) × referee
 * The same rule for the human and the CPU (running alongside / behind the carrier is never a foul).
 * CPU only: a beaten CPU defender beside / behind a carrier in his own half pulls him back
 * (tactical foul) with level.tugP per roll (ai.json levels; cards.js may book it as 'tactical').
 * behind = 1 when he is more than 120° off the carrier's facing, side = 1 for 60–120°.
 * Severity sevBase·0.5 + sevBehind·behind + closing / sevSpeedDiv + sevRand·rand (tug: sevBase·0.5 + 0.5·sevRand·rand).
 * One roll per opponent per interval; true = a foul was called (rules.js applies it).
 */
function challengeFoul(ctx, state, o) {
  const G = ctx.T.gameplay, Tk = G.tackle, b = state.ball, i = b.owner;
  const ref = Tk.refereeMul[state.aux.ref] ?? 1, R2 = Tk.challengeRange_m * Tk.challengeRange_m;
  const c0 = Tk.chMinClosing_mps ?? 0, stillV2 = (Tk.chStill_mps ?? 0) * (Tk.chStill_mps ?? 0);
  _sc[0] = o.face; sincosAt(_sc, 0);
  const fx = _sc[1], fy = _sc[0];
  for (let j = (1 - o.team) * 11; j < (1 - o.team) * 11 + 11; j++) {
    const q = state.players[j];
    if (q.sentOff || isBusy(q) || isGK(j) || q.act === 'skill' || robbed(state, j)) continue;   // U17/R2: a bitten defender lunges away
    const dx = q.x - o.x, dy = q.y - o.y, d2 = dx * dx + dy * dy;
    if (d2 > R2 || d2 < 1e-9) continue;
    const d = sqrt(d2), c = (dx * fx + dy * fy) / d;
    const behind = c < -0.5 ? 1 : 0, side = c >= -0.5 && c <= 0.5 ? 1 : 0;
    const away = (o.vx * -dx + o.vy * -dy) / d;                           // carrier's speed away from q
    const closing = (q.vx * -dx + q.vy * -dy) / d - (away > 0 ? away : 0);
    let pf = 0, tug = 0;
    if (closing > c0) {
      const ch = closing >= Tk.chChargeRef_mps ? 1 : (closing - c0) / (Tk.chChargeRef_mps - c0);
      pf = ((Tk.chBase + Tk.chBehind * behind + Tk.chSide * side + Tk.chCharge) * ch - Tk.foulPerTackling * q.attr.tackling) * ref;
      if (q.ctrl < 0) pf *= levelOf(ctx, state, q.team).chFoulMul ?? 1;
      if (q.ctrl < 0 && o.skCd > 0 && skillDuel(ctx, o)) pf *= G.skill.duelChargeFoulMul ?? 1;   // U18/R3: he reads the move, stays on his feet
    } else if (q.ctrl < 0 && (behind || side) && !shielding(state, o)) {   // U92: nobody has beaten him, so no pull
      const end = defendedEnd(q.team, state.half);
      if (end === 1 ? o.y > LENGTH * 0.5 : o.y < LENGTH * 0.5) {
        pf = levelOf(ctx, state, q.team).tugP ?? 0; tug = 1;
        if (o.skCd > 0 && skillDuel(ctx, o)) pf *= G.skill.advTugMul ?? 1;   // U17/R2: wrong-footed by a move, he gets no hand on him (U18/R3: the whole move, not only its advantage window)
      }
    }
    // U4-fix-game (D-U4-fix-game-5): a CPU defender at a HUMAN carrier who stands / shields (speed
    // < chStill_mps) plays for the ball (autoSteal); he neither keeps charging nor pulls him back
    if (q.ctrl < 0 && o.ctrl >= 0 && pf > 0 && o.vx * o.vx + o.vy * o.vy < stillV2) pf *= Tk.chStillMul ?? 1;
    else if (q.ctrl < 0 && pf > 0 && shielding(state, o)) pf *= G.duel.shield.foulMul;   // U92: leaning on him is part of the duel
    // U30 P14 (D-U30-2, SIMULATION: tackle.boxFoulMul): defenders are careful in their own box (fewer penalties)
    if (pf > 0 && Tk.boxFoulMul !== undefined && objInPenaltyBox(o, defendedEnd(q.team, state.half))) pf *= Tk.boxFoulMul;
    if (!(pf > 0) || rand(state) >= pf) continue;
    ctx.foulBy = j; ctx.foulOn = i; ctx.foulX = o.x; ctx.foulY = o.y; ctx.foulKind = 1; ctx.foulPoss = 1; ctx.foulSub = tug ? 4 : behind ? 3 : side ? 2 : 1;
    ctx.foulSev = tug ? Tk.sevBase * 0.5 + 0.5 * Tk.sevRand * rand(state)
      : Tk.sevBase * 0.5 + Tk.sevBehind * behind + closing / Tk.sevSpeedDiv_mps + Tk.sevRand * rand(state);
    knockDown(o, G.player.fallAfterFoul_s);
    b.owner = -1;
    emit(ctx.events, state.tick, 'tackle', 'by', j, 'victim', i, 'won', 0, 'slide', 0);
    return true;
  }
  return false;
}

/** Player j gains possession (dribble). */
function gain(state, j, maxZ = 1e9) {
  const b = state.ball, q = state.players[j], aux = state.aux;
  if (b.z > maxZ) b.z = maxZ * 0.8;   // U11 (D-U11-recv-1): owned ≤ ownMaxZ_m (here, not in possession(): the rare branch deopts only gain)
  if (b.lastTeam >= 0 && b.lastTeam !== q.team) noteLoss(state, b.lastTeam);
  b.owner = j; b.lastTouch = j; b.lastTeam = q.team;
  b.vx = q.vx; b.vy = q.vy; b.vz = 0; if (b.z < 0.2) b.z = 0; b.spin = 0; b.at.t = AT_NEVER;
  q.act = 'dribble'; q.actT = 0;
  aux.passTo = -1; aux.shot = 0;
  if (aux.noDirect && aux.noDirect !== j + 1) aux.noDirect = 0;
}
