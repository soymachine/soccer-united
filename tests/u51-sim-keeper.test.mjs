// U51 (D-U51-1): in SIMULATION a slower ball (a header) slips past the keeper's fingertips more often
// (keeper.edgeRefSpeed_mps) and a parry goes behind for a corner more often (keeper.parryOutChance).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U51 keeper fingertip / parry values only in the SIMULATION tuning', () => {
  const S = simTuning(T).gameplay.keeper, A = T.gameplay.keeper;
  assert.ok(S.edgeRefSpeed_mps < A.edgeRefSpeed_mps, 'slower balls slip past more in SIM');
  assert.equal(A.edgeRefSpeed_mps, 30, 'arcade fingertip reference unchanged');
  assert.ok(S.parryOutChance > 0.6 && S.parryOutChance < 1);
});
