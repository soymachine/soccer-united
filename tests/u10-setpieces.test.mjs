// u10-setpieces.test.mjs — owner round 10: a bigger default pitch, a faster referee
// at fouls, and set pieces where the taker runs in and the kick waits until the
// players are in position (ai/approach.js; no teleport, a timeout so it never stalls).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, createInput, inputFromVector, hashState, clone } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { award } from '../src/game/rules.js';
import * as P from '../src/game/pitch.js';
import { CX, CY, WIDTH, LENGTH, attackedEnd, defendedEnd } from '../src/game/pitch.js';
import { loadOptions, OPTIONS_VERSION } from '../src/game/menus.js';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';

P.setProfile('default');
const D = loadData();
const DT = 1 / 60;
const SET = (o = {}) => matchSetup(D.teams, { seed: 5, home: 'ENG', away: 'FRA', halfLength_s: 150, humans: [null, null], ...o });
const SP = D.T.gameplay.setPiece;

function openPlay(T, o = {}) {
  const st = createMatch(SET(o)), sim = createSim(T);
  sim.step(st, [null, null]);
  st.phase = 'play'; st.phaseT = 0; st.restart = null;
  for (const p of st.players) { p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0; }
  return { st, sim };
}

/** Put the ball out (or award the offside free kick) so that `team` gets a `kind` restart. */
function makeRestart(sim, st, kind, team) {
  const b = st.ball;
  // play has moved toward the ball: everybody shifted 70 % of the way from the kick-off layout
  // toward the restart's end / touchline (from the kick-off layout a corner taker is ~100 m away)
  const ty = kind === 'throw' ? CY + 12 : kind === 'freekick' ? (attackedEnd(team, st.half) === 0 ? 40 : LENGTH - 40)
    : (kind === 'corner' ? attackedEnd(team, st.half) : defendedEnd(team, st.half)) === 0 ? 20 : LENGTH - 20;
  for (const p of st.players) { p.y = Math.min(LENGTH - 1, Math.max(1, p.y + (ty - CY) * 0.7)); if (kind === 'throw') p.x *= 0.8; }
  b.owner = -1; b.flags = 0; b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0;
  if (kind === 'freekick') { award(sim, st, 'freekick', team, CX - 12, attackedEnd(team, st.half) === 0 ? 40 : LENGTH - 40); return; }
  if (kind === 'throw') { b.x = -0.6; b.y = CY + 12; b.lastTeam = 1 - team; b.lastTouch = (1 - team) * 11 + 5; }
  else {
    const end = kind === 'corner' ? attackedEnd(team, st.half) : defendedEnd(team, st.half);
    b.x = CX - 15; b.y = end === 0 ? -0.6 : LENGTH + 0.6;
    b.lastTeam = kind === 'corner' ? 1 - team : 1 - team; b.lastTouch = b.lastTeam * 11 + 5;
  }
  sim.step(st, [null, null]);                        // rules: out of play → phase 'out' (U57)
  for (let k = 0; k < 60 * 5 && st.phase === 'out'; k++) sim.step(st, [null, null]);   // U57: the 3 s run-on, then the award
}

/**
 * Run one restart to the kick. opts.press(st, tick) → InputFrame for slot 0 (a human on team 0).
 * Records: kind, ticks to ready (spWait ≤ 0), ticks to the kick (phase → play), max per-tick
 * step of every player and of the taker, taker start distance, the clock during the approach.
 */
