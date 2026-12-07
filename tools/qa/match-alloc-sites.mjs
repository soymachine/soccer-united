#!/usr/bin/env node
// match-alloc-sites.mjs — allocation SITES on the real match scene with the
// default match view (src/game/view/match.js), B3/motion-perf-critic.
// alloc-sites.mjs installs the B2 perf-chars hook instead of the real view;
// this one profiles what the game actually runs.
//
//   node tools/qa/match-alloc-sites.mjs [view|frame|render|sim|scene] [--frames 600] [--top 20] [--seed 1]
//     view    match view update only (22 animators + poses + ball), alpha varies, one sim step / 4 frames
//     frame   renderer.frame(view) only (fixed view)
//     render  scene.render(alpha, dt) only (view + renderer + overlay), one sim step / 4 frames
//     sim     scene.step only (b3-net's area)          scene  scene.step + scene.render
// CDP HeapProfiler sampling (32 B); use it to RANK sites (totals read high).
import { startServer, launchBrowser, openScene, parseArgs } from './lib/harness.mjs';

const a = parseArgs();
const what = a._?.[0] || process.argv.slice(2).find((s) => !s.startsWith('--')) || 'view';
const N = Number(a.frames ?? 600), TOP = Number(a.top ?? 20);
const srv = await startServer({ isolate: true });
const browser = await launchBrowser({ extraArgs: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
try {
  const s = await openScene(browser, srv.url, { scene: 'match', cpu: '1', seed: String(a.seed ?? 1) }, { viewport: { width: 1280, height: 720 } });
  if (!s.ok) throw new Error(s.error);
  const page = s.page;
  await page.waitForTimeout(4000);
  await page.evaluate(() => { window.__SU.loop?.stop?.(); window.__SU.renderer.setTiming(false); });
  // warm (JIT) outside the sampling window
  const run = ({ N, what }) => {
    const S = window.__SU, sc = S.scene, r = S.renderer, M = S.match, mv = M.view, dt = 1 / 60;
    for (let i = 0; i < N; i++) {
      if (what === 'sim') sc.step(dt);
      else if (what === 'scene') { sc.step(dt); sc.render(1, dt); }
      else if (what === 'frame') r.frame(sc.view);
      else if (what === 'render') { if (i % 4 === 0) sc.step(dt); sc.render((i % 4) / 4 + 0.25, dt); }
      else { if (i % 4 === 0) sc.step(dt); mv.update(sc.view, M.shown, M.prev, (i % 4) / 4 + 0.25); }
    }
  };
  await page.evaluate(run, { N: 1200, what });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('HeapProfiler.enable');
  await cdp.send('HeapProfiler.startSampling', { samplingInterval: 32, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true });
  await page.evaluate(run, { N, what });
  const { profile } = await cdp.send('HeapProfiler.stopSampling');
  const agg = new Map();
  let total = 0;
  (function walk(n) {
    const fr = n.callFrame;
    const key = `${fr.functionName || '(anonymous)'}  ${fr.url.replace(/^.*?\/(src|tools)\//, '$1/') || '(native)'}:${fr.lineNumber + 1}`;
    if (n.selfSize) { agg.set(key, (agg.get(key) || 0) + n.selfSize); total += n.selfSize; }
    for (const c of n.children) walk(c);
  })(profile.head);
  console.log(`match-alloc-sites ${what}: sampled ${(total / N).toFixed(0)} B/frame over ${N} frames (ranking only)`);
  for (const [k, v] of [...agg].sort((x, y) => y[1] - x[1]).slice(0, TOP)) console.log(`${(v / N).toFixed(1).padStart(9)} B/frame  ${k}`);
} finally {
  await browser.close(); await srv.close();
}
