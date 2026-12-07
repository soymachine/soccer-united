// sim-alloc-probe.mjs — steady-state heap allocation of the S6 sim + AI per
// tick (SYNTHESIS §4.1 "0 allocations per tick", budget 0 + 8 B slack, D-ORC-5).
// B3/sim-alloc-balance. Run in a child process (the test spawns it):
//
//   node --expose-gc --min-semi-space-size=256 --max-semi-space-size=256 \
//        tests/helpers/sim-alloc-probe.mjs [--seed 3] [--windows 9] [--n 1000] [--profile]
//
// "Steady state" means a warm JIT. V8 optimizes each function with the type
// feedback it has seen; a branch first taken minutes into a match deopts the
// function back to the interpreter, which boxes every double until it is
// re-optimized. A single fresh match therefore shows allocation bursts for
// the first ~15 000 ticks that say nothing about the optimized code. The
// warm-up below plays six short matches, then replays 20 ticks from each of
// the AI-only matches' snapshots, so nearly every branch (set pieces, saves,
// net hits, slides, human control) has feedback before measuring. The match measured is a third,
// independent one (seed, ENG–FRA, 50-minute half) after 3000 ticks.
//
// Each window: gc(), N ticks, heapUsed delta / N. Windows with a GC inside
// (PerformanceObserver) are discarded. Prints one JSON line:
//   { bytesPerTick (median), minBytesPerTick, maxBytesPerTick, windows, meanMs, p99Ms }
// --profile also prints the top allocation sites (V8 sampling heap profiler,
// attributed to the outermost non-inlined function).
import { PerformanceObserver, performance } from 'node:perf_hooks';
import { loadData, matchSetup, makeBot } from './sim-harness.mjs';
import { createMatch, clone, copyInto } from '../../src/game/state.js';
import { createSim, warmUpPhysics } from '../../src/game/sim.js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const SEED = +arg('--seed', 3), WINDOWS = +arg('--windows', 9), N = +arg('--n', 1000);
const { T, teams } = loadData();
const sim = createSim(T), inp = [null, null];

// ---- warm-up over diverse states ----
// Type feedback for rare branches (parries, posts, penalties, slides, throw-ins,
// human control) comes only from executing them, so the warm-up plays six short
// matches (three difficulties, two with a scripted human) and replays 20 ticks
// from each of their snapshots. See the header: this is the JIT steady state.
warmUpPhysics(T);              // posts / bar / nets / deflections (rare in play; sim.js)
const snaps = [];
const WARM = [[101, 'ENG', 'FRA', 'normal', 0], [102, 'BRA', 'SCO', 'easy', 0], [103, 'FRA', 'BRA', 'hard', 0],
  [104, 'SCO', 'ENG', 'normal', 1], [105, 'ENG', 'BRA', 'hard', 1], [106, 'FRA', 'SCO', 'easy', 0]];
for (const [seed, home, away, lvl, human] of WARM) {
  const D = lvl === 'normal' ? { T, teams } : loadData({ difficulty: lvl });
  const ws = createSim(D.T), bot = makeBot(0), wi = [null, null];
  const st = createMatch(matchSetup(teams, { seed, home, away, humans: human ? [{ team: 0 }, null] : [null, null], halfLength_s: 150 }));
  for (let i = 0; st.phase !== 'end'; i++) { if (human) wi[0] = bot(st); ws.step(st, wi); if (i % 60 === 0 && !human) snaps.push(clone(st)); }
}
const work = clone(snaps[0]);
for (const s of snaps) { copyInto(work, s); for (let k = 0; k < 20; k++) sim.step(work, inp); }

// ---- measured match ----
const st = createMatch(matchSetup(teams, { seed: SEED, home: 'ENG', away: 'FRA', humans: [null, null], halfLength_s: 3000 }));
for (let i = 0; i < 3000; i++) sim.step(st, inp);

let gcs = 0;
const obs = new PerformanceObserver((l) => { gcs += l.getEntries().length; });
obs.observe({ entryTypes: ['gc'] });
const per = [];
for (let w = 0; w < WINDOWS; w++) {
  if (process.env.MARK) console.log("WINDOW", w);
  global.gc(); await new Promise((r) => setTimeout(r, 5)); gcs = 0;
  const h0 = process.memoryUsage().heapUsed;
  for (let i = 0; i < N; i++) sim.step(st, inp);
  const h1 = process.memoryUsage().heapUsed;
  await new Promise((r) => setTimeout(r, 5));
  if (gcs === 0) per.push((h1 - h0) / N);
}
obs.disconnect();
per.sort((a, b) => a - b);
const ms = new Float64Array(3600);
for (let i = 0; i < ms.length; i++) { const t0 = performance.now(); sim.step(st, inp); ms[i] = performance.now() - t0; }
const sorted = Float64Array.from(ms).sort();
let sum = 0; for (const x of ms) sum += x;

if (process.argv.includes('--profile')) {
  const inspector = await import('node:inspector/promises');
  const s = new inspector.Session(); s.connect();
  await s.post('HeapProfiler.enable');
  await s.post('HeapProfiler.startSampling', { samplingInterval: 16, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  const M = 20000;
  for (let i = 0; i < M; i++) sim.step(st, inp);
  const { profile } = await s.post('HeapProfiler.stopSampling');
  const agg = new Map();
  (function walk(n) {
    const f = n.callFrame, k = `${f.functionName || '(anon)'} ${f.url.replace(/^.*?\/(src|tests)\//, '$1/')}:${f.lineNumber + 1}`;
    if (n.selfSize) agg.set(k, (agg.get(k) || 0) + n.selfSize);
    for (const c of n.children) walk(c);
  })(profile.head);
  for (const [k, v] of [...agg].sort((x, y) => y[1] - x[1]).slice(0, 25)) console.log(`${(v / M).toFixed(2).padStart(8)} B/tick  ${k}`);
}
console.log(JSON.stringify({ mode: 'sim-warm', seed: SEED, windows: per.length, bytesPerTick: per.length ? per[per.length >> 1] : null,
  minBytesPerTick: per[0] ?? null, maxBytesPerTick: per[per.length - 1] ?? null, all: per.map((v) => Math.round(v)),
  meanMs: sum / ms.length, p99Ms: sorted[Math.floor(0.99 * sorted.length)], maxMs: sorted[sorted.length - 1] }));
