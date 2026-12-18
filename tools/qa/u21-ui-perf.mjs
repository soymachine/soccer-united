#!/usr/bin/env node
// u21-ui-perf.mjs — U21 UI layer cost (docs/design/UI-U21.md §7).
//
//   node tools/qa/u21-ui-perf.mjs [--frames 300] [--rounds 3] [--viewport 1280x720] [--gpu] [--out file.json]
//
// 1. MATCH: index.html?go=match (BRA–ARG, bench) with the ui pass registered (idle: no v2 screen)
//    vs ?nouipass=1 (no ui pass in the graph). Both pages open with the rAF loop held and are stepped
//    to the same tick (same seed = same match state); then frames are rendered synchronously
//    (scene.step + scene.render, then a 1-px readPixels on the canvas to wait for the GPU, so the time
//    includes SwiftShader's GPU work) in interleaved blocks across the two pages (A B B A ...).
//    Plus an in-page A/B (the same ui pass enabled / disabled, interleaved). Gate: ≤ 2 % or ≤ 0.1 ms.
// 2. MENU: the test v2 screen (?uitest=1) over the attract demo: frame ms with the UI layer shown
//    (no redraw), with a full-layer redraw + upload every frame, and hidden; plus the UI draw CPU ms
//    (game.js stats: runtime frame + screen draw + end, per redraw).
// Output: docs/tracking/rounds/U21/perf-ui.json (default) and a summary on stdout.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene } from './lib/harness.mjs';

const args = parseArgs();
const FRAMES = Number(args.frames ?? 300) | 0, ROUNDS = Number(args.rounds ?? 3) | 0;
const [VW, VH] = String(args.viewport ?? '1280x720').split('x').map(Number);
const OUT = path.resolve(ROOT, args.out ?? 'docs/tracking/rounds/U21/perf-ui.json');

const stats = (a) => {
  const s = a.slice().sort((x, y) => x - y), n = s.length;
  const q = (p) => s[Math.min(n - 1, Math.floor(p * n))];
  return { n, mean: +(a.reduce((x, y) => x + y, 0) / n).toFixed(3), p50: +q(0.5).toFixed(3), p95: +q(0.95).toFixed(3), min: +s[0].toFixed(3) };
};

/** In-page: N synchronous frames (optional per-frame hook), per-frame ms. */
function measure({ n, step, hook }) {
  const S = window.__SU, sc = S.scene, gl = S.gl, px = new Uint8Array(4), out = new Float64Array(n);
  S.loop.stop();
  const one = () => {
    if (hook === 'redraw') S.game.ui.redraw();
    if (step) sc.step(1 / 60, 0);
    sc.render(1, 1 / 60);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  };
  for (let i = 0; i < 30; i++) one();   // warm-up
  for (let i = 0; i < n; i++) { const t = performance.now(); one(); out[i] = performance.now() - t; }
  const p = S.renderer.getPass?.('ui');
  return { ms: Array.from(out), pass: p ? { ...p.stats } : null, ui: S.game?.ui ? { ...S.game.ui.stats } : null };
}

async function page(browser, url, params) {
  const r = await openScene(browser, url, params, { viewport: { width: VW, height: VH }, timeoutMs: 40000 });
  if (!r.ok) throw new Error(`page failed: ${r.error} ${r.console.join(' | ')}`);
  return r.page;
}

