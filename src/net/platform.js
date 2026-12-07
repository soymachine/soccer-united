// platform.js — the ONLY place in src/net that touches the wall clock and the
// OS entropy source. The transport layer (broker.js, room.js) needs both: real
// time for heartbeats/timeouts/ping, and unguessable ids, tokens, room codes
// and match seeds. The simulation never sees these directly: sync.js gets
// times passed in, and a match seed enters the sim only through the `setup`
// message both sides apply. The determinism lint (tests/critic-b2-net.test.mjs)
// exempts exactly this file.

/** Monotonic ms clock (performance.now). */
export function monoNow() { return globalThis.performance.now(); }

/** Epoch ms (Date.now), for stored timestamps that must survive a reload. */
export function epochNow() { return Date.now(); }

/** Fill a typed array with cryptographically random values. */
export function fillRandom(arr) { globalThis.crypto.getRandomValues(arr); return arr; }
