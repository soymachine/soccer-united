// U52 (D-U52-1/2): in SIMULATION fewer CPU crosses, wider header error and more tactical bookings
// (ai.utility.crossPerMate, gameplay.header.headErr_deg, gameplay.cards.spaP); arcade keeps its values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { simTuning } from '../src/game/sim.js';

const { T } = loadData();

test('U52 cross, header error and tactical booking values only in the SIMULATION tuning', () => {
  const S = simTuning(T);
  assert.ok(S.ai.utility.crossPerMate <= 0.035, 'fewer crosses in SIM');
  assert.ok(S.gameplay.header.headErr_deg >= 18 && T.gameplay.header.headErr_deg === 4);
  assert.ok(S.gameplay.cards.spaP > 1, 'more tactical bookings in SIM');
  assert.equal(T.gameplay.cards.spaP, 1, 'arcade tactical booking unchanged');
});
