// U32 (D-U32-1/2): SIMULATION pressed-carrier decisions, calmer slides and stricter shot choice live in
// gameplay.simulation.overlay; arcade tuning has no pressedDecide_m (its goldens are in ai.test / u21).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U32 keys only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.equal(T.ai.carrier.pressedDecide_m, undefined, 'arcade carrier cadence unchanged');
  assert.ok(S.ai.carrier.pressedDecide_m > 0);
  assert.ok(S.ai.carrier.shootOpenCone > T.ai.carrier.shootOpenCone, 'SIM shoots with more of the mouth free');
  assert.equal(S.ai.utility.dryShotBonus, 0, 'no urgency shots in SIM');
  for (const lv of ['easy', 'normal', 'hard']) assert.ok(S.ai.levels[lv].slideRate_perS < 1, `${lv} slides calmer`);
});
