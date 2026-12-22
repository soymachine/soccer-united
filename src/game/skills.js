// skills.js — U16/R1 (D-U16-R1-1..4, docs/design/PLAN-U16.md §1): dribbling moves.
//
// A move is the player act 'skill' (state.js ACTS) with a subtype byte p.skill:
//   kind = p.skill & 7 (SK.*), bit 3 (SK_MIRROR) = a cut to HIS LEFT (world normal (sin f, −cos f) of
//   the run f, as view/match.js 'dive'); clear = to his right ((−sin f, cos f)).
// p.actDir = the run direction (his facing) at the start; p.actT = s into the move;
// p.skCd = s of cooldown left (gameplay.skill.cooldown_s, from the start). p.skill is kept
// after the move until the cooldown runs out (the advantage window after it reads it).
//
// Entry (control.js, humans only in R1): a double tap of SPRINT with the ball at his feet;
// the stick at the second press, relative to the run, picks the move (skillPick).
//
// The moves are scripted, not physics: CUT and DRAG-BACK move the player directly
// (skillMove, called by sim.movePlayers instead of the mover) and steer the ball through the
// ordinary dribble spring with a scripted target (skillDribble, called by actions.dribble);
// KNOCK-ON pushes the ball loose along the run at the start and runs after it through the
// normal mover (skillControl sets the intent). Everything is dmath + tuning, no PRNG, so the
// move is deterministic and rollback-safe (the act, subtype and cooldown are in the hash,
// clone and FULL codec; the SNAPSHOT carries act + subtype as anim codes 48..63).
//
// Risk / advantage (skillStealMul, skillAdvantage): early in a cut the ball is off the foot
// (autoSteal × riskStealMul); late in a move and advAfter_s after it, the defender has been
// wrong-footed (autoSteal × advStealMul; a CPU defender jockeying him reads him late, ai/team.js).
//
// U17/R2 (D-U17-R2-1..5): kind 4 STEPOVER (neutral stick at the second tap; bit 3 = the feint goes
// to HIS LEFT). U60 (D-U60-2): kind 4 is now the ELASTICO: the outside of the foot shows the ball to the
// feint side, the inside drags it back across and he leaves side_m to the other side (moveR2,
// skillDribble); the bite below is unchanged (the defender lunges at the feint). Before U60: he slows, the ball does not move, and at biteAt of the move every CPU defender within
// biteRange_m ahead of him rolls (match PRNG) to "bite": p = clamp(biteBase + bitePerPoint ·
// (dribbling − (tackling + positioning) / 2)). A bitten defender gets act 'skill' kind 6 (BITE) for
// bite_s: he lunges along the feint (actDir = the lunge, world angle) and cannot steal or slide. A human
// defender never bites (he only sees the animation). Kind 5 ROULETTE (stick 120–150° off the run,
// D-U17-R2-1; bit 3 = he spins to HIS LEFT): a 360° spin over dur_s while carrying the ball
// side_m·… on (exact smoothstep displacement), protected (autoSteal × the advantage multiplier).
// The CPU picks a move in ai/carrier.js (cpuSkill) and runs it through skillIntent (ai/team.js).
//
// Rare paths: these run only while a move is on (never in CPU-only matches), so a few boxed
// doubles here do not touch the per-tick allocation budget of ordinary play.

import { AT_NEVER, BALL_FLAGS, SKREQ } from './state.js';
import { atan2, wrapAngle, DEG, sqrt, sincosAt, planSpeed, isBusy, isGK } from './common.js';
import { rand } from '../engine/math/prng.js';

/** Subtype names by kind (index = p.skill & 7). Append only (codec / animation contract). */
export const SKILLS = Object.freeze(['none', 'cut', 'knockon', 'dragback', 'stepover', 'roulette', 'bite']);
export const SK = Object.freeze({ NONE: 0, CUT: 1, KNOCKON: 2, DRAGBACK: 3, STEPOVER: 4, ROULETTE: 5, BITE: 6 });
/** p.skill bit: the cut goes to HIS LEFT (stick clockwise of the run, negative angle); clear = his right. */
export const SK_MIRROR = 8;

const HELD = BALL_FLAGS.HELD;
const _s = new Float64Array(2);

