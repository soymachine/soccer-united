// sim.js — the match simulation step (SYNTHESIS §4.1, §4.3, §4.8):
//
//   step(state, inputs /*[InputFrame, InputFrame]*/, T) → Event[]
//
// Pure and deterministic: it mutates `state` (plain data, state.js) and reads
// only the inputs and the tuning; dmath + the match PRNG; no DOM/GL/time.
// Order per 60 Hz tick [LOCK §4.8]:
//   0. ball path prediction + time-to-ball (ai/intercept.js; read by 1 and 2)
//   1. human inputs → intents, aftertouch first (control.js)
//   2. AI intents (ai/team.js → roles, shape, carrier, keeper, setpiece)
//   3. player kinematics (physics/kinematic stepMover + separation); dribble
//      loss on a sharp reverse
//   4. actions in player index order (actions.js: requests, scripted acts,
//      keeper saves, dribble spring)
//   5. ball: P.substeps × stepBall at 120 Hz + posts/bar/nets/bodies
//      (physics/collide.stepBallTick); contacts → events (events.js)
//   6. possession: HELD glue, trap, ownership loss, auto-steal (actions.js)
//   7. rules: goal/out/fouls/restarts/clock/halves (rules.js)
//   7b. referee: act timeline + positioning (ai/referee.js; no PRNG, no physics body)
//   8. tick++, phaseT += dt; return the events
// U3: between 2 and 3, a keeper holding the ball clears his box of opponents
// (clearKeeperBox), and sent-off players walk off the pitch (movePlayers).
//
// Per-sim scratch (intents, prediction buffers, physics params, contacts and
// the events array) lives in a context made by createSim(T); step() caches
// one context per tuning object. The returned events array is REUSED: it is
// valid until the next step() on the same context. No allocation per tick
// except event records.

import { ZC, compileZones } from './zones.js';   // U66
import { formationOf } from './teams.js';
import { makeBallParams, createContacts } from '../engine/physics/ball.js';
import { createGoals, stepBallTick } from '../engine/physics/collide.js';
import { makeMoverParams, makeSeparationParams, stepMoverV, separateMovers } from '../engine/physics/kinematic.js';
import { BALL_FLAGS, NUM_PLAYERS, TEAM_SIZE, AT_NEVER, makeAux, makeCtl, createMatch, createInput, inputFromVector, clone, copyInto, stabilizeShape } from './state.js';
import { GOAL, CX, CY, LENGTH, WIDTH, PITCH_SCALE, PENALTY_BOX, defendedEnd, objInPenaltyBox, setPitchScale } from './pitch.js';
import { stepReferee, ensureReferee, refereeFoul } from './ai/referee.js';
import { scaledAi } from './ai/scale.js';
import { contactsToEvents } from './events.js';
import { initIntercept, predictBall, timesToBall } from './ai/intercept.js';
import { initControl, readSticks, controlAftertouch, controlHumans, sprintEnergy, sprintMul } from './control.js';
import { aiThink, initAI } from './ai/team.js';
import { handBall } from './live.js';   // U78
import { executeRequests, stepActs, keeperSaves, ballSkip, readPass, dribble, possession, loseOnReverse, deflectBehind, startRoll } from './actions.js';
import { duelMove, blockShots, stepPush, pushOf } from './duel.js';   // U92
import { rand } from '../engine/math/prng.js';
import { rules, initMatch, halfLength } from './rules.js';
import { buildAiView, compileDuties, tacSig, adjBand, adjMods, NF } from './tactics.js';
import { REQ, isScripted, isGK, clamp, humanSlotOf, attackGoalY, sqrt, atan2 } from './common.js';
import { SURFACES } from './conditions.js';
import { skillMove } from './skills.js';   // U16/R1 dribbling moves (scripted kinematics of a cut / drag-back)

const HELD = BALL_FLAGS.HELD;

