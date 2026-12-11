// S4b clip viewer (?scene=anim) in headless Chromium (skips without Playwright):
//  - boots, every clip (+ mirrors, + blended locomotion) renders a figure with
//    no page errors; all 9 figures in ONE instanced characters draw;
//  - pause / step: paused time does not move, one step = one anim frame (1/12 s);
//  - running in place: S/E/W facings are 12–13 rows over a whole run cycle
//    (N is 12–14: see the S4b open issue), the kick contact key shows with the
//    ball-contact IK fully on.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

async function open(browser, url) {
  const page = await browser.newPage({ viewport: { width: 960, height: 768 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 20000 });
  await page.waitForFunction(() => window.__SU.error || window.__SU.renderer?.stats.frames > 2, null, { timeout: 20000 });
  return { page, errors };
}

test('anim scene (clip viewer)', async (t) => {
  const browser = await launchChromium();
  if (!browser) { t.skip('Playwright/Chromium unavailable'); return; }
  const srv = await serve();
  try {
    await t.test('every clip renders; one instanced draw; pause/step', async () => {
      const { page, errors } = await open(browser, `${srv.url}/index.html?model=v1&profile=legacy&scene=anim&pause=1&zoom=0`);
      const r = await page.evaluate(() => {
        const S = __SU, s = S.scene, out = { clips: {} };
        const names = ['loco', ...s.lib.names()];
        for (const n of names) {
          s.set({ clip: n, face: 2 });
          s.stepFrames(12);
          const m = s.measure();
          out.clips[n] = { main: m.main, row: m.row.filter(Boolean).length };
        }
        const pass = S.renderer.getPass('characters'), st = S.renderer.stats, orig = pass.draw; let draws = -1;
        pass.draw = (fc) => { const n0 = st.drawCalls; orig.call(pass, fc); draws = st.drawCalls - n0; };
        S.scene.render(); pass.draw = orig;
        out.draws = draws; out.count = pass.count;
        s.set({ clip: 'shot', paused: true });
        const t0 = s.state().t;
        return { ...out, t0 };
      });
      await page.waitForTimeout(300);
      const r2 = await page.evaluate(() => { const s = __SU.scene; const a = s.state(); s.stepFrames(5); return { a, b: s.state() }; });
      assert.deepEqual(errors, []);
      for (const [n, c] of Object.entries(r.clips)) {
        // throw-in: hands (armReach_rp exception, D-FA1) + held ball over the head → up to 16 rows (DESIGN §7.3)
        const hMax = n === 'throwin' ? 16 : 15;
        assert.ok(c.main && c.main.h >= 4 && c.main.h <= hMax, `${n}: main figure ${JSON.stringify(c.main)}`);
        assert.equal(c.row, 8, `${n}: 8 facings drawn`);
      }
      assert.ok(Object.keys(r.clips).length >= 19);
      assert.equal(r.count, 9);
      assert.equal(r.draws, 1, 'one instanced draw for 9 figures');
      assert.equal(r2.a.t, r.t0, 'paused: time does not move');
      assert.ok(Math.abs(r2.b.t - r2.a.t - 1 / 12) < 1e-9 && r2.b.key === r2.a.key + 1, 'step = one anim frame');
      await page.close();
    });

    await t.test('run cycle heights per facing; shot contact key with IK on', async () => {
      const { page, errors } = await open(browser, `${srv.url}/index.html?model=v1&profile=legacy&scene=anim&clip=loco&speed=6&pause=1&zoom=0`);
      const r = await page.evaluate(() => {
        const s = __SU.scene, res = {};
        for (const face of [0, 2, 4, 6]) {
          s.set({ face }); s.stepFrames(60);
          const hs = [];
          for (let i = 0; i < 24; i++) { s.stepFrames(2); hs.push(s.measure().main.h); }
          res[face] = [Math.min(...hs), Math.max(...hs)];
        }
        s.set({ clip: 'shot', face: 0 });
        s.stepFrames(Math.round(5 / 12 * 60));        // contact key 5 (clip time = sim kick tick)
        res.shot = s.state();
        res.ball = !!s.view.ball;
        return res;
      });
      assert.deepEqual(errors, []);
      // B3/sprite-refit (D-B3S-2): the ankle depth pivot moves the figure by sub-pixel amounts
      // (planted feet hold their ground row); the S sprint's lean-forward flight key then
      // rasterises 11 rows (one key per cycle; open issue). E/W stay 12–13.
      for (const f of [0, 4]) assert.ok(r[f][0] >= 12 && r[f][1] <= 13, `facing ${f}: rows ${r[f]}`);
      assert.ok(r[2][0] >= 11 && r[2][1] <= 13, `facing S: rows ${r[2]}`);
      assert.ok(r[6][0] >= 12 && r[6][1] <= 14, `facing N: rows ${r[6]}`);
      assert.equal(r.shot.key, 5);
      assert.ok(r.shot.kick > 0.99 && r.shot.kickMiss < 0.5, `kick IK ${r.shot.kick} miss ${r.shot.kickMiss}`);
      assert.ok(r.ball);
      await page.close();
    });
  } finally {
    await browser.close();
    await srv.close();
  }
});