/** Kind of a subtype byte. */
export const skillKind = (b) => b & 7;

/** Tuning block of a kind (gameplay.skill.cut / knockon / dragback), or null. */
function kindTuning(S, k) {
  return k === SK.CUT ? S.cut : k === SK.KNOCKON ? S.knockon : k === SK.DRAGBACK ? S.dragback
    : k === SK.STEPOVER ? S.stepover : k === SK.ROULETTE ? S.roulette : null;
}

/** Ticks a move of kind k lasts (≥ 1). Counted in ticks so the scripted path is exact. BITE: stepover.bite_s. */
export function skillTicks(ctx, k) {
  const S = ctx.T.gameplay.skill, K = kindTuning(S, k);
  const n = K ? Math.round(K.dur_s / ctx.dt) : k === SK.BITE && S.stepover ? Math.round(S.stepover.bite_s / ctx.dt) : 1;
  return n < 1 ? 1 : n;
}

/**
 * The move the stick asks for: stick angle sa (rad) vs the run (facing f). Neutral stick →
 * STEPOVER (U17/R2; the caller adds the feint side, stepoverSide). Ahead of cutMin_deg → KNOCK-ON,
 * cutMin..cutMax → CUT to that side, cutMax..rouletteMax → ROULETTE spinning to that side (U17/R2,
 * D-U17-R2-1: the back diagonal), beyond → DRAG-BACK (straight back).
 */
export function skillPick(S, f, sa, mag) {
  if (!(mag > 0)) return S.stepover ? SK.STEPOVER : SK.NONE;
  const d = wrapAngle(sa - f), ad = d < 0 ? -d : d;
  if (ad < S.cutMin_deg * DEG) return SK.KNOCKON;
  if (ad <= S.cutMax_deg * DEG) return SK.CUT | (d < 0 ? SK_MIRROR : 0);
  if (S.roulette && ad <= S.rouletteMax_deg * DEG) return SK.ROULETTE | (d < 0 ? SK_MIRROR : 0);
  return SK.DRAGBACK;
}

/**
 * U17/R2: side of a stepover's feint for carrier i running along `run`: toward the side the nearest
 * opponent ahead (within stepover.biteRange_m) already leans to (show him that side, go the other way);
 * a defender straight ahead (|lateral| < 0.3 m) or none: by tick parity. Returns 0 (his right) or SK_MIRROR.
 */
export function stepoverSide(ctx, state, i, run) {
  const p = state.players[i], R = ctx.T.gameplay.skill.stepover.biteRange_m;
  _s[0] = run; sincosAt(_s, 0);
  const ux = _s[1], uy = _s[0];
  let best = R * R, lat = 0;
  for (let j = (1 - p.team) * 11; j < (1 - p.team) * 11 + 11; j++) {
    const q = state.players[j];
    if (q.sentOff) continue;
    const dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy;
    if (d2 >= best || dx * ux + dy * uy <= 0) continue;
    best = d2; lat = -dx * uy + dy * ux;            // + = on his right ((−sin f, cos f))
  }
  if (lat > 0.3) return 0;
  if (lat < -0.3) return SK_MIRROR;
  return state.tick & 1 ? SK_MIRROR : 0;
}

/**
 * U56 (D-U56-2): the move a right-stick request asks for (InputFrame.skReq, state.js SKREQ), judged against
 * the run `run` (his facing) with the same bands as the SPRINT double tap (skillPick):
 *   FLICK + d   the flick direction d·TAU/16 as the stick at the second tap (KNOCK-ON / CUT / ROULETTE / DRAG-BACK)
 *   ZIG + d     STEPOVER feinting toward d's side of the run (d ahead / behind: stepoverSide)
 *   SPIN + o,w  ROULETTE to the side the stick ended at (octant o); ended ahead / behind: w = 1 (the sweep went the
 *               way the angle grows: from behind that ends on his left) → his left
 *   R3          STEPOVER, side automatic (stepoverSide)
 * Returns the subtype (0 = none); REQ_STICK[0] = the stick angle startSkill gets (the knock-on's push direction).
 */
