// U35 (D-U35-1): SIMULATION CPU tugs are rarer (a beaten defender runs with the dribbler); arcade levels keep theirs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U35 SIM tug rates well below arcade', () => {
  const S = simTuning(T);
  for (const lv of ['easy', 'normal', 'hard']) {
    assert.ok(S.ai.levels[lv].tugP <= 0.04, `${lv} SIM tugP`);
    assert.ok(T.ai.levels[lv].tugP > S.ai.levels[lv].tugP * 5, `${lv} arcade tugP unchanged`);
  }
});
