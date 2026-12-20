// U49 (D-U49-1): in SIMULATION the pressure part of a CPU shot error goes toward the aimed post, not at the
// keeper (ai.carrier.shotErr.pressOut); arcade has no such key (same PRNG draws).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U49 outward pressure error only in the SIMULATION tuning', () => {
  const S = simTuning(T).ai.carrier.shotErr;
  assert.ok(S.pressOut > 0 && S.pressOut <= 1);
  assert.equal(T.ai.carrier.shotErr.pressOut, undefined, 'arcade shot error unchanged');
});
