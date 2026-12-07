// B3/S8b-rooms: LIVE handshake against the free PeerJS cloud broker
// (wss://0.peerjs.com), from Chromium through the session's HTTPS proxy:
//   1. a guest OFFER for a code nobody hosts comes back EXPIRE → 'room-not-found';
//   2. createRoom registers sutd1-<CODE>-h (OPEN);
//   3. a second page joins through the cloud broker (local host candidates, no
//      STUN needed) and the match runs with consistent keyframe hashes.
// Only random ids and SDP/ICE go to the broker (no personal data).
// Skipped when SU_SKIP_LIVE=1, without Playwright, or when the broker is unreachable.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';
import { bootRoomPage } from './helpers/room-page.mjs';

test('live PeerJS cloud: OPEN, OFFER→EXPIRE for a missing room, full join', { timeout: 90000 }, async (t) => {
  if (process.env.SU_SKIP_LIVE === '1') return t.skip('SU_SKIP_LIVE=1');
  const proxyUrl = process.env.HTTPS_PROXY || process.env.https_proxy;
  const browser = await launchChromium({
    proxy: proxyUrl ? { server: proxyUrl, bypass: '127.0.0.1,localhost' } : undefined,
    args: ['--disable-features=WebRtcHideLocalIpsWithMdns'],
  });
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext();
    const H = await ctx.newPage(), G = await ctx.newPage();
    await bootRoomPage(H, srv.url); await bootRoomPage(G, srv.url);

    let t0 = Date.now();
    const miss = await G.evaluate(async () => {
      try { await __R.room.joinRoom(__R.room.randomCode(), { T: __R.T, teams: __R.teams, iceServers: [] }); return 'joined'; }
      catch (e) { return e.code; }
    });
    if (miss === 'broker-unreachable') return t.skip('0.peerjs.com unreachable from this network');
    assert.equal(miss, 'room-not-found');
    t.diagnostic(`OFFER→EXPIRE (incl. broker connect) ${Date.now() - t0} ms`);

    t0 = Date.now();
    const made = await H.evaluate(async () => {
      try {
        const r = await __R.room.createRoom({ T: __R.T, teams: __R.teams, iceServers: [] });
        __R.watch(r); r.on('ready', () => r.start({ home: 'BRA', away: 'SCO', seed: 11 })); __R.drive();
        return { code: r.code, url: r.brokerUrl };
      } catch (e) { return { err: e.code }; }
    });
    if (made.err === 'broker-unreachable') return t.skip('0.peerjs.com unreachable');
    assert.match(made.url, /0\.peerjs\.com/);
    t.diagnostic(`createRoom (OPEN) ${Date.now() - t0} ms, code ${made.code}`);

    t0 = Date.now();
    const joined = await G.evaluate(async (c) => {
      try { const r = await __R.room.joinRoom(c, { T: __R.T, teams: __R.teams, iceServers: [] }); __R.watch(r); __R.drive(); return 'ok'; }
      catch (e) { return e.code; }
    }, made.code);
    assert.equal(joined, 'ok');
    t.diagnostic(`joinRoom via cloud ${Date.now() - t0} ms`);
    await G.waitForTimeout(3000);
    const g = await G.evaluate(() => ({ status: __R.r.status, snaps: __R.r.session?.guest.stats.snapshots, hashes: __R.r.session?.hashes }));
    t.diagnostic(JSON.stringify(g));
    assert.equal(g.status, 'playing');
    assert.ok(g.snaps > 120);
    assert.ok(g.hashes.checks >= 4 && g.hashes.mismatches === 0);
    await H.evaluate(() => __R.r.close());
    await G.waitForFunction(() => __R.r.status === 'closed', null, { timeout: 5000 });
  } finally {
    await browser.close();
    await srv.close();
  }
});