/** Build a sim context for a tuning object (call again if T's tables are replaced). */
export function createSim(T) {
  const ctx = {
    T,
    Tbase: T, simOn: 0, Tsim: null, TsimSrc: null, simLvSrc: null,   // U26 (D-U26-2): arcade tuning, SIMULATION tuning (retuneSim)
    dt: 1 / (T.gameplay.sim?.rate_hz ?? 60),
    BP: makeBallParams(T),
    SP: makeSeparationParams(T),
    MP: [],
    goals: createGoals(GOAL, CX, LENGTH),
    // U2 (D-U2-game-2): pitch the context's geometry / AI view were built for, and the AI
    // tuning view (T.ai on the reference pitch, else size-tied keys scaled; ai/scale.js)
    pitchS: PITCH_SCALE, AI: scaledAi(T.ai, PITCH_SCALE), aiSrc: T.ai, aiLevel: T.ai.level,
    contacts: createContacts(16),
    events: [],
    // intents (§4.8 steps 1–2): desired velocity + one request per player
    ivx: new Float64Array(NUM_PLAYERS), ivy: new Float64Array(NUM_PLAYERS),
    req: new Int8Array(NUM_PLAYERS), reqDir: new Float64Array(NUM_PLAYERS),
    reqPow: new Float64Array(NUM_PLAYERS), reqTo: new Int16Array(NUM_PLAYERS),
    reqErr: new Float64Array(NUM_PLAYERS),          // CPU pass aim error (rad), ai/carrier.js
    // per-tick flags written by actions, read by rules
    push: new Float64Array(2), blocked: -1,            // U92: how much each side pushes (duel.pushOf); who last blocked a shot
    taken: 0, advLost: 0, foulBy: -1, foulOn: -1, foulX: 0, foulY: 0, foulSev: 0,
    foulKind: 0, foulPoss: 0, foulSub: 0,   // U35: foulSub (diagnostic only) 1 charge front, 2 side, 3 behind, 4 tug, 5 contest
                          // U3: 0 slide, 1 standing challenge, 2 aerial, 3 box steal; victim had / was getting the ball
    actBall: -1,                                    // player whose act (slide/header) played the ball this tick
    // U5 (D-U5-design-2): per-team AI views (tactic + band applied, pitch-scaled) and the
    // per-slot duty effects (tactics.js DUTY_FX rows, team·11 + slot); rebuilt by syncTactics
    // only when tacSig / the pitch / T.ai change
    AIt: [null, null],
    zn: new Float64Array(2 * 11 * 2 * ZC), znOn: new Int8Array(2), znLine: new Float64Array([-1, -1, -1, -1]), znPh: new Int8Array(2), sp: new Int16Array(2 * 4 * 11 * 3), spOn: new Int8Array(8), spMk: new Int8Array(22),   // U66 (D-U66-5): zones.compileZones
    dutyFx: new Float64Array(NUM_PLAYERS * NF), tacSigs: [-1, -1], tacDirty: 1, tacSrc: null,
    offHit: -1,                                     // U5: a masked offside player kicked the ball this tick (actions.kick)
    kickBy: -1,                                     // U5: who kicked the ball this tick (actions.kick; slideWinBall)
    kickEv: null,                                   // U6: the last 'kick' event record (actions.handOver sets its `to`)
    probe: undefined,                               // U55: QA probe hook (tools/; the carrier reports its decision) — never set in play
    bpKey: new Float64Array(6).fill(1),             // U6 (D-U6-game-5): aux bp* the ball params were built with
    bpOpts: { speed: 1, gravity: 1, drag: 1, friction: 1, bounce: 1, curl: 1, surf: null, windX: 0, windY: 0, mudCx: 0, mudCy: 0, mudLen: 0 },
    // U11 (game/conditions.js): aux surf / windX / windY the ball and mover params were built for,
    // and the surface's player multipliers (gameplay.json pitchTypes: speedMul × accelMul)
    cdKey: new Float64Array([0, 0, 0]), surfSpeed: 1, surfAccel: 1,
    adjEvery: Math.max(1, Math.round((T.tactics?.adjust?.eval_s ?? 1) * (T.gameplay.sim?.rate_hz ?? 60))),
  };
  ctx.AIt[0] = ctx.AI; ctx.AIt[1] = ctx.AI;
  ctx.SP.dt = ctx.dt;
  for (let i = 0; i < NUM_PLAYERS; i++) { const P = makeMoverParams(T, 5); P.dt = ctx.dt; ctx.MP.push(P); }
  ctx.mpKey = new Int32Array(NUM_PLAYERS).fill(-1);  // inputs the mover params were last built for
  ctx.mpSpd = new Float64Array(NUM_PLAYERS).fill(-1); // exact attr.speed they were built for
  ctx.stamBucket = T.gameplay.player?.stamina?.enabled ? (T.gameplay.player.stamina.bucket ?? 32) : 0;   // U5 fatigue (0 = off)
  initIntercept(ctx);
  initControl(ctx);
  initAI(ctx);
  // AI entry point (§4.8 step 2); a field so QA tools can wrap it for profiling
  ctx.ai = aiThink;
  ctx.step = (state, inputs) => stepCtx(ctx, state, inputs);
  // number fields (foulX/Y/Sev, …) get their final representation now: the first
  // slide foul otherwise generalized the context's hidden class mid-match and
  // deoptimized every function that takes ctx (B3-fix-game, cold-match alloc)
  stabilizeShape(ctx); stabilizeShape(ctx.BP); stabilizeShape(ctx.SP);
  for (let i = 0; i < NUM_PLAYERS; i++) stabilizeShape(ctx.MP[i]);
  return ctx;
}

const cache = new WeakMap();
/** step(state, inputs, T) → Event[] (SYNTHESIS §4.3). Uses a cached context per T. */
export function step(state, inputs, T) {
  let ctx = cache.get(T);
  if (!ctx) { ctx = createSim(T); cache.set(T, ctx); }
  return stepCtx(ctx, state, inputs);
}

/**
 * JIT warm-up for the ball physics (B3/sim-alloc-balance; optional, call once
 * at boot or on the menu, ~20 ms). V8 compiles a function with the type
 * feedback of the branches it has run; the first post, bar or net hit of a
 * match then deopts collide.js back to the interpreter (which boxes every
 * double: kilobytes per tick until it re-optimizes, often minutes later).
 * This fires a fixed fan of shots at both goals (posts, bar, side/back/roof
 * nets, the mouth from inside, a body in the way) on a throw-away MatchState,
 * so those branches have feedback before the real match. Deterministic and
 * side-effect free for any other state (contacts/events go to scratch).
 */
export function warmUpPhysics(T) {
  const ctx = createSim(T), st = createMatch({ seed: 7 }), b = st.ball, ev = [];
  const hw = GOAL.halfWidth, xs = [CX - hw - 0.08, CX + hw + 0.08, CX - hw + 0.3, CX, CX + hw - 0.3, CX - hw - 0.4, CX + hw + 0.4];
  const zs = [0.1, 1.2, GOAL.crossbarZ - 0.08, GOAL.crossbarZ + 0.06, GOAL.crossbarZ + 0.4];
  for (let i = 0; i < NUM_PLAYERS; i++) { const p = st.players[i]; p.x = -50; p.y = -50; }
  const body = st.players[5];
  let n = 0;
  for (let end = 0; end < 2; end++) {
    const gy = end === 0 ? 0 : LENGTH, into = end === 0 ? 1 : -1;
    for (const tx of xs) for (const tz of zs) for (const v of [9, 26]) {
      const x0 = CX + ((n % 5) - 2) * 3, y0 = gy + into * 7;
      const dx = tx - x0, dy = gy - y0, d = Math.sqrt(dx * dx + dy * dy), t = d / v;
      b.x = x0; b.y = y0; b.z = 0; b.vx = (dx / d) * v; b.vy = (dy / d) * v;
      b.vz = (tz + 0.5 * ctx.BP.g * t * t) / t; b.spin = 0; b.owner = -1; b.flags = 0; b.at.t = AT_NEVER;
      // every third shot: a body in the path (deflection)
      if (n % 3 === 0) { body.x = x0 + dx * 0.4; body.y = y0 + dy * 0.4; } else { body.x = -50; body.y = -50; }
      for (let k = 0; k < 75; k++) {
        stepBallTick(b, ctx.BP, ctx.goals, st.players, -1, -1, st, ctx.contacts);
        ev.length = 0; contactsToEvents(ctx.contacts, k, ev);
      }
      n++;
    }
  }
  return n;
}

