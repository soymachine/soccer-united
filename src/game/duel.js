// duel.js — U92: the duels (D-U92-1..6). Everything here has its own block in data/tuning/gameplay.json (`duel`),
// each with `enabled`; with a block off (or absent: SIMULATION's CPU sides) the match is the one of 0.25.0.
//
//   guard    one held button (InputFrame.skReq bit GUARD; ctl.gd): without the ball, an opponent on it = CONTAIN
//            (containMove: goal-side of him, face to face, his way to our goal closed; the stick leans the block);
//            with the ball = SHIELD (shieldMove: his body between the nearest opponent and the ball).
//   timing   stealing out of a contain is judged by the moment of the press (openOf: how exposed the ball is now):
//            in the window it nearly always comes off and he keeps the ball; outside it he is beaten (stealMiss_s).
//   touch    aimTouch: the first touch goes where the receiver's stick points; quality by dribbling / vision
//            against the ball's speed, the turn and an opponent on top of him.
//   asks     ctl.ask / askT / askId: a run in behind, a team-mate coming short, a second man on the carrier
//            (ai/roles.js askRoles gives him the role).
//   loose    a defender near a shot stretches for it (blockShots); the rest is tuning (shotBlock, keeper.parry*,
//            ai/roles.js secondBalls).
//   push     aux.mom −1..1 (team 0 / team 1): who has the wind behind; pushOf(t) 0..1 adds the side that is losing
//            near the end. Tiny: pace, legs and duels by a few per cent, and the crowd.
// Deterministic (dmath, rand(state)), no allocation per tick.

import { rand } from '../engine/math/prng.js';
import { BALL_FLAGS, AT_NEVER, SKREQ } from './state.js';
import { CX, WIDTH } from './pitch.js';
import { cos, sin, atan2, wrapAngle, sqrt, clamp, lerp2, isGK, isBusy, planSpeed, ownGoalY, attackSign, DEG } from './common.js';
import { skillAdvantage } from './skills.js';

const HELD = BALL_FLAGS.HELD;
/** ctl.gd: 0 no, 1 guard held, 2 / 3 = a contained steal pressed inside / outside the window (until the act ends). */
export const GD = Object.freeze({ NONE: 0, ON: 1, GOOD: 2, BAD: 3 });
export const ASK = Object.freeze({ NONE: 0, RUN: 1, NEAR: 2, PRESS: 3 });

/** The guard / ask bits of an InputFrame's skReq (0 = none, or a dribble gesture). */
export const duelBits = (q) => (q > SKREQ.BITS ? q & 7 : 0);

/** How strong he is on the ball (1..10): there is no weight in the data, so the aerial, defensive and stamina ratings stand for it. */
export const strengthOf = (p) => 0.5 * p.attr.heading + 0.3 * p.attr.tackling + 0.2 * p.attr.endurance;

/**
 * How exposed the ball is at the carrier's feet right now, 0..1 (≥ contain.window = steal it now): he has only just
 * received it, he is turning, it has run ahead of him, or the moment between two touches of his run — longer the
 * faster he goes and the poorer his control. Standing still he gives nothing away.
 */
export function openOf(ctx, state) {
  const K = ctx.T.gameplay.duel?.contain, b = state.ball;
  if (!K || b.owner < 0 || (b.flags & HELD)) return 0;
  const o = state.players[b.owner];
  if (o.act === 'skill') return 0;
  if ((o.act === 'dribble' || o.act === 'trap') && o.actT < K.receive_s) return 1;
  const v = sqrt(o.vx * o.vx + o.vy * o.vy);
  if (v < K.still_mps) return 0;
  // turning: where he wants to go (the stick, or the CPU's dribble line) against where he is facing
  const hs = o.ctrl, turn = hs >= 0 ? (ctx.stickMag[hs] > 0 ? wrapAngle(ctx.stickAng[hs] - o.face) : 0) : o.act === 'dribble' ? wrapAngle(o.actDir - o.face) : 0;
  if ((turn < 0 ? -turn : turn) > K.turn_deg * DEG) return 1;
  const cy = K.touch_s, f = (o.actT % cy) / cy;
  const open = K.openFrac + K.openPerSpeed * (v / planSpeed(ctx.T, o)) - K.openPerPoint * (o.attr.dribbling - 5);
  return f > 1 - clamp(open, 0.08, 0.7) ? 1 : 0;
}

/**
 * Whom does player i contain now: the opponent with the ball (not in his hands), or the one a pass is on its way to,
 * within contain.range_m; -1 nobody.
 */
