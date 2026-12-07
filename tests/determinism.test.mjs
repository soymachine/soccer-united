// Determinism: same seed/tape → same results, and golden values that pin the
// exact bit patterns (so any platform/engine drift or accidental algorithm
// change is caught). Chromium vs Node: tests/browser-determinism.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeVectors } from './helpers/det-vectors.mjs';
import { mulberry32 } from '../src/engine/math/prng.js';
import { createMatch, hashState } from '../src/game/state.js';

// Golden values, recorded on Node 22 (V8) by B1/S0-contracts. They must
// never change unless dmath/prng/state hashing changes on purpose (then
// record the reason in DECISIONS and update them).
const GOLDEN = {
  prng12345_first4: [4207900869, 1317490944, 2079646450, 3513001552],
  dmathHash: { sin: 642292737, cos: 3782797631, tan: 1869616258, atan: 2768033715, exp: 2796441167, log: 3374357073,
    sqrt: 825252102, cbrt: 3555311766, asin: 3606279096, wrap: 4188577052, atan2: 1715505043, pow: 3225309691 },
  // tape + createMatch re-recorded B2/S6a-sim for the 110 m pitch (D-ORC-4: CY 55, goals at y 0/110)
  tape: [699901342, 1224806474, 453255480, 740393294, 3377231733, 4063057939, 214299557, 697885403, 3464280082, 1880047709],   // B3-fix-game re-record
  createMatchSeed42: 2829392181,   // B3-fix-game: aux.dry0/dry1
};

test('computeVectors is reproducible within one process', () => {
  const a = computeVectors(), b = computeVectors();
  assert.deepEqual(a, b);
});

test('prng golden sequence (mulberry32)', () => {
  const g = mulberry32(12345);
  assert.deepEqual([g.next(), g.next(), g.next(), g.next()], GOLDEN.prng12345_first4);
});

test('dmath golden bit-pattern hashes', () => {
  assert.deepEqual(computeVectors().hash, GOLDEN.dmathHash);
});

test('pseudo-sim tape golden hashes', () => {
  const v = computeVectors();
  assert.deepEqual(v.tape, GOLDEN.tape);
});

test('createMatch is a pure function of its setup', () => {
  const h1 = hashState(createMatch({ seed: 42 })), h2 = hashState(createMatch({ seed: 42 }));
  assert.equal(h1, h2);
  assert.equal(h1, GOLDEN.createMatchSeed42);
  assert.notEqual(h1, hashState(createMatch({ seed: 43 })));
});
