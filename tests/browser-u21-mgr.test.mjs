// U21 B-MKT: the v2 manager screens in the real game (Chromium). A new career (Leeds, seed 7) →
// the v2 hub draws the UI layer (no page errors) → MARKET: NAME typed with the keyboard, a column
// sorted with the mouse, a bid by keyboard (FIRE → MAKE BID → modal → FIRE) and by mouse →
// a player shortlisted, saved, the career reloaded (CONTINUE CAREER) with the shortlist →
// FINANCES (legacy screen) from the rail → BACK → the v2 hub. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

test('U21 v2 manager: hub, market (keys + mouse), shortlist save/load, legacy screen from the rail', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${srv.url}/index.html?seed=7`);
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
    await page.evaluate(() => { try { localStorage.clear(); indexedDB.deleteDatabase('su-manager'); } catch { /* */ } });
    const wait = (ms = 150) => page.waitForTimeout(ms);
    const lay = await page.evaluate(() => ({ ...__SU.game.ui.layout }));
    const css = (ux, uy) => [(ux * lay.s + lay.x + lay.s / 2) / lay.dpr, (uy * lay.s + lay.y + lay.s / 2) / lay.dpr];
    const rect = (id) => page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 } : null; }, id);
    const click = async (id, fx = 0.5) => {
      const r = await rect(id); assert.ok(r, `region ${id}`);
      const [x, y] = css(Math.round(r.x0 + (r.x1 - r.x0) * fx), (r.y0 + r.y1) >> 1);
      await page.mouse.click(x, y); await wait();
    };
    const key = async (...ks) => { for (const k of ks) { await page.keyboard.press(k); await wait(60); } await wait(); };
    const screen = () => page.evaluate(() => __SU.game.menus.screen);
    const mk = () => page.evaluate(() => { const m = __SU.game.menus.mgr.v2ui().screens.market; return { ...m.state, total: m.search().total, first: m.rows()[0] }; });
    const fireItem = async (label) => {
      await page.evaluate((label) => { const its = __SU.game.menus.items(); __SU.game.menus.sel = its.findIndex((it) => it.label.startsWith(label)); __SU.game.nav({ type: 'fire' }); }, label);
      await wait(300);
    };

    // ---- a new career → the v2 hub ----
    await page.evaluate(() => __SU.game.menus.go('play'));
    await fireItem('MANAGER');
    await page.waitForFunction(() => !!__SU.game.menus.mgr.world && __SU.game.menus.items().some((it) => it.label === 'NEW CAREER'), null, { timeout: 30000 });
    await page.evaluate(() => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.menus.mgr.startCareer('eng-leeds'); } finally { Date.now = d; } });
    await wait(400);
    assert.equal(await screen(), 'mgrhub');
    const hub = await page.evaluate(() => {
      const L = __SU.game.ui.layer; let n = 0; for (let i = 0; i < L.px.length; i++) if (L.px[i]) n++;
      return { active: __SU.game.ui.active, used: n / L.px.length, redraws: __SU.game.ui.stats.redraws, legacyUsed: __SU.game.layer.used };
    });
    assert.ok(hub.active && hub.redraws > 0, 'the v2 hub is on');
    assert.ok(hub.used > 0.5, `UI layer drawn (${hub.used})`);
    assert.ok(await rect('hub:play'), 'PLAY MATCH');

    // ---- MARKET from the rail; NAME typed by keyboard ----
    await click('nav:market');
    assert.equal(await screen(), 'mgrmarket');
    const all = (await mk()).total;
    await click('mk:name');
    assert.equal(await page.evaluate(() => __SU.game.ui.runtime.textFocus), true);
    await page.keyboard.type('MAR', { delay: 40 }); await wait(200);
    let s = await mk();
    assert.equal(s.name, 'MAR');
    assert.ok(s.total > 0 && s.total < all, `name filter ${s.total} < ${all}`);
    await key('Backspace', 'Backspace', 'Backspace');
    s = await mk();
    assert.equal(s.name, '');
    await key('Escape');                                     // text box → the list
    assert.match(await page.evaluate(() => __SU.game.ui.runtime.focusId), /^mk:list:r:/);
    assert.equal(await screen(), 'mgrmarket');

    // ---- sort: click AGE (youngest first), then OVR back ----
    await click('mk:list:h:age');
    s = await mk();
    assert.deepEqual(s.sort, { key: 'age', dir: 1 });
    const ages = await page.evaluate(() => __SU.game.menus.mgr.v2ui().screens.market.rows().slice(0, 40).map((r) => r.age));
    assert.deepEqual(ages, [...ages].sort((a, b) => a - b));
    await click('mk:list:h:ovr');
    assert.deepEqual((await mk()).sort, { key: 'ovr', dir: -1 });

    // ---- a bid by keyboard: FIRE on the row → MAKE BID → modal → FIRE ----
    const pick = await page.evaluate(() => {
      const m = __SU.game.menus.mgr.v2ui().screens.market;
      const r = m.rows().filter((x) => x.block == null && !x.free && x.pos !== 'GK' && x.asking > 1e5 && x.asking < 1.5e6);
      if (r[0]) { m.select(r[0].id); __SU.game.ui.runtime.focus(`mk:list:r:${r[0].id}`); }
      return r.slice(0, 2).map((x) => x.id);
    });
    assert.equal(pick.length, 2);
    await wait();
    await key('Enter');
    assert.equal(await page.evaluate(() => __SU.game.ui.runtime.focusId), 'card:bid');
    await key('Enter', 'Enter');
    const a1 = await page.evaluate(() => __SU.game.menus.mgr.card?.msg || '');
    assert.ok(a1, 'an answer to the keyboard bid');
    // ---- and one by mouse (the second player): MAKE BID → BID in the modal ----
    await page.evaluate((id) => __SU.game.menus.mgr.v2ui().screens.market.select(id), pick[1]); await wait();
    await click('card:bid');
    const bids0 = await page.evaluate(() => (__SU.game.menus.mgr.card?.ts?.bidsLeft ?? null));
    await key('Enter');
    const a2 = await page.evaluate(() => __SU.game.menus.mgr.card?.msg || '');
    assert.ok(a2 && (a2 !== a1 || bids0 != null), `an answer to the mouse bid (${a2})`);

    // ---- shortlist (drag a row onto the strip), save, reload the career ----
    const rowId = await page.evaluate(() => __SU.game.menus.mgr.v2ui().screens.market.rows()[3].id);
    const r0 = await rect(`mk:list:r:${rowId}`), r1 = await rect('mk:short');
    const [fx, fy] = css(r0.x0 + 20, (r0.y0 + r0.y1) >> 1), [tx, ty] = css((r1.x0 + r1.x1) >> 1, (r1.y0 + r1.y1) >> 1);
    await page.mouse.move(fx, fy); await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(fx + (tx - fx) * i / 8, fy + (ty - fy) * i / 8); await wait(30); }
    await page.mouse.up(); await wait(300);
    const short = await page.evaluate(() => [...(__SU.game.menus.mgr.career.short || [])]);
    assert.ok(short.includes(rowId), `shortlisted by drag (${short})`);
    await wait(500);                                         // the store writes (IndexedDB)
    await page.evaluate(() => { __SU.game.menus.mgr.career = null; __SU.game.menus.go('play'); });
    await wait();
    await fireItem('MANAGER');
    await page.waitForFunction(() => __SU.game.menus.items().some((it) => it.label === 'CONTINUE CAREER'), null, { timeout: 10000 });
    await fireItem('CONTINUE CAREER');
    await wait(300);
    assert.deepEqual(await page.evaluate(() => [...(__SU.game.menus.mgr.career?.short || [])]), short, 'the shortlist came back');
    assert.equal(await screen(), 'mgrhub');
    assert.equal(await page.evaluate(() => __SU.game.ui.active), true);

    // ---- FINANCES (legacy) from the rail, BACK → the v2 hub ----
    await click('nav:finances');
    assert.equal(await screen(), 'mgrfin');
    await wait(200);
    const lg = await page.evaluate(() => ({ active: __SU.game.ui.active, used: __SU.game.layer.used }));
    assert.equal(lg.active, false, 'legacy screen: no v2 UI');
    assert.equal(lg.used, true, 'legacy screen drawn');
    await key('Escape');
    assert.equal(await screen(), 'mgrhub');
    assert.equal(await page.evaluate(() => __SU.game.ui.active), true);
    assert.deepEqual(errors, []);
    await page.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
