#!/usr/bin/env node
// view-alloc.mjs — deterministic render-side allocation probe (B3-fix-render).
//
//   node tools/qa/view-alloc.mjs [--seed 1] [--at 300,900,1500,2100,2700,3300] [--frames 60] [--windows 7]
//
// match-perf-critic.mjs measures the allocation split on whatever state the
// real-time run happened to stop in, so its viewUpdate / frameOnly numbers move
// with the game state (B3: frameOnly 16 vs 52 B/frame between two runs). This
// probe opens ?scene=match&cpu=1 in hold mode (no real-time loop), steps the sim
// to each checkpoint tick and measures, on that frozen state:
//   view   match view update (src/game/view/match.js: 22 animators + poses + ball);
//          alpha alternates 0.25 / 0.75 (constant heap numbers: no boxed argument
//          at the call site, and dt ≠ 0 so the animators really advance: with a
//          frozen state and a constant alpha dt is 0 and the B3 inp.dt boxing,
//          247 B/frame, never shows)
//   frame  renderer.frame(view) only
//   noise  an empty loop (the per-sample heap read, ≈ 16 B)
// The sim does not advance while measuring (the checkpoints step it).
// Each is the median of `windows` GC-free windows of `frames` calls
// (performance.memory.usedJSHeapSize after gc(); same method as perf.mjs).
// Budget (D-ORC-5): view + frame ≤ noise + 8 B.
import { startServer, launchBrowser, openScene, parseArgs } from './lib/harness.mjs';

const a = parseArgs();
const seed = String(a.seed ?? 1);
const at = String(a.at ?? '300,900,1500,2100,2700,3300').split(',').map(Number);
const N = Number(a.frames ?? 60), W = Number(a.windows ?? 7);

function probe({ N, W }) {
  const S = window.__SU, sc = S.scene, r = S.renderer, M = S.match, mv = M.view, view = sc.view;
  const median = (fn) => {
    for (let i = 0; i < 3000; i++) fn(i);   // warm: TurboFan compiles / IC churn are not per-frame allocation
    const w = [], hs = new Float64Array(N + 1);
    for (let k = 0; w.length < W && k < 4 * W; k++) {
      window.gc();
      hs[0] = performance.memory.usedJSHeapSize;
      for (let i = 0; i < N; i++) { fn(i); hs[i + 1] = performance.memory.usedJSHeapSize; }
      let drop = false;
      for (let i = 1; i <= N; i++) if (hs[i] < hs[i - 1]) { drop = true; break; }
      if (!drop) w.push((hs[N] - hs[0]) / N);
    }
    w.sort((x, y) => x - y);
    return w.length ? Math.round(w[w.length >> 1] * 10) / 10 : null;
  };
  const st = M.shown || M.state;
  let acc = 0;
  const out = {
    tick: M.state.tick,
    view: median((i) => { mv.update(view, st, M.prev, (i & 1) ? 0.25 : 0.75); }),
    frame: median(() => { r.frame(view); }),
    noise: median((i) => { acc += i; }),
  };
  out.acc = acc;
  return out;
}

const srv = await startServer({ isolate: true });
const browser = await launchBrowser({ extraArgs: ['--enable-precise-memory-info', '--js-flags=--expose-gc'] });
try {
  const s = await openScene(browser, srv.url, { scene: 'match', cpu: '1', seed }, { hold: true, timeoutMs: 60000 });
  if (!s.ok) throw new Error(s.error);
  const rows = [];
  for (const t of at) {
    await s.page.evaluate((t) => { const S = window.__SU; S.loop.stepN(Math.max(0, t - S.match.state.tick)); }, t);
    const r = await s.page.evaluate(probe, { N, W });
    rows.push(r);
    console.log(`tick ${r.tick}: view ${r.view} frame ${r.frame} noise ${r.noise} B/frame`);
  }
  const med = (k) => { const v = rows.map((r) => r[k]).filter((x) => x !== null).sort((x, y) => x - y); return v[v.length >> 1]; };
  console.log(JSON.stringify({ seed: Number(seed), view: med('view'), frame: med('frame'), noise: med('noise'),
    viewMax: Math.max(...rows.map((r) => r.view)), frameMax: Math.max(...rows.map((r) => r.frame)) }));
} finally {
  await browser.close(); await srv.close();
}
