// U47 (D-U47-1): in SIMULATION a CPU header at goal aims at the open point away from the keeper
// (ai.roles.headerCorner) with a wider heading-based error (gameplay.header.headErr_deg 4 -> 14); arcade unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U47 header placement only in the SIMULATION tuning', () => {
  const S = simTuning(T), H = S.ai.roles.headerCorner;
  assert.ok(H && H.k > 0 && H.k <= 1 && H.block_m > 0);
  assert.ok(S.gameplay.header.headErr_deg > T.gameplay.header.headErr_deg, 'SIM headers have a wider aim error');
  assert.equal(T.ai.roles.headerCorner, undefined, 'arcade headers still aim at the goal centre');
  assert.equal(T.gameplay.header.headErr_deg, 4, 'arcade header error unchanged (same PRNG draws)');
});
