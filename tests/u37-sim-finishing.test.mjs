// U37 (D-U37-1/2): SIMULATION CPU shots are slower (placed close finishes), the box carrier shoots from 9 m
// whatever the cone, and restarts take a real time; arcade keeps its strike table and has no restartExtra_s.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U37 keys only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.ok(S.gameplay.kicks.shot.vxy_mps[1] < T.gameplay.kicks.shot.vxy_mps[1], 'slower SIM strikes');
  assert.deepEqual(T.gameplay.kicks.shot.vxy_mps, [24, 34], 'arcade strike table unchanged');
  assert.equal(S.gameplay.kicks.shot.goalAssist_deg, T.gameplay.kicks.shot.goalAssist_deg, 'rest of the table shared');
  assert.ok(S.ai.carrier.alwaysShoot_m > T.ai.carrier.alwaysShoot_m || S.ai.carrier.alwaysShoot_m >= 9);
  assert.equal(T.gameplay.match.restartExtra_s, undefined, 'arcade restarts unchanged');
  assert.ok(S.gameplay.match.restartExtra_s.throw >= 10 && S.gameplay.match.restartExtra_s.goalkick >= 20);
});
