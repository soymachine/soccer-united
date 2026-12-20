// U46 (D-U46-1): in SIMULATION a CPU header in the attacked box from far out goes to a free mate or wide
// instead of straight upfield (ai.roles.headerLay, ai/team.js headerAim); arcade has no such key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U46 header lay-off only in the SIMULATION tuning', () => {
  const S = simTuning(T), H = S.ai.roles.headerLay;
  assert.ok(H && H.far_m > S.ai.roles.headerAtGoal_m, 'heads at goal when close, lays off only from far out');
  assert.ok(H.mate_m > 0 && H.free_m > 0 && H.side_deg > 0 && H.side_deg < 90);
  assert.equal(T.ai.roles.headerLay, undefined, 'arcade headers unchanged');
});
