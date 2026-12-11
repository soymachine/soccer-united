#!/usr/bin/env node
// perf-chars.mjs — perf bench of the FULL render load (B2 perf critic):
// the match scene (?scene=match&cpu=1, AI vs AI at a fixed seed) with all 22
// players drawn as animated characters (engine/anim animator + game/view
// characters → characters pass), ball, both goals, corner flags and all
// shadows. Until B3 ships view/match.js the match scene only draws debug
// markers, so this tool installs a minimal character view hook through
// scene.setViewHook() (the same calls B3 must make; see the S4b usage notes in
// src/README.md). The hook itself is written allocation-free.
//
//   node tools/qa/perf-chars.mjs [--seconds 20] [--seed 1] [--out file.json] [--gpu] [--no-actions] [--model v2]
//
// On top of tools/qa/perf.mjs (fps, frame p95, render prep p95, draw calls,
// sync allocation probe of step+render), it reports:
//   renderOnly   allocation probe (same median-of-windows method) of ONLY
//                hook + renderer.frame(view) — the render/anim side without the
//                sim and without the match scene's 2D debug overlay text
//   animOnly     allocation of the 22 animator.update + cv.pose calls alone
//   frameOnly    allocation of renderer.frame(view) alone
//   charDraws    draw calls issued by the characters pass (must be exactly 1)
//   passDraws    draw calls per pass for one frame
//   ctxLoss      WEBGL_lose_context loss → restore: resource count before /
//                after, failed flag, frames still render, low-res image equal
//                before / after (hash), and 3 loss cycles (leak check)
// Output JSON: docs/tracking/rounds/scratch/perf-chars.json (default).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel } from './lib/harness.mjs';
import { bench, summaryLine } from './perf.mjs';

/** In-page: install the 22-figure character hook on the match scene. */
export async function installChars({ actions }) {
  const S = window.__SU, sc = S.scene, T = S.T, r = S.renderer;
  const M = S.match;
  if (!sc.setViewHook || !M) return { ok: false, error: 'scene has no setViewHook / __SU.match' };
  const [{ createCharacterView }, { createAnimator }, { loadClipLibrary }] = await Promise.all([
    import('/src/game/view/characters.js'), import('/src/engine/anim/animator.js'), import('/src/engine/anim/clip.js')]);
  const lib = await loadClipLibrary();
  const cv = createCharacterView({ T, palette: r.palette });
  const setup = M.setup;
  const kits = [0, 1].map((t) => {
    const team = setup.teams[t], kit = team.kits[setup.kits[t]];
    return { out: cv.kitRamps(kit, `${team.code}:${setup.kits[t]}`), gk: cv.keeperRamps(team, team.code) };
  });
  const skin = [cv.skinRamp(1), cv.skinRamp(3), cv.skinRamp(0)];
  const hair = [cv.hairRamp('black'), cv.hairRamp('blond'), cv.hairRamp('brown')];
  const styles = ['short', 'long', 'afro', 'bald', 'curly', 'short'];
  const n = M.state.players.length;
  const figs = [];
  for (let i = 0; i < n; i++) {
    const p = M.state.players[i], gk = p.role === 'GK';
    const d = cv.createDraw(i); d.objId = 32 + i; d.kind = gk ? 'keeper' : 'outfield';
    const k = gk ? kits[p.team].gk : kits[p.team].out;
    d.ramps = { shirt: k.shirt, shirt2: k.shirt2, shorts: k.shorts, socks: k.socks, boots: k.boots, skin: skin[i % 3], hair: hair[i % 3], glove: k.glove ?? skin[i % 3] };
    d.pattern = k.pattern; d.look.hairStyle = styles[i % 6];
    figs.push({ d, an: createAnimator({ lib, T }), act: p.act, inp: { speed: 0.5, face: 0.5, x: 0.5, y: 0.5, ball: null },
      ps: { x: 0.5, y: 0.5, face: 0.5, faceResolved: true, pose: null } });
  }
  const ballIn = { x: 0, y: 0, z: 0 };
  const ACT = { kick: 'shot', slide: 'slide', header: 'header', down: 'fall', dive: 'dive', catch: 'gk_catch', throwin: 'throwin', celebrate: 'celeb_run' };
  const draws = figs.map((f) => f.d);
  const hook = (view, st, pv, alpha, frameDt) => {
    const dt = frameDt || 1 / 60;
    const b = st.ball, pb = pv.ball;
    ballIn.x = pb.x + (b.x - pb.x) * alpha; ballIn.y = pb.y + (b.y - pb.y) * alpha; ballIn.z = pb.z + (b.z - pb.z) * alpha;
    for (let i = 0; i < n; i++) {
      const f = figs[i], p = st.players[i], o = pv.players[i];
      if (actions && p.act !== f.act) {
        f.act = p.act;
        const clip = ACT[p.act];
        if (clip) f.an.play(clip); else f.an.stop();
      }
      const x = o.x + (p.x - o.x) * alpha, y = o.y + (p.y - o.y) * alpha;
      const inp = f.inp;
      inp.speed = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      inp.face = cv.resolveFace(f.d, p.face, true);
      inp.x = x; inp.y = y; inp.ball = ballIn;
      f.an.update(dt, inp);
      const ps = f.ps; ps.x = x; ps.y = y; ps.face = inp.face; ps.pose = f.an.pose;   // reused args object
      cv.pose(f.d, ps);
    }
    view.characters = draws;
  };
  sc.setViewHook(hook);
  window.__PCH = { hook, figs, cv, draws, ballIn };
  return { ok: true, figures: n, clips: lib.names().length };
}

