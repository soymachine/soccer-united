// U8 front-end co-op flow: PLAY → ONLINE: CO-OP ROOM on the host, the #join link
// on the guest, the CO-OP team select (host: our team, guest: the CPU team), then
// both sides play on team 0 against the CPU. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { serve, launchChromium } from './helpers/browser.mjs';

test('online co-op: menus → co-op team select → both play on team 0 vs the CPU', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const port = 20000 + Math.floor(Math.random() * 20000);
  const bp = spawn(process.execPath, [fileURLToPath(new URL('../server/broker.mjs', import.meta.url)), '--port', String(port), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 700));
  const srv = await serve();
  const broker = encodeURIComponent(`ws://127.0.0.1:${port}/peerjs?key=peerjs`);
  const errors = [];
  try {
    const host = await browser.newPage({ viewport: { width: 640, height: 512 } });
    host.on('pageerror', (e) => errors.push(`host: ${e}`));
    await host.goto(`${srv.url}/index.html?seed=5&go=play&broker=${broker}`);
    await host.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
    // cup round: INTERNATIONAL CUP sits under VS CPU, so the item is found by its label, not by a count of DOWNs
    const label = await host.evaluate(() => { const g = __SU.game; for (let k = 0; k < 12 && g.menus.items()[g.menus.sel].label !== 'ONLINE: CO-OP ROOM'; k++) g.nav({ type: 'down' }); return g.menus.items()[g.menus.sel].label; });
    assert.equal(label, 'ONLINE: CO-OP ROOM');
    await host.evaluate(() => __SU.game.nav({ type: 'fire' }));
    await host.waitForFunction(() => __SU.game.menus.room.code, null, { timeout: 15000 });
    const code = await host.evaluate(() => __SU.game.menus.room.code);

    const guest = await browser.newPage({ viewport: { width: 640, height: 512 } });
    guest.on('pageerror', (e) => errors.push(`guest: ${e}`));
    await guest.goto(`${srv.url}/index.html?seed=6&broker=${broker}#join=${code}`);
    await guest.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'menu:teams', null, { timeout: 30000 });
    assert.equal(await guest.evaluate(() => !!__SU.game.menus.ts.online?.coop), true, 'the guest is in a co-op room');
    await guest.evaluate(() => { __SU.game.nav({ type: 'right' }); });                  // the guest picks the CPU team
    await host.evaluate(() => __SU.game.nav({ type: 'fire' }));
    await guest.evaluate(() => __SU.game.nav({ type: 'fire' }));
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
    await host.waitForFunction(() => { const s = __SU.game.match().state; return s.phase === 'play' && s.phaseT > 1; }, null, { timeout: 20000 });
    // the guest holds the stick right for a second: its player (team 0) moves
    const info = await host.evaluate(() => { const m = __SU.game.match(); return { humans: m.session.setup.humans, coop: m.session.config.coop }; });
    assert.deepEqual(info.humans, [{ team: 0 }, { team: 0 }]);
    assert.equal(info.coop, true);
    await guest.keyboard.down('ArrowRight'); await guest.waitForTimeout(1000); await guest.keyboard.up('ArrowRight');
    const st = await host.evaluate(() => { const s = __SU.game.match().state; return { c: [s.ctrlOf[0], s.ctrlOf[1]], t: [s.players[s.ctrlOf[0]].team, s.players[s.ctrlOf[1]].team] }; });
    assert.notEqual(st.c[0], st.c[1]);
    assert.deepEqual(st.t, [0, 0], 'both humans on team 0');
    const hum = await guest.evaluate(() => __SU.game.menus && __SU.game.match().session.team);
    assert.equal(hum, 0, 'the guest plays for team 0');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); bp.kill(); }
});
