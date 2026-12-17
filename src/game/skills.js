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
// Kinds 4 (STEPOVER) and 5 (ROULETTE) are reserved for R2 (owner: 5 moves); skillPick never
// returns them yet and the sim treats them as a no-op move that ends at once.
//
// Rare paths: these run only while a move is on (never in CPU-only matches), so a few boxed
// doubles here do not touch the per-tick allocation budget of ordinary play.

import { AT_NEVER, BALL_FLAGS } from './state.js';
import { atan2, wrapAngle, DEG, sqrt, sincosAt, planSpeed } from './common.js';

/** Subtype names by kind (index = p.skill & 7). Append only (codec / animation contract). */
export const SKILLS = Object.freeze(['none', 'cut', 'knockon', 'dragback', 'stepover', 'roulette']);
export const SK = Object.freeze({ NONE: 0, CUT: 1, KNOCKON: 2, DRAGBACK: 3, STEPOVER: 4, ROULETTE: 5 });
/** p.skill bit: the cut goes to HIS LEFT (stick clockwise of the run, negative angle); clear = his right. */
export const SK_MIRROR = 8;

const HELD = BALL_FLAGS.HELD;
const _s = new Float64Array(2);

/** Kind of a subtype byte. */
export const skillKind = (b) => b & 7;

/** Tuning block of a kind (gameplay.skill.cut / knockon / dragback), or null. */
function kindTuning(S, k) { return k === SK.CUT ? S.cut : k === SK.KNOCKON ? S.knockon : k === SK.DRAGBACK ? S.dragback : null; }

/** Ticks a move of kind k lasts (≥ 1). Counted in ticks so the scripted path is exact. */
export function skillTicks(ctx, k) {
  const K = kindTuning(ctx.T.gameplay.skill, k);
  const n = K ? Math.round(K.dur_s / ctx.dt) : 1;
  return n < 1 ? 1 : n;
}

/**
 * The move the stick asks for: stick angle sa (rad) vs the run (facing f). 0 = none
 * (neutral stick; R2: stepover). Ahead of cutMin_deg → KNOCK-ON, cutMin..cutMax → CUT to that
 * side, beyond cutMax → DRAG-BACK.
 */
export function skillPick(S, f, sa, mag) {
  if (!(mag > 0)) return SK.NONE;
  const d = wrapAngle(sa - f), ad = d < 0 ? -d : d;
  if (ad < S.cutMin_deg * DEG) return SK.KNOCKON;
  if (ad <= S.cutMax_deg * DEG) return SK.CUT | (d < 0 ? SK_MIRROR : 0);
  return SK.DRAGBACK;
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
export function startSkill(ctx, state, i, sub, run, stick) {
  const S = ctx.T.gameplay.skill, p = state.players[i], b = state.ball, k = sub & 7;
  p.act = 'skill'; p.actT = 0; p.actDir = k === SK.KNOCKON ? stick : run; p.skill = sub; p.skCd = S.cooldown_s;
  p.face = p.actDir;
  p.spr -= S.sprCost; if (p.spr < 0) p.spr = 0;
  if (k === SK.KNOCKON) {
    const K = S.knockon;
    _s[0] = p.face; sincosAt(_s, 0);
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
  const p = state.players[i], k = p.skill & 7;
  const n = skillTicks(ctx, k);
  if (p.actT >= (n - 0.5) * ctx.dt || state.phase !== 'play' || (k !== SK.KNOCKON && state.ball.owner !== i)) {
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
  const since = S.cooldown_s - o.skCd;          // s since the move started
  return since < dur + S.advAfter_s ? 1 : 0;
}

/** autoSteal multiplier against carrier o (actions.autoSteal, only when o.skCd > 0). */
export function skillStealMul(ctx, o) {
  const ph = skillPhase(ctx, o), S = ctx.T.gameplay.skill;
  return ph < 0 ? S.riskStealMul : ph > 0 ? S.advStealMul : 1;
}

/** The CPU defender reads carrier o late (ai/team.js jockey): advantage window on. */
export function skillAdvantage(ctx, o) { return o.skCd > 0 && skillPhase(ctx, o) > 0; }
