// U24 (D-U24-2, owner: "the CPU sometimes throws the ball straight out"): the CPU long throw (nobody safe
// within 22 m) goes 75 % of the way from square-in to the attack, the short way round, so it always goes
// into the pitch: both touchlines × both attack directions.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CY, WIDTH, LENGTH } from '../src/game/pitch.js';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';

const D = loadData();

function longThrow(side, half) {
  const st = createMatch(matchSetup(D.teams, { seed: 5, home: 'ENG', away: 'FRA', halfLength_s: 150, humans: [null, null] })), sim = createSim(D.T);
  sim.step(st, [null, null]);
  st.phase = 'play'; st.phaseT = 0; st.restart = null; st.half = half;
  const xOut = side < 0 ? -0.6 : WIDTH + 0.6;
  // team 1 throws; its outfield players are all far up/down the other end: nobody safe within 22 m
  for (const p of st.players) {
    p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0;
    if (p.team === 1) { p.x = WIDTH / 2; p.y = p.id % 2 ? 6 : LENGTH - 6; }
    else { p.x = WIDTH / 2 + (side < 0 ? 20 : -20); p.y = CY + (p.id % 5) * 3; }
  }
  const b = st.ball;
  b.owner = -1; b.flags = 0; b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.x = xOut; b.y = CY; b.lastTeam = 0; b.lastTouch = 5;
  for (let t = 0; t < 1200; t++) {
    const ev = sim.step(st, [null, null]);
    const k = ev.find((e) => e.kind === 'kick' && e.type === 'throwin');
    if (k) return { vx: b.vx, team: k.team, passTo: st.aux.passTo };
  }
  return null;
}

for (const side of [-1, 1]) for (const half of [1, 2]) {
  test(`CPU long throw-in goes into the pitch (${side < 0 ? 'left' : 'right'} touchline, half ${half})`, () => {
    const r = longThrow(side, half);
    assert.ok(r, 'the throw was taken');
    assert.equal(r.team, 1);
    assert.ok(r.vx * side < 0, `thrown inward (vx ${r.vx.toFixed(2)} from the ${side < 0 ? 'left' : 'right'} line)`);
  });
}
