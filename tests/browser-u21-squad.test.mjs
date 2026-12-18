// U21 S: the v2 SQUAD / TACTIC screen in the browser. A friendly (1P vs CPU): the screen is the
// v2 one, a real mouse drag (list row → board token) swaps two starters, the TACTIC tab works,
// PLAY starts the match; PAUSE → TACTICS opens it again (APPLY / BACK); ?ui=legacy keeps the
// legacy screen. No page errors. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

async function open(browser, url) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
  const lay = await page.evaluate(() => ({ ...__SU.game.ui.layout }));
  const css = (ux, uy) => [(ux * lay.s + lay.x + lay.s / 2) / lay.dpr, (uy * lay.s + lay.y + lay.s / 2) / lay.dpr];
  const centre = async (id) => {
    const r = await page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? [r.x0, r.y0, r.x1, r.y1] : null; }, id);
    assert.ok(r, `region ${id} on screen`);
    return css((r[0] + r[2]) >> 1, (r[1] + r[3]) >> 1);
  };
  const click = async (id) => { const p = await centre(id); await page.mouse.click(p[0], p[1]); await page.waitForTimeout(150); };
  return { page, errors, centre, click };
}
/** title → PLAY → VS CPU → both teams READY → the SQUAD screen. */
async function toSquad(page, click) {
  await page.evaluate(() => __SU.game.menus.go('play'));
  await page.waitForTimeout(200);
  await page.evaluate(() => { const m = __SU.game.menus; m.sel = m.items().findIndex((it) => it.label === 'VS CPU'); __SU.game.nav({ type: 'fire' }); });
  await page.waitForFunction(() => __SU.game.menus.screen === 'teams', null, { timeout: 10000 });
  if (await page.evaluate(() => __SU.game.ui.active)) {
    await page.waitForTimeout(200);
    await click('tm:ready:0'); await page.waitForTimeout(1000); await click('tm:ready:1');
  } else {
    // legacy teams screen: lock P1, the CPU picks, confirm
    await page.evaluate(() => __SU.game.nav({ type: 'fire' })); await page.waitForTimeout(1000); await page.evaluate(() => __SU.game.nav({ type: 'fire' }));
  }
  await page.waitForFunction(() => __SU.game.flow() === 'menu:squad', null, { timeout: 15000 });
  await page.waitForTimeout(200);
}
const xi = (page) => page.evaluate(() => { const sq = __SU.game.menus.squad; return Array.from({ length: 11 }, (_, r) => sq.ops.playerAtRow(r).num); });

test('U21 S: v2 SQUAD in the browser: drag swap, tabs, PLAY, pause TACTICS, BACK', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const { page, errors, centre, click } = await open(browser, `${srv.url}/index.html?seed=7`);
    await toSquad(page, click);
    assert.equal(await page.evaluate(() => __SU.game.ui.active), true, 'the v2 squad screen is active');
    assert.ok(await page.evaluate(() => !!__SU.game.menus.squadV2));
    const a = await xi(page);
    // a real mouse drag: list row 3 → board token of row 5 (held over the target a few frames)
    const p = await centre(`sq:r:${a[3]}`), q = await centre(`sq:t:${a[5]}`);
    await page.mouse.move(p[0] - 20, p[1]); await page.mouse.down();
    for (let i = 1; i <= 6; i++) { await page.mouse.move(p[0] - 20 + ((q[0] - p[0] + 20) * i) / 6, p[1] + ((q[1] - p[1]) * i) / 6); await page.waitForTimeout(30); }
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => __SU.game.ui.runtime.dragMode), 'mouse');
    await page.mouse.up(); await page.waitForTimeout(150);
    const b = await xi(page);
    assert.equal(b[3], a[5]); assert.equal(b[5], a[3]);
    // TACTIC tab, then back to SQUAD
    await click('sq:pg:tactic');
    assert.equal(await page.evaluate(() => __SU.game.menus.squadV2.page), 'tactic');
    await click('sq:pg:squad');
    // PLAY → the match with the swapped line-up
    await click('sq:play');
    await page.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
    const nums = await page.evaluate(() => { const s = __SU.game.match().state; return s.players.slice(0, 11).map((p) => p.num); });
    const side = nums.includes(b[3]) ? nums : await page.evaluate(() => __SU.game.match().state.players.slice(11, 22).map((p) => p.num));
    assert.equal(side[3], b[3], 'the match uses the edited line-up');
    // PAUSE → TACTICS: the v2 screen again (pause opens on TACTIC); BACK → the pause menu
    await page.waitForFunction(() => { const s = __SU.game.match().state; return s.phase === 'play' && s.phaseT > 1; }, null, { timeout: 20000 });
    await page.evaluate(() => __SU.game.nav({ type: 'pause' }));
    await page.waitForFunction(() => __SU.game.flow() === 'match:pause', null, { timeout: 10000 });
    await page.evaluate(() => { const m = __SU.game.menus; m.sel = m.items().findIndex((it) => it.label.startsWith('TACTICS')); __SU.game.nav({ type: 'fire' }); });
    await page.waitForFunction(() => __SU.game.menus.screen === 'squad', null, { timeout: 10000 });
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => __SU.game.ui.active), true);
    assert.equal(await page.evaluate(() => __SU.game.menus.squadV2.page), 'tactic');
    await click('sq:back');
    await page.waitForFunction(() => __SU.game.menus.screen !== 'squad', null, { timeout: 10000 });
    assert.equal(await page.evaluate(() => __SU.game.flow()), 'match:pause');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});

test('U21 S: ?ui=legacy keeps the legacy SQUAD screen', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const { page, errors, click } = await open(browser, `${srv.url}/index.html?seed=7&ui=legacy`);
    await toSquad(page, click);
    assert.equal(await page.evaluate(() => __SU.game.ui.active), false, 'no v2 screen');
    assert.equal(await page.evaluate(() => __SU.game.menus.squadV2), null);
    await page.keyboard.press('KeyP');
    await page.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); }
});