export function containWho(ctx, state, i) {
  const K = ctx.T.gameplay.duel?.contain, b = state.ball, w = b.owner >= 0 ? b.owner : state.aux.passTo;
  if (!K || !K.enabled || w < 0 || (b.flags & HELD) || isGK(i) || (b.owner < 0 && isGK(w))) return -1;
  const p = state.players[i], o = state.players[w], dx = o.x - p.x, dy = o.y - p.y;
  return o.team !== p.team && dx * dx + dy * dy < K.range_m * K.range_m ? w : -1;
}

/**
 * CONTAIN (D-U92-1): the intent of player i (slot s): a spot dist_m goal-side of the carrier, leaning with the stick
 * (lean_m) and reading his run lead_s ahead; wrong-footed by a dribbling move he reads it lag_s late. He gets there
 * at his own pace (SPRINT held = faster), never better than an honest defender.
 */
export function containMove(ctx, state, s, i, who, top) {
  const K = ctx.T.gameplay.duel.contain, p = state.players[i], o = state.players[who];
  const t = o.skCd > 0 && skillAdvantage(ctx, o) ? -K.lag_s : K.lead_s;
  const ox = o.x + o.vx * t, oy = o.y + o.vy * t;
  const dx = CX - ox, dy = ownGoalY(p.team, state.half) - oy, l = sqrt(dx * dx + dy * dy) || 1;
  const tx = ox + (dx / l) * K.dist_m + ctx.stickX[s] * K.lean_m, ty = oy + (dy / l) * K.dist_m + ctx.stickY[s] * K.lean_m;
  let vx = o.vx + (tx - p.x) * K.gain_hz, vy = o.vy + (ty - p.y) * K.gain_hz;
  const v = sqrt(vx * vx + vy * vy), m = top * K.speedMul;
  if (v > m) { vx *= m / v; vy *= m / v; }
  ctx.ivx[i] = vx; ctx.ivy[i] = vy;
}

/** SHIELD (D-U92-3) allowed for the human slot's carrier? */
export const canShield = (ctx) => !!ctx.T.gameplay.duel?.shield?.enabled;

/** SHIELD: he slows to speedMul and moves with the stick; duelMove turns his back on the nearest opponent. */
export function shieldMove(ctx, i) {
  const K = ctx.T.gameplay.duel.shield;
  ctx.ivx[i] *= K.speedMul; ctx.ivy[i] *= K.speedMul; ctx.sprint[i] = 0;
}

/**
 * The mover of a guarding player i (sim.movePlayers, instead of stepMoverV, whose runs always go where he faces):
 * side steps toward ctx.ivx / ivy under his own accel and top speed (P), while he turns to face the ball (contain) or
 * to put his back to the nearest opponent (shield). False = he is not in a duel, the normal mover moves him.
 */
export function duelMove(ctx, state, i, P) {
  const p = state.players[i], b = state.ball, s = p.ctrl;
  if (s < 0 || state.ctl[s].gd !== GD.ON || state.phase !== 'play' || p.act === 'kick') return false;
  let a;
  if (b.owner === i) {
    const j = nearOpp(state, i, ctx.T.gameplay.duel.shield.near_m);
    if (j < 0) return false;
    a = atan2(p.y - state.players[j].y, p.x - state.players[j].x);
  } else if (containWho(ctx, state, i) >= 0) a = atan2(b.y - p.y, b.x - p.x);
  else return false;
  const dt = ctx.dt, da = wrapAngle(a - p.face), mt = ctx.T.gameplay.duel.turn_degps * DEG * dt;
  p.face = wrapAngle(p.face + (da > mt ? mt : da < -mt ? -mt : da));
  let ix = ctx.ivx[i], iy = ctx.ivy[i];
  const l = sqrt(ix * ix + iy * iy);
  const top = P.topSpeed * (b.owner === i ? 1 : ctx.T.gameplay.duel.contain.speedMul);
  if (l > top) { ix *= top / l; iy *= top / l; }
  const dx = ix - p.vx, dy = iy - p.vy, d = sqrt(dx * dx + dy * dy), m = P.accel * dt, k = d > m ? m / d : 1;
  p.vx += dx * k; p.vy += dy * k;
  p.x += p.vx * dt; p.y += p.vy * dt;
  return true;
}

