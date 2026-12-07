// teams.js / formations.json / camera.js tests (B2/S6a-sim).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { formationOf, kickoffSlots, matchSetup, pickKits, findTeam, toWorld } from '../src/game/teams.js';
import { createMatch } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { createCamera } from '../src/game/camera.js';
import { CX, CY, CENTRE_CIRCLE_R, PX , PITCH_SCALE, LENGTH, WIDTH, SX, SY } from '../src/game/pitch.js';

const { T, teams, formations, raw } = loadData();

test('every formation: 11 slots, slot 0 GK, inside the pitch; listed in ai.json', () => {
  const names = Object.keys(formations.formations);
  assert.ok(names.length >= 5);
  for (const n of ['4-4-2', '4-3-3', '5-3-2']) assert.ok(names.includes(n), n);
  for (const n of names) {
    const f = formationOf(T, n);
    assert.equal(f.slots.length, 11, n);
    assert.equal(f.slots[0].role, 'GK', n);
    for (const s of f.slots) { assert.ok(s.x > 0 && s.x < 68, `${n} x`); assert.ok(s.d >= 0 && s.d < 110, `${n} d`); }
    assert.ok(raw.ai.formations.available.includes(n), `${n} in ai.json formations.available`);
  }
});

test('kick-off slots stay in the own half and outside the centre circle', () => {
  for (const n of Object.keys(formations.formations)) {
    for (const [x, d] of kickoffSlots(T, n)) {
      assert.ok(d < CY, `${n}: d ${d}`);
      assert.ok(Math.hypot(x - CX, d - CY) >= CENTRE_CIRCLE_R, `${n}: in the circle`);
    }
  }
});

test('slot frame mirrors between the ends', () => {
  const a = toWorld(0, 1, 10, 20, [0, 0]), b = toWorld(0, 2, 10, 20, [0, 0]);
  const k = PITCH_SCALE;   // U1: slots are in the legacy 68 × 110 frame, scaled into the pitch
  assert.deepEqual(a, [10 * k, LENGTH - 20 * k]);
  assert.deepEqual(b, [WIDTH - 10 * k, 20 * k]);
});

test('kits: a clash gives the away team its away kit', () => {
  const eng = findTeam(teams, 'ENG');
  assert.deepEqual(pickKits(eng, eng).kits, ['home', 'away']);
  const s = matchSetup(teams, { home: 'BRA', away: 'ARG', seed: 3 });
  assert.equal(s.teams[0].code, 'BRA'); assert.equal(s.teams[1].code, 'ARG');
  assert.equal(s.formations.length, 2);
});

test('createMatch with a 5-3-2 vs 4-3-3 setup plays its kick-off', () => {
  const st = createMatch(matchSetup(teams, { home: 'GER', away: 'NED', seed: 5, formations: ['5-3-2', '4-3-3'], humans: [null, null] }));
  assert.deepEqual(st.form, ['5-3-2', '4-3-3']);
  const sim = createSim(T);
  for (let k = 0; k < 1200 && st.phase === 'kickoff'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
});

test('camera stays inside its limits, snaps to integers, follows the ball', () => {
  const st = createMatch(matchSetup(teams, { seed: 8, humans: [null, null], halfLength_s: 20 }));
  const sim = createSim(T), cam = createCamera(T, { w: 320, h: 256 }), xy = [0, 0];
  cam.reset(st);
  let far = 0;
  for (let k = 0; k < 2400; k++) {
    sim.step(st, [null, null]); cam.update(st, 1 / 60); cam.snap(0.5, xy);
    assert.ok(Number.isInteger(xy[0]) && Number.isInteger(xy[1]));
    assert.ok(xy[0] >= cam.lim.x0 - 1 && xy[0] <= cam.lim.x1 + 1 && xy[1] >= cam.lim.y0 - 1 && xy[1] <= cam.lim.y1 + 1);
    const bx = st.ball.x * SX - xy[0], by = st.ball.y * SY - xy[1];
    if (bx < -8 || bx > 328 || by < -8 || by > 264) far++;
  }
  assert.ok(far < 60, `ball off screen for ${far} ticks`);
});
