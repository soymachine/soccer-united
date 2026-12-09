// U7 online: two-sided pause menus (held only from a dead ball, resumed only
// when both sides closed their menu) and the team-select messages. Two
// Chromium pages, the self-hosted broker, real WebRTC on localhost.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';
import { bootRoomPage } from './helpers/room-page.mjs';
import { startBroker } from '../server/broker.mjs';

const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-features=WebRtcHideLocalIpsWithMdns'];

test('room (U7): team-select cursors travel; pause menus hold only at a dead ball and release when both close', { timeout: 120000 }, async (t) => {
  const browser = await launchChromium({ args: ARGS });
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  const br = await startBroker({ port: 0 });
  const errors = [];
  try {
    const ctx = await browser.newContext();
    const page = async () => {
      const p = await ctx.newPage();
      p.on('pageerror', (e) => errors.push(String(e)));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
      await bootRoomPage(p, srv.url);
      return p;
    };
    const H = await page(), G = await page();
    const roomOpts = { brokers: [br.url], iceServers: [] };
    const code = await H.evaluate(async (o) => {
      const r = await __R.room.createRoom({ ...o, T: __R.T, teams: __R.teams, name: 'Host' });
      __R.watch(r); __R.drive();
      __R.sel = []; r.on('teamsel', (s) => __R.sel.push(s));
      return r.code;
    }, roomOpts);
    await G.evaluate(async ([o, c]) => {
      const r = await __R.room.joinRoom(c, { ...o, T: __R.T, teams: __R.teams, name: 'Guest' });
      __R.watch(r); __R.drive();
      __R.sel = []; r.on('teamsel', (s) => __R.sel.push(s));
      r.teamSel({ code: 'ARG', kit: 'away', locked: true });
    }, [roomOpts, code]);
    await H.waitForFunction(() => __R.sel.length >= 1, null, { timeout: 10000 });
    const hs = await H.evaluate(() => __R.sel.at(-1));
    assert.deepEqual([hs.side, hs.code, hs.kit, hs.locked], [1, 'ARG', 'away', true]);
    await H.evaluate(() => __R.r.teamSel({ code: 'BRA', kit: 'home', locked: true }));
    await G.waitForFunction(() => __R.sel.length >= 1, null, { timeout: 10000 });
    assert.equal(await G.evaluate(() => __R.sel.at(-1).code), 'BRA');

    await H.evaluate(() => __R.r.start({ home: 'BRA', away: 'ARG', halfLength_s: 300, seed: 4 }));
    await G.waitForFunction(() => __R.r.session && __R.r.status === 'playing', null, { timeout: 10000 });
    await H.waitForFunction(() => __R.r.session.state.phase === 'play' && __R.r.session.state.phaseT > 1.5, null, { timeout: 20000 });

    // the guest opens its menu during play: no hold (pending until the next dead ball)
    await G.evaluate(() => __R.r.pause(true));
    await H.waitForFunction(() => __R.r.menu.guest === true, null, { timeout: 5000 });
    const t0 = await H.evaluate(() => __R.r.session.state.tick);
    await H.waitForTimeout(500);
    const live = await H.evaluate(() => ({ tick: __R.r.session.state.tick, held: __R.r.session.paused, pending: __R.r.menu.pending }));
    assert.ok(live.tick > t0 + 10 && !live.held && live.pending, `play goes on while the ball is live ${JSON.stringify(live)}`);

    // a dead ball (forced on the host): the pending pause holds at once
    await H.evaluate(() => { __R.r.session.state.phase = 'throw'; });
    await H.waitForFunction(() => __R.r.session.paused, null, { timeout: 5000 });
    await G.waitForFunction(() => __R.r.session.paused, null, { timeout: 5000 });
    // the host opens its menu too; the guest closes its menu: still held (host in menu)
    await H.evaluate(() => __R.r.pause(true));
    await G.evaluate(() => __R.r.pause(false));
    await H.waitForFunction(() => __R.r.menu.guest === false, null, { timeout: 5000 });
    const t1 = await H.evaluate(() => __R.r.session.state.tick);
    await H.waitForTimeout(400);
    assert.equal(await H.evaluate(() => __R.r.session.state.tick), t1, 'held while the host is in its menu');
    assert.ok(await G.evaluate(() => __R.r.session.paused && __R.r.menu.host === true), 'the guest sees the host in its menu');
    // the host closes its menu: released for both
    await H.evaluate(() => { __R.r.session.state.phase = 'play'; __R.r.pause(false); });
    await H.waitForFunction(() => !__R.r.session.paused, null, { timeout: 5000 });
    await G.waitForFunction(() => !__R.r.session.paused, null, { timeout: 5000 });
    const t2 = await H.evaluate(() => __R.r.session.state.tick);
    await H.waitForTimeout(400);
    assert.ok(await H.evaluate(() => __R.r.session.state.tick) > t2 + 10, 'play resumed');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); await br.close?.(); }
});
