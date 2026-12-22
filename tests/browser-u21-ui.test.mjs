// U21 (UI-U21.md §1, §7): the new UI layer in the browser. Boots the game scene, checks the ui
// pass is idle (no draw, no upload) without a v2 screen, shows the test v2 screen
// (scenes/uikit.js via __SU.game.ui.show), checks non-empty UI pixels (frame bar in ui:LO,
// dimmed pitch on the 16-step grid, undimmed HOLE), pointer events in UI px, then a match with
// the pass idle. Skips without Playwright. SU_SHOT_DIR=dir keeps the screenshots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

async function open(browser, url, vp = { width: 1280, height: 720 }, dpr = 1) {
  const page = await browser.newPage({ viewport: vp, deviceScaleFactor: dpr });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  // optional modules (game/ui/*.js of the parallel kit stream) may 404 while they do not exist
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
  return { page, errors };
}
/** Screenshot → RGB sampler (decoded in the page). */
async function pixels(page, pts) {
  const png = await page.screenshot();
  return page.evaluate(async ({ b64, pts }) => {
    const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
    const cv = new OffscreenCanvas(img.width, img.height); const g = cv.getContext('2d'); g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    return pts.map(([x, y]) => { const i = (y * img.width + x) * 4; return [d[i], d[i + 1], d[i + 2]]; });
  }, { b64: png.toString('base64'), pts });
}
const uiPass = (page) => page.evaluate(() => { const p = __SU.renderer?.getPass?.('ui'); return p ? { ...p.stats } : null; });

test('U21 UI layer: idle pass, test screen over the demo, pointer mapping, match unaffected', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const { page, errors } = await open(browser, `${srv.url}/index.html?seed=7`);
    assert.equal(await page.evaluate(() => __SU.error), null);
    await page.waitForTimeout(400);
    const lay = await page.evaluate(() => ({ ...__SU.game.ui.layout }));
    assert.deepEqual([lay.mode, lay.s, lay.uw, lay.uh], ['full', 2, 640, 360]);
    // 1. no v2 screen: the layer is unused and the pass draws / uploads nothing
    let st0 = await uiPass(page);
    assert.ok(st0, 'ui pass registered');
    await page.waitForTimeout(300);
    let st1 = await uiPass(page);
    assert.equal(st1.draws, 0); assert.equal(st1.uploads, 0);
    assert.ok(st1.skipped > st0.skipped);
    assert.equal(await page.evaluate(() => __SU.game.ui.active), false);
    assert.equal(await page.evaluate(() => __SU.game.flow()), 'menu:title');
    // 2. the test v2 screen
    await page.evaluate(() => __SU.game.ui.show('test'));
    await page.waitForTimeout(500);
    const info = await page.evaluate(() => ({ active: __SU.game.ui.active, used: __SU.game.ui.layer.used, dim: __SU.game.ui.layer.dim,
      palOk: __SU.game.ui.palOk, uiIdx: __SU.renderer.uiIdx, redraws: __SU.game.ui.stats.redraws }));
    assert.ok(info.active && info.used && info.dim && info.palOk);
    assert.deepEqual(info.uiIdx, [11, 12, 13, 14, 15, 16, 17, 18], 'U1, U2, ui:HI, ui:LO, then the four board colours (U67, menu renderers) after the base 11');
    assert.ok(info.redraws >= 1);
    const st2 = await uiPass(page);
    assert.ok(st2.draws > 0 && st2.uploads >= 1);
    assert.ok(st2.uploads <= info.redraws + 3, `uploads ${st2.uploads} follow the redraws ${info.redraws}`);
    // non-empty UI pixels: top bar (ui:LO), title text (white), dimmed pitch (12-bit grid, dark), HOLE (bright grass)
    const [bar, rail, dimmed, hole] = await pixels(page, [[600, 6], [40, 400], [1100, 600], [260, 440]]);
    assert.deepEqual(bar, [0, 32, 0], 'top bar = ui:LO');
    assert.deepEqual(rail, [0, 48, 0], 'rail = PANEL');
    assert.ok(dimmed.every((c) => c % 16 === 0 && c <= 120), `dimmed frame ${dimmed}`);
    assert.ok(hole[1] >= 128, `HOLE shows the undimmed pitch ${hole}`);
    if (process.env.SU_SHOT_DIR) await page.screenshot({ path: `${process.env.SU_SHOT_DIR}/u21_ui_test_1280x720.png` });
    // 3. pointer events arrive in UI px; the legacy title never sees them
    const ev0 = await page.evaluate(() => __SU.game.ui.stats.events);
    await page.mouse.move(400, 330);
    await page.waitForTimeout(150);
    await page.mouse.click(500, 320);
    await page.waitForTimeout(150);
    const ev1 = await page.evaluate(() => __SU.game.ui.stats.events);
    assert.ok(ev1 >= ev0 + 3, `events routed to the UI (${ev0} → ${ev1})`);
    assert.deepEqual(await page.evaluate(() => __SU.game.ui.point(400, 330)), [200, 165]);
    assert.equal(await page.evaluate(() => __SU.game.flow()), 'menu:title', 'the click did not reach the legacy title');
    // 4. hide: the layer is cleared and the pass idles again; the legacy title is back
    await page.evaluate(() => __SU.game.ui.hide());
    await page.waitForTimeout(300);
    const a = await uiPass(page); await page.waitForTimeout(300); const b = await uiPass(page);
    assert.equal(b.draws, a.draws, 'no ui draw once hidden');
    assert.equal(await page.evaluate(() => __SU.game.ui.layer.used || __SU.game.ui.layer.dim), false);
    assert.equal(await page.evaluate(() => __SU.game.layer.used), true, 'legacy menus draw again');
    assert.deepEqual(errors, []);
    await page.close();

    // 5. a match: the pass stays idle, the frame renders
    const m = await open(browser, `${srv.url}/index.html?seed=3&go=match&home=BRA&away=ARG`);
    await m.page.waitForFunction(() => __SU.game?.flow?.() === 'match:play', null, { timeout: 30000 });
    await m.page.waitForTimeout(800);
    const ms = await uiPass(m.page);
    assert.equal(ms.draws, 0); assert.equal(ms.uploads, 0); assert.ok(ms.skipped > 10);
    const px = await m.page.evaluate(() => { const a = __SU.renderer.readLowRes(); let n = 0; for (let i = 0; i < a.length; i += 4) if (a[i] || a[i + 1] || a[i + 2]) n++; return n / (a.length / 4); });
    assert.ok(px > 0.9, `match frame rendered (${px})`);
    assert.deepEqual(m.errors, []);
    await m.page.close();

    // 6. the dev scene, compact phone layout
    const k = await open(browser, `${srv.url}/index.html?scene=uikit&seed=1`, { width: 844, height: 390 }, 3);
    await k.page.waitForTimeout(500);
    const kl = await k.page.evaluate(() => ({ ...__SU.scene.layout, used: __SU.scene.layer.used }));
    assert.deepEqual([kl.mode, kl.s, kl.uw, kl.uh, kl.used], ['compact', 4, 633, 292, true]);
    const [kbar] = await pixels(k.page, [[1500, 10]]);
    assert.deepEqual(kbar, [0, 32, 0]);
    assert.deepEqual(k.errors, []);
    await k.page.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
