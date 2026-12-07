// sim-cold-probe.mjs — allocation of the FIRST match in a fresh process
// (B3-fix-game; the B3 fun-det critic's "cold first match" number). The warm
// probe (sim-alloc-probe.mjs) measures the JIT steady state after six warm-up
// matches; a player starts a match seconds after boot, so this one measures
// what the game actually does: boot warm-up (none | physics | sim), then one
// full human-vs-CPU match (scripted bot in slot 0, ENG–FRA, default halves).
//
//   node --expose-gc --min-semi-space-size=256 --max-semi-space-size=256 \
//        tests/helpers/sim-cold-probe.mjs [--warm none|physics|sim] [--seed 5] [--n 600] [--humans 1]
//
// Each window: gc(), N ticks, heapUsed delta / N; windows with a GC inside are
// discarded. Prints one JSON line { warmMs, median, p90, max, mbPerMatch, windows }.
import { PerformanceObserver, performance } from 'node:perf_hooks';
import { loadData, matchSetup, makeBot } from './sim-harness.mjs';
import { createMatch, createInput } from '../../src/game/state.js';
import * as SIM from '../../src/game/sim.js';

const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const WARM = arg('--warm', 'sim'), SEED = +arg('--seed', 5), N = +arg('--n', 600), HUMANS = +arg('--humans', 1);
const { createSim, warmUpPhysics, warmUpSim } = SIM;
const { T, teams } = loadData();
const t0 = performance.now();
if (WARM === 'physics') warmUpPhysics(T);
else if (WARM === 'sim') warmUpSim(T);
const warmMs = performance.now() - t0;
if (process.env.MARK) console.log("=====WARM-DONE=====");

const setup = () => createMatch(matchSetup(teams, { seed: SEED, home: 'ENG', away: 'FRA', humans: HUMANS ? [{ team: 0 }, null] : [null, null] }));
// The scripted bot allocates (Math.hypot, closures) and would be counted as sim
// allocation. With --tape, a child process first records the bot's inputs for
// this exact match; the measured process replays them from a byte tape into one
// reused InputFrame (the match is deterministic, so it is the same match).
const sim = createSim(T), inp = [null, null], frame = createInput();
let tape = null;
if (HUMANS && process.argv.includes('--record')) {
  const s0 = setup(), sm = createSim(T), bot = makeBot(0), out = [];
  while (s0.phase !== 'end') { const f = bot(s0); out.push(f.ang, f.mag, (f.fire ? 1 : 0) | (f.fire2 ? 2 : 0)); sm.step(s0, [f, null]); }
  process.stdout.write(Buffer.from(Uint8Array.from(out)).toString('base64')); process.exit(0);
}
if (HUMANS) {
  const { execFileSync } = await import('node:child_process');
  const args = process.argv.slice(1).filter((a) => a !== '--profile');
  tape = Buffer.from(execFileSync(process.execPath, [...args, '--record'], { encoding: 'utf8', maxBuffer: 1 << 26 }), 'base64');
}
const st = setup();
let ti = 0;
const feed = () => { frame.ang = tape[ti]; frame.mag = tape[ti + 1]; frame.fire = (tape[ti + 2] & 1) !== 0; frame.fire2 = (tape[ti + 2] & 2) !== 0; ti += 3; return frame; };
let prof = null;
if (process.argv.includes('--profile')) {
  const inspector = await import('node:inspector/promises');
  prof = new inspector.Session(); prof.connect();
  await prof.post('HeapProfiler.enable');
  await prof.post('HeapProfiler.startSampling', { samplingInterval: 64, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
}
let gcs = 0;
const obs = new PerformanceObserver((l) => { gcs += l.getEntries().length; });
obs.observe({ entryTypes: ['gc'] });
const per = [];
let total = 0, ticks = 0;
while (st.phase !== 'end') {
  global.gc(); await new Promise((r) => setTimeout(r, 2)); gcs = 0;
  const h0 = process.memoryUsage().heapUsed;
  let k = 0;
  for (; k < N && st.phase !== 'end'; k++) { if (HUMANS) inp[0] = feed(); sim.step(st, inp); }
  const h1 = process.memoryUsage().heapUsed;
  await new Promise((r) => setTimeout(r, 2));
  ticks += k;
  if (gcs === 0 && k > 0) { per.push((h1 - h0) / k); total += h1 - h0; }
}
obs.disconnect();
if (prof) {   // top allocation sites over the match (outermost non-inlined function)
  const { profile } = await prof.post('HeapProfiler.stopSampling');
  const agg = new Map();
  (function walk(n) {
    const f = n.callFrame, key = `${f.functionName || '(anon)'} ${f.url.replace(/^.*?\/(src|tests)\//, '$1/')}:${f.lineNumber + 1}`;
    if (n.selfSize) agg.set(key, (agg.get(key) || 0) + n.selfSize);
    for (const c of n.children) walk(c);
  })(profile.head);
  for (const [key, v] of [...agg].sort((x, y) => y[1] - x[1]).slice(0, 30)) console.log(`${(v / ticks).toFixed(1).padStart(8)} B/tick  ${key}`);
}
const s = per.slice().sort((a, b) => a - b);
console.log(JSON.stringify({ mode: 'sim-cold', warm: WARM, seed: SEED, humans: HUMANS, warmMs: Math.round(warmMs), ticks,
  windows: per.length, all: per.map(Math.round), median: Math.round(s[s.length >> 1]), p90: Math.round(s[Math.floor(s.length * 0.9)]), max: Math.round(s[s.length - 1]),
  mbPerMatch: +(total / per.length * (ticks / N) / 1e6).toFixed(1) }));