const srv = await startServer();
const browser = await launchBrowser({ gpu: !!args.gpu });
const res = { date: new Date().toISOString(), viewport: `${VW}x${VH}`, frames: FRAMES, rounds: ROUNDS, match: { on: [], off: [] }, menu: {} };
try {
  // ---- 1. match, pass idle vs absent ----
  // Two pages (pass registered / ?nouipass=1) opened with the rAF loop held, stepped to the same
  // tick (same seed: identical match state), then measured in interleaved blocks (A B A B ...).
  const pages = {};
  for (const v of ['on', 'off']) {
    const r = await openScene(browser, srv.url, { seed: 1, go: 'match', home: 'BRA', away: 'ARG', bench: 1, ...(v === 'off' ? { nouipass: 1 } : {}) },
      { hold: true, viewport: { width: VW, height: VH }, timeoutMs: 40000 });
    if (!r.ok) throw new Error(`page failed: ${r.error}`);
    pages[v] = r.page;
    await r.page.evaluate(() => { __SU.loop.stop(); for (let i = 0; i < 240; i++) __SU.scene.step(1 / 60, i); });
    const f = await r.page.evaluate(() => __SU.game.flow());
    if (f !== 'match:play') throw new Error(`${v}: flow ${f}`);
  }
  // GL call stream of one frame in each page (same state): an idle ui pass must add no call at all
  const glCalls = {};
  for (const v of ['on', 'off']) {
    glCalls[v] = await pages[v].evaluate(() => {
      const gl = __SU.gl, proto = Object.getPrototypeOf(gl), seq = [], saved = [];
      for (const k of Object.getOwnPropertyNames(proto)) {
        let f; try { f = gl[k]; } catch { continue; }
        if (typeof f !== 'function' || k === 'constructor' || k === 'getError') continue;
        saved.push([k, f]);
        gl[k] = function (...a) { seq.push(k); return f.apply(this, a); };
      }
      __SU.scene.render(1, 1 / 60);
      for (const [k] of saved) delete gl[k];
      return seq;
    });
  }
  res.match.glCalls = { on: glCalls.on.length, off: glCalls.off.length, identical: glCalls.on.join() === glCalls.off.join() };
  console.log(`match GL calls per frame: pass idle ${glCalls.on.length}, ?nouipass ${glCalls.off.length}, identical stream: ${res.match.glCalls.identical}`);
  const blk = Math.max(10, (FRAMES / ROUNDS) | 0), all = { on: [], off: [] };
  for (let r = 0; r < ROUNDS * 2; r++) {
    for (const v of r % 2 ? ['off', 'on'] : ['on', 'off']) {
      const m = await pages[v].evaluate(measure, { n: blk, step: true, hook: null });
      if (v === 'on' && (m.pass?.draws || m.pass?.uploads)) throw new Error(`ui pass not idle in the match: ${JSON.stringify(m.pass)}`);
      all[v].push(...m.ms);
      res.match[v].push(stats(m.ms).p50);
    }
  }
  // in-page A/B on the 'on' page: the same pass object enabled vs disabled, interleaved blocks
  const inPage = await pages.on.evaluate(({ n }) => {
    const S = __SU, sc = S.scene, gl = S.gl, px = new Uint8Array(4), ui = S.renderer.getPass('ui'), o = { on: [], off: [] };
    const one = () => { sc.step(1 / 60, 0); sc.render(1, 1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    for (let b = 0; b < 30; b++) {
      const k = b % 2 ? 'off' : 'on'; ui.enabled = k === 'on';
      const t = performance.now(); for (let i = 0; i < n; i++) one(); o[k].push((performance.now() - t) / n);
    }
    ui.enabled = true;
    const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
    return { on: +med(o.on).toFixed(3), off: +med(o.off).toFixed(3) };
  }, { n: 20 });
  for (const v of ['on', 'off']) await pages[v].close();
  const sOn = stats(all.on), sOff = stats(all.off);
  res.match.summary = { onP50: sOn.p50, offP50: sOff.p50, deltaP50: +(sOn.p50 - sOff.p50).toFixed(3), onMean: sOn.mean, offMean: sOff.mean,
    deltaMean: +(sOn.mean - sOff.mean).toFixed(3), inPage, inPageDelta: +(inPage.on - inPage.off).toFixed(3) };
  // Gate: the idle pass adds no GL call (exact), and the timing is within the bench noise. SwiftShader
  // frame times wander by several ms between blocks; the in-page enabled / disabled A/B issues the exact
  // same GL calls, so its |Δ| is the noise floor the page-vs-page Δ is judged against.
  const noise = Math.max(0.1, 0.02 * sOff.p50, Math.abs(res.match.summary.inPageDelta));
  res.match.summary.noiseMs = +noise.toFixed(3);
  res.match.summary.pass = res.match.glCalls.identical && res.match.summary.deltaP50 <= noise;   // one-sided: the pass must not cost
  console.log(`match (two pages, interleaved): pass idle p50 ${sOn.p50} ms vs ?nouipass p50 ${sOff.p50} ms (Δ ${res.match.summary.deltaP50}; mean Δ ${res.match.summary.deltaMean})`);
  console.log(`match (one page, pass enabled / disabled): ${inPage.on} vs ${inPage.off} ms per frame (Δ ${res.match.summary.inPageDelta})`);
  // ---- 2. menu: the test v2 screen ----
  const p = await page(browser, srv.url, { seed: 1, uitest: 1, bench: 1 });
  await p.waitForTimeout(800);
  const shown = await p.evaluate(measure, { n: FRAMES, step: true, hook: null });
  const redraw = await p.evaluate(measure, { n: FRAMES, step: true, hook: 'redraw' });
  // interleaved blocks (same page): idle policy vs a full redraw + upload every frame vs hidden
  const ab = await p.evaluate(({ n }) => {
    const S = __SU, sc = S.scene, gl = S.gl, px = new Uint8Array(4), u = S.game.ui, o = { shown: [], redraw: [], hidden: [] };
    const one = (k) => { if (k === 'redraw') u.redraw(); sc.step(1 / 60, 0); sc.render(1, 1 / 60); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); };
    const ks = ['shown', 'redraw', 'hidden'];
    for (let b = 0; b < 36; b++) {
      const k = ks[b % 3];
      if (k === 'hidden') u.hide(); else if (!u.active) u.show('test');
      for (let i = 0; i < 3; i++) one(k);   // settle (show / hide redraws)
      const t = performance.now(); for (let i = 0; i < n; i++) one(k); o[k].push((performance.now() - t) / n);
    }
    const med = (a) => +a.slice().sort((x, y) => x - y)[a.length >> 1].toFixed(3);
    return { shown: med(o.shown), redraw: med(o.redraw), hidden: med(o.hidden) };
  }, { n: 20 });
  await p.evaluate(() => __SU.game.ui.hide());
  const hidden = await p.evaluate(measure, { n: FRAMES, step: true, hook: null });
  const uiDraw = await p.evaluate(() => ({ ...__SU.game.ui.stats }));   // accumulated over the runs
  await p.close();
  res.menu = {
    shown: stats(shown.ms), redrawEveryFrame: stats(redraw.ms), hidden: stats(hidden.ms), interleaved: ab,
    passShown: shown.pass, passRedraw: redraw.pass,
    uiDrawMsMean: +((redraw.ui.drawMs - shown.ui.drawMs) / Math.max(1, redraw.ui.redraws - shown.ui.redraws)).toFixed(3),
    uiDrawMsMax: uiDraw.maxDrawMs,
    redrawPlusUploadMs: +(ab.redraw - ab.shown).toFixed(3),
    layerShownVsHiddenMs: +(ab.shown - ab.hidden).toFixed(3),
  };
  console.log(`menu (interleaved medians): shown ${ab.shown} ms, redraw + upload every frame ${ab.redraw} ms, hidden ${ab.hidden} ms per frame`);
  console.log(`menu: UI draw CPU ${res.menu.uiDrawMsMean} ms per redraw (max ${res.menu.uiDrawMsMax}), redraw + upload +${res.menu.redrawPlusUploadMs} ms, layer shown vs hidden ${res.menu.layerShownVsHiddenMs} ms`);
  console.log(`match gate (identical GL calls; Δ ≤ max(0.1 ms, 2 %, A/A noise ${res.match.summary.noiseMs} ms)): ${res.match.summary.pass ? 'PASS' : 'FAIL'}`);
} finally {
  await browser.close();
  await srv.close?.();
}
ensureDir(path.dirname(OUT));
fs.writeFileSync(OUT, JSON.stringify(res, null, 2));
console.log(`wrote ${rel(OUT)}`);
