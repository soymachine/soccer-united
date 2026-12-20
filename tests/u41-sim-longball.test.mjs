// U41 (D-U41-1): in SIMULATION the CPU long ball counts opponents who reach its landing point (ai.utility
// longLand_s / longContestMul); arcade has no such keys.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U41 long-ball landing contest only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.ok(S.ai.utility.longLand_s >= 0 && S.ai.utility.longContestMul > 0 && S.ai.utility.longContestMul < 1);
  assert.equal(T.ai.utility.longLand_s, undefined, 'arcade long ball unchanged');
  assert.equal(T.gameplay.dribble.shotTrapMax_mps, undefined, 'P38 trap cap not shipped');
});
