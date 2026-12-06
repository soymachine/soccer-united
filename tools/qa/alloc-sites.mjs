#!/usr/bin/env node
// alloc-sites.mjs — WHERE the per-frame allocations come from (B2 perf critic).
// Complements perf.mjs / perf-chars.mjs (which measure HOW MUCH): runs the
// match scene (AI vs AI) with the 22-figure character hook of perf-chars.mjs,
// stops the real-time loop, then records N frames under the V8 sampling heap
// profiler (CDP HeapProfiler, 32-byte sampling interval, objects collected by
// minor/major GC included) and prints the top allocation sites in B/frame.
//
//   node tools/qa/alloc-sites.mjs [render|sim|scene] [--frames 600] [--top 25] [--seed 1]
//     render  hook (22 × animator + pose) + renderer.frame(view); one sim step every 5 frames
//     sim     scene.step only (S6 sim / AI)           scene  scene.step + scene.render
// The profiler slows the page and forces allocations through the slow path,
// so absolute totals read higher than perf-chars.mjs; use it to RANK sites.
import { startServer, launchBrowser, openScene, parseArgs } from './lib/harness.mjs';
import { installChars } from './perf-chars.mjs';

const a = parseArgs();
const what = a._?.[0] || process.argv.slice(2).find((s) => !s.startsWith('--')) || 'render';
const N = Number(a.frames ?? 600), TOP = Number(a.top ?? 25);
const srv = await startServer({ isolate: true });
const browser = await launchBrowser({ extraArgs: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
try {
  const s = await openScene(browser, srv.url, { scene: 'match', cpu: '1', bench: '1', seed: String(a.seed ?? 1) }, { viewport: { width: 1280, height: 720 } });
  if (!s.ok) throw new Error(s.error);
  const page = s.page;
  await page.evaluate(installChars, { actions: true });
  await page.waitForTimeout(4000);
  await page.evaluate(() => { window.__SU.loop?.stop?.(); window.__SU.renderer.setTiming(false); });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 32, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await page.evaluate(({ N, what }) => {
    const S = window.__SU, sc = S.scene, r = S.renderer, M = S.match, H = window.__PCH, dt = 1 / 60;
    for (let i = 0; i < N; i++) {
      if (what === 'sim') sc.step(dt);
      else if (what === 'scene') { sc.step(dt); sc.render(1, dt); }
      else { if (i % 5 === 0) sc.step(dt); H.hook(sc.view, M.shown, M.prev, (i % 4) / 4, dt); r.frame(sc.view); }
    }
  }, { N, what });
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  const agg = new Map();
  let total = 0;
  (function walk(n) {
    const fr = n.callFrame;
    const key = `${fr.functionName || '(anonymous)'}  ${fr.url.replace(/^.*?\/(src|tools)\//, '$1/') || '(native)'}:${fr.lineNumber + 1}`;
    if (n.selfSize) { agg.set(key, (agg.get(key) || 0) + n.selfSize); total += n.selfSize; }
    for (const c of n.children) walk(c);
  })(profile.head);
  console.log(`alloc-sites ${what}: sampled ${(total / N).toFixed(0)} B/frame over ${N} frames (ranking; see header)`);
  for (const [k, v] of [...agg].sort((x, y) => y[1] - x[1]).slice(0, TOP)) console.log(`${(v / N).toFixed(1).padStart(9)} B/frame  ${k}`);
} finally {
  await browser.close(); await srv.close();
}
