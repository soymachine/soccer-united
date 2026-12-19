// U33 (D-U33-1): SIMULATION defenders are more careful in their own box; arcade has no boxFoulMul.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U33 box-foul care only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.equal(T.gameplay.tackle.boxFoulMul, undefined, 'arcade box challenges unchanged');
  assert.ok(S.gameplay.tackle.boxFoulMul > 0 && S.gameplay.tackle.boxFoulMul <= 0.2);
  assert.ok(S.gameplay.tackle.boxStealFoulP < T.gameplay.tackle.boxStealFoulP);
});
