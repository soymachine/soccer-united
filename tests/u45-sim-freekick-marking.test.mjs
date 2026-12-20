// U45 (D-U45-1): in SIMULATION, at a free kick near goal the defenders not in the wall mark the
// attacking runners in the box goal-side (ai.setPieces.fkMark, ai/setpiece.js); arcade has no such key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U45 free-kick marking only in the SIMULATION tuning', () => {
  const S = simTuning(T), M = S.ai.setPieces.fkMark;
  assert.ok(M && M.box_m >= 30 && M.zone_m > 10 && M.gap_m > 0 && M.gap_m < 3);
  assert.equal(T.ai.setPieces.fkMark, undefined, 'arcade free-kick defending unchanged');
  assert.equal(S.ai.setPieces.wallHold_m, T.ai.setPieces.wallHold_m, 'the wall is the same');
});
