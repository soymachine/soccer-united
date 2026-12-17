// prng.js — seeded, deterministic pseudo-random numbers (mulberry32).
//
// Two forms of the same generator:
//  1. Stateless step functions over a u32 state. The sim stores the state in
//     MatchState.rngState and advances it with randU32(state) / rand(state), so
//     the stream is part of the hashed, serialisable match state.
//  2. A small object wrapper, mulberry32(seed), for tools/tests/presentation.
// Only 32-bit integer ops (Math.imul, >>>, ^, |) are used: bit-identical in
// every JS engine. Never use Math.random in src/game or src/engine/physics.

const INC = 0x6D2B79F5;
const INV_2_32 = 1 / 4294967296;

/** Advance a mulberry32 state word. Returns the next state (u32). */
export function nextState(s) { return (s + INC) >>> 0; }

/** Output function: the u32 produced for a given *advanced* state word. */
export function outputOf(a) {
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return (t ^ (t >>> 14)) >>> 0;
}

/**
 * Draw a u32 from `holder.rngState` (any object with a u32 rngState field,
 * e.g. MatchState) and advance it in place.
 */
export function randU32(holder) {
  const a = (holder.rngState + INC) >>> 0;
  holder.rngState = a;
  return outputOf(a);
}
/** Float in [0, 1) from holder.rngState (advances it). */
export function rand(holder) {
  // = randU32(holder) * INV_2_32, written out so no u32 above 2^31 crosses a call (V8 boxes it
  // when randU32 is not inlined; U15 allocation test). Same bits.
  const a = (holder.rngState + INC) >>> 0;
  holder.rngState = a;
  let t = Math.imul(a ^ (a >>> 15), 1 | a);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) * INV_2_32;
}
/** Float in [lo, hi) from holder.rngState. */
export function randRange(holder, lo, hi) { return lo + (hi - lo) * rand(holder); }
/** Integer in [0, n) from holder.rngState (n ≤ 2^32). */
export function randInt(holder, n) { return Math.floor(rand(holder) * n); }
/** True with probability p. Always consumes exactly one draw. */
export function chance(holder, p) { return rand(holder) < p; }

/** Scramble an arbitrary number/string seed into a u32 (FNV-1a over its text). */
export function seedFrom(value) {
  if (typeof value === 'number' && Number.isInteger(value)) return value >>> 0;
  const s = String(value);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i) & 0xff; h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

/**
 * Object-style generator. `state` is readable/writable so it can be saved.
 * @param {number} seed u32 seed
 */
export function mulberry32(seed) {
  const g = {
    rngState: seed >>> 0,
    get state() { return g.rngState; },
    set state(v) { g.rngState = v >>> 0; },
    next: () => randU32(g),          // u32
    float: () => rand(g),            // [0, 1)
    range: (lo, hi) => randRange(g, lo, hi),
    int: (n) => randInt(g, n),
    chance: (p) => chance(g, p),
  };
  return g;
}
