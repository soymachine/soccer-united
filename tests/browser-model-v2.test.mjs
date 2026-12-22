// CHARACTER MODEL v2 in the browser (headless Chromium; skipped without Playwright):
//  - ?scene=poses&model=v2 boots without errors, the renderer's characters pass is the v2 pass,
//    the detail figure is drawn with a sane bbox for run / idle / slide / fall, the v1|v2 compare
//    mode and the #poses-model select work, and v2 differs from v1 for the same pose;
//  - ?scene=match&cpu=1&model=v2 boots a match on the v2 pass (figures in the G-buffer);
//  - ?view=3d&model=v2 (attract demo in 3D) boots without errors;
//  - the default (no ?model) is v3 since U69; ?model=v2 / v1 keep the older figures.
// Screenshots go to SU_SHOT_DIR when set.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launchChromium } from './helpers/browser.mjs';

const SHOTS = process.env.SU_SHOT_DIR || null;
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };

async function boot(ctx, url) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 60000, polling: 50 });
  return { page, errors };
}
const ticks = (page, n) => page.evaluate((k) => new Promise((res) => { const t0 = __SU.loop?.tick ?? 0; let f = 0; const g = () => ((__SU.loop?.tick ?? 0) - t0 >= k || ++f > 600 ? res() : requestAnimationFrame(g)); g(); }), n);

test('character model v2: poses inspector, match, 3D view', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });

    await t.test('poses scene on v2: figures drawn, compare + toggle, v2 ≠ v1', async () => {
      const { page, errors } = await boot(ctx, `${srv.url}/index.html?scene=poses&model=v2&clip=run`);
      assert.equal(await page.evaluate(() => __SU.error), null);
      let s = await page.evaluate(() => __SU.scene.state());
      assert.equal(s.model, 'v2');
      assert.equal(s.charModel, 'v2');
      assert.equal(await page.evaluate(() => __SU.renderer.getPass('characters').model), 'v2');
      assert.ok(s.bbox && s.bbox.h >= 18 && s.bbox.h <= 34, `run figure drawn ${JSON.stringify(s.bbox)}`);
      for (const clip of ['idle', 'shot', 'slide', 'fall', 'dive']) {
        s = await page.evaluate((c) => (__SU.scene.set({ clip: c }), __SU.scene.selectCell(6, 3)), clip);
        assert.ok(s.bbox && s.bbox.w >= 4 && s.bbox.h >= 6, `${clip} figure drawn ${JSON.stringify(s.bbox)}`);
      }
      // same pose on v1 vs v2: both drawn, pixels differ
      await page.evaluate(() => (__SU.scene.set({ clip: 'run', model: 'v2' }), __SU.scene.selectCell(2, 2)));
      const p2 = await page.evaluate(() => document.querySelector('#poses-pix').toDataURL());
      const s1 = await page.evaluate(() => __SU.scene.set({ model: 'v1' }));
      assert.equal(s1.charModel, 'v1');
      assert.ok(s1.bbox && s1.bbox.h >= 18, 'v1 figure drawn');
      const p1 = await page.evaluate(() => document.querySelector('#poses-pix').toDataURL());
      assert.notEqual(p1, p2, 'v1 and v2 rasterise differently');
      // compare mode through the DOM select
      await page.selectOption('#poses-model', 'compare');
      s = await page.evaluate(() => __SU.scene.state());
      assert.equal(s.model, 'compare');
      assert.ok(s.bbox, 'compare figure drawn');
      await shot(page, 'model-v2-poses-compare');
      await page.selectOption('#poses-model', 'v2');
      assert.equal((await page.evaluate(() => __SU.scene.state())).model, 'v2');
      assert.deepEqual(errors, []);
      await page.close();
    });

    await t.test('match on v2: v2 characters pass, figures in the G-buffer', async () => {
      const { page, errors } = await boot(ctx, `${srv.url}/index.html?scene=match&cpu=1&seed=3&model=v2`);
      assert.equal(await page.evaluate(() => __SU.error), null);
      await ticks(page, 30);
      const r = await page.evaluate(() => {
        const R = __SU.renderer, g = R.readGBuffer();
        let figs = 0; for (let i = 0; i < g.id.length; i++) if (g.id[i] >= 40 && g.id[i] <= 62) figs++;
        return { model: R.charModel, pass: R.getPass('characters').model, figs };
      });
      assert.equal(r.model, 'v2'); assert.equal(r.pass, 'v2');
      assert.ok(r.figs > 200, `figure pixels in the G-buffer: ${r.figs}`);
      await shot(page, 'model-v2-match');
      assert.deepEqual(errors, []);
      await page.close();
    });

    await t.test('default match uses v2; ?model=v1 keeps the original figures', async () => {
      for (const [q, want] of [['', 'v3'], ['&model=v2', 'v2'], ['&model=v1', 'v1']]) {
        const { page, errors } = await boot(ctx, `${srv.url}/index.html?scene=match&cpu=1&seed=3${q}`);
        await ticks(page, 5);
        assert.equal(await page.evaluate(() => __SU.renderer.charModel), want);
        assert.deepEqual(errors, []);
        await page.close();
      }
    });

    await t.test('?view=3d&model=v2 boots without errors', async () => {
      const { page, errors } = await boot(ctx, `${srv.url}/index.html?view=3d&model=v2&seed=3`);
      assert.equal(await page.evaluate(() => __SU.error), null);
      await page.waitForTimeout(2500);
      await shot(page, 'model-v2-view3d');
      assert.deepEqual(errors, []);
      await page.close();
    });
  } finally {
    await browser.close(); await srv.close();
  }
});