// ---------------------------------------------------------------------------
// Whole-sim JIT warm-up (B3-fix-game, B3 fun-det critic "cold first match").
//
// V8 optimizes each function for the branches and object shapes it has seen.
// A fresh process playing its first match keeps hitting branches for the
// first time (set pieces, saves, slides, penalties, human control), each one
// deopting a hot function back to the interpreter, which boxes every double:
// the critic measured a median 4.7 KB/tick (~153 MB) over a first match after
// warmUpPhysics alone. createWarmUp plays short throw-away matches on scratch
// states (AI-only, one human on either team, two humans, driven by a tiny
// built-in input script) and then replays short windows from snapshots of
// them, so those branches have type feedback before the real kick-off.
//
// It is deterministic and touches nothing but its own states and contexts.
// It is incremental so a scene can spread it over menu frames:
//   const w = createWarmUp(T);  ...each frame: if (!w.done) w.run(2000);
// warmUpSim(T) runs it to the end in one call (Node tools/tests, ~0.5–1 s).
// ---------------------------------------------------------------------------

const WARM_HALF_S = 100;          // s per half of each warm-up match
// U72: seeds 101-106 -> 401-406: with the new pass / steal rules the old matches no longer met a rare branch of the AI's decide()
// (deopts in the first real match: 859 -> 1440 B/tick on seed 5; now ~380).
const WARM_PLAN = [               // [seed, formation0, formation1, slot0 team (-1 none), slot1 team]
  [401, '4-4-2', '4-3-3', -1, -1], [402, '5-3-2', '4-4-2', 0, -1], [403, '3-5-2', '4-5-1', 1, -1],
  [404, '4-3-3', '5-3-2', 0, 1], [405, '4-5-1', '3-5-2', -1, -1], [406, '4-4-2', '4-4-2', -1, 0],
];
const WARM_REPLAY = 20;           // ticks replayed from each AI-only snapshot (one every 60 ticks)
// U9-fix: shots are rare in the warm-up matches, so the keeper's shot path (ai/keeper.js keeperThreat,
// readErr, tryDive, bestDive; actions.keeperSaves) was still cold or deopted at kick-off and ran
// unoptimized through the first match's shots. Each AI-only shot is also snapshotted at the kick and
// replayed WARM_SHOT_PASSES × WARM_SHOT ticks (from the kick to the save / goal / miss).
const WARM_SHOT = 50, WARM_SHOT_PASSES = 3;
// U11-fix: a sending-off is rare (none in the warm-up matches by chance), but after one the 10-man
// team runs never-seen branches (slotOf / roles / shape / support / runners / intercept with a
// sentOff player, foulSeqIntents + rules 'sendoff', walkOff, the referee pointing him off): every
// hot AI function deopted at once and the cold probe's match spent ~3 windows at 10–25 KB/tick
// (~30 MB). The first foul of the marked warm-up matches is turned into a red card (throw-away
// state: aux.fsCard / fsWhy and the referee's run to the offender, as rules.applyFoul does for a
// red), so the sending-off and the 10-player re-role paths have type feedback before kick-off.
const WARM_RED = [1, 1, 0, 1, 1, 0];   // per WARM_PLAN match: force a red at its first outfield foul
// U13: the 'roll' act (a hard foul on a fast runner, actions.stepActs / view) is rare (~1 in 7 fouls); the
// second foul of every warm-up match sends its victim rolling (throw-away state) so the branch is warm.

/** A synthetic team for the warm-up (varied 1–9 attributes; no teams.json needed). */
function warmTeam(k, formation) {
  const pos = ['GK', 'DF', 'DF', 'DF', 'DF', 'MF', 'MF', 'MF', 'MF', 'FW', 'FW'];
  const players = pos.map((p, j) => {
    const v = (a) => 1 + ((j * 7 + k * 5 + a * 3) % 9);
    return { num: j + 1, pos: p, starter: true, speed: v(0), shooting: v(1), passing: v(2), tackling: v(3), keeping: p === 'GK' ? 8 : v(4) };
  });
  return { players, formation };
}

/** Tiny deterministic "human" for the warm-up: chase, dribble at goal, shoot / pass / slide. */
function warmDriver(slot) {
  const inp = createInput();
  let hold = 0, cool = 0;
  return function drive(st) {
    const i = st.ctrlOf[slot];
    inp.fire = false; inp.fire2 = false; inp.mag = 0;
    if (i < 0) return inp;
    const p = st.players[i], b = st.ball, gy = attackGoalY(p.team, st.half);
    if (cool > 0) cool--;
    if (hold > 0) { hold--; return inputFromVector(CX - p.x + ((st.tick >> 4) % 9) - 4, gy - p.y, hold > 0, false, inp); }
    if (st.phase !== 'play') {
      if (st.restart && st.restart.takerId === i && st.phaseT > 0.5 && cool === 0) { inp.fire = true; cool = 4; }
      return inp;
    }
    if (b.owner === i) {
      const dx = CX - p.x, dy = gy - p.y, d2 = dx * dx + dy * dy;
      if (d2 < 625 && cool === 0) { hold = 6 + (st.tick % 20); cool = 30; return inputFromVector(dx, dy, true, false, inp); }
      if ((st.tick % 97) === 0 && cool === 0) { cool = 20; return inputFromVector(dx + 10, dy, true, false, inp); }        // pass-ish tap
      if ((st.tick % 211) === 0 && cool === 0) { cool = 20; return inputFromVector(dx, dy, false, true, inp); }        // fire2
      return inputFromVector(dx + ((st.tick >> 5) % 7) - 3, dy, false, false, inp);
    }
    inputFromVector(b.x - p.x, b.y - p.y, false, false, inp);
    const ex = b.x - p.x, ey = b.y - p.y;
    if (b.owner >= 0 && st.players[b.owner].team !== p.team && ex * ex + ey * ey < 2 && cool === 0) { inp.fire = (st.tick & 1) === 0; inp.fire2 = !inp.fire; cool = 90; }
    return inp;
  };
}

/**
 * Incremental whole-sim warm-up. Returns { run(maxTicks) → done, done, ticks }.
 * Includes warmUpPhysics (first run() call).
 */
