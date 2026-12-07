#!/usr/bin/env node
// perf.mjs — performance bench (SYNTHESIS §6.3) against the §4.1 budgets
// (data/tuning/render.json → budgets).
//
//   node tools/qa/perf.mjs [--seconds 60] [--seed 1] [--scene match] [--out file.json]
//        [--prev file.json] [--warmup 1] [--gpu] [--param k=v ...]  (extra URL params, e.g. cpu=1)
//        [--viewport WxH]  (U2: e.g. --scene game --param go=match --param zoom=-9 --viewport 1920x1080 = the 960×540 frame)
//        [--expect-frame WxH] [--expect-scale n]  (U2-fix: fail unless the frame MEASURED (sampled at the
//        end of the real-time run) is exactly this; out.layout = that frame, out.layoutAtOpen = at page open)
//
// Loads index.html?scene=match&bench=1&seed=<seed> (60 s AI-vs-AI at a fixed
// seed once S6/S7 provide the match scene). If the scene does not exist yet it
// falls back to ?scene=pitch&bench=1 driven by a scripted camera pan (scrolls
// the whole pitch), and says so in the report: sim numbers then only cover the
// scene's own step().
//
// The real requestAnimationFrame loop runs (no hold mode). The page is
// instrumented by wrapping scene.step/scene.render (timings stored in
// preallocated typed arrays, so the probe itself does not allocate per frame):
//   sim ms per frame (sum of step() calls), steps per frame, render-prep ms
//   (renderer.stats.cpuMs), GPU ms per pass (renderer.stats.gpuMs, when
//   EXT_disjoint_timer_query is present), draw calls, frame interval, JS heap
//   (performance.memory, precise), long tasks (PerformanceObserver).
// Allocation (budget: 0 per frame): after the real-time run a synchronous probe
// warms, then runs --alloc-windows (default 7, min 5) windows of gc() + N
// (default 60) × (scene.step + scene.render) and reports the MEDIAN heap delta
// / N (allocBytesPerFrame). Windows with a scavenge inside them (the heap drops
// between two frames) are rejected and retried: they under-report (B2 perf critic). A single window right after gc() is inflated by one-off
// V8 work, so it is never used alone. The same windows over an empty loop give
// noiseFloor, reported next to it and subtracted for the budget; --alloc-slack B (default 8, D-ORC-5) is tolerated. The real-time heap sawtooth estimate (sum of
// positive per-frame deltas, includes browser rAF noise) and the GC count are
// reported too (allocBytesPerFrameRealtime, gcCount).
//
// Output JSON (default docs/tracking/rounds/scratch/perf.json): stats (mean,
// p50, p95, p99, max), budgets with pass/fail, renderer string, and deltas vs
// --prev (a previous perf.json). A budget whose value could not be measured
// (e.g. GPU time without a timer extension) has pass: null, status
// 'unmeasured'; the overall verdict is then 'incomplete', never 'pass'
// (out.verdict, out.unmeasured; out.pass is true only for 'pass').
// Exit code 0 unless the bench could not run.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene, describe } from './lib/harness.mjs';

const MAX_FRAMES = 60 * 600; // ring capacity: 10 min at 60 fps