function runRestart(kind, o = {}) {
  const T = o.T ?? D.T;
  const { st, sim } = openPlay(T, { humans: o.human ? [{ team: 0 }, null] : [null, null] });
  // spread the players: the restart must be approached from open-play positions
  if (o.nearTaker) {                                   // a team-mate 8 m from the corner flag (the ball goes out at x < CX)
    const end = attackedEnd(o.team ?? 0, st.half), q = st.players[(o.team ?? 0) * 11 + 7];
    q.x = 5; q.y = end === 0 ? 7 : LENGTH - 7; q.vx = 0; q.vy = 0;
  }
  makeRestart(sim, st, kind, o.team ?? 0);
  assert.equal(st.phase, kind, `${kind} awarded (phase ${st.phase})`);
  assert.ok(st.aux.spWait > 0, 'the approach is on');
  const r = st.restart, ti = r.takerId, t0 = st.tick, clock0 = st.clock;
  const res = { kind, st, sim, ti, d0: Math.hypot(st.players[ti].x - r.x, st.players[ti].y - r.y), readyTick: -1, kickTick: -1,
    maxStep: 0, maxStepWho: -1, maxTakerStep: 0, clockAtReady: -1, keptBeforeReady: true, hashes: [] };
  const prev = st.players.map((p) => [p.x, p.y]);
  const inp = [createInput(), createInput()];
  for (let t = 0; t < 60 * 20 && st.phase === kind; t++) {
    inp[0] = o.press ? o.press(st, st.tick - t0) : createInput();
    const waiting = st.aux.spWait > 0;
    sim.step(st, inp);
    if (waiting && st.phase !== kind) res.keptBeforeReady = false;     // taken while still approaching
    if (res.readyTick < 0 && st.aux.spWait <= 0) { res.readyTick = st.tick; res.clockAtReady = st.clock; }
    for (let i = 0; i < 22; i++) {
      const p = st.players[i], d = Math.hypot(p.x - prev[i][0], p.y - prev[i][1]);
      if (p.act !== 'slide' && d > res.maxStep) { res.maxStep = d; res.maxStepWho = i; res.maxStepAt = `t+${st.tick - t0} ${st.phase} w${st.aux.spWait} act ${p.act}`; }
      if (i === ti && d > res.maxTakerStep) res.maxTakerStep = d;
      prev[i][0] = p.x; prev[i][1] = p.y;
    }
    res.hashes.push(hashState(st));
  }
  res.kickTick = st.phase === 'play' ? st.tick : -1;
  res.ready_s = (res.readyTick - t0) * DT; res.kick_s = (res.kickTick - t0) * DT;
  res.clockDuring = res.clockAtReady - clock0;
  return res;
}

// ---------------------------------------------------------------------------
// 1. bigger default pitch
// ---------------------------------------------------------------------------
test('default pitch is HUGE 3/2 (102 × 165 m), presets kept; stored LARGE (old default) migrates once', () => {
  assert.equal(P.PROFILES.default.pitchScale, 1.5);
  assert.equal(P.DEFAULT_PITCH_PRESET, 'huge');
  assert.deepEqual(P.PITCH_PRESETS.map((p) => p.id), ['classic', 'medium', 'large', 'huge']);
  assert.equal(D.raw.gameplay.pitchScale, 1.5);
  P.setProfile('default');
  assert.ok(P.WIDTH > 101.9 && LENGTH > 164.9 && P.LENGTH > 164.9, `${P.WIDTH} × ${P.LENGTH}`);
  const st = createMatch(SET());
  assert.equal(st.aux.pitch, 1.5);
  assert.ok(P.PITCH_SCALE_MAX === 1.95 && P.pitchPreset('huge').pitchScale === 1.95, 'U15: HUGE 1.95 is the bound');
  const mem = (v) => ({ getItem: () => JSON.stringify(v), setItem() {} });
  assert.equal(loadOptions(mem({ pitchSize: 'large', ov: 3 })).pitchSize, 'huge', 'the old default is dropped once');
  assert.equal(loadOptions(mem({ pitchSize: 'classic', ov: 3 })).pitchSize, 'classic', 'a real choice is kept');
  assert.equal(loadOptions(mem({ pitchSize: 'large', ov: OPTIONS_VERSION })).pitchSize, 'large', 'a choice saved from v4 on is kept');
  assert.equal(loadOptions(mem({})).pitchSize, 'huge');
});

