// U36 (D-U36-1/2): SIMULATION keeps the ball on a sharp turn (only a full reverse loses it) and curls fewer
// shots; arcade keeps loseReverse_deg 135 and curlChance (its goldens are in ai.test / u21).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U36 keys only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.equal(T.gameplay.dribble.loseReverse_deg, 135);
  assert.ok(S.gameplay.dribble.loseReverse_deg > 170);
  assert.ok(S.gameplay.dribble.ownDist_m === T.gameplay.dribble.ownDist_m, 'rest of the dribble model shared');
  assert.ok(S.ai.carrier.curlChance < T.ai.carrier.curlChance);
});