/** In-page: extra probes after the real-time run. */
export function extraProbes({ N, W }) {
  const S = window.__SU, sc = S.scene, r = S.renderer, M = S.match, H = window.__PCH;
  const view = sc.view, dt = 1 / 60;
  const out = {};
  // per-pass draw calls, one frame
  {
    const passes = r.passes, counts = {};
    for (const p of passes) {
      const d0 = p.draw;
      p.draw = (fc) => { const a = r.stats.drawCalls; d0.call(p, fc); counts[p.name] = (counts[p.name] || 0) + r.stats.drawCalls - a; };
      p.__d0 = d0;
    }
    H.hook(view, M.shown, M.prev, 1, dt); r.frame(view);
    for (const p of passes) { p.draw = p.__d0; delete p.__d0; }
    out.passDraws = counts; out.charDraws = counts.characters ?? null; out.totalDraws = r.stats.drawCalls;
    out.characters = view.characters.length; out.charPassCount = r.getPass('characters')?.count ?? null;
  }
  // CPU time split (ms/frame, median + p95 over 600 calls): the anim/pose hook
  // (22 × animator.update + cv.pose — NOT inside renderer.stats.cpuMs) vs renderer.frame
  // (CPU side only; SwiftShader GL calls are synchronous-ish, so frame() includes some driver work).
  {
    const q = (a, p) => { const s2 = Float64Array.from(a).sort(); return Math.round(s2[Math.floor(p * (s2.length - 1))] * 1000) / 1000; };
    const th = new Float64Array(600), tf = new Float64Array(600);
    for (let i = 0; i < 600; i++) {
      const t0 = performance.now(); H.hook(view, M.shown, M.prev, (i % 4) / 4, dt);
      const t1 = performance.now(); r.frame(view); tf[i] = performance.now() - t1; th[i] = t1 - t0;
    }
    out.cpuMs = { hookMedian: q(th, 0.5), hookP95: q(th, 0.95), frameMedian: q(tf, 0.5), frameP95: q(tf, 0.95), prepTotalP95: q(th.map((v, i) => v + tf[i]), 0.95) };
  }
  if (performance.memory && typeof window.gc === 'function') {
    const timing = !!r.stats.timing; if (timing) r.setTiming(false);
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
    // Advance the sim between windows so the poses vary (a frozen state would
    // hide branches); sim steps are NOT inside the measured functions.
    const st = M.shown, pv = M.prev;
    out.allocRenderOnly = windows((i) => { H.hook(view, st, pv, (i % 4) / 4, dt); r.frame(view); });
    out.allocAnimOnly = windows((i) => { H.hook(view, st, pv, (i % 4) / 4, dt); });
    out.allocFrameOnly = windows(() => { r.frame(view); });
    out.allocSimStep = windows(() => { sc.step(dt); });
    out.allocSceneRender = windows((i) => { sc.render((i % 4) / 4, dt); });
    // Per pass: renderer.frame(view) with ONLY that pass enabled (targets are
    // bound by the renderer as usual), and frame() with no pass at all.
    {
      const en = r.passes.map((p) => p.enabled);
      out.allocPerPass = {};
      for (let k = 0; k < r.passes.length; k++) {
        r.passes.forEach((p, m) => { p.enabled = m === k; });
        out.allocPerPass[r.passes[k].name] = windows(() => { r.frame(view); }).median;
      }
      for (const p of r.passes) p.enabled = false;
      out.allocFrameNoPasses = windows(() => { r.frame(view); }).median;
      r.passes.forEach((p, k) => { p.enabled = en[k]; });
    }
    // per-component anim: animator.update only / cv.pose only
    out.allocAnimUpdateOnly = windows(() => { const F = H.figs; for (let k = 0; k < F.length; k++) F[k].an.update(dt, F[k].inp); });
    out.allocPoseOnly = windows(() => { const F = H.figs; for (let k = 0; k < F.length; k++) H.cv.pose(F[k].d, F[k].ps); });
    out.allocResolveFaceOnly = windows(() => { const F = H.figs; for (let k = 0; k < F.length; k++) H.cv.resolveFace(F[k].d, F[k].inp.face, true); });
    let acc = 0;
    out.allocNoise = windows((i) => { acc += i; });
    out.acc = acc;
    if (timing) r.setTiming(true);
  }
  return out;
}