export const REQ_STICK = new Float64Array(1);
const TAU16 = (2 * Math.PI) / 16, TAU8 = (2 * Math.PI) / 8;
export function skillFromRequest(ctx, state, i, q, run) {
  const S = ctx.T.gameplay.skill;
  REQ_STICK[0] = run;
  if (!(q > 0) || q > SKREQ.MAX) return 0;
  if (q < SKREQ.ZIG) { const a = (q - SKREQ.FLICK) * TAU16; REQ_STICK[0] = a; return skillPick(S, run, a, 1); }
  if (q < SKREQ.SPIN) {
    if (!S.stepover) return 0;
    const d = wrapAngle((q - SKREQ.ZIG) * TAU16 - run), ad = d < 0 ? -d : d;
    if (ad < 20 * DEG || ad > 160 * DEG) return SK.STEPOVER | stepoverSide(ctx, state, i, run);
    return SK.STEPOVER | (d < 0 ? SK_MIRROR : 0);
  }
  if (q < SKREQ.R3) {
    if (!S.roulette) return 0;
    const o = (q - SKREQ.SPIN) >> 1, w = (q - SKREQ.SPIN) & 1;
    const d = wrapAngle(o * TAU8 - run), ad = d < 0 ? -d : d;
    if (ad < 30 * DEG || ad > 150 * DEG) return SK.ROULETTE | (w ? SK_MIRROR : 0);
    return SK.ROULETTE | (d < 0 ? SK_MIRROR : 0);
  }
  return S.stepover ? SK.STEPOVER | stepoverSide(ctx, state, i, run) : 0;
}

/** Player i (the carrier) may start a move now. */
export function canSkill(ctx, state, i) {
  const S = ctx.T.gameplay.skill, p = state.players[i], b = state.ball;
  if (!S || S.enabled === false) return false;
  if (state.phase !== 'play' || state.half >= 5 || b.owner !== i || (b.flags & HELD) || b.z > 0.3) return false;
  if (!(p.act === 'dribble' || p.act === 'run' || p.act === 'idle')) return false;
  return !(p.skCd > 0) && p.spr >= S.sprCost;
}

/**
 * Start move `sub` (subtype byte) for player i: act, cooldown, sprint cost. run = the run it is
 * judged against (his facing at the first tap), stick = the stick angle at the second tap.
 * CUT / DRAG-BACK go off the run; KNOCK-ON pushes the ball along the stick (within cutMin_deg of
 * the run) and he faces it.
 */
export function startSkill(ctx, state, i, sub, run, stick, deferPush = false) {
  const S = ctx.T.gameplay.skill, p = state.players[i], k = sub & 7;
  p.act = 'skill'; p.actT = 0; p.actDir = k === SK.KNOCKON ? stick : run; p.skill = sub; p.skCd = S.cooldown_s;
  p.face = p.actDir;
  p.spr -= S.sprCost; if (p.spr < 0) p.spr = 0;
  // U17/R2: a CPU knock-on (started inside the AI pass) pushes the ball in stepSkill, after the AI, so
  // the other AI players of this tick still see their carrier
  if (k === SK.KNOCKON && !deferPush) knockPush(ctx, state, i);
}

/** The knock-on's push: the ball goes loose along his facing (he cannot retake it for noOwn_s). */
function knockPush(ctx, state, i) {
  const S = ctx.T.gameplay.skill, p = state.players[i], b = state.ball;
  {
    const K = S.knockon;
    _s[0] = p.actDir; sincosAt(_s, 0);
    const ux = _s[1], uy = _s[0];
    // the push is relative to the speed he will chase it at (his top speed, × the sprint multiplier
    // while he has sprint energy), so the knock is about as long for a slow and a fast player
    const SP = ctx.T.gameplay.player.sprint;
    let run = planSpeed(ctx.T, p);
    if (SP && SP.enabled !== false && p.spr > 0) { const m = SP.speedMul + SP.speedMulPerPoint * (p.attr.speed - 5); if (m > 1) run *= m; }
    const v = run + K.add_mps;
    b.owner = -1; b.vx = ux * v; b.vy = uy * v; b.vz = 0; b.z = 0; b.spin = 0;
    b.lastTouch = i; b.lastTeam = p.team; b.at.t = AT_NEVER;
    const aux = state.aux;
    aux.noOwnId = i; aux.noOwnT = K.noOwn_s; aux.passTo = -1;
  }
}

