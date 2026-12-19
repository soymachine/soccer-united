// U34 (D-U34-1/2): SIMULATION pass choice (no long ball discount under pressure, dearer pass and clearance) and
// box care (no last-ditch slide boost, contested reception) live in gameplay.simulation.overlay; arcade keeps its values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U34 keys only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.equal(S.ai.utility.longPressRelief, 0);
  assert.ok(T.ai.utility.longPressRelief > 0, 'arcade keeps the long-ball relief');
  assert.ok(S.ai.utility.longCost > T.ai.utility.longCost);
  assert.ok(S.ai.utility.clearValue < T.ai.utility.clearValue);
  assert.equal(S.ai.roles.boxSlideMul, 1);
  assert.ok(T.ai.roles.boxSlideMul > 1, 'arcade keeps the last-ditch slide boost');
  assert.equal(T.gameplay.tackle.boxFoulMul, undefined);
});