/** In-page probe (stringified into the page). */
function installProbe({ maxFrames, pan }) {
  const S = window.__su || window.__SU;
  const P = (window.__PERF = {
    n: 0, max: maxFrames, on: false,
    frame: new Float64Array(maxFrames), sim: new Float64Array(maxFrames), steps: new Uint16Array(maxFrames),
    prep: new Float64Array(maxFrames), view: new Float64Array(maxFrames), gpu: new Float64Array(maxFrames), draws: new Uint16Array(maxFrames),
    heap: new Float64Array(maxFrames), gpuPass: {}, longTasks: 0, longTaskMs: 0, simAcc: 0, stepAcc: 0, last: -1, t: 0,
  });
  const now = () => performance.now();
  const r = S.renderer, sc = S.scene;
  const step0 = sc.step?.bind(sc), render0 = sc.render?.bind(sc);
  P.step0 = step0; P.render0 = render0;   // unwrapped, for the sync allocation probe
  const hasMem = !!performance.memory;
  const gpuOn = !!r?.stats?.gpuTimer;
  // Fallback driver: pan the camera over the whole pitch (Lissajous) via setCam.
  const lim = sc.limits;
  const panStep = pan && typeof sc.setCam === 'function' && lim ? (dt) => {
    P.t += dt;
    const u = 0.5 + 0.5 * Math.sin(P.t * 0.7), v = 0.5 + 0.5 * Math.sin(P.t * 0.31 + 1);
    sc.setCam(lim.x0 + u * (lim.x1 - lim.x0), lim.y0 + v * (lim.y1 - lim.y0));
  } : null;
  sc.step = (dt, tick) => {
    if (panStep) panStep(dt);
    const t = now();
    if (step0) step0(dt, tick);
    P.simAcc += now() - t; P.stepAcc++;
  };
  sc.render = (alpha, frameDt) => {
    const t = now();
    if (render0) render0(alpha, frameDt);
    if (!P.on) { P.simAcc = 0; P.stepAcc = 0; P.last = t; return; }
    const i = P.n;
    if (i < P.max) {
      P.frame[i] = P.last < 0 ? 0 : t - P.last;
      P.sim[i] = P.simAcc; P.steps[i] = P.stepAcc;
      P.prep[i] = r?.stats?.cpuMs ?? 0;
      P.view[i] = sc.viewMs ? sc.viewMs[0] : 0;   // scene view-hook time (match: game/view/match.js), when exposed
      P.draws[i] = r?.stats?.drawCalls ?? 0;
      let g = 0;
      const gm = gpuOn ? r.stats.gpuMs : null;   // only touch it when timing exists (for-in may allocate)
      if (gm) for (const k in gm) { g += gm[k]; }
      P.gpu[i] = g;
      P.heap[i] = hasMem ? performance.memory.usedJSHeapSize : 0;
      P.n = i + 1;
    }
    P.simAcc = 0; P.stepAcc = 0; P.last = t;
  };
  try {
    new PerformanceObserver((list) => { for (const e of list.getEntries()) { P.longTasks++; P.longTaskMs += e.duration; } }).observe({ type: 'longtask', buffered: false });
  } catch { P.longTasks = -1; }
  // performance.now() resolution (100 µs normally, 5 µs when cross-origin isolated).
  let res = Infinity, a = now();
  for (let k = 0; k < 20000 && res > 0.001; k++) { const b = now(); if (b > a) { res = Math.min(res, b - a); a = b; } }
  return { hasMem, hasStep: !!step0, hasRender: !!render0, pan: !!panStep, crossOriginIsolated: !!window.crossOriginIsolated, timerResolutionMs: Math.round(res * 1e6) / 1e6 };
}

/** Page function: the presented frame (device canvas, integer scale, logical frame size, zoom level). */
function readLayout() {
  const S = window.__su || window.__SU, L = S.layout;
  if (!L) return null;
  const z = S.zoomInfo ? S.zoomInfo() : null;
  return { flow: S.game?.flow?.() ?? null, cw: L.cw, ch: L.ch, scale: L.scale, fw: L.fw, fh: L.fh, zoomIndex: z?.index ?? null, zoomOffset: z?.offset ?? null, zoomScales: z?.scales ?? null };
}

function stats(arr) {
  if (!arr.length) return null;
  const s = Float64Array.from(arr).sort();
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  const r = (v) => Math.round(v * 10000) / 10000;
  const mean = arr.reduce((a, b) => a + b, 0) / arr.length;
  return { mean: r(mean), p50: r(q(0.5)), p95: r(q(0.95)), p99: r(q(0.99)), max: r(s[s.length - 1]), n: arr.length };
}