/** Nearest opponent of i within r m (outfield or keeper, on his feet), −1 none. */
export function nearOpp(state, i, r) {
  const p = state.players[i], o0 = (1 - p.team) * 11;
  let best = -1, bd = r * r;
  for (let j = o0; j < o0 + 11; j++) {
    const q = state.players[j];
    if (q.sentOff || q.act === 'down' || q.act === 'getup' || q.act === 'roll') continue;
    const dx = q.x - p.x, dy = q.y - p.y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = j; }
  }
  return best;
}

/**
 * How the body of carrier o changes q's chance of taking the ball (a factor): a human SHIELDING holds him off by
 * strength, less and less after hold_s; a CPU carrier who has him at his back and is not running uses his body too
 * (cpuPerPoint). In front of him (the ball's side) neither helps. A directed first touch leaves q a step late.
 */
export function bodyMul(ctx, state, o, q) {
  const D = ctx.T.gameplay.duel;
  if (!D) return 1;
  let m = 1;
  const S = D.shield, dx = q.x - o.x, dy = q.y - o.y, d = sqrt(dx * dx + dy * dy) || 1, front = (dx * cos(o.face) + dy * sin(o.face)) / d;
  if (S && S.enabled && front < S.front) {
    const ds = strengthOf(o) - strengthOf(q), c = o.ctrl >= 0 ? state.ctl[o.ctrl] : null;
    if (c && c.gd === GD.ON) {
      const over = c.gdT - S.hold_s;
      m = clamp(S.base - S.perPoint * ds, S.clamp[0], S.clamp[1]) * (over > 0 ? 1 + over * S.tire_perS : 1);
      if (m > 1.2) m = 1.2;
    } else if (!c && o.vx * o.vx + o.vy * o.vy < S.cpuMax_mps * S.cpuMax_mps && front < 0) m = clamp(1 - S.cpuPerPoint * ds, 0.6, 1.25);
  }
  const F = D.touch;
  if (F && F.enabled && o.act === 'trap' && o.actDir === 0) m *= 1 - F.beat * skill01(o);
  return m;
}

/** Is carrier o a human holding his man off? (He is played like a standing carrier: on foot, with less barging.) */
export const shielding = (state, o) => o.ctrl >= 0 && state.ctl[o.ctrl].gd === GD.ON;

const skill01 = (p) => clamp((0.65 * p.attr.dribbling + 0.35 * p.attr.vision - 1) / 9, 0, 1.1);

const _t = new Float64Array(2);   // aimTouch direction, quality

/**
 * The FIRST TOUCH (D-U92-2): player j has just taken a ball (rel. speed rv, coming along ux, uy) at his feet. A human
 * with the stick held (not the one still held from the pass, ctl.lockK), or a good CPU player with an opponent on him,
 * takes it where he wants to go: he is off in that direction at burst[skill] of his top speed, the ball with him.
 * margin = base + perSkill·skill − speedW·rv / 25 − turnW·(1 − cos turn) / 2 − pressW (opponent within press_m) ± jitter;
 * under 0 the ball gets away from him, the further the worse (esc_mps), and he cannot touch it for noOwn_s.
 */
export function aimTouch(ctx, state, j, rv, ux, uy) {
  const K = ctx.T.gameplay.duel?.touch, q = state.players[j], b = state.ball;
  if (!K || !K.enabled || isGK(j) || state.phase !== 'play') return;
  const sk = skill01(q), near = nearOpp(state, j, K.press_m), human = q.ctrl >= 0;
  let a;
  if (human) {
    const s = q.ctrl, c = state.ctl[s];
    if (!(ctx.stickMag[s] > 0) || c.gd !== GD.NONE || (c.lockK !== -2 && c.lockK === ctx.stickK[s])) return;
    a = ctx.stickAng[s];
  } else {
    if (near < 0 || sk < K.cpuSkill) return;
    const o = state.players[near], ax = q.x - o.x, ay = q.y - o.y, l = sqrt(ax * ax + ay * ay) || 1;
    a = atan2(ay / l + attackSign(q.team, state.half) * 0.8, ax / l + (q.x < 4 ? 1 : q.x > WIDTH - 4 ? -1 : 0));
  }
  const dx = cos(a), dy = sin(a), turn = (1 - (ux * dx + uy * dy)) * 0.5;
  let m = K.base + K.perSkill * sk - K.speedW * (rv / 25) - K.turnW * turn - (near >= 0 ? K.pressW : 0);
  if (!human && m < K.cpuMargin) return;
  m += K.jitter * (2 * rand(state) - 1);
  if (m >= 0) {
    const v = lerp2(K.burst, sk > 1 ? 1 : sk) * planSpeed(ctx.T, q);
    q.vx = dx * v; q.vy = dy * v; q.face = a;
    b.vx = q.vx; b.vy = q.vy;
    q.act = 'trap'; q.actT = 0; q.actDir = 0;
    return;
  }
  const e = clamp(-m / K.escFull, 0, 1), aa = a + (2 * rand(state) - 1) * K.spread_deg * DEG, v = lerp2(K.esc_mps, e);
  b.owner = -1; b.vx = cos(aa) * v; b.vy = sin(aa) * v; b.vz = 0; b.spin = 0; b.at.t = AT_NEVER;
  b.lastTouch = j; b.lastTeam = q.team;
  state.aux.noOwnId = j; state.aux.noOwnT = K.noOwn_s;
  q.act = 'trap'; q.actT = 0; q.actDir = 4;
}