/** In-page: context loss / restore leak + correctness check. */
export async function ctxLoss() {
  const S = window.__SU, glc = S.glc, r = S.renderer, sc = S.scene, M = S.match, H = window.__PCH;
  const view = sc.view;
  const ext = glc.gl.getExtension('WEBGL_lose_context');
  if (!ext && !glc.debugLoseContext) return { ok: false, error: 'no WEBGL_lose_context' };
  // Same RenderView every time (no hook call: the animators would advance), so equal hashes = same image.
  const hashImg = () => { r.frame(view); const a = r.readLowRes(); let h = 2166136261; for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619); } return h >>> 0; };
  const wait = (f, ms = 3000) => new Promise((res) => { const t0 = performance.now(); const tick = () => { if (f() || performance.now() - t0 > ms) res(f()); else setTimeout(tick, 10); }; tick(); });
  // Stop the real-time loop: the sim and the hook must not change the view
  // between the before / after renders (equal hashes = identical image).
  S.loop?.stop?.();
  const before = { res: glc.resourceCount, hash: hashImg(), hash2: hashImg() };
  const cycles = [];
  for (let c = 0; c < 3; c++) {
    const lostFrames0 = r.stats.lostFrames;
    glc.debugLoseContext ? glc.debugLoseContext() : ext.loseContext();
    const lost = await wait(() => glc.lost, 2000);
    r.frame(view);  // must be a no-op while lost
    glc.debugRestoreContext ? glc.debugRestoreContext() : ext.restoreContext();
    const restored = await wait(() => !glc.lost, 4000);
    await new Promise((res) => setTimeout(res, 50));
    const err = glc.gl.getError();
    cycles.push({ lost, restored, failed: glc.failed, restoreErrors: (glc.restoreErrors || []).map((e) => `${e.name}: ${e.error}`),
      resourceCount: glc.resourceCount, lostFramesDelta: r.stats.lostFrames - lostFrames0, glError: err, hash: hashImg(), restoreCount: glc.restoreCount });
  }
  S.loop?.start?.();
  return { ok: true, before, cycles, sameImage: cycles.every((c) => c.hash === before.hash2), noLeak: cycles.every((c) => c.resourceCount === before.res) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const a = parseArgs();
  const outFile = path.resolve(ROOT, a.out || `docs/tracking/rounds/${a.round || 'scratch'}/perf-chars.json`);
  const actions = !a['no-actions'];
  try {
    const r = await bench({
      seconds: Number(a.seconds ?? 20), seed: a.seed ?? 1, scene: 'match', params: { cpu: '1', ...(a.model ? { model: String(a.model) } : {}) }, gpu: !!a.gpu,
      warmup: Number(a.warmup ?? 1), allocSlack: a['alloc-slack'] !== undefined ? Number(a['alloc-slack']) : 8,
      prepare: (page) => page.evaluate(installChars, { actions }),
      after: async (page) => {
        const extra = await page.evaluate(extraProbes, { N: 60, W: 7 });
        extra.ctxLoss = await page.evaluate(ctxLoss);
        return extra;
      },
    });
    ensureDir(path.dirname(outFile)); fs.writeFileSync(outFile, JSON.stringify(r, null, 1));
    console.log(summaryLine(r));
    for (const w of r.warnings) console.log(`warning: ${w}`);
    console.log('prepare:', JSON.stringify(r.prepare));
    const x = r.after || {};
    console.log(`draws: total ${x.totalDraws} per pass ${JSON.stringify(x.passDraws)} | characters pass draws ${x.charDraws} for ${x.charPassCount} figures`);
    for (const k of ['allocRenderOnly', 'allocAnimOnly', 'allocFrameOnly', 'allocSimStep', 'allocSceneRender', 'allocNoise']) if (x[k]) console.log(`${k}: median ${x[k].median} B/frame windows ${JSON.stringify(x[k].windows)} rejected ${x[k].rejected}`);
    console.log('alloc per pass (frame with only that pass):', JSON.stringify(x.allocPerPass), '| frame() with no passes:', x.allocFrameNoPasses);
    for (const k of ['allocAnimUpdateOnly', 'allocPoseOnly', 'allocResolveFaceOnly']) if (x[k]) console.log(`${k}: median ${x[k].median}`);
    console.log('cpuMs:', JSON.stringify(x.cpuMs));
    console.log('ctxLoss:', JSON.stringify(x.ctxLoss));
    if (r.console?.length) console.log('console:', r.console.slice(0, 10).join('\n  '));
    console.log(`→ ${rel(outFile)}  budgets ${r.verdict.toUpperCase()}`);
  } catch (e) {
    console.error(`perf-chars: ERROR ${e.stack || e.message}`);
    process.exit(1);
  }
}
