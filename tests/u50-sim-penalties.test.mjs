// U50 (D-U50-1): in SIMULATION fewer penalties from aerial duels, outfield box steals and keeper rushes
// (tackle.aerialFoulP / boxStealFoulP, keeper.rushFoulP); arcade keeps its own values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U50 penalty foul odds only in the SIMULATION tuning', () => {
  const S = simTuning(T).gameplay;
  assert.ok(S.tackle.aerialFoulP <= 0.005 && S.tackle.boxStealFoulP <= 0.01 && S.keeper.rushFoulP <= 0.05);
  assert.equal(T.gameplay.keeper.rushFoulP, 0.4, 'arcade keeper rush foul unchanged');
});