// ---- asking the team-mates (D-U92-4) ----

/** Is it an outfield team-mate of i the CPU moves, on his feet? */
const free = (state, i, j) => {
  const q = state.players[j];
  return j !== i && !isGK(j) && q.team === state.players[i].team && q.ctrl < 0 && !q.sentOff && !isBusy(q);
};

/**
 * Slot s asks: bit 2 = a run in behind, bit 4 = come short; without the ball (theirs) either = a second man on the
 * carrier. The stick picks who when it is held, else the best placed. The order lasts K.run_s / near_s / press_s
 * (askTick) and a new one replaces it.
 */
export function startAsk(ctx, state, s, bits) {
  const K = ctx.T.gameplay.duel?.asks, c = state.ctl[s], i = state.ctrlOf[s], b = state.ball;
  if (!K || !K.enabled || i < 0 || state.phase !== 'play' || state.half >= 5) return;
  const p = state.players[i], t = p.team;
  const has = b.owner >= 0 ? state.players[b.owner].team : state.aux.passTo >= 0 ? state.players[state.aux.passTo].team : -1;
  if (has < 0) return;
  const kind = has !== t ? ASK.PRESS : (bits & 2) ? ASK.RUN : ASK.NEAR;
  const mag = ctx.stickMag[s], sg = attackSign(t, state.half), ref = kind === ASK.PRESS && b.owner >= 0 ? state.players[b.owner] : p;
  let best = -1, bs = 1e9;
  for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
    if (!free(state, i, j)) continue;
    const q = state.players[j], dx = q.x - ref.x, dy = q.y - ref.y, d = sqrt(dx * dx + dy * dy);
    let sc;
    if (kind === ASK.PRESS) { if (d > K.pressRange_m) continue; sc = d; }
    else {
      if (d > K.range_m || j === b.owner) continue;
      const al = mag > 0 ? (dx * ctx.stickX[s] + dy * ctx.stickY[s]) / (d || 1) : 0;
      if (kind === ASK.NEAR) { if (d < K.nearMin_m) continue; sc = d - K.stickW_m * al; }
      else {
        if (state.aux.offRule && (q.y - ownGoalY(t, state.half)) * sg > ctx.aiw.offLine[t] + 1) continue;
        sc = -(dy * sg) - K.stickW_m * al - (q.role === 'FW' ? K.fw_m : q.role === 'DF' ? -K.fw_m : 0) + (d > 30 ? d - 30 : 0);
      }
    }
    if (sc < bs) { bs = sc; best = j; }
  }
  if (best < 0) return;
  c.ask = kind; c.askT = 0; c.askId = best;
}

/** The order runs out: its time, the ball changing sides, the pass to him on its way, he got it, or play stops. */
export function askTick(ctx, state, s) {
  const c = state.ctl[s];
  if (c.ask === ASK.NONE) return;
  c.askT += ctx.dt;
  const K = ctx.T.gameplay.duel?.asks, b = state.ball, i = state.ctrlOf[s], q = c.askId >= 0 ? state.players[c.askId] : null;
  const lim = !K ? 0 : c.ask === ASK.RUN ? K.run_s : c.ask === ASK.NEAR ? K.near_s : K.press_s;
  let end = !q || i < 0 || c.askT > lim || state.phase !== 'play' || q.sentOff || q.ctrl >= 0 || state.aux.passTo === c.askId || b.owner === c.askId;
  if (!end && b.owner >= 0) end = (state.players[b.owner].team === q.team) === (c.ask === ASK.PRESS);
  if (end) { c.ask = ASK.NONE; c.askT = -1; c.askId = -1; }
}

