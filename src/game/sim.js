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
//   8. tick++, phaseT += dt; return the events
//
// Per-sim scratch (intents, prediction buffers, physics params, contacts and
// the events array) lives in a context made by createSim(T); step() caches
// one context per tuning object. The returned events array is REUSED: it is
// valid until the next step() on the same context. No allocation per tick
// except event records.

import { makeBallParams, createContacts } from '../engine/physics/ball.js';
import { createGoals, stepBallTick } from '../engine/physics/collide.js';
import { makeMoverParams, makeSeparationParams, stepMoverV, separateMovers } from '../engine/physics/kinematic.js';
import { BALL_FLAGS, NUM_PLAYERS, makeAux, makeCtl } from './state.js';
import { GOAL, CX, LENGTH, WIDTH, defendedEnd, inPenaltyBox } from './pitch.js';
import { contactsToEvents } from './events.js';
import { initIntercept, predictBall, timesToBall } from './ai/intercept.js';
import { initControl, readSticks, controlAftertouch, controlHumans } from './control.js';
import { aiThink, initAI } from './ai/team.js';
import { executeRequests, stepActs, keeperSaves, dribble, possession, loseOnReverse } from './actions.js';
import { rules, initMatch } from './rules.js';
import { REQ, isScripted, isGK, clamp, humanSlotOf } from './common.js';

const HELD = BALL_FLAGS.HELD;

/** Build a sim context for a tuning object (call again if T's tables are replaced). */
export function createSim(T) {
  const ctx = {
    T,
    dt: 1 / (T.gameplay.sim?.rate_hz ?? 60),
    BP: makeBallParams(T),
    SP: makeSeparationParams(T),
    MP: [],
    goals: createGoals(GOAL, CX, LENGTH),
    contacts: createContacts(16),
    events: [],
    // intents (§4.8 steps 1–2): desired velocity + one request per player
    ivx: new Float64Array(NUM_PLAYERS), ivy: new Float64Array(NUM_PLAYERS),
    req: new Int8Array(NUM_PLAYERS), reqDir: new Float64Array(NUM_PLAYERS),
    reqPow: new Float64Array(NUM_PLAYERS), reqTo: new Int16Array(NUM_PLAYERS),
    reqErr: new Float64Array(NUM_PLAYERS),          // CPU pass aim error (rad), ai/carrier.js
    // per-tick flags written by actions, read by rules
    taken: 0, foulBy: -1, foulOn: -1, foulX: 0, foulY: 0, foulSev: 0,
  };
  for (let i = 0; i < NUM_PLAYERS; i++) { const P = makeMoverParams(T, 5); P.dt = ctx.dt; ctx.MP.push(P); }
  ctx.mpKey = new Int32Array(NUM_PLAYERS).fill(-1);  // inputs the mover params were last built for
  initIntercept(ctx);
  initControl(ctx);
  initAI(ctx);
  // AI entry point (§4.8 step 2); a field so QA tools can wrap it for profiling
  ctx.ai = aiThink;
  ctx.step = (state, inputs) => stepCtx(ctx, state, inputs);
  return ctx;
}

const cache = new WeakMap();
/** step(state, inputs, T) → Event[] (SYNTHESIS §4.3). Uses a cached context per T. */
export function step(state, inputs, T) {
  let ctx = cache.get(T);
  if (!ctx) { ctx = createSim(T); cache.set(T, ctx); }
  return stepCtx(ctx, state, inputs);
}

/** Refresh the cached physics params after the tuning changed (dev overlay). */
export function retune(T) { cache.delete(T); }

/** Make sure a state has the S6 bookkeeping (states built by older code / codec). */
function ensureAux(state) {
  if (!state.aux) state.aux = makeAux({}, state.rngState);
  if (!state.ctl) state.ctl = [makeCtl(), makeCtl()];
  if (!state.form) state.form = ['4-4-2', '4-4-2'];
}