// ---------------------------------------------------------------------------
// 2. referee at a foul
// ---------------------------------------------------------------------------
function refereeFoulRun(T, card) {
  const Tk = T.gameplay.tackle;
  Tk.chBase = 1; Tk.autoStealClamp = [0, 0]; T.gameplay.cards.dogsoDist_m = 0; T.gameplay.cards.spaP = 0;
  Tk.yellowSeverity = card ? -20 : 99; Tk.redSeverity = 99;
  const { st, sim } = openPlay(T);
  while (st.tick % 6 !== 5) sim.step(st, [null, null]);
  const put = (p, x, y, f) => { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = f; p.act = 'idle'; p.actT = 0; };
  put(st.players[19], CX, CY, Math.PI / 2);
  const b = st.ball; b.owner = 19; b.flags = 0; b.x = CX; b.y = CY + 0.6; b.z = 0; b.vx = b.vy = b.vz = 0;
  put(st.players[2], CX, CY - 0.9, Math.PI / 2);
  // the referee 25 m away
  st.referee.x = CX + 15; st.referee.y = CY - 20; st.referee.vx = 0; st.referee.vy = 0;
  for (let t = 0; t < 12 && st.phase === 'play'; t++) { st.players[2].vy = 12; sim.step(st, [null, null]); }
  assert.equal(st.phase, 'foul');
  const f0 = st.tick;
  let vmax = 0, dEnd = 0;
  while (st.phase === 'foul') {
    sim.step(st, [null, null]);
    vmax = Math.max(vmax, Math.hypot(st.referee.vx, st.referee.vy));
  }
  const r = st.restart;
  dEnd = r ? Math.hypot(st.referee.x - r.x, st.referee.y - r.y) : -1;
  return { vmax, dEnd, foul_s: (st.tick - f0) * DT };
}

test('foul: the referee sprints (card: to the offender; no card: toward the spot) — faster than before', () => {
  const R = D.T.gameplay.referee;
  assert.ok(R.approach_mps >= 9 && R.sprint_mps > 7.2 && R.jog_mps > 4.2, JSON.stringify(R));
  const noCard = refereeFoulRun(loadData().T, false), yellow = refereeFoulRun(loadData().T, true);
  // old tuning (U4): approach 7.5, and with no card he stood still pointing
  const oldT = loadData().T; Object.assign(oldT.gameplay.referee, { approach_mps: 7.5, jog_mps: 4.2, sprint_mps: 7.2, sprintBeyond_m: 14, accel_mps2: 7, foulSpotDist_m: 1e9 });
  const oldYellow = refereeFoulRun(oldT, true), oldNone = refereeFoulRun(loadData().T.gameplay.referee && (() => {
    const T = loadData().T; Object.assign(T.gameplay.referee, { approach_mps: 7.5, accel_mps2: 7, foulSpotDist_m: 1e9 }); return T; })(), false);
  console.log(`# referee at a foul: card run max ${yellow.vmax.toFixed(2)} m/s (old ${oldYellow.vmax.toFixed(2)}); no card ${noCard.vmax.toFixed(2)} m/s, ends ${noCard.dEnd.toFixed(1)} m from the spot (old ${oldNone.vmax.toFixed(2)} m/s, ${oldNone.dEnd.toFixed(1)} m)`);
  assert.ok(yellow.vmax >= 0.9 * R.approach_mps && yellow.vmax > oldYellow.vmax + 1, `card run ${yellow.vmax.toFixed(2)} vs old ${oldYellow.vmax.toFixed(2)}`);
  assert.ok(noCard.vmax >= 0.9 * R.approach_mps, `no-card run ${noCard.vmax.toFixed(2)} m/s`);
  assert.ok(noCard.dEnd < oldNone.dEnd - 8, `he ran toward the spot: ${noCard.dEnd.toFixed(1)} m (old ${oldNone.dEnd.toFixed(1)} m)`);
  assert.ok(noCard.vmax <= R.approach_mps + 1e-9, 'believable: never faster than approach_mps');
});