/** The order player j is carrying out (ASK.*), 0 none. */
export function askOf(state, j) {
  for (let s = 0; s < 2; s++) { const c = state.ctl[s]; if (c.ask !== 0 && c.askId === j) return c.ask; }
  return 0;
}

// ---- loose balls (D-U92-5) ----

/**
 * A shot passing within reach_m of an outfield defender (below maxZ_m) meets his leg with chance p (+ perPoint x
 * tackling over 5), rolled once, on the tick it is closest to him: the ball comes off him slower (keep) and anywhere
 * (spread_deg), alive. The contact with his body itself (sim.playerContacts, shotBlock) is untouched.
 */
export function blockShots(ctx, state) {
  const K = ctx.T.gameplay.duel?.loose, b = state.ball, aux = state.aux;
  if (!K || !K.enabled || aux.shot === 0 || b.owner >= 0 || state.phase !== 'play' || b.z > K.maxZ_m || (b.flags & (HELD | BALL_FLAGS.DIP))) return;
  const v2 = b.vx * b.vx + b.vy * b.vy;
  if (v2 < K.minSpeed_mps * K.minSpeed_mps || aux.kickT < K.after_s) return;
  const t = 2 - aux.shot, v = sqrt(v2), st = v * ctx.dt;   // t = the side that defends (aux.shot = shooting team + 1)
  for (let j = t * 11 + 1; j < t * 11 + 11; j++) {
    const q = state.players[j];
    if (q.sentOff || isBusy(q)) continue;
    const dx = q.x - b.x, dy = q.y - b.y, al = (dx * b.vx + dy * b.vy) / v;
    if (al < 0 || al >= st) continue;                       // the one tick he is level with it
    const off = dx * (b.vy / v) - dy * (b.vx / v);
    if (off > K.reach_m || off < -K.reach_m) continue;
    if (rand(state) >= K.p + K.perPoint * (q.attr.tackling - 5)) continue;
    const a = atan2(b.vy, b.vx) + (2 * rand(state) - 1) * K.spread_deg * DEG, n = v * lerp2(K.keep, rand(state));
    b.vx = cos(a) * n; b.vy = sin(a) * n; b.vz = lerp2(K.vz_mps, rand(state)); b.spin = 0; b.at.t = AT_NEVER;
    b.lastTouch = j; b.lastTeam = t;
    aux.shot = 0; aux.passTo = -1; aux.noDirect = 0; aux.kickId = j; aux.kickT = 0;
    ctx.blocked = j;
    return;
  }
}

// ---- the wind behind a side (D-U92-6) ----

/** aux.mom after this tick's events: a goal (the side that scored presses on), a save, a won tackle, a corner; it fades (fade_s). */
export function stepPush(ctx, state) {
  const K = ctx.T.gameplay.duel?.push, aux = state.aux;
  if (!K || !K.enabled || state.half >= 5) { if (aux.mom) aux.mom = 0; return; }
  let m = aux.mom || 0;
  const ev = ctx.events;
  for (let k = 0; k < ev.length; k++) {
    const e = ev[k];
    let t = -1, w = 0;
    if (e.kind === 'goal') { t = e.team; w = K.goal; }
    else if (e.kind === 'save') { t = 1 - e.team; w = K.save; }
    else if (e.kind === 'tackle' && e.won) { t = e.by < 11 ? 0 : 1; w = K.tackle; }
    else if (e.kind === 'out' && e.type === 'corner') { t = e.team; w = K.corner; }
    if (t === 0) m += w; else if (t === 1) m -= w;
  }
  if (m !== 0 && state.phase === 'play') { m -= m * (ctx.dt / K.fade_s); if (m < 0.004 && m > -0.004) m = 0; }
  aux.mom = m > 1 ? 1 : m < -1 ? -1 : m;
}

/** How much side t is pushing, 0..1: the momentum its way, and being behind by one or two near the end (the home side a little more). */
export function pushOf(T, state, t, halfLen) {
  const K = T.gameplay.duel?.push;
  if (!K || !K.enabled || state.half >= 5) return 0;
  const m = state.aux.mom || 0, d = state.score[t] - state.score[1 - t];
  let v = t === 0 ? m : 0 - m;
  if (v < 0) v = 0;
  if (state.half === 2 && d < 0 && d >= -2) {
    const f = (state.clock / halfLen - K.lateFrom) / (1 - K.lateFrom);
    if (f > 0) { const l = K.late * (f > 1 ? 1 : f); if (l > v) v = l; }
  }
  return v > 0 && t === 0 ? (v + K.home > 1 ? 1 : v + K.home) : v;
}