export function createWarmUp(T) {
  const w = { done: false, ticks: 0, run };
  let k = -1, st = null, sim = null, drv = null, snaps = [], shots = [], si = 0, work = null, lastShot = -1, red = 0, fouls = 0;
  const inp = [null, null];
  function next() {
    k++;
    if (k >= WARM_PLAN.length) { st = null; return; }
    const [seed, p0, p1, s0, s1] = WARM_PLAN[k];
    // U11-fix: every formation in the table, not only the plan's (4-2-3-1 has a _doc key → another
    // object map: a first match with it deopted prepareShape / homeOf / formationTarget at kick-off)
    const fn = T.formations ? Object.keys(T.formations) : null;
    const f0 = fn && fn.length ? fn[(2 * k) % fn.length] : p0, f1 = fn && fn.length ? fn[(2 * k + 1) % fn.length] : p1;
    st = createMatch({ seed, halfLength_s: WARM_HALF_S, formations: [f0, f1], teams: [warmTeam(k, f0), warmTeam(k + 3, f1)],
      humans: [s0 >= 0 ? { team: s0 } : null, s1 >= 0 ? { team: s1 } : null], kickoffTeam: k & 1 });
    sim = createSim(T);
    drv = [s0 >= 0 ? warmDriver(0) : null, s1 >= 0 ? warmDriver(1) : null];
    red = WARM_RED[k]; fouls = 0;
  }
  /** U13: the victim of the foul just whistled rolls (see the note at WARM_RED). */
  function warmRoll(s) {
    const v = s.aux.fsOn >= 0 ? s.players[s.aux.fsOn] : null;
    if (v && v.act === 'down') startRoll(sim, v, 0, 1, 8);
  }
  /** Turn the foul just whistled on the warm-up state into a red card (see WARM_RED). */
  function warmRed(s) {
    const a = s.aux, by = a.fsBy;
    if (by < 0 || by % TEAM_SIZE === 0 || a.fsCard >= 2) return;
    a.fsCard = 2; a.fsWhy = 3; a.fsShown = 0;       // 'serious' (rules WHY[3])
    refereeFoul(s, by, 'run');
    red--;
  }
  function run(maxTicks) {
    if (w.done) return true;
    if (k < 0) { warmUpPhysics(T); next(); }
    let n = 0;
    while (n < maxTicks) {
      if (st) {
        inp[0] = drv[0] ? drv[0](st) : null; inp[1] = drv[1] ? drv[1](st) : null;
        const ph0 = st.phase;
        sim.step(st, inp); n++;
        if (st.phase === 'foul' && ph0 !== 'foul' && ++fouls === 2) warmRoll(st);
        if (red > 0 && st.phase === 'foul' && ph0 !== 'foul') warmRed(st);
        if (!drv[0] && !drv[1]) {
          if (st.tick % 60 === 0) snaps.push(clone(st));
          // a shot just struck (aux.shot set at the kick; one snapshot per kick)
          const kt = st.tick - Math.round(st.aux.kickT / sim.dt);
          if (st.aux.shot !== 0 && st.ball.owner < 0 && kt !== lastShot) { lastShot = kt; shots.push(clone(st)); }
        }
        if (st.phase === 'end') next();
        continue;
      }
      // replay phase: short windows from the AI-only snapshots in one context
      const nShot = shots.length * WARM_SHOT_PASSES;
      if (si >= snaps.length + nShot) { w.done = true; snaps = []; shots = []; work = null; break; }
      if (!work) { work = clone(snaps[0]); sim = createSim(T); inp[0] = null; inp[1] = null; }
      if (si < snaps.length) {
        copyInto(work, snaps[si++]);
        // U11-fix: every other window of the first half of the replays with the default half length
        // (aux.halfLen 0, a match without ?half=): the warm-up matches are short, so the table path of
        // rules.halfLength (inlined in rules / movePlayers / fatigue) was cold and deopted them at the
        // first real kick-off; done early so the rest of the replays re-optimize them
        if ((si & 1) && 2 * si < snaps.length) work.aux.halfLen = 0;
        for (let j = 0; j < WARM_REPLAY; j++) sim.step(work, inp);
        n += WARM_REPLAY;
      } else {
        copyInto(work, shots[(si++ - snaps.length) % shots.length]);
        for (let j = 0; j < WARM_SHOT; j++) sim.step(work, inp);
        n += WARM_SHOT;
      }
    }
    w.ticks += n;
    return w.done;
  }
  return w;
}

/** Run the whole-sim warm-up to the end (see createWarmUp). Returns ticks stepped. */
export function warmUpSim(T) { const w = createWarmUp(T); while (!w.run(1 << 30)); return w.ticks; }

/** Refresh the cached physics params after the tuning changed (dev overlay). */
export function retune(T) { cache.delete(T); }

/** Make sure a state has the S6 bookkeeping (states built by older code / codec). */
function ensureAux(state) {
  if (!state.aux) state.aux = makeAux({}, state.rngState);
  if (!state.ctl) state.ctl = [makeCtl(), makeCtl()];
  if (!state.form) state.form = ['4-4-2', '4-4-2'];
  ensureReferee(state);
}

/**
 * U2 (D-U2-game-1/2): the state's pitch is the truth. Apply it if the active
 * profile differs (guest after a FULL keyframe, a match created elsewhere), then
 * refresh what the context derived from the pitch or T.ai: goal colliders (in
 * place, no allocation) and the AI tuning view. Cheap compares on the hot path.
 */
