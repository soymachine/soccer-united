// U48 (D-U48-1): in SIMULATION a pressed CPU shot is less accurate (ai.carrier.shotErr press_deg / pressR_m);
// arcade keeps its own pressure term.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U48 wider shot pressure error only in the SIMULATION tuning', () => {
  const S = simTuning(T).ai.carrier.shotErr, A = T.ai.carrier.shotErr;
  assert.ok(S.pressR_m > A.pressR_m && S.press_deg > A.press_deg, 'pressure reaches further and costs more in SIM');
  assert.equal(A.press_deg, 5); assert.equal(A.pressR_m, 2.5);
});