// ---------------------------------------------------------------------------
// 3. set pieces: the taker runs in, the kick waits, a timeout, deterministic
// ---------------------------------------------------------------------------
const KINDS = ['throw', 'corner', 'goalkick', 'freekick'];
const tapEvery = (n) => (st, k) => inputFromVector(0, 0, k % n < 2, false);       // a human hammering FIRE

for (const kind of KINDS) {
  test(`${kind}: CPU taker runs in (no jump), no kick before arrival, clock stopped`, () => {
    const r = runRestart(kind, { team: 1 });
    assert.ok(r.readyTick > 0 && r.kickTick > 0, `ready ${r.readyTick} kick ${r.kickTick}`);
    assert.ok(r.keptBeforeReady, 'not taken while approaching');
    assert.ok(r.kickTick > r.readyTick, 'kick after ready');
    // top speed ≤ 14.3 m/s (U89) → 0.24 m a tick; the arrival snap ≤ takerTol_m
    assert.ok(r.maxTakerStep <= 0.25, `taker max step ${r.maxTakerStep.toFixed(3)} m/tick`);
    assert.ok(r.maxStep <= 0.29, `max step ${r.maxStep.toFixed(3)} m/tick (player ${r.maxStepWho} ${r.maxStepAt})`);
    assert.ok(r.clockDuring <= DT + 1e-9, `clock stopped during the approach (+${r.clockDuring}; the ready tick counts)`);
    assert.ok(r.ready_s <= SP.takerMax_s + 0.05, `ready after ${r.ready_s.toFixed(2)} s`);
    if (r.d0 > 3) assert.ok(r.ready_s >= r.d0 / 13, `ran ${r.d0.toFixed(1)} m in ${r.ready_s.toFixed(2)} s`);
    console.log(`# ${kind} CPU: taker ${r.d0.toFixed(1)} m away, ready ${r.ready_s.toFixed(2)} s, kick ${r.kick_s.toFixed(2)} s, max step ${r.maxStep.toFixed(3)} m`);
  });

  test(`${kind}: human presses during the approach are held, then played (not lost)`, () => {
    let pressedBefore = 0;
    const r = runRestart(kind, { team: 0, human: true, press: (st, k) => { if (st.aux.spWait > 0) pressedBefore++; return k < 30 ? tapEvery(6)(st, k) : createInput(); } });
    assert.ok(pressedBefore > 0);
    assert.ok(r.keptBeforeReady, 'the human could not take it before the taker arrived');
    assert.ok(r.ready_s > 0.3, `the taker had to run (${r.ready_s.toFixed(2)} s)`);
    const after = (r.kickTick - r.readyTick) * DT;
    assert.ok(after >= SP.queueDelay_s - 0.02 && after <= SP.queueDelay_s + 0.1, `the queued press was played ${after.toFixed(2)} s after the arrival`);
    assert.ok(r.maxTakerStep <= 0.25, `taker max step ${r.maxTakerStep.toFixed(3)} (${r.maxStepWho} ${r.maxStepAt}) ready ${r.ready_s}`);
    console.log(`# ${kind} human: ready ${r.ready_s.toFixed(2)} s, queued press played ${after.toFixed(2)} s later`);
  });
}

