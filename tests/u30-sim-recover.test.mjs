// U30 (D-U30-1..3): SIMULATION recovery sprint, keeper reflexes, box-foul care and second-yellow margin live in
// gameplay.simulation.overlay; arcade tuning has none of the new keys (its goldens are in ai.test / u21).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U30 keys only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.equal(T.ai.roles.recoverBeyond_m, undefined);
  assert.ok(S.ai.roles.recoverBeyond_m > 0);
  assert.equal(T.gameplay.tackle.boxFoulMul, undefined, 'arcade box challenges unchanged');
  assert.ok(S.gameplay.tackle.boxFoulMul > 0 && S.gameplay.tackle.boxFoulMul < 1);
  assert.ok(S.gameplay.keeper.reflexSaveP > T.gameplay.keeper.reflexSaveP);
  assert.ok(S.gameplay.keeper.rushFoulP < T.gameplay.keeper.rushFoulP);
  assert.ok(S.gameplay.cards.secondYellowMargin > T.gameplay.cards.secondYellowMargin);
  assert.ok(S.gameplay.cards.secondYellowSpaMul < T.gameplay.cards.secondYellowSpaMul);
});
