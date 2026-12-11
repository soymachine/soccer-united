// critic-b2-alloc.mjs — B2/net-determinism-critic: steady-state heap
// allocation and step time of the S6 sim (+AI) and of the S8a net loop.
//
//   node --expose-gc --min-semi-space-size=64 --max-semi-space-size=64 tools/qa/critic-b2-alloc.mjs [mode]
//   mode: sim (AI vs AI sim.step, default) | ai (aiThink only) | net (host.tick + guest.frame)
//
// Warms up, gc(), then measures heapUsed growth over N ticks in windows with a
// semi-space large enough that no scavenge runs inside a window (a window with
// a GC is discarded). Reports bytes/tick (median of windows) and per-tick step
// time (mean, p99, max over 3600 timed ticks). Prints one JSON line.
import { PerformanceObserver } from 'node:perf_hooks';
import { loadData, makeBot, matchSetup } from '../../tests/helpers/sim-harness.mjs';
import { createMatch, createInput } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { createLoopback } from '../../src/net/loopback.js';
import { wireLoopback } from '../../src/net/sync.js';

const mode = process.argv[2] || 'sim';
const { T, teams } = loadData();
const TICK = 1000 / 60;
let tick, hostState = null;
if (mode === 'net') {
  const setup = matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, { team: 1 }], halfLength_s: 3000 });
  const hs = createMatch(setup);
  hostState = hs;
  const link = createLoopback({ latencyMs: 75, jitterMs: 15, loss: 0.05, seed: 9 });
  const { host, guest } = wireLoopback(link, { T, state: hs, sim: createSim(T) }, { T, state: createMatch(setup), sim: createSim(T), now: () => link.now });
  const hb = makeBot(0), gb = makeBot(1), idle = createInput();
  let t = 0;
  tick = () => { t += TICK; link.advance(t); host.tick(hb(hs), t); link.advance(t); guest.frame(t, guest.started ? gb(guest.view) : idle); guest.events.length = 0; };
} else {
  const st = createMatch(matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA', humans: [null, null], halfLength_s: 3000 }));
  const sim = createSim(T), inp = [null, null];
  tick = mode === 'ai' ? () => { sim.step(st, inp); sim.ai(sim, st); } : () => sim.step(st, inp);
}
// U3-fix-game (D-U3-fix-game-6): the net loop warms up for 30 000 ticks. Its bots slide a lot, and
// on seed 3 the first red card of the match (the first sent-off player: every 'sentOff' branch in
// the sim and AI is taken for the first time) falls inside the 6000-tick measurement windows and
// deopts most of the sim for a few seconds (5.8–12 kB/frame); measured after it, the steady net
// loop is ~2 kB/frame as before U3. sim / ai keep 6000 (AI vs AI: 2.3 kB/tick, U2 3.5).
// U9-fix: ...and on until 3000 ticks after the match's first send-off (at most 60 000 ticks). The U9
// merge (keeper dives, controls) changed the seed-3 match so that its first red card fell at tick
// 30 116, 116 ticks into the measurement: its deopt storm read as ~20 kB/frame while the steady loop
// stayed ~3.5 kB/frame. Waiting for the event keeps the probe on the steady state whatever the match
// does (the first send-off is a one-off JIT event, gated nowhere else).
const sentOff = (st) => { for (const p of st.players) if (p.sentOff) return true; return false; };
for (let i = 0, n = mode === 'net' ? 30000 : 6000, first = -1; ; i++) {
  if (hostState && first < 0 && sentOff(hostState)) first = i;
  if (i >= n && (!hostState || (first >= 0 && i >= first + 3000) || i >= 60000)) break;
  tick();
}
let gcs = 0;
const obs = new PerformanceObserver((l) => { gcs += l.getEntries().length; });
obs.observe({ entryTypes: ['gc'] });
const per = [], N = mode === 'net' ? 300 : 1000;
for (let w = 0; w < 7; w++) {
  global.gc(); await new Promise((r) => setTimeout(r, 5)); gcs = 0;
  const h0 = process.memoryUsage().heapUsed;
  for (let i = 0; i < N; i++) tick();
  const h1 = process.memoryUsage().heapUsed;
  await new Promise((r) => setTimeout(r, 5));
  if (gcs === 0) per.push((h1 - h0) / N);
}
obs.disconnect();
per.sort((a, b) => a - b);
const ms = new Float64Array(3600);
for (let i = 0; i < ms.length; i++) { const t0 = performance.now(); tick(); ms[i] = performance.now() - t0; }
const sorted = Float64Array.from(ms).sort();
let sum = 0; for (const x of ms) sum += x;
console.log(JSON.stringify({ mode, windows: per.length, bytesPerTick: per.length ? per[per.length >> 1] : null, minBytesPerTick: per[0] ?? null,
  meanMs: sum / ms.length, p99Ms: sorted[Math.floor(0.99 * sorted.length)], maxMs: sorted[sorted.length - 1] }));
