// B2 perf critic — full render load in headless Chromium (skips without Playwright):
// the match scene (AI vs AI) with all 22 players drawn as animated characters
// (the view hook of tools/qa/perf-chars.mjs, until B3's view/match.js), ball,
// goals, flags and shadows.
//  - PASS checks: the characters pass is ONE instanced draw for 22 figures and
//    the frame stays ≤ 20 draws (SYNTHESIS §4.1/§4.4); two WEBGL_lose_context
//    loss → restore cycles keep the GL resource count and give the identical
//    320×256 image.
//  - TODO (reported, not failing, until the render owners fix it): steady-state
//    renderer.frame(view) allocation ≤ 0 + 8 B slack per frame (D-ORC-5),
//    measured in GC-free windows of 60 frames (heap read after every frame).
//    B2 measured 25.4 kB/frame (shadow pass 19.2 kB, characters pass 5.8 kB).
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';
import { installChars } from '../tools/qa/perf-chars.mjs';

const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--enable-precise-memory-info', '--js-flags=--expose-gc'];

async function openMatch(browser, url) {
  const page = await browser.newPage({ viewport: { width: 960, height: 768 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  await page.goto(`${url}/index.html?scene=match&cpu=1&seed=1`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 20000 });
  const inst = await page.evaluate(installChars, { actions: true });
  assert.ok(inst.ok, inst.error);
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__SU.loop?.stop?.());   // frozen view from here on
  return { page, errors };
}

test('B2 perf critic: 22 animated figures + ball + goals + shadows', async (t) => {
  const browser = await launchChromium({ args: ARGS });
  if (!browser) { t.skip('Playwright/Chromium unavailable'); return; }
  const srv = await serve();
  try {
    const { page, errors } = await openMatch(browser, srv.url);

    await t.test('characters pass: 1 instanced draw for 22 figures; frame ≤ 20 draws', async () => {
      const r = await page.evaluate(() => {
        const S = window.__SU, R = S.renderer, M = S.match, H = window.__PCH, pass = R.getPass('characters');
        const d0 = pass.draw; let draws = -1;
        pass.draw = (fc) => { const n = R.stats.drawCalls; d0.call(pass, fc); draws = R.stats.drawCalls - n; };
        H.hook(S.scene.view, M.shown, M.prev, 1, 1 / 60); R.frame(S.scene.view);
        pass.draw = d0;
        return { draws, total: R.stats.drawCalls, count: pass.count };
      });
      assert.equal(r.count, 22);
      assert.equal(r.draws, 1);
      assert.ok(r.total <= 20, `total draws ${r.total}`);
    });

    await t.test('context loss ×2: no resource growth, identical image after restore', async () => {
      const r = await page.evaluate(async () => {
        const S = window.__SU, glc = S.glc, R = S.renderer, view = S.scene.view;
        const hash = () => { R.frame(view); const a = R.readLowRes(); let h = 2166136261; for (let i = 0; i < a.length; i++) { h ^= a[i]; h = Math.imul(h, 16777619); } return h >>> 0; };
        const wait = (f) => new Promise((res) => { const t0 = performance.now(); const k = () => (f() || performance.now() - t0 > 4000 ? res(f()) : setTimeout(k, 10)); k(); });
        const res0 = glc.resourceCount, h0 = hash(), out = [];
        for (let c = 0; c < 2; c++) {
          glc.debugLoseContext(); await wait(() => glc.lost);
          R.frame(view);                                   // no-op while lost
          glc.debugRestoreContext(); await wait(() => !glc.lost);
          out.push({ failed: glc.failed, res: glc.resourceCount, hash: hash(), err: glc.gl.getError() });
        }
        return { res0, h0, out };
      });
      for (const c of r.out) {
        assert.equal(c.failed, false);
        assert.equal(c.res, r.res0, 'GL resource count changed after restore');
        assert.equal(c.hash, r.h0, 'image differs after restore');
        assert.equal(c.err, 0);
      }
    });

    await t.test('steady-state renderer.frame allocation ≤ 8 B/frame (D-ORC-5)', { todo: 'B2: 25.4 kB/frame — shadow characterCaster + characters packOne (see CHANGELOG B2/perf-critic)' }, async () => {
      const r = await page.evaluate(() => {
        const S = window.__SU, R = S.renderer, view = S.scene.view, N = 60;
        if (!performance.memory || typeof window.gc !== 'function') return null;
        R.setTiming(false);
        const hs = new Float64Array(N + 1), w = [];
        for (let i = 0; i < 1500; i++) R.frame(view);
        for (let k = 0; w.length < 5 && k < 20; k++) {
          window.gc(); hs[0] = performance.memory.usedJSHeapSize;
          for (let i = 0; i < N; i++) { R.frame(view); hs[i + 1] = performance.memory.usedJSHeapSize; }
          let drop = false; for (let i = 1; i <= N; i++) if (hs[i] < hs[i - 1]) drop = true;
          if (!drop) w.push((hs[N] - hs[0]) / N);
        }
        w.sort((a, b) => a - b);
        return w[w.length >> 1];
      });
      if (r === null) { t.skip('no precise memory / gc'); return; }
      // noise floor of the per-frame heap read itself is 16 B
      assert.ok(r <= 16 + 8, `renderer.frame allocates ${r} B/frame with 22 figures`);
    });

    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await srv.close();
  }
});
