// U40 (D-U40-1): in SIMULATION the CPU passer wants a clearer margin for the receiver over the nearest
// interceptor (ai.lanes.contest_s); arcade keeps its value.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U40 lane contest margin only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.ok(S.ai.lanes.contest_s <= -0.25, 'SIM passer avoids interceptable passes');
  assert.equal(T.ai.lanes.contest_s, -0.05, 'arcade lane model unchanged');
  assert.equal(S.ai.lanes.pBase, T.ai.lanes.pBase, 'the rest of the lane model is shared');
});
