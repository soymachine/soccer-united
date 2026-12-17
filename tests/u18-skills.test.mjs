// U18/R3 (D-U18-R3-1..4): dribbling tuning. The "duel" window a CPU defender reads (no slide / charge / tug
// while a move is on), the roulette's exit speed and overrun (a man charging in is carried past), the CPU
// knock-on chase (he sprints onto his own push) and its longer reach, no move at a man already on the floor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector, hashState } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX, LENGTH } from '../src/game/pitch.js';
import { setControl, attackAngle } from '../src/game/common.js';
import { SK, SK_MIRROR, skillDuel, skillTicks } from '../src/game/skills.js';

const { T, teams } = loadData();
const S = T.gameplay.skill;
const UP = -Math.PI / 2, DT = 1 / 60;
const ctx0 = { T, dt: DT };

function live(seed, humans, T1 = T) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans })), sim = createSim(T1);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function give(st, i) {
  const p = st.players[i], b = st.ball;
  b.owner = i; b.flags = 0; b.x = p.x + Math.cos(p.face) * 0.4; b.y = p.y + Math.sin(p.face) * 0.4;
  b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.lastTouch = i; b.lastTeam = p.team;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1;
}
/** Human carrier (slot 0) at (CX, 110) facing UP with the ball; defender 16 `dist` m ahead (lat m to his right). */
function scene(o = {}) {
  const humans = o.humanDef ? [{ team: 0 }, { team: 1 }] : [{ team: 0 }, null];
  const { st, sim } = live(o.seed ?? 3, humans, o.T ?? T);
  const i = st.ctrlOf[0], p = st.players[i], d = 16, q = st.players[d];
  for (let k = 0; k < 22; k++) if (k !== i && k !== 0 && k !== 11) put(st.players[k], 2 + (k % 11) * 0.8, k < 11 ? 140 : 6);
  put(p, CX, 110, UP);
  put(q, CX + (o.lat ?? 0), 110 - (o.dist ?? 3), Math.PI / 2);
  if (o.humanDef) setControl(st, 1, d);
  give(st, i);
  return { st, sim, i, p, q, d, b: st.ball };
}
/** SPRINT double tap (ticks 0–1, 4–5) with the stick (sx, sy) from tick 2; `each(t, start)` after every step. */
function stepTaps(c, n, sx, sy, each) {
  const inp = [createInput(), null];
  let start = -1;
  for (let t = 0; t < n; t++) {
    const tap = t < 2 || (t >= 4 && t < 6);
    inputFromVector(t >= 2 ? sx : 0, t >= 2 ? sy : 0, false, false, inp[0], false, false, tap);
    c.sim.step(c.st, inp);
    if (start < 0 && c.p.act === 'skill') start = t;
    each?.(t, start);
  }
  return start;
}
/** CPU carrier 7 (no humans) at midfield facing the attack, defender 16 `dist` m goal-side closing at `closing` m/s. */
function cpuScene(o) {
  const T1 = structuredClone(T);
  T1.ai.level.skillRate = 1; T1.gameplay.skill.cpu.perDribble = 0; T1.gameplay.skill.cpu.uGap = 10;
  Object.assign(T1.gameplay.skill.cpu, o.cpu ?? {});
  const { st, sim } = live(o.seed ?? 2, [null, null], T1);
  const i = 7, p = st.players[i], d = 16, q = st.players[d];
  for (let k = 0; k < 22; k++) if (k !== i && k !== 0 && k !== 11) put(st.players[k], 2 + (k % 11) * 0.8, k < 11 ? 6 : 140);
  const a = attackAngle(0, st.half), ux = Math.cos(a), uy = Math.sin(a);
  put(p, CX, LENGTH / 2, a); p.act = 'dribble'; p.attr.dribbling = 8;
  if (o.speed != null) { p.attr.speed = o.speed[0]; q.attr.speed = o.speed[1]; }
  if (o.run != null) { p.vx = ux * o.run; p.vy = uy * o.run; }          // running with the ball (m/s)
  put(q, CX + ux * o.dist + 0.3 * -uy, LENGTH / 2 + uy * o.dist + 0.3 * ux, a + Math.PI);
  q.vx = -ux * o.closing; q.vy = -uy * o.closing;
  if (o.qAct) { q.act = o.qAct; q.actT = 0.1; }
  give(st, i);
  return { st, sim, i, p, q, ux, uy };
}
function firstMove(c, n = 30) {
  for (let t = 0; t < n; t++) { c.sim.step(c.st, [null, null]); if (c.p.act === 'skill') return c.p.skill; }
  return -1;
}