function stepCtx(ctx, state, inputs) {
  const ev = ctx.events, dt = ctx.dt, b = state.ball;
  ev.length = 0;
  ensureAux(state);
  if (!state.aux.started) initMatch(ctx, state);
  if (state.phase === 'end') { state.tick++; state.phaseT += dt; return ev; }
  ctx.taken = 0; ctx.foulBy = -1;
  for (let i = 0; i < NUM_PLAYERS; i++) { ctx.req[i] = REQ.NONE; ctx.ivx[i] = 0; ctx.ivy[i] = 0; ctx.reqTo[i] = -1; ctx.reqErr[i] = 0; }

  // 0. prediction
  predictBall(ctx, state);
  timesToBall(ctx, state);
  // 1. humans (aftertouch first)
  readSticks(ctx, inputs);
  controlAftertouch(ctx, state, inputs);
  controlHumans(ctx, state, inputs);
  // 2. AI
  ctx.ai(ctx, state);
  // 3. kinematics
  movePlayers(ctx, state);
  // 4. actions
  executeRequests(ctx, state);
  stepActs(ctx, state);
  keeperSaves(ctx, state);
  dribble(ctx, state);
  // 5. ball
  const live = state.phase === 'play' || state.phase === 'goal';
  if (live && !(b.flags & HELD)) {
    const ignoreB = state.aux.kickT < 0.2 ? state.aux.kickId : -1;
    stepBallTick(b, ctx.BP, ctx.goals, state.players, b.owner, ignoreB, state, ctx.contacts);
    contactsToEvents(ctx.contacts, state.tick, ev);
    // a deflection off anyone but the thrower clears the throw-in "no direct goal" flag
    for (let k = 0; k < ctx.contacts.n; k++) {
      const c = ctx.contacts.list[k];
      if (c.kind === 5 /* PLAYER */) {
        if (state.aux.noDirect && c.id !== state.aux.noDirect - 1) state.aux.noDirect = 0;
        b.lastTouch = c.id; b.lastTeam = state.players[c.id].team;
      }
    }
  }
  // 6. possession
  possession(ctx, state);
  // 7. rules
  rules(ctx, state);
  // 8.
  state.tick++;
  state.phaseT += dt;
  return ev;
}

/** §4.8 step 3: stepMover for every free player, then separation and bounds. */
function movePlayers(ctx, state) {
  const T = ctx.T, b = state.ball, lvl = T.ai.level;
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = state.players[i];
    if (p.sentOff || isScripted(p.act)) continue;
    const owns = b.owner === i;
    const withBall = owns && !(b.flags & HELD);
    // CPU-only teams get the difficulty speed multiplier (no rubber-banding)
    const cpu = humanSlotOf(state, p.team) < 0;
    // rebuild the mover params only when their inputs change (no double args per tick)
    const key = ((p.attr.speed * 16) | 0) * 4 + (withBall ? 2 : 0) + (cpu ? 1 : 0);
    if (ctx.mpKey[i] !== key) { ctx.mpKey[i] = key; makeMoverParams(T, p.attr.speed, withBall, cpu ? lvl.cpuSpeedMul : 1, ctx.MP[i]); }
    if (p.act === 'kick' || p.act === 'catch' || p.act === 'throwin') { ctx.ivx[i] = 0; ctx.ivy[i] = 0; }
    if (withBall && state.phase === 'play') loseOnReverse(ctx, state, i);
    stepMoverV(p, ctx.ivx, ctx.ivy, i, ctx.MP[i]);
    // locomotion act from motion / possession
    if (p.act === 'idle' || p.act === 'run' || p.act === 'dribble') {
      const a = withBall ? 'dribble' : p.vx * p.vx + p.vy * p.vy > 0.25 ? 'run' : 'idle';
      if (a !== p.act) { p.act = a; p.actT = 0; }
    } else if (p.act === 'windup' && b.owner !== i) { p.act = 'idle'; p.actT = 0; }
  }
  separateMovers(state.players, ctx.SP, ctx.dt);
  for (let i = 0; i < NUM_PLAYERS; i++) {
    const p = state.players[i];
    if (p.sentOff) continue;
    p.x = clamp(p.x, -2.5, WIDTH + 2.5);
    p.y = clamp(p.y, -2.5, LENGTH + 2.5);
    // a keeper holding the ball stays inside his box
    if (b.owner === i && (b.flags & HELD) && isGK(i)) {
      const end = defendedEnd(p.team, state.half);
      if (!inPenaltyBox(p.x, p.y, end)) {
        p.x = clamp(p.x, CX - 20.1, CX + 20.1);
        p.y = end === 1 ? clamp(p.y, LENGTH - 16.4, LENGTH) : clamp(p.y, 0, 16.4);
      }
    }
  }
}