/**
 * Human intent during a move (control.js): KNOCK-ON runs along the push at full speed (sprint
 * while energy lasts, as SPRINT held); CUT / DRAG-BACK are moved by skillMove (intent 0).
 */
export function skillControl(ctx, state, i, sprMul) {
  const p = state.players[i];
  ctx.ivx[i] = 0; ctx.ivy[i] = 0;
  if ((p.skill & 7) !== SK.KNOCKON) return;
  _s[0] = p.actDir; sincosAt(_s, 0);
  let top = planSpeed(ctx.T, p) * 1.2;
  if (p.spr > 0 && sprMul > 1) { ctx.sprint[i] = 2; top *= sprMul; }
  ctx.ivx[i] = _s[1] * top; ctx.ivy[i] = _s[0] * top;
}

/**
 * Scripted kinematics of CUT / DRAG-BACK for player i (sim.movePlayers, instead of the mover).
 * Returns false for kinds the mover moves (KNOCK-ON). Tick k (actT = k·dt) of an n-tick move:
 *   CUT       v = u·top·lerp(fwd0, fwd1, x) + n·2·side·(k + ½)/n² / dt   (lateral = side·x², exact)
 *   DRAG-BACK first half: brake along u at brake_mps2; second half: face −u, v = −u·top·back·ramp
 * top = his top speed with the ball (planSpeed × withBallMul); face = his velocity (CUT).
 */
export function skillMove(ctx, state, i) {
  const p = state.players[i], k = p.skill & 7, S = ctx.T.gameplay.skill, dt = ctx.dt;
  if (k === SK.STEPOVER || k === SK.ROULETTE || k === SK.BITE) { moveR2(ctx, state, i, k); return true; }
  if (k !== SK.CUT && k !== SK.DRAGBACK) return false;
  const n = skillTicks(ctx, k), t = Math.round(p.actT / dt), x = (t + 0.5) / n;
  const top = planSpeed(ctx.T, p) * ctx.T.gameplay.player.withBallMul;
  _s[0] = p.actDir; sincosAt(_s, 0);
  const ux = _s[1], uy = _s[0];
  if (k === SK.CUT) {
    const C = S.cut, sg = p.skill & SK_MIRROR ? -1 : 1;
    const nx = -uy * sg, ny = ux * sg;
    const vf = top * (C.fwd[0] + (C.fwd[1] - C.fwd[0]) * (x > 1 ? 1 : x));
    const vl = t < n ? (2 * C.side_m * (t + 0.5)) / (n * n * dt) : 0;
    p.vx = ux * vf + nx * vl; p.vy = uy * vf + ny * vl;
    p.face = atan2(p.vy, p.vx);
  } else {
    const D = S.dragback, h = n >> 1;
    if (t < h) {
      let along = p.vx * ux + p.vy * uy - D.brake_mps2 * dt;
      if (along < 0) along = 0;
      p.vx = ux * along; p.vy = uy * along;
      p.face = p.actDir;
    } else {
      const r = (t - h + 0.5) / (n - h);
      const v = top * D.back * (r > 1 ? 1 : r);
      p.vx = -ux * v; p.vy = -uy * v;
      p.face = wrapAngle(p.actDir + Math.PI);
    }
  }
  p.x += p.vx * dt; p.y += p.vy * dt;
  return true;
}

/**
 * U17/R2 kinematics (own function: R1's skillMove keeps its shape). Tick t of an n-tick move, x = (t + ½)/n:
 *   STEPOVER  along the run, braking at brake_mps2 down to fwd × top with the ball (never faster than he came)
 *   ROULETTE  exact displacement side_m along the run turned drift_deg to the spin side, smoothstep
 *             e(x) = 3x² − 2x³ per tick (U18/R3: blended with x² by roulette.exit, so he leaves moving);
 *             face = run + sg·360°·smoothstep (sg + = to his right)
 *   BITE      (a CPU defender who bit on a stepover) lunges along actDir at lunge × his top speed,
 *             fading linearly to 0 over the bite (≈ lunge · top · bite_s / 2 m)
 */