function syncPitch(ctx, state) {
  if ((state.aux.sim ? 1 : 0) !== ctx.simOn) retuneSim(ctx, state.aux.sim ? 1 : 0);
  else if (ctx.simOn && ctx.simLvSrc !== ctx.Tbase.ai.level) simLevel(ctx);   // difficulty set on the base T
  const ps = state.aux.pitch;
  if (ps > 0 && ps !== PITCH_SCALE) setPitchScale(ps);
  const T = ctx.T;
  if (ctx.pitchS !== PITCH_SCALE) {
    ctx.pitchS = PITCH_SCALE;
    const off = GOAL.halfWidth + GOAL.postRadius;
    for (let e = 0; e < 2; e++) {
      const g = ctx.goals[e];
      g.cx = CX; g.xL = CX - off; g.xR = CX + off; g.lineY = e === 0 ? 0 : LENGTH;
    }
    ctx.aiSrc = null;
  }
  if (ctx.aiSrc !== T.ai || ctx.aiLevel !== T.ai.level || ctx.tacSrc !== T.tacRt) {
    ctx.aiSrc = T.ai; ctx.aiLevel = T.ai.level; ctx.AI = scaledAi(T.ai, PITCH_SCALE); ctx.tacSrc = T.tacRt;
    ctx.adjEvery = Math.max(1, Math.round((T.tactics?.adjust?.eval_s ?? 1) / ctx.dt));
    ctx.tacDirty = 1;
  }
  syncTactics(ctx, state);
  // U6 (D-U6-game-5): the match's ball physics options (aux bp*; 6 compares per tick, rebuild on change)
  const a = state.aux, k = ctx.bpKey;
  if (a.bpSpeed !== undefined && (a.bpSpeed !== k[0] || a.bpGrav !== k[1] || a.bpDrag !== k[2] || a.bpRoll !== k[3] || a.bpBounce !== k[4] || a.bpCurl !== k[5])) syncBall(ctx, a);
  // U11: the match conditions (surface, wind; 3 compares per tick, rebuild on change)
  const c = ctx.cdKey;
  if ((a.surf | 0) !== c[0] || (a.windX || 0) !== c[1] || (a.windY || 0) !== c[2]) syncConditions(ctx, a);
}

/**
 * U26 (D-U26-2): a SIMULATION match (aux.sim) runs on its own tuning: the base T with
 * gameplay.simulation.overlay deep-merged in (simTuning; only the overlaid branches are copied,
 * the rest — tactics runtime, data tables — stays shared). Switching rebuilds what the context
 * derived from T: separation params, stamina bucket, ball / mover params (forced through their
 * keys) and the AI view (syncPitch sees a new T.ai). Arcade matches never enter here.
 */
function retuneSim(ctx, on) {
  const B = ctx.Tbase;
  if (on && ctx.TsimSrc !== B) { ctx.Tsim = simTuning(B); ctx.TsimSrc = B; }
  ctx.simOn = on;
  ctx.T = on ? ctx.Tsim : B;
  if (on) simLevel(ctx);
  const T = ctx.T, dt = ctx.dt;
  makeSeparationParams(T, ctx.SP); ctx.SP.dt = dt;
  ctx.stamBucket = T.gameplay.player?.stamina?.enabled ? (T.gameplay.player.stamina.bucket ?? 32) : 0;
  ctx.bpKey.fill(-1); ctx.cdKey[0] = -1;
  ctx.mpKey.fill(-1); ctx.mpSpd.fill(-1);
  ctx.aiSrc = null; ctx.tacDirty = 1;
}

/**
 * U27: the SIMULATION level = the same-named entry of the SIMULATION ai.levels (the base T.ai.level is one
 * of the base levels, set by tuning.applyOptions), so an overlay on ai.levels applies too.
 */
function simLevel(ctx) {
  const B = ctx.Tbase.ai, S = ctx.T.ai;
  ctx.simLvSrc = B.level;
  let lv = B.level;
  if (B.levels && S.levels) for (const k in B.levels) if (B.levels[k] === B.level && S.levels[k]) { lv = S.levels[k]; break; }
  S.level = lv;
}

/** U26: T with gameplay.simulation.overlay deep-merged (a new object on every overlaid path). */
export function simTuning(T) {
  const ov = T.gameplay?.simulation?.overlay;
  return ov ? mergeOverlay(T, ov) : T;
}
function mergeOverlay(base, ov) {
  if (!ov || typeof ov !== 'object' || Array.isArray(ov) || !base || typeof base !== 'object' || Array.isArray(base)) return ov;
  const out = Object.assign({}, base);
  for (const k of Object.keys(ov)) if (k[0] !== '_') out[k] = mergeOverlay(base[k], ov[k]);
  return out;
}

function syncBall(ctx, a) {
  const k = ctx.bpKey, o = ctx.bpOpts;
  k[0] = a.bpSpeed; k[1] = a.bpGrav; k[2] = a.bpDrag; k[3] = a.bpRoll; k[4] = a.bpBounce; k[5] = a.bpCurl;
  o.speed = a.bpSpeed ?? 1; o.gravity = a.bpGrav ?? 1; o.drag = a.bpDrag ?? 1; o.friction = a.bpRoll ?? 1; o.bounce = a.bpBounce ?? 1; o.curl = a.bpCurl ?? 1;
  makeBallParams(ctx.T, ctx.BP, o);
}

/**
 * U11 (game/conditions.js): the surface (gameplay.json pitchTypes[SURFACES[aux.surf]]: ball
 * roll / bounce multipliers, mud patches; player top speed / acceleration) and the wind
 * (aux.windX/Y) into the ball params; the mover params are rebuilt on the next tick.
 * Normal / calm: every multiplier is 1 and the wind 0 (the params equal the pre-U11 ones).
 */
function syncConditions(ctx, a) {
  const c = ctx.cdKey, o = ctx.bpOpts, PT = ctx.T.gameplay.pitchTypes;
  c[0] = a.surf | 0; c[1] = a.windX || 0; c[2] = a.windY || 0;
  const sf = c[0] > 0 && PT ? PT[SURFACES[c[0]]] || null : null;
  o.surf = sf; o.windX = c[1]; o.windY = c[2];
  o.mudCx = CX; o.mudCy = CY; o.mudLen = LENGTH;
  makeBallParams(ctx.T, ctx.BP, o);
  ctx.surfSpeed = sf?.speedMul ?? 1; ctx.surfAccel = sf?.accelMul ?? 1;
  ctx.mpKey.fill(-1);
}

/**
 * U5 (D-U5-design-2): rebuild a team's AI view when its tactic, duties, formation or band
 * (tacSig) or the pitch / T.ai changed. Without T.tactics (attachTactics not called) the
 * view is ctx.AI (EQUILIBRADO) and the duties are neutral.
 */
