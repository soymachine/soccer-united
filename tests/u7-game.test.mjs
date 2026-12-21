// U7 (owner round 7) gameplay: the dedicated SHOOT key (BUTTONS.SHOOT), the
// short tap pass toward the nearest team-mate (receivable), the longer slide.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, inputFromVector, createInput } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX, LENGTH } from '../src/game/pitch.js';

const { T, teams } = loadData();
const UP = -Math.PI / 2;

function live(seed = 3) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function give(st, i) {
  const p = st.players[i], b = st.ball;
  b.owner = i; b.flags = 0; b.x = p.x + Math.cos(p.face) * 0.4; b.y = p.y + Math.sin(p.face) * 0.4;
  b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0; b.lastTouch = i; b.lastTeam = p.team;
  st.aux.kickId = -1; st.aux.noOwnT = 0;
  if (p.ctrl < 0 && p.team === 0) { st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = i; p.ctrl = 0; }
}
function park(st, team, y0, keep = []) {
  for (let k = 1; k < 11; k++) if (!keep.includes(team * 11 + k)) put(st.players[team * 11 + k], 2 + k * 0.8, y0);
}
function run(st, sim, n, inputFn) {
  const evs = [], inp = [createInput(), null];
  for (let t = 0; t < n; t++) {
    inp[0].fire = false; inp[0].fire2 = false; inp[0].shoot = false; inp[0].mag = 0;
    inputFn?.(t, inp[0]);
    for (const e of sim.step(st, inp)) evs.push({ ...e, t });
  }
  return evs;
}
const shootFor = (dx, dy, ticks) => (t, o) => { if (t < ticks) inputFromVector(dx, dy, false, false, o, true); };

test('SHOOT: a quick press near goal is a shot (never a tap pass, even with a mate in the cone)', () => {
  const { st, sim } = live(3);
  park(st, 1, LENGTH - 4); put(st.players[11], 3, 1);
  const i = 9; park(st, 0, LENGTH - 3, [i, 10]);
  put(st.players[i], CX, 22, UP); give(st, i);
  put(st.players[10], CX + 2, 12);                       // a mate straight ahead: a FIRE tap would pass to him
  const ev = run(st, sim, 10, shootFor(0, -1, 2));
  const k = ev.find((e) => e.kind === 'kick' && e.by === i);
  assert.ok(k, 'kicked');
  assert.equal(k.type, 'shot');
  assert.notEqual(st.aux.passTo, 10, 'not auto-targeted');
});

test('SHOOT: power grows with the hold, with a floor at a tap', () => {
  const speed = (ticks) => {
    const { st, sim } = live(3);
    park(st, 1, 4); put(st.players[11], CX, 1);
    const i = 5; park(st, 0, LENGTH - 3, [i]);
    put(st.players[i], CX, 100, UP); give(st, i);
    run(st, sim, ticks + 4, shootFor(0, -1, ticks));
    return Math.hypot(st.ball.vx, st.ball.vy);
  };
  const tap = speed(2), full = speed(40);
  assert.ok(tap > 12, `a tapped SHOOT still kicks firmly (${tap.toFixed(1)} m/s)`);
  assert.ok(full > tap + 3, `held SHOOT is stronger (${tap.toFixed(1)} → ${full.toFixed(1)} m/s)`);
});

test('B without the ball: slide tackle at once (U57 controls.tackleOnB; was SHOOT, which now only heads / volleys)', () => {
  const { st, sim } = live(3);
  const i = st.ctrlOf[0], p = st.players[i];
  // ball with an opponent 5 m away
  const o = 20; put(st.players[o], p.x, p.y - 5, Math.PI / 2); st.ball.owner = o; st.ball.x = p.x; st.ball.y = p.y - 4.6;
  run(st, sim, 2, (t, o) => inputFromVector(0, -1, false, t === 0, o));
  assert.equal(st.players[i].act, 'slide', `act ${st.players[i].act}`);
});