function moveR2(ctx, state, i, k) {
  const p = state.players[i], S = ctx.T.gameplay.skill, dt = ctx.dt;
  const n = skillTicks(ctx, k), t = Math.round(p.actT / dt);
  const top = planSpeed(ctx.T, p) * (k === SK.BITE ? 1 : ctx.T.gameplay.player.withBallMul);
  _s[0] = p.actDir; sincosAt(_s, 0);
  const ux = _s[1], uy = _s[0];
  if (k === SK.STEPOVER) {
    const K = S.stepover;
    let along = p.vx * ux + p.vy * uy;
    const lo = top * K.fwd;
    if (along > lo) { along -= K.brake_mps2 * dt; if (along < lo) along = lo; } else if (along < 0) along = 0;
    // U60 ELASTICO: after the feint (feintTo of the move) he goes the other way: exact lateral side_m·x²
    // over the rest of the move toward the side opposite the feint (bit 3 = feint to his left → away right)
    let vl = 0;
    if (K.side_m) {
      const t0 = Math.round(n * K.feintTo), n2 = n - t0, t2 = t - t0;
      if (t2 >= 0 && t2 < n2) vl = (2 * K.side_m * (t2 + 0.5)) / (n2 * n2 * dt);
    }
    const sx = p.skill & SK_MIRROR ? 1 : -1;      // exit side: his right (+1) when the feint went left
    p.vx = ux * along - uy * sx * vl; p.vy = uy * along + ux * sx * vl;
    p.face = p.actDir;
  } else if (k === SK.ROULETTE) {
    const K = S.roulette, sg = p.skill & SK_MIRROR ? -1 : 1, a = K.exit ?? 0;
    _s[0] = p.actDir + sg * K.drift_deg * DEG; sincosAt(_s, 0);
    const x0 = t / n, x1 = (t + 1) / n;
    // U18/R3: e(x) = (1 − exit)·smoothstep + exit·x² (same side_m, but he leaves at 2·exit·side_m / dur_s
    // instead of standing still, so the spin carries him on past the man)
    const e0 = t >= n ? 1 : (1 - a) * x0 * x0 * (3 - 2 * x0) + a * x0 * x0, e1 = t + 1 >= n ? 1 : (1 - a) * x1 * x1 * (3 - 2 * x1) + a * x1 * x1;
    const v = (K.side_m * (e1 - e0)) / dt;
    p.vx = _s[1] * v; p.vy = _s[0] * v;
    const xm = (t + 0.5) / n, em = xm >= 1 ? 1 : xm * xm * (3 - 2 * xm);
    p.face = wrapAngle(p.actDir + sg * 2 * Math.PI * em);
  } else {
    const x = (t + 0.5) / n, v = top * S.stepover.lunge * (x >= 1 ? 0 : 1 - x);
    p.vx = ux * v; p.vy = uy * v;
  }
  p.x += p.vx * dt; p.y += p.vy * dt;
}

/**
 * U17/R2: at stepover.biteAt of a stepover by carrier i, every CPU outfield defender within biteRange_m
 * of him and ahead of his run (along > −0.5 m), standing (not busy, not in a move), rolls the match PRNG:
 *   p = clamp(biteBase + bitePerPoint · (dribbling − (tackling + positioning) / 2), biteClamp)
 * A bitten one lunges along the feint (the carrier's run normal on the feint side) for bite_s.
 */
function stepoverBite(ctx, state, i) {
  const p = state.players[i], K = ctx.T.gameplay.skill.stepover, R2 = K.biteRange_m * K.biteRange_m;
  _s[0] = p.actDir; sincosAt(_s, 0);
  const ux = _s[1], uy = _s[0], sg = p.skill & SK_MIRROR ? -1 : 1;
  const lunge = atan2(ux * sg, -uy * sg);           // the feint side: (−uy, ux)·sg
  for (let j = (1 - p.team) * 11; j < (1 - p.team) * 11 + 11; j++) {
    const q = state.players[j];
    if (q.ctrl >= 0 || q.sentOff || isGK(j) || isBusy(q) || q.act === 'skill') continue;
    const dx = q.x - p.x, dy = q.y - p.y;
    if (dx * dx + dy * dy > R2 || dx * ux + dy * uy < -0.5) continue;
    const a = q.attr, pr0 = K.biteBase + K.bitePerPoint * (p.attr.dribbling - (a.tackling + a.positioning) * 0.5);
    const pr = pr0 < K.biteClamp[0] ? K.biteClamp[0] : pr0 > K.biteClamp[1] ? K.biteClamp[1] : pr0;
    if (rand(state) >= pr) continue;
    q.act = 'skill'; q.actT = 0; q.actDir = lunge; q.skill = SK.BITE | (p.skill & SK_MIRROR); q.skCd = K.bite_s;
  }
}