function syncTactics(ctx, state) {
  const T = ctx.T;
  for (let t = 0; t < 2; t++) {
    const sig = state.tac ? tacSig(state, t) : 0;
    if (!ctx.tacDirty && sig === ctx.tacSigs[t]) continue;
    ctx.tacSigs[t] = sig;
    const form = state.form ? state.form[t] : '4-4-2', duty = state.duty ? state.duty[t] : null;
    let fx;
    if (T.tacRt && state.tac) {
      const adj = t === 0 ? state.aux.adj0 : state.aux.adj1;
      const v = buildAiView(T, state.tac[t], duty, adjBand(adj), PITCH_SCALE, form, adjMods(adj), state.inst ? state.inst[t] : null);
      ctx.AIt[t] = v.ai; fx = v.dutyFx;
    } else {
      ctx.AIt[t] = ctx.AI; fx = compileDuties(T, ctx.AI, duty, form, state.inst ? state.inst[t] : null);
    }
    ctx.dutyFx.set(fx, t * 11 * NF);
    compileZones(ctx, t, state.zones ? state.zones[t] : null, formationOf(T, form).slots, PITCH_SCALE);   // U66
  }
  ctx.tacDirty = 0;
}

function stepCtx(ctx, state, inputs) {
  const ev = ctx.events, dt = ctx.dt, b = state.ball;
  ev.length = 0;
  ensureAux(state);
  syncPitch(ctx, state);
  if (!state.aux.started) initMatch(ctx, state);
  if (state.phase === 'end') { state.tick++; state.phaseT += dt; return ev; }
  ctx.taken = 0; ctx.advLost = 0; ctx.foulBy = -1; ctx.actBall = -1; ctx.offHit = -1; ctx.kickBy = -1;
  for (let i = 0; i < NUM_PLAYERS; i++) { ctx.req[i] = REQ.NONE; ctx.ivx[i] = 0; ctx.ivy[i] = 0; ctx.reqTo[i] = -1; ctx.reqErr[i] = 0; }

  // U92 (D-U92-6): how much each side pushes this tick (0 = the block is off or nobody has the wind)
  ctx.push[0] = pushOf(ctx.T, state, 0, halfLength(state, ctx.T)); ctx.push[1] = pushOf(ctx.T, state, 1, halfLength(state, ctx.T));
  // 0. prediction
  predictBall(ctx, state);
  timesToBall(ctx, state);
  // 1. humans (aftertouch first)
  readSticks(ctx, inputs);
  controlAftertouch(ctx, state, inputs);
  controlHumans(ctx, state, inputs);
  // 2. AI
  ctx.ai(ctx, state);
  if (state.half >= 5) shootoutHold(ctx, state);        // knockout shootout (rules.js): only taker / keeper act
  if (b.owner >= 0 && (b.flags & HELD) && isGK(b.owner) && state.phase === 'play') clearKeeperBox(ctx, state);
  // 3. kinematics
  readPass(ctx, state);                                // U72: a human A pass is read a moment after the kick
  movePlayers(ctx, state);
  sprintEnergy(ctx, state);                            // U10: sprint energy drain / recharge (control.js)
  // 4. actions
  executeRequests(ctx, state);
  stepActs(ctx, state);
  keeperSaves(ctx, state);
  dribble(ctx, state);
  // 5. ball
  const live = state.phase === 'play' || state.phase === 'goal' || state.phase === 'shootout' || state.phase === 'out';   // U57: the ball rolls on after going out   // shootout pause: the last kick rolls on
  if (live && !(b.flags & HELD)) {
    ctx.BP.skip = ballSkip(ctx, state);                // U72
    blockShots(ctx, state);                            // U92
    const ignoreB = state.aux.kickT < 0.2 ? state.aux.kickId : -1;
    stepBallTick(b, ctx.BP, ctx.goals, state.players, b.owner, ignoreB, state, ctx.contacts);
    contactsToEvents(ctx.contacts, state.tick, ev);
    if ((b.flags & 4) && (ctx.contacts.n || b.owner >= 0)) b.flags &= ~4;   // U73: the dip ends at the first touch
    if (ctx.contacts.n) playerContacts(ctx, state);
  }
  // 6. possession
  possession(ctx, state);
  // 7. rules
  rules(ctx, state);
  stepReferee(ctx, state);
  stepPush(ctx, state);                                // U92
  // 8.
  state.tick++;
  state.phaseT += dt;
  return ev;
}

/**
 * Knockout penalty shootout (rules.js): everyone stands where rules.lineUpShootout put them,
 * except the taker during the 'penalty' set piece (his take request) and, with the kick in
 * flight ('play'), a CPU defending keeper (keeperThink: the penalty guess, the save). A human
 * keeper dives from the stick at the kick (rules.shootoutTaken) and does not move otherwise.
 */
function shootoutHold(ctx, state) {
  const ph = state.phase, taker = ph === 'penalty' && state.restart ? state.restart.takerId : -1;
  const gk = ph === 'play' ? (1 - (state.half - 5)) * 11 : -1;
  for (let i = 0; i < NUM_PLAYERS; i++) {
    if (i === taker || (i === gk && state.players[i].ctrl < 0)) continue;
    ctx.ivx[i] = 0; ctx.ivy[i] = 0; ctx.req[i] = REQ.NONE;
  }
}

/**
 * Ball–player contacts of this tick (a separate function: its rare branches
 * deopt only it, not stepCtx, whose re-optimisation takes V8 minutes).
 * A deflection off anyone but the thrower clears the throw-in "no direct goal"
 * flag; a shot blocked by an outfield defender goes behind for a corner now
 * and then (gameplay.shotBlock.outChance, B3/sim-alloc-balance; keepers:
 * actions.keeperSaves).
 */
function playerContacts(ctx, state) {
  const b = state.ball, aux = state.aux, SB = ctx.T.gameplay.shotBlock;
  for (let k = 0; k < ctx.contacts.n; k++) {
    const c = ctx.contacts.list[k];
    if (c.kind !== 5 /* PLAYER */) continue;
    const team = state.players[c.id].team;
    if (ctx.T.gameplay.live?.hand && handBall(ctx, state, c, team)) { b.lastTouch = c.id; b.lastTeam = team; aux.noDirect = 0; continue; }   // U78
    if (aux.noDirect && c.id !== aux.noDirect - 1) aux.noDirect = 0;
    if (SB && aux.shot === 2 - team && !isGK(c.id) && rand(state) < SB.outChance) {
      deflectBehind(state, defendedEnd(team, state.half), SB, c.speed);
      // running header/volley acts do not meet it again; new ones wait headerGap after this touch
      aux.shot = 0; aux.actHit = 0x3fffff; aux.kickId = c.id; aux.kickT = 0;
    }
    b.lastTouch = c.id; b.lastTeam = team;
  }
}

