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
  tape: [4163452887, 3149257998, 3195183933, 2217862136, 2863654397, 553149475, 4251335715, 3136727029, 838001889, 3286196821],   // U10 sprint energy p.spr hashed, default pitch HUGE 3/2, set-piece approach aux.spWait, faster referee (D-U10-*), was [3370181503, 454100650, …]; U6-game (aux bp*/subs* in the state hash, D-U6-game-0; was [2573802087, 1133608698, …]); U5-game (tac/duty + offside aux + 10 attributes hashed, D-U5-game-*; was [3358299498, 2119093109, …]);  U4-game (D-U4-game-0: ctl.nbT + aux fs* hashed; was [3412641009, 2878533478, …]);  U3-game (D-U3-game-0: referee + aux yel/red/gkDive hashed; was [1389248000, 676450379, …]);  U1-controls (D-U1-6: AUX_KEYS + atRef/atG in the state hash); B3-fix-game: [4269008229, 397824822, …]
  createMatchSeed42: 3606472857,   // U10 sprint energy p.spr hashed, default pitch HUGE 3/2, set-piece approach aux.spWait, faster referee (D-U10-*), was 466820478; U6-game (aux bp*/subs* hashed, D-U6-game-0; was 2711705182); U5-game (tac/duty/attrs in the state, was 3352358613); U4-game (ctl.nbT + aux fs* hashed, D-U4-game-0; was 3446081222); U3-game (referee + new aux keys hashed; was 3853665771); U1-controls (D-U1-6: aux atRef/atG hashed; was 427802582); U1-scale (D-U1-1): 90.7 × 146.6 m pitch, scaled formation slots (B3-fix-game: 2829392181)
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