/**
 * U18/R3 (D-U18-R3-3): at roulette.biteAt of a roulette by carrier i, every CPU outfield defender within
 * roulette.biteRange_m of him who is charging in (closing faster than overrun_mps), standing on his feet and
 * not in a move, rolls the match PRNG with the stepover's formula on the roulette's numbers:
 *   p = clamp(biteBase + bitePerPoint · (dribbling − (tackling + positioning) / 2), biteClamp)
 * A bitten one overruns: act 'skill' kind 6 (BITE) along his own run for stepover.bite_s (moveR2), unable to
 * steal / charge / slide meanwhile. A human defender never overruns (as the stepover's bite).
 */
function rouletteOverrun(ctx, state, i) {
  const p = state.players[i], K = ctx.T.gameplay.skill.roulette, R2 = K.biteRange_m * K.biteRange_m;
  for (let j = (1 - p.team) * 11; j < (1 - p.team) * 11 + 11; j++) {
    const q = state.players[j];
    if (q.ctrl >= 0 || q.sentOff || isGK(j) || isBusy(q) || q.act === 'skill') continue;
    const dx = p.x - q.x, dy = p.y - q.y, d2 = dx * dx + dy * dy;
    if (d2 > R2 || d2 < 1e-6) continue;
    if ((q.vx * dx + q.vy * dy) < K.overrun_mps * sqrt(d2)) continue;       // closing speed toward him
    const a = q.attr, pr0 = K.biteBase + K.bitePerPoint * (p.attr.dribbling - (a.tackling + a.positioning) * 0.5);
    const pr = pr0 < K.biteClamp[0] ? K.biteClamp[0] : pr0 > K.biteClamp[1] ? K.biteClamp[1] : pr0;
    if (rand(state) >= pr) continue;
    q.act = 'skill'; q.actT = 0; q.actDir = atan2(q.vy, q.vx); q.skill = SK.BITE | (dx * q.vy - dy * q.vx > 0 ? SK_MIRROR : 0); q.skCd = ctx.T.gameplay.skill.stepover.bite_s;
  }
}

/**
 * The dribble spring during a move (actions.dribble, owner i in act 'skill'): the target is
 * scripted around the player; v_ball = v_p + (target − ball)·stiffness as in a normal dribble.
 *   CUT        ahead along his facing (+ riskLead_m in the risk window), bowed ballSide_m·4x(1−x)
 *              out to the cut side (the outside of the foot carries it across)
 *   DRAG-BACK  from leadStill ahead of the run to leadStill behind it (the sole rolls it back)
 *   others     the plain lead along the facing
 */