/**
 * U3 (D-U3-game-3, owner item 6): while a keeper holds the ball, every opponent
 * inside his penalty box (+ boxClearMargin_m) is sent out by the nearest edge
 * (the front line or a side line) at boxClearSpeedMul × top speed, overriding
 * the AI and the human stick, and anyone at the edge is kept out. The keeper's
 * own team-mates are free to drop in for a throw.
 */
function clearKeeperBox(ctx, state) {
  const b = state.ball, gk = state.players[b.owner], end = defendedEnd(gk.team, state.half);
  const G = ctx.T.gameplay.keeper, m = G.boxClearMargin_m ?? 1, mul = G.boxClearSpeedMul ?? 0.8;
  const hw = PENALTY_BOX.width / 2 + m, depth = PENALTY_BOX.depth + m, gy = end === 1 ? LENGTH : 0, into = end === 1 ? -1 : 1;
  const top = ctx.T.gameplay.player.topSpeed_mps * mul;
  const o0 = (1 - gk.team) * 11;
  for (let j = o0; j < o0 + 11; j++) {
    const q = state.players[j];
    if (q.sentOff || isScripted(q.act)) continue;
    const dx = q.x - CX, dIn = (q.y - gy) * into;            // depth into the pitch from the goal line
    if (dIn > depth || dx > hw || dx < -hw) continue;
    // exits: the front edge (depth + 0.5) or the nearer side (hw + 0.5)
    const toFront = depth + 0.5 - dIn, toSide = hw + 0.5 - (dx < 0 ? -dx : dx);
    let ex = 0, ey = 0;
    if (toFront <= toSide) ey = into; else ex = dx < 0 ? -1 : 1;
    ctx.ivx[j] = ex * top; ctx.ivy[j] = ey * top;
    ctx.req[j] = REQ.NONE;
  }
}

/**
 * A sent-off player leaves (U4, D-U4-game-1; owner: "the sent-off player must run off the
 * pitch"): he RUNS (foulSeq.sendOffRun_mps, accelerating at player.accel_mps2) to the
 * nearest way off: straight to a touchline (x = −3 / WIDTH + 3 at his y), or over the goal
 * line (y = −3 / LENGTH + 3) at least GOAL.halfWidth + 6 m wide of the goal, whichever
 * is shorter; then he stands there. rules.stepSendOff holds the match until he is off.
 * The exit is a pure function of his position, so it is the same on every tick of the run.
 */
function walkOff(ctx, p, i) {
  const F = ctx.T.gameplay.foulSeq, dt = ctx.dt;
  exitOf(p.x, p.y, _ex);
  const tx = _ex[0], ty = _ex[1];
  const dx = tx - p.x, dy = ty - p.y, d = sqrt(dx * dx + dy * dy);
  p.actT += dt;
  if (d < 0.1) { p.vx = 0; p.vy = 0; if (p.act !== 'idle') { p.act = 'idle'; p.actT = 0; } return; }
  const top = F ? F.sendOffRun_mps : 2, s0 = sqrt(p.vx * p.vx + p.vy * p.vy);
  let v = s0 + ctx.T.gameplay.player.accel_mps2 * dt;
  if (v > top) v = top;
  if (v > d * 3) v = d * 3;
  p.vx = (dx / d) * v; p.vy = (dy / d) * v;
  p.x += p.vx * dt; p.y += p.vy * dt;
  p.face = atan2(dy, dx);
  if (p.act !== 'run') { p.act = 'run'; p.actT = 0; }
}
const _ex = new Float64Array(2);
const EXIT_OUT_M = 3;

/** Nearest exit off the pitch from (x, y) → out[0..1] (see walkOff). Already off: stay. */
export function exitOf(x, y, out) {
  if (x < -EXIT_OUT_M + 0.05 || x > WIDTH + EXIT_OUT_M - 0.05 || y < -EXIT_OUT_M + 0.05 || y > LENGTH + EXIT_OUT_M - 0.05) { out[0] = x; out[1] = y; return out; }
  if (x < 0 || x > WIDTH) { out[0] = x < 0 ? -EXIT_OUT_M : WIDTH + EXIT_OUT_M; out[1] = y; return out; }   // already over a touchline
  if (y < 0 || y > LENGTH) { out[0] = x; out[1] = y < 0 ? -EXIT_OUT_M : LENGTH + EXIT_OUT_M; return out; }
  // touchline: straight across
  const left = x < CX, txs = left ? -EXIT_OUT_M : WIDTH + EXIT_OUT_M, ds = left ? x - txs : txs - x;
  // goal line: beside the goal (|x − CX| ≥ halfWidth + 6)
  const top = y < CY, tyg = top ? -EXIT_OUT_M : LENGTH + EXIT_OUT_M, gw = GOAL.halfWidth + 6;
  let gx = x;
  if (gx > CX - gw && gx < CX + gw) gx = gx < CX ? CX - gw : CX + gw;
  const ddx = gx - x, ddy = tyg - y, dg = sqrt(ddx * ddx + ddy * ddy);
  if (dg < ds) { out[0] = gx; out[1] = tyg; } else { out[0] = txs; out[1] = clamp(y, 4, LENGTH - 4); }
  return out;
}

/**
 * Mover params of player i (rare: when a key input changes). Fatigue (U5, D-U5-design-6):
 * × (1 − (1 − minSpeedMul)·(1 − bucket/stamBucket)); with the ball × (0.96 + 0.008·dribbling).
 */
function moverParams(ctx, p, withBall, mul, bucket, i) {
  const S = ctx.T.gameplay.player.stamina;
  let m = mul;
  if (ctx.stamBucket > 0) m *= 1 - (1 - S.minSpeedMul) * (1 - bucket / ctx.stamBucket);
  if (withBall) m *= 0.96 + 0.008 * (p.attr.dribbling ?? 5);
  m *= ctx.surfSpeed;                                    // U11: surface (1 on a normal pitch)
  const P = makeMoverParams(ctx.T, p.attr.speed, withBall, m, ctx.MP[i]);
  P.accel *= ctx.surfAccel; P.decel *= ctx.surfAccel;    // U11: less grip on wet / snow / mud
  // U28 P7 (D-U28-1): a keeper's explosive set-up steps (gameplay.keeper.accelMul; SIMULATION overlay only)
  const ka = isGK(i) ? ctx.T.gameplay.keeper.accelMul : undefined;
  if (ka > 0) { P.accel *= ka; P.decel *= ka; }
}

