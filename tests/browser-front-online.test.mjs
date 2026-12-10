// Front-end online flow (S7 menus × B3 rooms): two pages and the self-hosted
// broker (server/broker.mjs) on localhost. Host: PLAY → ONLINE: CREATE ROOM
// shows the code; guest opens index.html#join=CODE (the link the host shares);
// both reach team select, the host picks and starts, both play the match.
// Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { serve, launchChromium } from './helpers/browser.mjs';

test('online: create room → #join=CODE link → team select → both sides play', async (t) => {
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
    await host.evaluate(() => { const g = __SU.game; while (g.menus.items()[g.menus.sel]?.label !== 'ONLINE: CREATE ROOM') g.nav({ type: 'down' }); g.nav({ type: 'fire' }); });   // by label (the PLAY menu grew: INTERNATIONAL CUP)
    assert.equal(await host.evaluate(() => __SU.game.flow()), 'menu:create');
    await host.waitForFunction(() => __SU.game.menus.room.code, null, { timeout: 15000 });
    const code = await host.evaluate(() => __SU.game.menus.room.code);
    assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ2-9]{5}$/);

    const guest = await browser.newPage({ viewport: { width: 640, height: 512 } });
    guest.on('pageerror', (e) => errors.push(`guest: ${e}`));
    await guest.goto(`${srv.url}/index.html?seed=6&broker=${broker}#join=${code}`);
    await guest.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'menu:teams', null, { timeout: 30000 });
    // the guest cannot pick (the host's room.start carries both teams)
    await guest.evaluate(() => __SU.game.nav({ type: 'right' }));
    assert.equal(await guest.evaluate(() => __SU.game.menus.ts.idx[1]), await host.evaluate(() => __SU.game.menus.ts.idx[1]));
    await host.evaluate(() => { __SU.game.nav({ type: 'fire' }); __SU.game.nav({ type: 'fire' }); });
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
    await host.waitForTimeout(1500);
    const ticks = await Promise.all([host, guest].map((p) => p.evaluate(() => __SU.game.match().state.tick)));
    assert.ok(ticks[0] > 30 && ticks[1] > 30, `both sides advance (${ticks})`);
    const teams = await Promise.all([host, guest].map((p) => p.evaluate(() => __SU.game.match().setup.teams.map((x) => x.code).join('-'))));
    assert.equal(teams[0], teams[1]);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); bp.kill(); }
});
