// U21 C: the second block of v2 manager screens in the real game (Chromium). MANAGER → the v2 entry
// → NEW CAREER (keyboard) → league pick → club pick (v2) → a career (Leeds, seed 7) → every
// migrated rail screen (CONTRACTS / FINANCES / BOARD / LEAGUE / RESULTS / NEWS) opens with the UI
// layer drawn → CONTRACTS: renew and release by keyboard → season over → NEXT SEASON asks first
// (CONTRACTS ENDING → LET THEM GO modal → ESC keeps the season, confirm → PRE-SEASON REPORT) →
// ?ui=legacy keeps the old screens. No page errors. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';

async function boot(browser, srv, query = '') {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${srv.url}/index.html?seed=7${query}`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
  await page.evaluate(() => { try { localStorage.clear(); indexedDB.deleteDatabase('su-manager'); } catch { /* */ } });
  const wait = (ms = 150) => page.waitForTimeout(ms);
  const fireItem = async (label) => {
    await page.evaluate((label) => { const its = __SU.game.menus.items(); __SU.game.menus.sel = its.findIndex((it) => it.label.startsWith(label)); __SU.game.nav({ type: 'fire' }); }, label);
    await wait(300);
  };
  return { page, errors, wait, fireItem };
}

test('U21 C: v2 entry / pick / rail screens / renew + release by keys / NEXT SEASON confirmation / ?ui=legacy', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const { page, errors, wait, fireItem } = await boot(browser, srv);
    const lay = await page.evaluate(() => ({ ...__SU.game.ui.layout }));
    const css = (ux, uy) => [(ux * lay.s + lay.x + lay.s / 2) / lay.dpr, (uy * lay.s + lay.y + lay.s / 2) / lay.dpr];
    const rect = (id) => page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 } : null; }, id);
    const click = async (id) => {
      const r = await rect(id); assert.ok(r, `region ${id}`);
      const [x, y] = css((r.x0 + r.x1) >> 1, (r.y0 + r.y1) >> 1);
      await page.mouse.click(x, y); await wait();
    };
    const key = async (...ks) => { for (const k of ks) { await page.keyboard.press(k); await wait(80); } await wait(); };
    const focus = async (id) => { await page.evaluate((id) => __SU.game.ui.runtime.focus(id), id); await page.evaluate(() => __SU.game.ui.redraw()); await wait(); };
    const screen = () => page.evaluate(() => __SU.game.menus.screen);
    const ui = () => page.evaluate(() => {
      const L = __SU.game.ui.layer; let n = 0; for (let i = 0; i < L.px.length; i++) if (L.px[i]) n++;
      return { active: __SU.game.ui.active, used: n / L.px.length, focus: __SU.game.ui.runtime?.focusId, modal: __SU.game.ui.runtime?.modalOpen };
    });

    // ---- MANAGER → the v2 entry; ENTER = NEW CAREER → league pick → club pick ----
    await page.evaluate(() => __SU.game.menus.go('play'));
    await fireItem('MANAGER');
    await page.waitForFunction(() => !!__SU.game.menus.mgr.world, null, { timeout: 30000 });
    await wait(300);
    assert.equal(await screen(), 'mgr');
    let u = await ui();
    assert.ok(u.active && u.used > 0.08, `v2 entry drawn (${u.used})`);
    assert.equal(u.focus, 'en:new');
    await key('Enter');
    assert.equal(await screen(), 'mgrleague');
    assert.ok((await ui()).active, 'v2 league pick');
    await key('Enter');                                        // the selected league's row → its clubs
    assert.equal(await screen(), 'mgrclub');
    u = await ui();
    assert.ok(u.active && u.used > 0.08, 'v2 club pick');
    assert.ok(await rect('cp:start'), 'START CAREER');
    await key('Escape');                                       // back to the leagues
    assert.equal(await screen(), 'mgrleague');
    await page.evaluate(() => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.menus.mgr.startCareer('eng-leeds'); } finally { Date.now = d; } });
    await wait(400);
    assert.equal(await screen(), 'mgrhub');
    await page.evaluate(() => { for (let i = 0; i < 6; i++) __SU.game.menus.mgr.simulate(); __SU.game.menus.mgr.hub(); });
    await wait(300);

    // ---- every migrated rail screen ----
    for (const [nav, scr, probe] of [['contracts', 'mgrcontracts', 'ct:list:h:name'], ['finances', 'mgrfin', 'fin:row:gate'], ['board', 'mgrboard', 'bd:conf'],
      ['league', 'mgrtable', 'lgtab:0'], ['results', 'mgrresults', 'rs:md:inc'], ['news', 'mgrnews', null]]) {
      await click(`nav:${nav}`);
      assert.equal(await screen(), scr, `rail ${nav}`);
      u = await ui();
      assert.ok(u.active && u.used > 0.08, `${scr}: v2 drawn (${u.used})`);
      if (probe) assert.ok(await rect(probe), `${scr}: ${probe}`);
    }
    // the league sub-tabs reach SCORERS
    await click('nav:league');
    await click('lgtab:2');
    assert.equal(await screen(), 'mgrscorers');

    // ---- CONTRACTS: renew by keyboard ----
    await click('nav:contracts');
    const pick = await page.evaluate(() => {
      const mg = __SU.game.menus.mgr, cr = mg.career, uc = cr.user.club;
      const sq = [...mg.world.playerById.values()].filter((p) => p.club === uc);
      const exp = sq.find((p) => (p.contract?.until ?? p.until) === cr.year + 1) || sq[3];
      const vic = sq.filter((p) => p.pos === 'MF' && p.id !== exp.id).pop();
      return { exp: exp.id, until: exp.contract?.until ?? exp.until, vic: vic.id, n: sq.length };
    });
    await focus(`ct:list:r:${pick.exp}`);
    await key('Enter');                                        // select
    await key('Enter');                                        // talk → MAKE OFFER focused
    assert.equal((await ui()).focus, 'ct:offer');
    await focus('ct:wage:inc'); await key('Enter');
    await focus('ct:offer'); await key('Enter');
    const msg = await page.evaluate(() => __SU.game.menus.mgr.offer?.msg || '');
    assert.match(msg, /^ACCEPTED/, msg);
    assert.ok(await page.evaluate((id) => { const p = __SU.game.menus.mgr.world.playerById.get(id); return p.contract?.until ?? p.until; }, pick.exp) > pick.until);

    // ---- release by keyboard: RELEASE → danger modal (CANCEL first) → ← → ENTER ----
    await focus(`ct:list:r:${pick.vic}`);
    await key('Enter');
    await focus('ct:release'); await key('Enter');
    assert.equal((await ui()).modal, true, 'the release modal');
    await key('ArrowLeft', 'Enter');
    assert.equal((await ui()).modal, false);
    const after = await page.evaluate((uc) => [...__SU.game.menus.mgr.world.playerById.values()].filter((p) => p.club === uc).length,
      await page.evaluate(() => __SU.game.menus.mgr.career.user.club));
    assert.equal(after, pick.n - 1, 'released');
    assert.equal(await screen(), 'mgrcontracts');

    // ---- season over → NEXT SEASON asks first ----
    await page.evaluate(() => { const mg = __SU.game.menus.mgr; for (let i = 0; i < 60 && !mg.career.finished; i++) mg.simulate(); mg.hub(); __SU.game.menus.go('mgrend'); });
    await wait(300);
    assert.equal(await screen(), 'mgrend');
    assert.ok((await ui()).active, 'v2 season summary');
    await focus('en:next'); await key('Enter');
    assert.equal(await screen(), 'mgrleave', 'expiring contracts: CONTRACTS ENDING first');
    assert.ok((await ui()).used > 0.08);
    await focus('lv:go'); await key('Enter');
    assert.equal((await ui()).modal, true, 'LET THEM GO asks');
    await key('Escape');
    assert.equal((await ui()).modal, false);
    assert.equal(await screen(), 'mgrleave');
    const season = await page.evaluate(() => __SU.game.menus.mgr.career.season);
    await key('Enter', 'ArrowLeft', 'Enter');
    assert.equal(await screen(), 'mgrreport');
    assert.notEqual(await page.evaluate(() => __SU.game.menus.mgr.career.season), season, 'a new season');
    u = await ui();
    assert.ok(u.active && u.used > 0.08, 'v2 pre-season report');
    await click('rp:continue');
    assert.equal(await screen(), 'mgrhub');
    assert.deepEqual(errors, []);
    await page.close();

    // ---- ?ui=legacy: the old screens ----
    const lg = await boot(browser, srv, '&ui=legacy');
    await lg.page.evaluate(() => __SU.game.menus.go('play'));
    await lg.fireItem('MANAGER');
    await lg.page.waitForFunction(() => !!__SU.game.menus.mgr.world, null, { timeout: 30000 });
    await lg.wait(300);
    assert.equal(await lg.page.evaluate(() => __SU.game.menus.screen), 'mgr');
    const old = await lg.page.evaluate(() => ({ active: __SU.game.ui.active, used: __SU.game.layer.used }));
    assert.deepEqual(old, { active: false, used: true }, 'legacy entry');
    await lg.page.evaluate(() => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.menus.mgr.startCareer('eng-leeds'); } finally { Date.now = d; } __SU.game.menus.mgr.openFinances?.(); });
    await lg.wait(300);
    await lg.page.evaluate(() => __SU.game.menus.go('mgrcontracts'));
    await lg.wait(200);
    assert.equal(await lg.page.evaluate(() => __SU.game.ui.active), false, 'legacy contracts');
    assert.deepEqual(lg.errors, []);
    await lg.page.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
