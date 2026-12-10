// Front-end online flow (S7 menus × B3 rooms): two pages and the self-hosted
// broker (server/broker.mjs) on localhost. Host: PLAY → ONLINE: CREATE ROOM
// shows the code; guest opens index.html#join=CODE (the link the host shares);
// both reach team select, each side picks its own team (U7), both play the match.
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
    // U7: each side picks its own team: the guest moves the right panel, the host sees it
    await guest.evaluate(() => { __SU.game.nav({ type: 'right' }); __SU.game.nav({ type: 'right' }); });
    const gCode = await guest.evaluate(() => __SU.game.menus.ts && __SU.game.menus.list?.[__SU.game.menus.ts.idx[1]]?.code);
    await host.waitForFunction((c) => { const m = __SU.game.menus; return !c || m.list?.[m.ts.idx[1]]?.code === c; }, gCode, { timeout: 10000 });
    // the host cannot move the guest's panel
    const before = await host.evaluate(() => __SU.game.menus.ts.idx[1]);
    await host.evaluate(() => __SU.game.nav({ type: 'fire' }));          // host locks his team (left)
    await host.evaluate(() => __SU.game.nav({ type: 'right' }));         // ignored: locked, and never the guest's panel
    assert.equal(await host.evaluate(() => __SU.game.menus.ts.idx[1]), before);
    assert.equal(await host.evaluate(() => __SU.game.flow()), 'menu:teams', 'waits for the guest');
    await guest.evaluate(() => __SU.game.nav({ type: 'fire' }));         // guest locks → the host starts
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
    await host.waitForTimeout(1500);
    const ticks = await Promise.all([host, guest].map((p) => p.evaluate(() => __SU.game.match().state.tick)));
    assert.ok(ticks[0] > 30 && ticks[1] > 30, `both sides advance (${ticks})`);
    const teams = await Promise.all([host, guest].map((p) => p.evaluate(() => __SU.game.match().setup.teams.map((x) => x.code).join('-'))));
    assert.equal(teams[0], teams[1]);
    if (gCode) assert.equal(teams[0].split('-')[1], gCode, 'away = the guest\'s pick');
    // U7: online pause only at a dead ball; play resumes when both menus are closed
    await guest.evaluate(() => __SU.game.nav({ type: 'pause' }));
    const gf = await guest.evaluate(() => [__SU.game.flow(), __SU.game.match().state.phase]);
    if (gf[1] === 'play') assert.equal(gf[0], 'match:play', 'no pause menu during play (armed for the next stoppage)');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); bp.kill(); }
});
