// U45 (D-U45-1): in SIMULATION, at a free kick near goal the defenders not in the wall mark the
// attacking runners in the box goal-side (ai.setPieces.fkMark, ai/setpiece.js). U57 (owner: better free-kick
// placement in the game): arcade marks too and adds box runners / zonal spots (fkBox, fkZone); SIMULATION keeps U45 (null).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U45 free-kick marking in SIMULATION; U57 arcade has it too plus box runners and zones (SIM keeps them off)', () => {
  const S = simTuning(T), M = S.ai.setPieces.fkMark;
  assert.ok(M && M.box_m >= 30 && M.zone_m > 10 && M.gap_m > 0 && M.gap_m < 3);
  assert.deepEqual(T.ai.setPieces.fkMark, M, 'U57: arcade marks with the same table');
  assert.ok(T.ai.setPieces.fkBox && T.ai.setPieces.fkZone, 'U57: arcade box runners and zonal spots');
  assert.equal(S.ai.setPieces.fkBox, null); assert.equal(S.ai.setPieces.fkZone, null);
  assert.equal(S.ai.setPieces.wallHold_m, T.ai.setPieces.wallHold_m, 'the wall is the same');
});