test('timeout: fixed players out of place do not stall the restart (waitMax_s), the taker guard (takerMax_s)', () => {
  const T1 = loadData().T; T1.gameplay.setPiece.settleTol_m = 1e-6;              // nobody is ever "in position"
  const a = runRestart('corner', { T: T1, team: 1, nearTaker: true });
  assert.ok(a.kickTick > 0, 'taken');
  assert.ok(a.d0 < 20, `taker ${a.d0.toFixed(1)} m away`);
  assert.ok(Math.abs(a.ready_s - T1.gameplay.setPiece.waitMax_s) < 0.05, `ready at the wait limit: ${a.ready_s.toFixed(2)} s`);
  const n = runRestart('corner', { team: 1, nearTaker: true });
  assert.ok(n.ready_s < T1.gameplay.setPiece.waitMax_s + 0.05, `normal tolerance: ready ${n.ready_s.toFixed(2)} s`);
  const T2 = loadData().T; T2.gameplay.setPiece.takerTol_m = 1e-9;               // the taker never "arrives"
  const b = runRestart('throw', { T: T2, team: 1 });
  assert.ok(b.kickTick > 0, 'taken');
  assert.ok(Math.abs(b.ready_s - T2.gameplay.setPiece.takerMax_s) < 0.05, `guard at ${b.ready_s.toFixed(2)} s`);
  console.log(`# timeout: corner (taker ${a.d0.toFixed(1)} m) ready ${a.ready_s.toFixed(2)} s with nobody ever in place (waitMax ${SP.waitMax_s}), ${n.ready_s.toFixed(2)} s normally; taker guard ${b.ready_s.toFixed(2)} s`);
});

test('deterministic: the same restart twice, and a clone taken mid-approach, give the same hashes', () => {
  const a = runRestart('corner', { team: 0, human: true, press: tapEvery(9) });
  const b = runRestart('corner', { team: 0, human: true, press: tapEvery(9) });
  assert.deepEqual(a.hashes, b.hashes);
  // clone in the middle of the approach and continue both
  const { st, sim } = openPlay(D.T);
  makeRestart(sim, st, 'throw', 0);
  for (let t = 0; t < 20; t++) sim.step(st, [null, null]);
  assert.ok(st.aux.spWait > 0, 'still approaching');
  const c = clone(st), sim2 = createSim(D.T);
  for (let t = 0; t < 240; t++) { sim.step(st, [null, null]); sim2.step(c, [null, null]); assert.equal(hashState(st), hashState(c), `tick ${t}`); }
});

test('restarts after a staged foul, kick-offs and penalties keep their old flow (no approach)', () => {
  const { st, sim } = openPlay(D.T);
  award(sim, st, 'penalty', 0, CX, 11, false);
  assert.equal(st.aux.spWait, 0);
  st.phase = 'play'; st.restart = null;
  award(sim, st, 'freekick', 0, CX, CY, true);        // the end of a 'reset' walk
  assert.equal(st.aux.spWait, 0);
  const T = loadData().T; T.gameplay.setPiece.approach = false;
  const o = openPlay(T); makeRestart(o.sim, o.st, 'throw', 0);
  assert.equal(o.st.aux.spWait, 0, 'approach off → the U4 placement');
  assert.equal(o.st.ball.owner, o.st.restart.takerId, 'the taker holds the ball at once');
});

test('online guest: a restart seen only in a snapshot (aux.spWait not carried) still waits for the taker', () => {
  for (const kind of ['throw', 'corner']) {
    const { st, sim } = openPlay(D.T);
    makeRestart(sim, st, kind, 1);
    assert.ok(st.aux.spWait > 0);
    const guest = clone(st), sim2 = createSim(D.T);
    guest.aux.spWait = 0;                                   // the guest's prediction never awarded it
    let hostKick = -1, guestKick = -1;
    for (let t = 0; t < 60 * 12 && (hostKick < 0 || guestKick < 0); t++) {
      if (hostKick < 0) sim.step(st, [null, null]);
      if (guestKick < 0) sim2.step(guest, [null, null]);
      if (hostKick < 0 && st.phase === 'play') hostKick = t;
      if (guestKick < 0 && guest.phase === 'play') guestKick = t;
      if (hostKick < 0 && guestKick < 0) assert.equal(hashState(guest), hashState(st), `${kind} tick ${t}`);
    }
    assert.equal(guestKick, hostKick, `${kind}: the guest's prediction kicks when the host does`);
  }
});
