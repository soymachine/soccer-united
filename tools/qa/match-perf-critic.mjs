#!/usr/bin/env node
// match-perf-critic.mjs — in-match perf with the REAL match view (B3/motion-perf-critic).
//
//   node tools/qa/match-perf-critic.mjs [--seconds 30] [--seed 1] [--scene match] [--param k=v ...]
//        [--out docs/tracking/rounds/B3/motion-perf-critic/match-perf.json]
//
// perf.mjs bench (fps, prep p95, draws, step+render allocation) on the given
// scene (default ?scene=match&cpu=1, whose default view hook is
// src/game/view/match.js), plus, on the same page after the real-time run:
//   alloc split (same median-of-GC-free-windows method as perf.mjs; B/frame):
//     simStep      scene.step() only            (sim + AI: b3-net's area)
//     sceneRender  scene.render() only           (match view + renderer + overlay)
//     viewUpdate   match view update only        (22 animators + poses + ball)
//     frameOnly    renderer.frame(view) only
//     noise        empty loop (noise floor)
//   ctxLossLive  WEBGL_lose_context loss → restore WHILE the match loop runs:
//                sim ticks advance across the loss, frames resume after the
//                restore, no page errors, resource count unchanged, GL error 0;
//                then perf-chars' frozen-view check (same image hash ×3 cycles).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel } from './lib/harness.mjs';
import { bench, summaryLine } from './perf.mjs';
import { ctxLoss } from './perf-chars.mjs';

/** In-page: allocation split for the real match view. */
function allocSplit({ N, W }) {
  const S = window.__SU, sc = S.scene, r = S.renderer, M = S.match;
  const mv = M?.view, view = sc.view, dt = 1 / 60;
  if (!performance.memory || typeof window.gc !== 'function') return { error: 'no precise memory / gc' };
  const timing = !!r.stats.timing; if (timing) r.setTiming(false);
  const windows = (fn) => {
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
  const out = {};
  out.simStep = windows(() => { sc.step(dt); });
  out.sceneRender = windows((i) => { sc.render((i % 4) / 4 + 0.25, dt); });
  out.stepPlusRender = windows((i) => { sc.step(dt); sc.render(1, dt); });
  if (mv) out.viewUpdate = windows((i) => { mv.update(view, M.shown || M.state, M.prev, (i % 4) / 4 + 0.25); });
  out.frameOnly = windows(() => { r.frame(view); });
  let acc = 0;
  out.noise = windows((i) => { acc += i; });
  out.acc = acc;
  out.characters = view.characters?.length ?? 0;
  if (timing) r.setTiming(true);
  return out;
}

/** In-page: context loss while the real-time match loop keeps running. */
async function ctxLossLive() {
  const S = window.__SU, glc = S.glc, r = S.renderer, M = S.match;
  const ext = glc.gl.getExtension('WEBGL_lose_context');
  if (!ext && !glc.debugLoseContext) return { ok: false, error: 'no WEBGL_lose_context' };
  const errors = [];
  const onErr = (e) => errors.push(String(e.message || e));
  window.addEventListener('error', onErr);
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  const wait = async (f, ms) => { const t0 = performance.now(); while (!f() && performance.now() - t0 < ms) await sleep(10); return f(); };
  const res0 = glc.resourceCount, cycles = [];
  for (let c = 0; c < 3; c++) {
    const tick0 = M.state.tick, frames0 = r.stats.frames ?? null, lost0 = r.stats.lostFrames;
    glc.debugLoseContext ? glc.debugLoseContext() : ext.loseContext();
    const lost = await wait(() => glc.lost, 2000);
    await sleep(300);                                   // match keeps running while lost
    const tickLost = M.state.tick;
    glc.debugRestoreContext ? glc.debugRestoreContext() : ext.restoreContext();
    const restored = await wait(() => !glc.lost, 4000);
    const tRestore = performance.now();
    const f1 = r.stats.frames ?? null;
    await sleep(500);
    const f2 = r.stats.frames ?? null;
    // a fresh read must not be blank: count non-grass-ish distinct colours
    const px = r.readLowRes(); const cols = new Set();
    for (let i = 0; i < px.length; i += 4 * 97) cols.add((px[i] << 16) | (px[i + 1] << 8) | px[i + 2]);
    cycles.push({ lost, restored, failed: !!glc.failed, simTicksWhileLost: tickLost - tick0, ticksAfter: M.state.tick - tickLost,
      lostFrames: r.stats.lostFrames - lost0, framesAfterRestore: f1 !== null && f2 !== null ? f2 - f1 : null,
      resourceCount: glc.resourceCount, glError: glc.gl.getError(), colours: cols.size, chars: S.scene.view.characters?.length ?? 0,
      restoreMs: Math.round(performance.now() - tRestore) });
    await sleep(200);
  }
  window.removeEventListener('error', onErr);
  return { ok: true, resourceBefore: res0, cycles, errors, noLeak: cycles.every((c) => c.resourceCount === res0), allRestored: cycles.every((c) => c.restored && !c.failed) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = parseArgs();
  const outFile = path.resolve(ROOT, a.out || 'docs/tracking/rounds/B3/motion-perf-critic/match-perf.json');
  const params = [].concat(a.param || []).reduce((m, kv) => { const [k, v] = String(kv).split('='); m[k] = v ?? '1'; return m; }, { cpu: '1' });
  try {
    const r = await bench({
      seconds: Number(a.seconds ?? 30), seed: a.seed ?? 1, scene: a.scene || 'match', params, gpu: !!a.gpu, warmup: Number(a.warmup ?? 1),
      after: async (page) => {
        const x = { split: await page.evaluate(allocSplit, { N: 60, W: 7 }) };
        x.ctxLossLive = await page.evaluate(ctxLossLive);
        x.ctxLossFrozen = await page.evaluate(ctxLoss);
        return x;
      },
    });
    ensureDir(path.dirname(outFile)); fs.writeFileSync(outFile, JSON.stringify(r, null, 1));
    console.log(summaryLine(r));
    for (const w of r.warnings) console.log(`warning: ${w}`);
    const x = r.after || {};
    const s = x.split || {};
    console.log('prep p95', r.stats.renderPrepMs?.p95, 'view p95', r.stats.viewMs?.p95, 'prep+view p95', r.stats.prepPlusViewMs?.p95, 'p99', r.stats.prepPlusViewMs?.p99);
    for (const k of ['simStep', 'sceneRender', 'stepPlusRender', 'viewUpdate', 'frameOnly', 'noise']) if (s[k]) console.log(`alloc ${k}: median ${s[k].median} B/frame windows ${JSON.stringify(s[k].windows)} rej ${s[k].rejected}`);
    console.log('ctxLossLive:', JSON.stringify(x.ctxLossLive));
    console.log('ctxLossFrozen:', JSON.stringify({ sameImage: x.ctxLossFrozen?.sameImage, noLeak: x.ctxLossFrozen?.noLeak, cycles: x.ctxLossFrozen?.cycles?.map((c) => ({ r: c.restored, f: c.failed, res: c.resourceCount, e: c.glError })) }));
    if (r.console?.length) console.log('console:', r.console.slice(0, 10).join('\n  '));
    console.log(`→ ${rel(outFile)}`);
  } catch (e) {
    console.error(`match-perf-critic: ERROR ${e.stack || e.message}`);
    process.exit(1);
  }
}
