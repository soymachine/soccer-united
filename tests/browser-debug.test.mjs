// DEBUG SETTINGS in the browser (headless Chromium; skipped without Playwright):
// index.html?debug=true → PLAY → DEBUG, every page drawn (screenshots into SU_SHOT_DIR when set),
// a slider changes T live, the pause menu reaches DEBUG during a match and the running sim picks
// a change up, EXPORT gives the JSON (clipboard, .json download, text box), IMPORT applies a
// pasted patch, the values persist across a reload, and without ?debug there is no DEBUG item
// and the saved overrides do nothing.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launchChromium } from './helpers/browser.mjs';

const SHOTS = process.env.SU_SHOT_DIR || null;

async function boot(ctx, url) {
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error) && window.__SU.game, null, { timeout: 30000, polling: 50 });
  return { page, errors };
}
const nav = (page, ev) => page.evaluate((e) => __SU.game.nav(e), ev);
const ticks = (page, n) => page.evaluate((k) => new Promise((res) => { const t0 = __SU.loop?.tick ?? 0; const f = () => ((__SU.loop?.tick ?? 0) - t0 >= k ? res() : requestAnimationFrame(f)); f(); }), n);
const shot = async (page, name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: `${SHOTS}/${name}.png` }); } };
async function selectItem(page, label) {
  const labels = await page.evaluate(() => __SU.game.menus.items().map((i) => i.label));
  const i = labels.indexOf(label);
  assert.ok(i >= 0, `${label} in ${labels}`);
  await page.evaluate((k) => { __SU.game.menus.sel = k; }, i);
  await nav(page, { type: 'fire' });
}