test('duel window: a move of kind 1..5 and its advantage window; not a bite, not after the move with no advantage', () => {
  const n = (k) => skillTicks(ctx0, k) * DT;
  for (const k of [SK.CUT, SK.KNOCKON, SK.DRAGBACK, SK.STEPOVER, SK.ROULETTE]) {
    assert.ok(skillDuel(ctx0, { act: 'skill', actT: 0, skill: k, skCd: S.cooldown_s }), `kind ${k} at its start (risk window too)`);
    assert.ok(skillDuel(ctx0, { act: 'skill', actT: n(k) * 0.9, skill: k | SK_MIRROR, skCd: S.cooldown_s - n(k) * 0.9 }), `kind ${k} late in the move`);
  }
  // after the move: the advantage window (dur + advAfter_s) of a cut counts, the stepover has none
  assert.ok(skillDuel(ctx0, { act: 'run', actT: 0, skill: SK.CUT, skCd: S.cooldown_s - n(SK.CUT) - 0.1 }));
  assert.ok(!skillDuel(ctx0, { act: 'run', actT: 0, skill: SK.STEPOVER, skCd: S.cooldown_s - n(SK.STEPOVER) - 0.1 }));
  assert.ok(!skillDuel(ctx0, { act: 'skill', actT: 0.1, skill: SK.BITE, skCd: 0.3 }), 'a biting defender is not in a duel move');
  assert.ok(S.duelSlideMul < 1 && S.duelChargeFoulMul < 1 && S.advTugMul < 1, 'slides, charges and tugs are rarer in a duel');
});

test('ROULETTE leaves him moving (exit) after side_m, and a CPU man charging in overruns; a human never does', () => {
  // exit speed: e(x) = (1 − exit)·smoothstep + exit·x² → 2·exit·side_m / dur_s at the end
  const c = scene({ dist: 8 });
  let endV = -1, kind = -1;
  const s = stepTaps(c, 70, 1, 1, (t, s0) => {
    if (s0 === t) kind = c.p.skill & 7;
    if (s0 >= 0 && endV < 0 && c.p.act !== 'skill') endV = Math.hypot(c.p.vx, c.p.vy);
  });
  assert.ok(s >= 0 && kind === SK.ROULETTE, 'roulette');
  const want = 2 * S.roulette.exit * S.roulette.side_m / S.roulette.dur_s;
  assert.ok(endV > 0.75 * want, `leaves at ${endV.toFixed(2)} m/s (exit ${want.toFixed(2)})`);
  // overrun: certain bite, any closing speed (T clone), the defender within biteRange_m
  const T1 = structuredClone(T);
  Object.assign(T1.gameplay.skill.roulette, { biteClamp: [1, 1], overrun_mps: -100 });
  const over = (o) => {
    const c2 = scene({ T: T1, dist: 2.2, lat: -0.8, ...o });
    let bit = null;
    stepTaps(c2, 60, 1, 1, () => { if (!bit && c2.q.act === 'skill') bit = { kind: c2.q.skill & 7, ctrl: c2.q.ctrl, t: c2.q.skCd }; });
    return bit;
  };
  const b = over({});
  assert.ok(b, 'the charging CPU defender overran');
  assert.equal(b.kind, SK.BITE);
  assert.ok(b.ctrl < 0);
  assert.equal(over({ humanDef: true }), null, 'a human defender only sees the spin');
  assert.equal(over({ dist: 7 }), null, 'out of biteRange_m');
  // deterministic
  const h = () => { const c3 = scene({ T: T1, dist: 2.2, lat: -0.8, seed: 5 }); stepTaps(c3, 60, 1, 1); return hashState(c3.st); };
  assert.equal(h(), h());
});

test('CPU knock-on: he sprints onto his own push and retakes it', () => {
  const c = cpuScene({ dist: 4.0, closing: -1, speed: [8, 5], run: 9, cpu: { stepoverP: 0, knockP: 1, knockMinD_m: 3.5 } });
  let k = -1, sprintAfter = 0, retaken = -1, t0 = -1;
  for (let t = 0; t < 120 && retaken < 0; t++) {
    c.sim.step(c.st, [null, null]);
    if (k < 0 && c.p.act === 'skill') { k = c.p.skill; t0 = t; }
    if (t0 >= 0 && c.p.act !== 'skill' && c.st.ball.owner < 0 && c.sim.sprint[c.i] === 2) sprintAfter++;
    if (t0 >= 0 && t > t0 + 2 && c.st.ball.owner === c.i) retaken = t - t0;
  }
  assert.equal(k & 7, SK.KNOCKON, `knock-on (${k})`);
  assert.ok(sprintAfter > 0, 'still sprinting after the 0.3 s move while the ball is loose');
  assert.ok(retaken > 0 && retaken < 70, `retaken after ${retaken} ticks`);
});

test('CPU: knock-on at a slower man standing off 4.5–8 m; nothing when not faster; no move at a man sliding in', () => {
  const kf = (o) => firstMove(cpuScene({ dist: 6, closing: 0, speed: [8, 5], run: 9, ...o, cpu: { knockFarP: 1 } }), 1);
  const far = kf({});
  assert.equal(far & 7, SK.KNOCKON, `far knock-on (${far})`);
  assert.equal(kf({ speed: [6, 6] }), -1, 'not faster: no duel at 6 m');
  assert.equal(kf({ speed: [5, 3] }), -1, `slower than knockMinSpeed (${S.cpu.knockMinSpeed})`);
  assert.equal(kf({ run: 1 }), -1, 'standing: no knock-on (knockMinRun)');
  // a recovering man running back faster than knockAway_mps: no knock-on
  assert.equal(kf({ closing: -(S.cpu.knockAway_mps + 2) }), -1, 'recovering defender');
  // sliding in: no move (one tick: the slide is still on)
  assert.equal(firstMove(cpuScene({ dist: 3.2, closing: 5, qAct: 'slide' }), 1), -1, 'no move at a sliding man');
});
