// U39 (D-U39-1): SIMULATION crosses a little less than U38 (crosses added attempts, not corners); arcade unchanged.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U39 SIM cross values sit between none and U38', () => {
  const S = simTuning(T);
  assert.ok(S.ai.utility.crossBase > 0 && S.ai.utility.crossBase < 0.03);
  assert.ok(S.ai.utility.crossPerMate > 0.02 && S.ai.utility.crossPerMate < 0.06);
  assert.equal(T.ai.roles.receive.meet_m, undefined, 'no receiver meet key (P39 A measured without effect)');
});