test('debug menu: pages, live change, pause access, export / import, persistence; nothing without ?debug', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 512 }, deviceScaleFactor: 1, acceptDownloads: true });
    await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: srv.url });
    const { page, errors } = await boot(ctx, `${srv.url}/index.html?debug=true&seed=7`);
    await page.evaluate(() => localStorage.removeItem('su.debugTune'));
    await nav(page, { type: 'fire' });                       // title → PLAY
    await selectItem(page, 'DEBUG');
    assert.equal(await page.evaluate(() => __SU.game.flow()), 'menu:debug');
    // every page drawn
    const n = await page.evaluate(() => __SU.debugTune.rows && 7);
    for (let p = 0; p < n; p++) {
      await page.evaluate((k) => { __SU.debugTune.setPage(k); __SU.debugTune.sel = 2; }, p);
      await ticks(page, 3);
      const used = await page.evaluate(() => __SU.game.layer.used);
      assert.ok(used, `page ${p} drew into the HUD layer`);
      await shot(page, `debug-page${p + 1}-${await page.evaluate(() => __SU.debugTune.tune && ['players', 'shoot', 'tackles', 'keepers', 'cpu', 'ball', 'match'][__SU.debugTune.page])}`);
    }
    // PLAYERS: RUN SPEED BASE +4 steps (0.05) → T changes at once
    await page.evaluate(() => { __SU.debugTune.setPage(0); __SU.debugTune.sel = 0; });
    await nav(page, { type: 'down' });
    for (let k = 0; k < 4; k++) await nav(page, { type: 'right' });
    assert.equal(await page.evaluate(() => __SU.T.gameplay.player.topSpeed_mps), 11.25);
    // a match: pause → DEBUG → BALL GRAVITY 14 → the running sim's ball params follow
    await page.evaluate(() => __SU.game.startMatch({}));
    await ticks(page, 30);
    await nav(page, { type: 'pause' });
    assert.equal(await page.evaluate(() => __SU.game.flow()), 'match:pause');
    await shot(page, 'debug-pause-menu');
    await selectItem(page, 'DEBUG');
    assert.equal(await page.evaluate(() => __SU.game.flow()), 'match:pause');
    assert.equal(await page.evaluate(() => __SU.game.menus.screen), 'debug');
    await page.evaluate(() => { __SU.debugTune.setPage(5); __SU.debugTune.sel = 2; });   // BALL: row 1 = multipliers link, 2 = GRAVITY
    for (let k = 0; k < 10; k++) await nav(page, { type: 'right' });
    assert.equal(await page.evaluate(() => __SU.T.gameplay.ball.gravity_mps2), 14);
    await ticks(page, 2);
    assert.equal(await page.evaluate(() => __SU.game.match().sim.BP.g), 14, 'sim ball params retuned');
    await shot(page, 'debug-in-match-ball');
    // EXPORT (button row): clipboard + download + text box
    const rowsN = await page.evaluate(() => __SU.debugTune.rows().length);
    const dl = page.waitForEvent('download', { timeout: 10000 });
    await page.evaluate((k) => { __SU.debugTune.sel = k; }, rowsN - 3);   // RESET PAGE, RESET ALL, EXPORT, IMPORT, BACK
    await nav(page, { type: 'fire' });
    const download = await dl;
    assert.match(download.suggestedFilename(), /^su-tune-\d{8}-\d{4}\.json$/);
    const fileJson = JSON.parse(fs.readFileSync(await download.path(), 'utf8'));
    const boxText = await page.evaluate(() => document.querySelector('#su-debug-overlay textarea').value);
    const ex = JSON.parse(boxText);
    assert.equal(ex.format, 'soccer-united-tune');
    assert.equal(ex.changes, 2);
    assert.deepEqual(ex.gameplay, { ball: { gravity_mps2: 14 }, player: { topSpeed_mps: 11.25 } });
    assert.deepEqual(fileJson.gameplay, ex.gameplay);
    await ticks(page, 2);
    const clip = await page.evaluate(() => navigator.clipboard.readText().catch(() => null));
    if (clip != null) assert.deepEqual(JSON.parse(clip).gameplay, ex.gameplay);
    await shot(page, 'debug-export-overlay');
    await page.click('#su-debug-overlay button[data-act="close"]');
    assert.equal(await page.evaluate(() => !!document.querySelector('#su-debug-overlay')), false);
    // RESET ALL, then IMPORT the exported text through the overlay
    await page.evaluate((k) => { __SU.debugTune.sel = k; }, rowsN - 4);
    await nav(page, { type: 'fire' });
    assert.equal(await page.evaluate(() => __SU.T.gameplay.player.topSpeed_mps), 11.05);
    await page.evaluate((k) => { __SU.debugTune.sel = k; }, rowsN - 2);
    await nav(page, { type: 'fire' });
    await page.fill('#su-debug-overlay textarea', boxText);
    await page.click('#su-debug-overlay button[data-act="apply"]');
    assert.equal(await page.evaluate(() => __SU.T.gameplay.player.topSpeed_mps), 11.25);
    assert.equal(await page.evaluate(() => __SU.T.gameplay.ball.gravity_mps2), 14);
    // back to the pause menu, resume
    await nav(page, { type: 'back' });
    assert.equal(await page.evaluate(() => __SU.game.menus.screen), 'pause');
    await nav(page, { type: 'pause' });
    assert.equal(await page.evaluate(() => __SU.game.flow()), 'match:play');
    assert.deepEqual(errors, []);
    await page.close();

    // reload with ?debug: the saved overrides apply at boot
    const b = await boot(ctx, `${srv.url}/index.html?debug=1&seed=7`);
    assert.equal(await b.page.evaluate(() => __SU.T.gameplay.player.topSpeed_mps), 11.25);
    await b.page.close();
    // without ?debug: no DEBUG item, shipped tuning even with su.debugTune saved
    const c = await boot(ctx, `${srv.url}/index.html?seed=7`);
    assert.ok(await c.page.evaluate(() => !!localStorage.getItem('su.debugTune')));
    assert.equal(await c.page.evaluate(() => __SU.T.gameplay.player.topSpeed_mps), 11.05);
    assert.equal(await c.page.evaluate(() => __SU.T.gameplay.ball.gravity_mps2), 13);
    await nav(c.page, { type: 'fire' });
    const labels = await c.page.evaluate(() => __SU.game.menus.items().map((i) => i.label));
    assert.ok(!labels.includes('DEBUG'), String(labels));
    assert.equal(await c.page.evaluate(() => __SU.debugTune), undefined);
    assert.deepEqual(c.errors, []);
    await c.page.evaluate(() => localStorage.removeItem('su.debugTune'));
    await ctx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