export function skillDribble(ctx, state, i) {
  const b = state.ball, p = state.players[i], S = ctx.T.gameplay.skill, D = ctx.T.gameplay.dribble;
  const k = p.skill & 7, n = skillTicks(ctx, k), x = p.actT / (n * ctx.dt);
  let tx = p.x, ty = p.y;
  if (k === SK.CUT) {
    const C = S.cut, sg = p.skill & SK_MIRROR ? -1 : 1;
    const lead = D.leadStill_m + (x < C.riskEnd ? C.riskLead_m : 0);
    _s[0] = p.face; sincosAt(_s, 0);
    tx += _s[1] * lead; ty += _s[0] * lead;
    _s[0] = p.actDir; sincosAt(_s, 0);
    const bow = C.ballSide_m * 4 * x * (1 - x) * sg;
    tx += -_s[0] * bow; ty += _s[1] * bow;
  } else if (k === SK.DRAGBACK) {
    _s[0] = p.actDir; sincosAt(_s, 0);
    const f = D.leadStill_m * (1 - 2 * (x > 1 ? 1 : x));
    tx += _s[1] * f; ty += _s[0] * f;
  } else if (k === SK.STEPOVER) {
    // U60 ELASTICO: the outside of the foot takes the ball ballOut_m out to the feint side (by feintTo of
    // the move), the inside drags it back across (smoothstep over swing of the move) to ballIn_m on the exit side
    const K = S.stepover, sf = p.skill & SK_MIRROR ? -1 : 1;   // feint side: + = his right
    _s[0] = p.actDir; sincosAt(_s, 0);
    let lat = 0;
    if (K.ballOut_m) {
      const xa = K.feintTo;
      if (x < xa) { const u = x / xa; lat = K.ballOut_m * u * u * (3 - 2 * u); }   // U68: pushed, not hit (owner's video): slow, fast, slow
      else {
        let r = (x - xa) / K.swing; r = r > 1 ? 1 : r;
        lat = K.ballOut_m + (-K.ballIn_m - K.ballOut_m) * r * r * (3 - 2 * r);
      }
      lat *= sf;
    }
    const lead = K.lead_m ?? D.leadStill_m;   // U68: closer than in a run, where the foot of the clip is
    tx += _s[1] * lead - _s[0] * lat; ty += _s[0] * lead + _s[1] * lat;
  } else if (k === SK.ROULETTE) {
    // U17/R2: the ball rolls on along the drift line under the sole while he spins round it
    const sg = p.skill & SK_MIRROR ? -1 : 1;
    _s[0] = p.actDir + sg * S.roulette.drift_deg * DEG; sincosAt(_s, 0);
    tx += _s[1] * S.roulette.lead_m; ty += _s[0] * S.roulette.lead_m;
  } else {
    _s[0] = p.face; sincosAt(_s, 0);
    tx += _s[1] * D.leadStill_m; ty += _s[0] * D.leadStill_m;
  }
  b.vx = p.vx + (tx - b.x) * D.stiffness_hz;
  b.vy = p.vy + (ty - b.y) * D.stiffness_hz;
  if (b.z < 0.05) { b.z = 0; b.vz = 0; }
  b.at.t = AT_NEVER;
}

/**
 * actions.stepActs, act 'skill' (actT already advanced): the move ends after its ticks, out of
 * open play, or when a CUT / DRAG-BACK lost the ball. He goes on running ('run'; the mover turns
 * it into 'dribble' with the ball) with the velocity the move left him.
 */
export function stepSkill(ctx, state, i) {
  const p = state.players[i], k = p.skill & 7, S = ctx.T.gameplay.skill;
  const n = skillTicks(ctx, k);
  if (k === SK.KNOCKON && state.ball.owner === i && p.actT < 1.5 * ctx.dt) knockPush(ctx, state, i);   // U17/R2: deferred CPU push
  // U17/R2: the stepover's bite roll, once, at the tick its feint shows (biteAt of the move)
  if (k === SK.STEPOVER && state.ball.owner === i && state.phase === 'play' &&
      Math.round(p.actT / ctx.dt) === Math.round(n * ctx.T.gameplay.skill.stepover.biteAt)) stepoverBite(ctx, state, i);
  // U18/R3: a man charging in at a roulette is carried past by his own run (the roulette's "bite")
  if (k === SK.ROULETTE && S.roulette.biteAt != null && state.ball.owner === i && state.phase === 'play' &&
      Math.round(p.actT / ctx.dt) === Math.round(n * S.roulette.biteAt)) rouletteOverrun(ctx, state, i);
  if (p.actT >= (n - 0.5) * ctx.dt || state.phase !== 'play' || (k !== SK.KNOCKON && k !== SK.BITE && state.ball.owner !== i)) {
    p.act = 'run'; p.actT = 0; p.actDir = p.face;
  }
}

/** Cooldown tick (actions.stepActs, only while p.skCd > 0): the subtype is cleared with it. */
export function coolSkill(p, dt) {
  p.skCd -= dt;
  if (p.skCd <= 1e-9) { p.skCd = 0; p.skill = 0; }
}

