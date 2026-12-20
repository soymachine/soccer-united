// U44 (D-U44-1): in SIMULATION the CPU plays more long balls but avoids contested landing points
// (ai.utility longContestMul / longCost); arcade keeps its long-ball cost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U44 long-ball values only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.ok(S.ai.utility.longContestMul <= 0.35, 'contested landing points count less');
  assert.ok(S.ai.utility.longCost < 0.12, 'cheaper long ball in SIM');
  assert.notEqual(T.ai.utility.longCost, S.ai.utility.longCost, 'arcade long-ball cost unchanged');
});