/**
 * Stamina (U5, D-U5-design-6), per GAME minute so 90' tire the same at any match length:
 * open play: sprint (> sprintFrac·top) −drainSprint·f, run (> runFrac·top) −drainRun·f,
 * else +recover; dead phases +recover. f = endBase − endPerPoint·endurance.
 */
function fatigue(ctx, state, p) {
  const S = ctx.T.gameplay.player.stamina, pl = ctx.T.gameplay.player;
  const gm = ctx.dt * ctx.T.gameplay.match.gameMinutesPerHalf / halfLength(state, ctx.T);
  let s = p.stamina;
  if (state.phase === 'play') {
    const top = pl.topSpeed_mps * (pl.speedAttrBase + pl.speedAttrPerPoint * p.attr.speed), v2 = p.vx * p.vx + p.vy * p.vy;
    const f = S.endBase - S.endPerPoint * p.attr.endurance;
    const sf = S.sprintFrac * top, rf = S.runFrac * top;
    if (v2 > sf * sf) s -= S.drainSprint_perMin * f * gm * (ctx.sprint[p.id] === 2 ? pl.sprint.staminaDrainMul : 1);   // U10: SPRINT tires more
    else if (v2 > rf * rf) s -= S.drainRun_perMin * f * gm;
    else s += S.recover_perMin * gm;
  } else s += S.recover_perMin * gm;
  p.stamina = s < 0 ? 0 : s > 1 ? 1 : s;
}

/** §4.8 step 3: stepMover for every free player, then separation and bounds. */
function movePlayers(ctx, state) {
  const T = ctx.T, b = state.ball, lvl = ctx.AI.level;
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = state.players[i];
    if (p.sentOff) { walkOff(ctx, p, i); continue; }
    if (isScripted(p.act)) continue;
    const owns = b.owner === i;
    const withBall = owns && !(b.flags & HELD);
    // CPU-only teams get the difficulty speed multiplier (no rubber-banding)
    const cpu = humanSlotOf(state, p.team) < 0;
    // rebuild the mover params only when their inputs change (no double args per tick)
    // (exact speed kept beside the key, so a context reused for another match
    // never keeps stale params for a player in the same speed bucket)
    // U5 (D-U5-design-6): + the stamina bucket (fatigue) and, with the ball, dribbling
    const SB = ctx.stamBucket, bucket = SB > 0 ? Math.floor(p.stamina * SB) : SB;
    // U10: + SPRINT boosted this tick (control.js ctx.sprint 2): top speed × sprintMul (pace)
    const spr = ctx.sprint[i] === 2;
    const hurt = state.aux.injMask !== 0 && (state.aux.injMask >> i) & 1;   // U75: an injured player limps
    const key = (hurt ? 131072 : 0) + (withBall ? 2 : 0) + (cpu ? 1 : 0) + bucket * 4 + (withBall ? Math.round(p.attr.dribbling * 10) * 256 : 0) + (spr ? 65536 : 0) + ((ctx.push[p.team] * 4 + 0.5) | 0) * 262144, spd = p.attr.speed;   // dribbling: a context stepping two matches must not reuse params
    if (ctx.mpKey[i] !== key || ctx.mpSpd[i] !== spd) { ctx.mpKey[i] = key; ctx.mpSpd[i] = spd; moverParams(ctx, p, withBall, (cpu ? lvl.cpuSpeedMul : 1) * (1 + ((ctx.push[p.team] * 4 + 0.5) | 0) * 0.25 * (T.gameplay.duel?.push?.speed ?? 0)) * (hurt ? T.gameplay.live?.injury?.speedMul ?? 1 : spr ? sprintMul(T.gameplay.player.sprint, spd) : 1), bucket, i); }
    if (p.act === 'kick' || p.act === 'catch' || p.act === 'throwin') { ctx.ivx[i] = 0; ctx.ivy[i] = 0; }
    if (withBall && state.phase === 'play') loseOnReverse(ctx, state, i);
    // U16/R1 (D-U16-R1-1): a cut / drag-back moves him along its script instead of the mover
    if (p.act === 'skill' ? !skillMove(ctx, state, i) : !duelMove(ctx, state, i, ctx.MP[i])) stepMoverV(p, ctx.ivx, ctx.ivy, i, ctx.MP[i]);
    if (ctx.stamBucket > 0 && !isGK(i)) fatigue(ctx, state, p);
    // locomotion act from motion / possession
    if (p.act === 'idle' || p.act === 'run' || p.act === 'dribble') {
      const a = withBall ? 'dribble' : p.vx * p.vx + p.vy * p.vy > 0.25 ? 'run' : 'idle';
      if (a !== p.act) { p.act = a; p.actT = 0; }
    } else if (p.act === 'windup' && b.owner !== i) { p.act = 'idle'; p.actT = 0; }
  }
  separateMovers(state.players, ctx.SP);              // dt from ctx.SP.dt (no boxed double argument)
  // (bounds added once per tick and the clamped value always stored: inside the rare clamp branch the
  // add / store had no type feedback until a player first reached the far apron, which deopted
  // movePlayers mid-match, U9-fix)
  const xMax = WIDTH + 2.5, yMax = LENGTH + 2.5;
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = state.players[i];
    if (p.sentOff) continue;
    // bounds (clamp written inline: no double crosses a call per player per tick)
    const x = p.x, y = p.y;
    p.x = x < -2.5 ? -2.5 : x > xMax ? xMax : x;
    p.y = y < -2.5 ? -2.5 : y > yMax ? yMax : y;
    // a keeper holding the ball stays inside his box
    if (b.owner === i && (b.flags & HELD) && isGK(i)) {
      const end = defendedEnd(p.team, state.half);
      if (!objInPenaltyBox(p, end)) {
        p.x = clamp(p.x, CX - 20.1, CX + 20.1);
        p.y = end === 1 ? clamp(p.y, LENGTH - 16.4, LENGTH) : clamp(p.y, 0, 16.4);
      }
    }
  }
}
