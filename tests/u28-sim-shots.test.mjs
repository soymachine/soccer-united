// U28 (D-U28-1/2): SIMULATION keeper and shot selection live in gameplay.simulation.overlay; arcade tuning
// carries none of them (its goldens are pinned in ai.test / u21). D-U28-3 (realism attempts) is a probe change.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('SIMULATION: keeper set-up acceleration and his own dive speed in the overlay', () => {
  const ctx = { Tsim: simTuning(T) };
  assert.equal(T.gameplay.keeper.accelMul, 1.4, 'arcade keeper: a small one (U66 D-U66-1; none before)');
  const K = ctx.Tsim.gameplay.keeper;
  assert.ok(K.accelMul > 1, `sim accelMul ${K.accelMul}`);
  assert.equal(K.diveSpeed_mps, 9.5);   // U74: the arcade keeper is now about as quick (9.6)
  assert.ok(K.reaction_s < T.gameplay.keeper.reaction_s);
});

test('SIMULATION: CPU shot selection is stricter than arcade', () => {
  const ctx = { Tsim: simTuning(T) };
  const a = T.ai.carrier, s = ctx.Tsim.ai.carrier;
  assert.ok(s.shootOpenCone > 0 && s.alwaysShoot_m > 0);
  assert.ok(ctx.Tsim.ai.utility.shotCost >= (T.ai.utility.shotCost ?? 0));
  assert.ok(ctx.Tsim.ai.roles.headerAtGoal_m < (T.ai.roles.headerAtGoal_m ?? Infinity));
  assert.notDeepEqual([a.shootOpenCone, a.alwaysShoot_m], [s.shootOpenCone, s.alwaysShoot_m]);
});
