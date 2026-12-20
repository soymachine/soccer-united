// U42 (D-U42-2): in SIMULATION CPU clearances go 5..20 deg off straight upfield (fewer into touch); arcade has no key
// (20..45 deg, same single PRNG draw).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U42 clearance angle only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.deepEqual(S.ai.carrier.clearAngle_deg, [5, 20]);
  assert.equal(T.ai.carrier.clearAngle_deg, undefined, 'arcade clearance unchanged');
  assert.equal(T.gameplay.shotBlock.legReach_m, undefined, 'P43 block act not shipped');
});