export async function bench(o) {
  const seconds = o.seconds ?? 60, seed = String(o.seed ?? 1);
  const budgets = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tuning/render.json'), 'utf8')).budgets;
  const out = { tool: 'perf.mjs', time: new Date().toISOString(), seed: Number(seed), seconds, scene: o.scene || 'match', fallback: null, warnings: [] };
  // Host load (B3-fix-render): SwiftShader render prep includes synchronous driver
  // work, so its p95 is bimodal with what else runs on the host (0.3 ms idle vs
  // 2.4 ms with other agents busy, B3/motion-perf-critic). Record the 1-min load
  // average at start/end; the prep budget reports p50 next to p95, and a busy
  // host (load ≥ half the cores) is flagged so a p95 miss is not read as a regression.
  out.host = { cpus: os.cpus().length, loadavg1Start: Math.round(os.loadavg()[0] * 100) / 100, loadavg1End: null, busy: null };
  const srv = await startServer({ isolate: true });
  const browser = await launchBrowser({ gpu: !!o.gpu, extraArgs: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
  try {
    let s = await openScene(browser, srv.url, { scene: out.scene, bench: '1', seed, ...(o.params || {}) }, { viewport: o.viewport || { width: 1280, height: 720 } });
    if (!s.ok) {
      out.warnings.push(`scene=${out.scene} unavailable (${s.error}); falling back to scene=pitch with a scripted camera pan (no sim/AI load)`);
      await s.page.close();
      out.scene = 'pitch'; out.fallback = 'pitch-pan';
      s = await openScene(browser, srv.url, { scene: 'pitch', bench: '1', seed }, { viewport: o.viewport || { width: 1280, height: 720 } });
      if (!s.ok) throw new Error(`fallback scene=pitch failed: ${s.error}`);
    }
    const { page } = s;
    // Optional scene preparation before the probe is installed (e.g. perf-chars.mjs
    // installs a 22-figure character view hook on the match scene).
    if (o.prepare) out.prepare = await o.prepare(page);
    const probe = await page.evaluate(installProbe, { maxFrames: MAX_FRAMES, pan: !!out.fallback });
    out.probe = probe;
    const info = await describe(page);
    Object.assign(out, { renderer: info.rendererString, software: info.software, gpuTimer: info.gpuTimer, passes: info.passes,
      layoutAtOpen: await page.evaluate(readLayout) });
    if (info.software) out.warnings.push('software renderer (SwiftShader): frame rate and GPU time are not representative of real hardware');
    const heap0 = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? 0);
    await page.waitForTimeout((o.warmup ?? 1) * 1000);
    await page.evaluate(() => { window.__PERF.on = true; window.__PERF.last = -1; });
    const t0 = Date.now();
    await page.waitForTimeout(seconds * 1000);
    const raw = await page.evaluate(() => {
      const P = window.__PERF; P.on = false;
      const sl = (a) => Array.from(a.subarray(0, P.n));
      const S = window.__su || window.__SU;
      return { n: P.n, frame: sl(P.frame), sim: sl(P.sim), steps: sl(P.steps), prep: sl(P.prep), view: sl(P.view), gpu: sl(P.gpu), draws: sl(P.draws), heap: sl(P.heap),
        longTasks: P.longTasks, longTaskMs: P.longTaskMs, gpuPass: { ...(S.renderer?.stats?.gpuMs || {}) }, heapEnd: performance.memory?.usedJSHeapSize ?? 0 };
    });
    const wall = (Date.now() - t0) / 1000;
    // U2-fix: the frame actually measured (zoom / UI level are applied after page open)
    out.layout = await page.evaluate(readLayout);
    out.frameSize = out.layout ? `${out.layout.fw}x${out.layout.fh}` : null;
    if (o.params?.go === 'match' && out.layout && !String(out.layout.flow).startsWith('match')) throw new Error(`go=match but the measured flow is ${out.layout.flow}`);
    if (o.expectFrame && out.frameSize !== o.expectFrame) throw new Error(`measured frame ${out.frameSize} (scale ${out.layout?.scale}) != expected ${o.expectFrame}`);
    if (o.expectScale != null && out.layout?.scale !== o.expectScale) throw new Error(`measured layout.scale ${out.layout?.scale} != expected ${o.expectScale}`);
    // Synchronous allocation probe: gc(), then N × (step + render) with no browser
    // frame in between; the heap delta / N is the game's own per-frame allocation
    // (young generation is far larger than N frames' worth, so no GC interferes).
    const syncAlloc = await page.evaluate(({ N, W }) => {
      const S = window.__su || window.__SU, sc = S.scene, dt = S.loop?.dt ?? 1 / 60;
      if (!performance.memory || typeof window.gc !== 'function') return null;
      const P = window.__PERF; P.on = false;
      // Measure the GAME, not this probe: call the unwrapped step/render (the
      // wrappers read performance.now(), which allocates a boxed double) and
      // switch renderer timing off for the window (it is a ?bench/?debug aid).
      const st = P.step0 || (() => {}), rd = P.render0 || (() => {});
      const r = S.renderer, timing = !!r?.stats?.timing;
      if (timing) r.setTiming(false);
      // The first gc()+window after a major GC is inflated 5-40x by one-off V8
      // work (re-tiering; seen 320-1,900 B/frame vs a steady ~46), so: warm,
      // gc(), warm again, then W windows of gc() + N frames; report the median
      // (same method as tools/qa/alloc-probe.mjs). The same windows over an
      // empty loop give the measurement noise floor, reported separately.
      const windows = (fn) => {
        // Warm up (JIT), then W windows of gc() + N frames. The heap is read
        // after every frame into a preallocated array: a window in which the
        // heap ever DROPS had a scavenge inside it, which hides the bytes
        // allocated before it, so it is rejected and retried (≤ 4·W tries).
        // (B2 perf critic: the old 600-frame windows let scavenges in and
        // under-reported a 27.8 kB/frame load as ~0.6–3 kB/frame.)
        for (let i = 0; i < 1200; i++) fn(i);
        window.gc();
        for (let i = 0; i < 600; i++) fn(i);
        const w = [], hs = new Float64Array(N + 1);
        let rejected = 0;
        for (let k = 0; w.length < W && k < 4 * W; k++) {
          window.gc();
          hs[0] = performance.memory.usedJSHeapSize;
          for (let i = 0; i < N; i++) { fn(i); hs[i + 1] = performance.memory.usedJSHeapSize; }
          let drop = false;
          for (let i = 1; i <= N; i++) if (hs[i] < hs[i - 1]) { drop = true; break; }
          if (drop) { rejected++; continue; }
          w.push((hs[N] - hs[0]) / N);
        }
        const sorted = w.slice().sort((x, y) => x - y);
        const r1 = (v) => Math.round(v * 10) / 10;
        return { median: w.length ? r1(sorted[w.length >> 1]) : null, windows: w.map(r1), rejected };
      };
      const game = windows((i) => { st(dt, i); rd(1, dt); });
      let acc = 0;
      const floor = windows((i) => { acc += i; });
      if (timing) r.setTiming(true);
      return { frames: N, windowsN: W, bytesPerFrame: game.median, windows: game.windows, rejectedWindows: game.rejected,
        noiseFloor: floor.median, noiseWindows: floor.windows, timingOff: timing, acc };
    }, { N: o.allocFrames ?? 60, W: Math.max(5, o.allocWindows ?? 7) });
    // Optional extra probes on the same page (perf-chars.mjs: render-only allocation, context loss).
    if (o.after) out.after = await o.after(page);
    out.console = s.console;
    await page.close();

    // ---- Reduce ----
    const n = raw.n;
    const frames = raw.frame.slice(1); // first interval spans the enable boundary
    let allocBytes = 0, gcs = 0;
    for (let i = 1; i < n; i++) { const d = raw.heap[i] - raw.heap[i - 1]; if (d > 0) allocBytes += d; else if (d < 0) gcs++; }
    const totalSteps = raw.steps.reduce((a, b) => a + b, 0);
    out.frames = n; out.wallSeconds = Math.round(wall * 100) / 100;
    out.fps = Math.round((n / wall) * 10) / 10;
    out.stats = {
      frameMs: stats(frames),
      simMsPerFrame: stats(raw.sim),
      simMsPerStep: totalSteps ? Math.round((raw.sim.reduce((a, b) => a + b, 0) / totalSteps) * 10000) / 10000 : null,
      stepsPerFrame: stats(raw.steps),
      renderPrepMs: stats(raw.prep),
      viewMs: stats(raw.view),
      prepPlusViewMs: stats(raw.prep.map((v, k) => v + raw.view[k])),
      gpuMs: info.gpuTimer ? stats(raw.gpu) : null,
      gpuMsPerPass: info.gpuTimer ? raw.gpuPass : null,
      drawCalls: stats(raw.draws),
      longTasks: raw.longTasks, longTaskMs: Math.round(raw.longTaskMs),
      jsHeapStartMB: Math.round(heap0 / 1048576 * 100) / 100, jsHeapEndMB: Math.round(raw.heapEnd / 1048576 * 100) / 100,
      jsHeapDeltaMB: Math.round((raw.heapEnd - heap0) / 1048576 * 100) / 100,
      allocBytesPerFrame: syncAlloc ? syncAlloc.bytesPerFrame : null,
      allocSync: syncAlloc,
      allocBytesPerFrameRealtime: probe.hasMem && n > 1 ? Math.round(allocBytes / (n - 1)) : null,
      gcCount: probe.hasMem ? gcs : null,
      droppedFrames: frames.filter((f) => f > 1.5 * (1000 / 60)).length,
    };
    const st = out.stats;
    out.host.loadavg1End = Math.round(os.loadavg()[0] * 100) / 100;
    out.host.busy = Math.max(out.host.loadavg1Start, out.host.loadavg1End) >= out.host.cpus / 2;
    if (out.host.busy) out.warnings.push(`busy host (load ${out.host.loadavg1Start}→${out.host.loadavg1End} on ${out.host.cpus} cores): prep/frame p95 are load-sensitive; compare p50 or re-run idle`);
    // pass: true / false, or null = unmeasured (reported as such, never as a pass).
    const chk = (v, lim) => (v === null || v === undefined ? null : v <= lim);
    const slack = o.allocSlack ?? 8;   // D-ORC-5: 8 B/frame slack
    out.budgets = {
      drawCalls: { limit: budgets.drawCalls, value: st.drawCalls?.max ?? null, pass: chk(st.drawCalls?.max, budgets.drawCalls) },
      simMs: { limit: budgets.simMs, value: st.simMsPerFrame?.p95 ?? null, stat: 'p95 per frame', pass: chk(st.simMsPerFrame?.p95, budgets.simMs) },
      renderPrepMs: { limit: budgets.renderPrepMs, value: st.renderPrepMs?.p95 ?? null, stat: 'p95', p50: st.renderPrepMs?.p50 ?? null,
        p50Pass: chk(st.renderPrepMs?.p50, budgets.renderPrepMs), hostBusy: out.host.busy, pass: chk(st.renderPrepMs?.p95, budgets.renderPrepMs) },
      gpuMs: { limit: budgets.gpuMs, value: st.gpuMs?.p95 ?? null, stat: 'p95 sum of passes', pass: chk(st.gpuMs?.p95, budgets.gpuMs), note: info.gpuTimer ? undefined : 'no EXT_disjoint_timer_query (headless/software)' },
      // value = probe median minus its noise floor (the per-frame heap read itself, ~16 B)
      allocs: { limit: budgets.allocsPerFrame, raw: st.allocBytesPerFrame,
        value: st.allocBytesPerFrame == null ? null : Math.max(0, Math.round((st.allocBytesPerFrame - (syncAlloc?.noiseFloor ?? 0)) * 10) / 10),
        unit: `bytes/frame (sync probe: median of ${syncAlloc?.windowsN ?? '?'} GC-free windows of gc() + ${syncAlloc?.frames ?? '?'} × step+render)`,
        noiseFloor: syncAlloc ? syncAlloc.noiseFloor : null, slack,
        pass: st.allocBytesPerFrame == null ? null : chk(Math.max(0, st.allocBytesPerFrame - (syncAlloc?.noiseFloor ?? 0)), budgets.allocsPerFrame + slack) },
    };
    for (const b of Object.values(out.budgets)) if (b.pass === null) b.status = 'unmeasured';
    // Overall verdict: 'pass' only when every budget was measured and met;
    // 'fail' if any measured budget is over; otherwise 'incomplete'.
    const vals = Object.values(out.budgets).map((b) => b.pass);
    out.unmeasured = Object.keys(out.budgets).filter((k) => out.budgets[k].pass === null);
    out.verdict = vals.includes(false) ? 'fail' : vals.includes(null) ? 'incomplete' : 'pass';
    out.pass = out.verdict === 'pass';

    // ---- Delta vs previous run ----
    if (o.prev && fs.existsSync(o.prev)) {
      const p = JSON.parse(fs.readFileSync(o.prev, 'utf8'));
      const d = (a, b) => (a == null || b == null ? null : Math.round((a - b) * 10000) / 10000);
      out.prev = { file: rel(o.prev), scene: p.scene, renderer: p.renderer };
      out.delta = {
        fps: d(out.fps, p.fps), frameMsP95: d(st.frameMs?.p95, p.stats?.frameMs?.p95),
        simMsP95: d(st.simMsPerFrame?.p95, p.stats?.simMsPerFrame?.p95), renderPrepMsP95: d(st.renderPrepMs?.p95, p.stats?.renderPrepMs?.p95),
        gpuMsP95: d(st.gpuMs?.p95, p.stats?.gpuMs?.p95), drawCallsMax: d(st.drawCalls?.max, p.stats?.drawCalls?.max),
        allocBytesPerFrame: d(st.allocBytesPerFrame, p.stats?.allocBytesPerFrame),
      };
      if (p.renderer !== out.renderer) out.warnings.push('previous run used a different renderer; deltas are not comparable');
    }
  } finally {
    await browser.close();
    await srv.close();
  }
  if (o.out) { ensureDir(path.dirname(o.out)); fs.writeFileSync(o.out, JSON.stringify(out, null, 1)); }
  return out;
}

export function summaryLine(r) {
  const s = r.stats, b = r.budgets, f = (x) => (x === null || x === undefined ? 'n/a' : x);
  const mark = (x) => (x.pass === null ? 'unmeasured' : x.pass ? 'ok' : 'OVER');
  return `perf: ${r.scene}${r.fallback ? ` (fallback ${r.fallback})` : ''}${r.frameSize ? ` frame ${r.frameSize} s${r.layout.scale}` : ''} ${r.frames} frames ${r.fps} fps | frame p95 ${f(s.frameMs?.p95)} ms | ` +
    `sim p95 ${f(s.simMsPerFrame?.p95)} ms [${mark(b.simMs)}] | prep p50/p95 ${f(s.renderPrepMs?.p50)}/${f(s.renderPrepMs?.p95)} ms [${mark(b.renderPrepMs)}] | ` +
    `gpu p95 ${f(s.gpuMs?.p95)} [${mark(b.gpuMs)}] | draws max ${f(s.drawCalls?.max)} [${mark(b.drawCalls)}] | ` +
    `alloc ~${f(s.allocBytesPerFrame)} B/frame (floor ${f(b.allocs.noiseFloor)}), ${f(s.gcCount)} GCs [${mark(b.allocs)}] | long tasks ${s.longTasks} | heap Δ ${s.jsHeapDeltaMB} MB` +
    (r.host ? ` | host load ${r.host.loadavg1Start}→${r.host.loadavg1End}/${r.host.cpus} cores${r.host.busy ? ' (BUSY)' : ''}` : '');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = parseArgs();
  if (a.help) { console.log(fs.readFileSync(new URL(import.meta.url)).toString().split('\n').slice(1, 26).join('\n')); process.exit(0); }
  const outFile = path.resolve(ROOT, a.out || `docs/tracking/rounds/${a.round || 'scratch'}/perf.json`);
  try {
    const r = await bench({ seconds: Number(a.seconds ?? 60), seed: a.seed ?? 1, scene: a.scene, out: outFile, prev: a.prev && path.resolve(a.prev),
      warmup: Number(a.warmup ?? 1), gpu: !!a.gpu, allocWindows: a['alloc-windows'] !== undefined ? Number(a['alloc-windows']) : undefined, allocFrames: a['alloc-frames'] !== undefined ? Number(a['alloc-frames']) : undefined, allocSlack: a['alloc-slack'] !== undefined ? Number(a['alloc-slack']) : undefined,
      expectFrame: a['expect-frame'] ? String(a['expect-frame']) : undefined, expectScale: a['expect-scale'] !== undefined ? Number(a['expect-scale']) : undefined,
      viewport: a.viewport ? (([w, h]) => ({ width: Number(w), height: Number(h) }))(String(a.viewport).split('x')) : undefined,   // U2: --viewport 1920x1080
      params: [].concat(a.param || []).reduce((m, kv) => { const [k, v] = String(kv).split('='); m[k] = v ?? '1'; return m; }, {}) });
    console.log(summaryLine(r));
    for (const w of r.warnings) console.log(`warning: ${w}`);
    if (r.delta) console.log(`delta vs ${r.prev.file}: ${JSON.stringify(r.delta)}`);
    console.log(`→ ${rel(outFile)}  budgets ${r.verdict.toUpperCase()}${r.unmeasured.length ? ` (unmeasured: ${r.unmeasured.join(', ')})` : ''}`);
  } catch (e) {
    console.error(`perf: ERROR ${e.message}`);
    process.exit(1);
  }
}
