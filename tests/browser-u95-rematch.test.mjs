// U95 (owner: "I change the size from the pause and the pitch does not change"): OPTIONS says that it waits for the
// next match, and REMATCH is that next match: it takes the options of now and keeps teams, side and humans.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer, launchBrowser } from '../tools/qa/lib/harness.mjs';

test('pause options: the note, and REMATCH with the new options', { timeout: 90000 }, async () => {
  const srv = await startServer(), browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${srv.url}/index.html?seed=7`);
    await page.waitForFunction(() => window.__SU && window.__SU.ready && window.__SU.game?.startMatch, null, { polling: 50 });
    const info = () => page.evaluate(() => { const s = window.__SU.game.match().state, a = s.aux; return { pitch: a.pitch, sim: a.sim, half: a.halfLen, offside: window.__SU.game.match().setup.offside, tick: s.tick, home: window.__SU.game.match().setup.home, humans: s.ctrlOf.map((x) => x >= 0) }; });
    await page.evaluate(() => { const o = window.__SU.game.options; o.mode = 'arcade'; o.pitchSize = 'classic'; o.halfLength = 150; o.offside = true; return window.__SU.game.startMatch({ mode: 'cpu', home: 'ESP', away: 'ITA', humanSide: 0, offside: true }); });
    const a = await info(); assert.equal(a.pitch, 1);
    await page.waitForFunction(() => window.__SU.game.flow() === 'match:play' && window.__SU.game.match().state.tick > 30, null, { polling: 50 });
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__SU.game.menus.screen === 'pause', null, { polling: 50 });
    assert.equal(await page.evaluate(() => { const M = window.__SU.game.menus; M.go('options'); return M.nextNote; }), null, 'nothing changed, nothing said');
    const st = (n) => page.evaluate((k) => { window.__SU.loop.stepN(k); window.__SU.scene.render(1, 0); return window.__SU.game.menus.nextNote; }, n);
    await st(6);
    let note = null;
    for (let k = 0; k < 24 && note !== 'pitchSize'; k++) {   // down the list, every row one step forth (and back when it is not this one)
      await page.keyboard.press('ArrowRight'); note = await st(3); if (note === 'pitchSize') break;
      await page.keyboard.press('ArrowLeft'); await st(3); await page.keyboard.press('ArrowDown'); await st(3);
    }
    assert.equal(note, 'pitchSize', 'changed with the keys: OPTIONS says it waits');
    await page.evaluate(() => { const o = window.__SU.game.options; o.pitchSize = 'huge'; o.halfLength = 300; o.offside = false; });
    assert.equal((await info()).pitch, 1, 'this match keeps its pitch');
    await page.evaluate(() => window.__SU.game.actions('rematch'));
    await page.waitForFunction(() => window.__SU.game.match()?.state.aux.pitch === 1.95, null, { polling: 50, timeout: 20000 });
    const b = await info(); assert.equal(b.half, 300); assert.equal(!!b.offside, false); assert.equal(b.home, a.home); assert.deepEqual(b.humans, a.humans); assert.equal(b.sim, 0);
    await page.evaluate(() => { window.__SU.game.options.mode = 'simulation'; window.__SU.game.actions('rematch'); });
    await page.waitForFunction(() => window.__SU.game.match()?.state.aux.sim === 1, null, { polling: 50, timeout: 20000 });
    assert.deepEqual(errors, []);
  } finally { await browser.close(); srv.close?.(); }
});
