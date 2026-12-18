// U21 G2: the v2 INTERNATIONAL CUP screens and the v2 TEAM EDITOR in the real game (Chromium).
// PLAY → INTERNATIONAL CUP (v2 mode cards, keys) → nation pick (v2 table: click a row, ENTER picks)
// → draw → hub (UI layer drawn, PLAY MATCH focused) → SIMULATE by mouse → results → rail GROUPS /
// BRACKET → ESC back to PLAY; TEAM EDITOR v2 (list → import page, URL text box takes typed text,
// ESC back); ?ui=legacy keeps the legacy cup + editor. No page errors. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

async function boot(browser, srv, query = '') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${srv.url}/index.html?seed=5${query}`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } });
  return { page, errors, wait: (ms = 160) => page.waitForTimeout(ms) };
}

test('U21 G2: v2 cup flow (keys + mouse), rail screens, team editor import page, ?ui=legacy', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const { page, errors, wait } = await boot(browser, srv);
    const lay = await page.evaluate(() => ({ ...__SU.game.ui.layout }));
    const css = (ux, uy) => [(ux * lay.s + lay.x + lay.s / 2) / lay.dpr, (uy * lay.s + lay.y + lay.s / 2) / lay.dpr];
    const rect = (id) => page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 } : null; }, id);
    const click = async (id) => {
      const r = await rect(id); assert.ok(r, `region ${id}`);
      const [x, y] = css((r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1);
      await page.mouse.click(x, y); await wait();
    };
    const key = async (...ks) => { for (const k of ks) { await page.keyboard.press(k); await wait(80); } await wait(); };
    const screen = () => page.evaluate(() => __SU.game.menus.screen);
    const ui = () => page.evaluate(() => {
      const L = __SU.game.ui.layer; let n = 0; for (let i = 0; i < L.px.length; i++) if (L.px[i]) n++;
      return { active: __SU.game.ui.active, used: n / L.px.length, focus: __SU.game.ui.runtime?.focusId ?? null, modal: !!__SU.game.ui.runtime?.modalOpen };
    });

    // ---- PLAY → INTERNATIONAL CUP: the v2 mode cards (keys) ----
    await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.cup.open(); });
    await wait(300);
    assert.equal(await screen(), 'cupmode');
    let u = await ui();
    assert.ok(u.active && u.used > 0.05, `v2 mode screen drawn (${u.used})`);
    await page.evaluate(() => __SU.game.ui.runtime.focus('mode:1'));
    await wait();
    await key('Enter');
    assert.equal(await screen(), 'cupteam');
    await wait(250);
    u = await ui();
    assert.ok(u.active && u.used > 0.12, `v2 nation pick drawn (${u.used})`);

    // ---- nation pick: click a row selects, ENTER picks it ----
    await click('pick:list:r:GER');
    assert.equal(await page.evaluate(() => __SU.game.ui.runtime.focusId), 'pick:list:r:GER');
    await key('Enter');
    assert.equal(await screen(), 'cupdraw');
    assert.equal(await page.evaluate(() => __SU.game.menus.cup.cup.user), 'GER');
    await wait(250);
    await click('draw:continue');
    assert.equal(await screen(), 'cuphub');
    await wait(250);
    u = await ui();
    assert.ok(u.active && u.used > 0.2, `v2 hub drawn (${u.used})`);
    assert.equal(u.focus, 'cup:play', 'PLAY MATCH has the focus');

    // ---- SIMULATE (mouse) → results → CONTINUE → hub; rail GROUPS / BRACKET ----
    await click('cup:sim');
    assert.equal(await screen(), 'cupresults');
    assert.equal(await page.evaluate(() => __SU.game.menus.cup.cup.cur), 1);
    await wait(250);
    assert.ok((await ui()).active);
    await click('res:continue');
    assert.equal(await screen(), 'cuphub');
    await wait(250);
    await click('nav:cupgroups');
    assert.equal(await screen(), 'cupgroups');
    await wait(250);
    await click('nav:cupbracket');
    assert.equal(await screen(), 'cupbracket');
    await wait(250);
    assert.ok((await ui()).used > 0.2, 'bracket drawn');
    // ESC: back to the hub, again: PLAY (the cup is saved)
    await key('Escape');
    assert.equal(await screen(), 'cuphub');
    await key('Escape');
    assert.equal(await screen(), 'play');
    assert.ok(await page.evaluate(() => !!localStorage.getItem('su.cup.v1')), 'cup saved');

    // ---- TEAM EDITOR v2: list → import page → type into the URL box → ESC ----
    await page.evaluate(() => __SU.game.menus.go('editor'));
    await wait(300);
    assert.equal(await screen(), 'editor');
    u = await ui();
    assert.ok(u.active && u.used > 0.1, `v2 editor list drawn (${u.used})`);
    await click('ed:import');
    assert.equal(await page.evaluate(() => __SU.game.menus.editor.mode), 'import');
    await click('ed:url');
    await wait(200);
    await page.keyboard.type('Italy national team', { delay: 20 });
    await wait(200);
    assert.equal(await page.evaluate(() => __SU.game.menus.editor.imp.url), 'Italy national team');
    await key('Escape');                 // the text box lets go
    if ((await page.evaluate(() => __SU.game.menus.editor.mode)) === 'import') await key('Escape');
    assert.equal(await page.evaluate(() => __SU.game.menus.editor.mode), 'list');
    assert.deepEqual(errors, []);
    await page.close();

    // ---- ?ui=legacy: the legacy cup + editor ----
    const lg = await boot(browser, srv, '&ui=legacy');
    await lg.page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.cup.open(); });
    await lg.wait(300);
    assert.equal(await lg.page.evaluate(() => __SU.game.menus.screen), 'cupmode');
    assert.equal(await lg.page.evaluate(() => __SU.game.ui.active), false, 'legacy cup');
    await lg.page.evaluate(() => __SU.game.menus.go('editor'));
    await lg.wait(200);
    assert.equal(await lg.page.evaluate(() => __SU.game.ui.active), false, 'legacy editor');
    assert.deepEqual(lg.errors, []);
  } finally { await browser.close(); await srv.close(); }
});
