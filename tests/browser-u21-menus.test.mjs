// U21 G1: the v2 general menus in the real game (Chromium): PLAY → OPTIONS (UI SIZE switched live
// with the mouse: the UI layout mode follows, then back to AUTO) → CONTROLS (a key captured) →
// team select vs CPU with the real kit figures (two HUD zoom windows behind HOLE) → READY / CHANGE
// by mouse → ?ui=legacy keeps the 320×256 screens. No page errors. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

test('U21 v2 menus: play, options (UI SIZE live), controls capture, team-select figures, legacy fallback', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error' && !/signal|WebSocket|net::/i.test(m.text())) errors.push(m.text()); });
    await page.goto(`${srv.url}/index.html?seed=7`);
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
    await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } });
    const wait = (ms = 150) => page.waitForTimeout(ms);
    const lay = () => page.evaluate(() => ({ ...__SU.game.ui.layout }));
    const rect = (id) => page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 } : null; }, id);
    const click = async (id) => {
      const r = await rect(id); assert.ok(r, `region ${id}`);
      const l = await lay();
      const ux = (r.x0 + r.x1) >> 1, uy = (r.y0 + r.y1) >> 1;
      await page.mouse.click((ux * l.s + l.x + l.s / 2) / l.dpr, (uy * l.s + l.y + l.s / 2) / l.dpr); await wait();
    };
    const state = () => page.evaluate(() => ({ s: __SU.game.menus.screen, v2: __SU.game.ui.active }));

    await page.evaluate(() => __SU.game.menus.go('play')); await wait(300);
    assert.deepEqual(await state(), { s: 'play', v2: true });
    // the legacy compat path (m.sel + FIRE) still opens an entry
    await page.evaluate(() => { const m = __SU.game.menus; m.sel = m.items().findIndex((it) => it.label === 'OPTIONS'); __SU.game.nav({ type: 'fire' }); });
    await wait(300);
    assert.deepEqual(await state(), { s: 'options', v2: true });
    // UI SIZE: AUTO → FULL → COMPACT (layout follows live) → AUTO
    assert.equal((await lay()).mode, 'full');
    await click('op:uiSize:inc'); await click('op:uiSize:inc'); await wait(250);
    assert.equal(await page.evaluate(() => __SU.game.menus.options?.uiSize ?? JSON.parse(localStorage.getItem('su.options') || '{}').uiSize), 'compact');
    assert.equal((await lay()).mode, 'compact');
    await click('op:uiSize:inc'); await wait(250);
    assert.equal((await lay()).mode, 'full');
    // CONTROLS: a key cell captures the next key
    await click('op:controls');
    assert.deepEqual(await state(), { s: 'controls', v2: true });
    await click('ct:shoot:0');
    await page.keyboard.press('KeyQ'); await wait(250);
    const kb = await page.evaluate(() => JSON.parse(localStorage.getItem('su.keys') || 'null'));
    assert.ok(kb && JSON.stringify(kb).includes('KeyQ'), `rebound: ${JSON.stringify(kb)}`);
    // team select vs CPU: two zoom windows (the real figures) behind the v2 screen
    // bridge: go() + FIRE in the same frame reach the new screen (not the controls regions still committed)
    await page.evaluate(() => { const m = __SU.game.menus; m.go('play'); m.sel = m.items().findIndex((it) => it.label === 'VS CPU'); __SU.game.nav({ type: 'fire' }); });
    await wait(600);
    assert.deepEqual(await state(), { s: 'teams', v2: true });
    const z = await page.evaluate(() => ({ n: __SU.game.layer.zoomN, k: [__SU.game.layer.zoom[6], __SU.game.layer.zoom[13]] }));
    assert.equal(z.n, 2); assert.ok(z.k[0] >= 1 && z.k[1] >= 1);
    await click('tm:ready:0');
    assert.equal(await page.evaluate(() => __SU.game.menus.ts.locked[0]), true);
    await click('tm:chg:0');
    assert.equal(await page.evaluate(() => __SU.game.menus.ts.locked[0]), false);
    // JOIN: the code box raises full text entry (D-U21-G1: v2 text boxes default to { full: true })
    await page.evaluate(() => { const inp = __SU.game.input, orig = inp.textEntry; window.__te = []; inp.textEntry = function (on, o) { window.__te.push([on, !!o?.full]); return orig.call(this, on, o); }; });
    await page.evaluate(() => { const m = __SU.game.menus; m.go('play'); m.go('join'); });
    await wait(250);
    await click('oj:code'); await wait(200);
    assert.ok((await page.evaluate(() => window.__te)).some(([on, full]) => on && full), JSON.stringify(await page.evaluate(() => window.__te)));
    await page.keyboard.type('k7', { delay: 40 }); await wait(150);
    assert.equal(await page.evaluate(() => [...__SU.game.menus.room.entry].join('')), 'K7');
    assert.deepEqual(errors, []);

    // ?ui=legacy: the 320×256 screens
    await page.goto(`${srv.url}/index.html?seed=7&ui=legacy`);
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
    await page.evaluate(() => __SU.game.menus.go('options')); await wait(300);
    assert.deepEqual(await state(), { s: 'options', v2: false });
    assert.ok(!(await page.evaluate(() => __SU.game.menus.items().some((it) => /UI SIZE/.test(it.label)))));
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await srv.close();
  }
});
