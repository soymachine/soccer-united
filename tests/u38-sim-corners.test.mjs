// U38 (D-U38-2): SIMULATION crosses more and the keeper parries more to a corner; arcade keeps its values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U38 keys only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.ok(S.ai.utility.crossPerMate >= 0.03);   // U39 (D-U39-1): 0.06 -> 0.04
  assert.ok(S.gameplay.keeper.parryOutChance >= 0.5);
  assert.notEqual(T.gameplay.keeper.parryOutChance, S.gameplay.keeper.parryOutChance, 'arcade parry unchanged');
});
