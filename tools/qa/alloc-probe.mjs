#!/usr/bin/env node
// alloc-probe.mjs — per-frame JS allocation breakdown for the render path
// (SYNTHESIS §4.1 budget: 0 allocations per frame in the steady state).
//
//   node tools/qa/alloc-probe.mjs [--scene pitch] [--frames 600] [--json out.json]
//
// perf.mjs reports one number (bytes/frame for step+render). This probe splits
// it so a critic can see WHERE the bytes come from:
//   1. baseline        — an empty JS loop (measurement noise floor)
//   2. renderer.frame  — the whole pass graph with a fixed view
//   3. frame minus X   — the same with pass X disabled (pass.enabled = false),
//                        so the difference is pass X's own allocation
//   4. scene.render    — what the scene adds (interpolation, view writes)
//   5. raw GL calls    — uniform2i / bindTexture / drawArrays alone, to tell
//                        WebGL-binding cost apart from engine code
// Each case: warm 120 iterations, then 5 × (gc(), N iterations, heap delta / N);
// the median window is reported (performance.memory, --enable-precise-memory-info).
// Note: the first window after the first gc() is inflated by one-off V8 work
// (seen: 320-1900 B/frame vs a steady ~50), so single-window numbers mislead.
// Then a CDP HeapProfiler sampling run (interval 64 B) over N renderer.frame
// calls lists the top allocating JS call sites (function @ file:line).
import fs from 'node:fs';
import { parseArgs, startServer, launchBrowser, openScene } from './lib/harness.mjs';

const a = parseArgs();
const N = Number(a.frames ?? 600);
const sceneName = a.scene || 'pitch';

const srv = await startServer();
const browser = await launchBrowser({ extraArgs: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
const result = { scene: sceneName, frames: N, cases: {}, sampling: [] };
try {
  const s = await openScene(browser, srv.url, { scene: sceneName, seed: '1' }, { hold: true });
  if (!s.ok) throw new Error(`scene ${sceneName}: ${s.error}`);
  const { page } = s;
  result.cases = await page.evaluate((N) => {
    const S = window.__SU, r = S.renderer, sc = S.scene, gl = S.gl;
    const view = sc.view;
    // The FIRST gc()+window after boot (or after a long idle) is inflated
    // 5-40x by one-off V8 work (re-tiering after the major GC), which is why a
    // single-window probe over-reports. So: warm, then 5 windows of
    // gc() + N calls, and report the median window.
    const measure = (fn) => {
      for (let i = 0; i < 120; i++) fn(i);
      const w = [];
      for (let k = 0; k < 5; k++) {
        window.gc();
        const h0 = performance.memory.usedJSHeapSize;
        for (let i = 0; i < N; i++) fn(i);
        w.push((performance.memory.usedJSHeapSize - h0) / N);
      }
      w.sort((x, y) => x - y);
      return Math.round(w[2] * 10) / 10;
    };
    const out = {};
    let acc = 0;
    out.baseline = measure((i) => { acc += i; });
    out['renderer.frame'] = measure(() => r.frame(view));
    for (const p of r.passes) {
      p.enabled = false;
      out[`frame without ${p.name}`] = measure(() => r.frame(view));
      p.enabled = true;
    }
    out['scene.render'] = measure(() => sc.render(1, 1 / 60));
    out['scene.step'] = measure((i) => sc.step?.(1 / 60, i));
    // raw WebGL binding cost (same calls the pitch pass makes, no engine code)
    const prog = gl.getParameter(gl.CURRENT_PROGRAM);
    out['gl: 18 uniform calls'] = measure(() => { for (let k = 0; k < 18; k++) gl.uniform1i(null, k); });
    out['gl: getParameter(CURRENT_PROGRAM)'] = measure(() => gl.getParameter(gl.CURRENT_PROGRAM));
    out['gl: drawArrays x3'] = measure(() => { gl.useProgram(prog); for (let k = 0; k < 3; k++) gl.drawArrays(gl.TRIANGLES, 0, 3); });
    out['performance.now x2'] = measure(() => { acc += performance.now() - performance.now(); });
    out['template string grass:<type>'] = measure(() => { const t = `grass:${view.pitch.type || 'normal'}`; acc += t.length; });
    return out;
  }, N);

  // Sampling heap profiler over N renderer.frame calls.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  await page.evaluate(() => { const S = window.__SU; for (let i = 0; i < 120; i++) S.renderer.frame(S.scene.view); window.gc(); });
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 64, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await page.evaluate((N) => { const S = window.__SU; for (let i = 0; i < N; i++) S.renderer.frame(S.scene.view); }, N);
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  const sites = new Map();
  (function walk(node, stack) {
    const f = node.callFrame;
    const here = `${f.functionName || '(anon)'} @ ${(f.url || '').replace(/^.*\/(src|tools)\//, '$1/')}:${f.lineNumber + 1}`;
    const st = [...stack, here];
    if (node.selfSize) {
      const key = st.slice(-3).join(' <- ');
      sites.set(key, (sites.get(key) || 0) + node.selfSize);
    }
    for (const c of node.children || []) walk(c, st);
  })(profile.head, []);
  result.sampling = [...sites.entries()].sort((x, y) => y[1] - x[1]).slice(0, 15)
    .map(([site, bytes]) => ({ bytesPerFrame: Math.round((bytes / N) * 10) / 10, site }));
  result.console = s.console;
  await page.close();
} finally {
  await browser.close();
  await srv.close();
}

console.log(`alloc-probe: scene=${sceneName}, ${N} iterations per case (bytes per iteration)`);
for (const [k, v] of Object.entries(result.cases)) console.log(`  ${String(v).padStart(8)}  ${k}`);
console.log('top sampled allocation sites during renderer.frame (bytes/frame, innermost first):');
for (const e of result.sampling) console.log(`  ${String(e.bytesPerFrame).padStart(8)}  ${e.site.split(' <- ').reverse().join(' <- ')}`);
if (result.console?.length) console.log('console:', result.console);
if (a.json) fs.writeFileSync(a.json, JSON.stringify(result, null, 1));