/**
 * Where carrier o is in his move: 1 = advantage window (the defender wrong-footed), −1 = risk
 * window (ball off the foot), 0 = neither. Only meaningful while o.skCd > 0.
 */
export function skillPhase(ctx, o) {
  const S = ctx.T.gameplay.skill, k = o.skill & 7, K = kindTuning(S, k);
  if (!K) return 0;
  const n = skillTicks(ctx, k), dur = n * ctx.dt;
  if (o.act === 'skill') {
    const x = o.actT / dur;
    if (x < K.riskEnd) return -1;
    return x >= K.advFrom ? 1 : 0;
  }
  if (K.advAfter === false) return 0;            // U17/R2: the stepover's gain is the bite only
  const since = S.cooldown_s - o.skCd;          // s since the move started
  return since < dur + S.advAfter_s ? 1 : 0;
}

/**
 * U17/R2: intent of a CPU player in a move (ai/team.js, ai/carrier.js; the human's is skillControl):
 * KNOCK-ON runs after the ball at full speed (sprint while energy lasts, as the human holding SPRINT;
 * CPU wingers already sprint since U15b); the other kinds are moved by skillMove (intent 0).
 */
export function skillIntent(ctx, state, i) {
  const p = state.players[i], SP = ctx.T.gameplay.player.sprint;
  let m = 1;
  if (SP && SP.enabled !== false) { m = SP.speedMul + SP.speedMulPerPoint * (p.attr.speed - 5); if (m < 1) m = 1; }
  skillControl(ctx, state, i, m);
}

/**
 * U18/R3 (D-U18-R3-2): a CPU player whose knock-on push is still loose (ai/team.js: p.skill kind KNOCKON
 * kept through the cooldown, ball loose, he touched it last) keeps racing onto it at sprint speed, as a human
 * holding SPRINT does after the move (the move itself lasts knockon.dur_s only). Aims knockon.chaseLead_s
 * ahead of the ball. Rare path (own function).
 */
export function knockChase(ctx, state, i) {
  const p = state.players[i], b = state.ball, SP = ctx.T.gameplay.player.sprint;
  let top = planSpeed(ctx.T, p) * 1.2;
  if (SP && SP.enabled !== false && p.spr > 0) {
    const m = SP.speedMul + SP.speedMulPerPoint * (p.attr.speed - 5);
    if (m > 1) top *= m;
    ctx.sprint[i] = 2;
  }
  const lead = ctx.T.gameplay.skill.knockon.chaseLead_s ?? 0.25;
  const tx = b.x + b.vx * lead - p.x, ty = b.y + b.vy * lead - p.y, d = sqrt(tx * tx + ty * ty);
  if (d < 1e-6) return;
  ctx.ivx[i] = (tx / d) * top; ctx.ivy[i] = (ty / d) * top;
}

/** autoSteal multiplier against carrier o (actions.autoSteal, only when o.skCd > 0). */
export function skillStealMul(ctx, o) {
  const ph = skillPhase(ctx, o), S = ctx.T.gameplay.skill;
  return ph < 0 ? S.riskStealMul : ph > 0 ? S.advStealMul : 1;
}

/** The CPU defender reads carrier o late (ai/team.js jockey): advantage window on. */
export function skillAdvantage(ctx, o) { return o.skCd > 0 && skillPhase(ctx, o) > 0; }

/**
 * U18/R3 (D-U18-R3-1): carrier o is "in a duel move": during a move of kind 1..5 (risk window included)
 * or its advantage window after it. A CPU defender who reads a move stays on his feet: slides × skill.duelSlideMul
 * (ai/team.js maybeSlide) and charge fouls × skill.duelChargeFoulMul (actions.challengeFoul); clean steals keep
 * the risk / advantage multipliers (skillStealMul), so the foul risk window is shorter than the steal one.
 * Only meaningful while o.skCd > 0 (callers test it first).
 */
export function skillDuel(ctx, o) {
  const k = o.skill & 7;
  if (k < SK.CUT || k > SK.ROULETTE) return false;
  if (o.act === 'skill') return true;
  return skillPhase(ctx, o) > 0;
}
