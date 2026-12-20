// U43 (D-U43-1): in SIMULATION a pressed CPU defender heading in his own box sometimes puts it behind
// (ai.roles.headerOut); arcade has no such key (no extra PRNG draw).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U43 header-behind clearance only in the SIMULATION tuning', () => {
  const S = simTuning(T), H = S.ai.roles.headerOut;
  assert.ok(H && H.p > 0 && H.p < 0.5 && H.press_m > 0 && H.out_m > 0);
  assert.equal(T.ai.roles.headerOut, undefined, 'arcade defenders head upfield as before');
});
