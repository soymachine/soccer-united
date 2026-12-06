// S6 sim in Chromium (B2/S6a-sim): the sim's input tape gives bit-identical
// state hashes in Chromium and Node, and ?scene=match boots, runs the sim and
// finishes a match at accelerated time without errors. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';
import { loadData, runSimTape } from './helpers/sim-harness.mjs';

test('sim tape hashes are identical in Chromium and Node; match scene plays to the end', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 512 }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${srv.url}/index.html?scene=match&seed=11&home=BRA&away=SCO&half=30`);
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 20000 });
    assert.equal(await page.evaluate(() => __SU.error), null);

    const inBrowser = await page.evaluate(async () => {
      const { makeTuning } = await import('/src/game/tuning.js');
      const { attachFormations } = await import('/src/game/teams.js');
      const { runSimTape } = await import('/tests/helpers/sim-tape.mjs');
      const get = (p) => fetch(p).then((r) => r.json());
      const raw = {};
      for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) raw[n] = await get(`/data/tuning/${n}.json`);
      const T = makeTuning(raw);
      attachFormations(T, await get('/data/formations.json'));
      return runSimTape(T, await get('/data/teams.json'), 1200, 100);
    });
    const { T, teams } = loadData();
    assert.deepEqual(inBrowser, runSimTape(T, teams, 1200, 100));

    await page.waitForTimeout(500);
    const r = await page.evaluate(() => {
      const m = __SU.match, t0 = m.state.tick;
      m.stepN(30000);
      return { t0, tick: m.state.tick, phase: m.state.phase, score: m.state.score, kicks: m.events.kick || 0, cam: __SU.scene.view.camPx };
    });
    assert.ok(r.t0 > 0, 'the loop steps the sim');
    assert.equal(r.phase, 'end');
    assert.ok(r.kicks > 10);
    await page.waitForTimeout(100);
    assert.equal(await page.evaluate(() => __SU.error), null);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await srv.close?.();
  }
});
