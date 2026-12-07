// B3/S8b-rooms acceptance (SYNTHESIS §8 S8b): two Chromium pages + the local
// broker (server/broker.mjs) + real WebRTC DataChannels:
//   create → join → 60 s of play (60 Hz, scripted sticks) → kill the guest tab →
//   the host pauses → a new tab rejoins (token from localStorage) → 3-2-1 → play,
// with the host state hash == the guest's decoded keyframe hash at every keyframe.
// Also: a stranger gets 'room-full', a missing code 'room-not-found', clean close.
// SU_ROOMS_PLAY_S shortens the play phase for local iteration (default 60).
// Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';
import { bootRoomPage } from './helpers/room-page.mjs';
import { startBroker } from '../server/broker.mjs';

const PLAY_S = Number(process.env.SU_ROOMS_PLAY_S ?? 60);
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-features=WebRtcHideLocalIpsWithMdns'];   // plain host candidates between two local pages

const info = (p) => p.evaluate(() => {
  const r = __R.r, s = r?.session;
  return {
    status: r?.status, rtt: r?.rtt, frames: __R.frames,
    tick: s ? (s.role === 'host' ? s.state.tick : s.guest.tick) : -1,
    snaps: s?.guest?.stats.snapshots, keyframes: s?.guest?.stats.keyframes, hashes: s?.hashes && { ...s.hashes },
    hostStats: s?.host && { ticks: s.host.stats.ticks, rises: s.host.stats.guestRises, pausedTicks: s.host.stats.pausedTicks, resyncs: s.host.stats.resyncs },
    guestStats: s?.guest && { presses: s.guest.stats.presses, maxErr: s.guest.stats.maxErr, snapsLate: s.guest.stats.snapshotsLate },
    events: __R.log.map((x) => x[0] + ':' + (x[1]?.status ?? x[1]?.state ?? x[1]?.reason ?? '')),
  };
});

test('rooms: create → join → 60 s play → kill guest → rejoin, hashes consistent', { timeout: 240000 }, async (t) => {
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

    // ---- create + join ----
    let t0 = Date.now();
    const code = await H.evaluate(async (o) => {
      const r = await __R.room.createRoom({ ...o, T: __R.T, teams: __R.teams, name: 'Host' });
      __R.watch(r);
      r.on('ready', () => r.start({ home: 'BRA', away: 'SCO', halfLength_s: 300, seed: 7, pitchScale: 1 }));   // U2: the host's pitch (CLASSIC), not the pages' default 4/3
      __R.drive();
      return r.code;
    }, roomOpts);
    const createMs = Date.now() - t0;
    assert.match(code, /^[A-HJ-NP-Z2-9]{5}$/);
    t0 = Date.now();
    await G.evaluate(async ([o, c]) => {
      const r = await __R.room.joinRoom(c, { ...o, T: __R.T, teams: __R.teams, name: 'Guest' });
      __R.watch(r); __R.drive();
    }, [roomOpts, `${code.slice(0, 3)}-${code.slice(3).toLowerCase()}`]);   // typed with a dash, lower case
    const joinMs = Date.now() - t0;
    await G.waitForFunction(() => __R.r.session && __R.r.status === 'playing', null, { timeout: 10000 });

    // ---- play ----
    await H.waitForTimeout(PLAY_S * 1000);
    const h1 = await info(H), g1 = await info(G);
    t.diagnostic(`create ${createMs} ms, join ${joinMs} ms`);
    t.diagnostic(`after ${PLAY_S} s host ${JSON.stringify(h1)}`);
    t.diagnostic(`after ${PLAY_S} s guest ${JSON.stringify(g1)}`);
    const expectTicks = PLAY_S * 60;
    // U2 (D-U2-game-3): the guest page (its own pitch module, default LARGE) plays on the host's CLASSIC pitch
    const pitchOf = (p) => p.evaluate(async () => {
      const P = await import('/src/game/pitch.js'), s = __R.r.session;
      return { active: P.PITCH_SCALE, length: P.LENGTH, config: __R.r.config?.pitchScale, aux: (s.role === 'host' ? s.state : s.view).aux.pitch };
    });
    const hp = await pitchOf(H), gp = await pitchOf(G);
    t.diagnostic(`pitch host ${JSON.stringify(hp)} guest ${JSON.stringify(gp)}`);
    assert.deepEqual(gp, hp); assert.equal(gp.active, 1); assert.equal(gp.aux, 1);
    assert.equal(h1.status, 'playing'); assert.equal(g1.status, 'playing');
    assert.ok(h1.tick > expectTicks * 0.9 && h1.tick < expectTicks * 1.1, `host ran ~60 Hz (${h1.tick} ticks in ${PLAY_S} s)`);
    assert.ok(g1.tick >= h1.tick && g1.tick - h1.tick < 15, `guest leads the host by a few ticks (${g1.tick} vs ${h1.tick})`);
    assert.ok(g1.snaps > expectTicks * 0.9, `snapshots ${g1.snaps}`);
    assert.ok(g1.hashes.checks >= PLAY_S * 2 * 0.9, `hash checks ${g1.hashes.checks}`);
    assert.equal(g1.hashes.mismatches, 0, 'host and guest keyframe hashes agree');
    assert.ok(h1.hostStats.rises > PLAY_S / 2, `guest kick presses reached the host (${h1.hostStats.rises})`);
    assert.ok(h1.rtt >= 0 && h1.rtt < 100 && g1.rtt < 100, `rtt ${h1.rtt} / ${g1.rtt}`);

    // ---- kill the guest tab ----
    const killedAt = Date.now();
    await G.close();
    await H.waitForFunction(() => __R.r.status === 'paused', null, { timeout: 10000 });
    const pausedMs = Date.now() - killedAt;
    const hp0 = await info(H);
    await H.waitForTimeout(1500);
    const hp1 = await info(H);
    assert.equal(hp1.tick, hp0.tick, 'the match is held while the guest is away');
    assert.ok(hp1.events.includes('peer:lost'));

    // ---- a stranger can't take the seat; a missing code is not found ----
    const S = await ctx.newPage(); await bootRoomPage(S, srv.url);
    const stranger = await S.evaluate(async ([o, c]) => {
      try { await __R.room.joinRoom(c, { ...o, T: __R.T, teams: __R.teams, rejoinToken: 'nottheright1' }); return 'joined'; }
      catch (e) { return e.code; }
    }, [roomOpts, code]);
    assert.equal(stranger, 'room-full');
    const missing = await S.evaluate(async ([o, taken]) => {
      let c; do c = __R.room.randomCode(); while (c === taken);
      try { await __R.room.joinRoom(c, { ...o, T: __R.T, teams: __R.teams }); return 'joined'; } catch (e) { return e.code; }
    }, [roomOpts, code]);
    assert.equal(missing, 'room-not-found');
    await S.close();

    // ---- rejoin from a new tab (token from localStorage) ----
    const G2 = await page();
    t0 = Date.now();
    await G2.evaluate(async ([o, c]) => {
      const r = await __R.room.joinRoom(c, { ...o, T: __R.T, teams: __R.teams, name: 'Guest' });
      __R.watch(r); __R.drive();
    }, [roomOpts, code]);
    await H.waitForFunction(() => __R.r.status === 'playing', null, { timeout: 15000 });
    const rejoinMs = Date.now() - t0;
    const hr0 = await info(H);
    await H.waitForTimeout(8000);
    const h2 = await info(H), g2 = await info(G2);
    t.diagnostic(`guest killed → host paused in ${pausedMs} ms; rejoin + 3-2-1 in ${rejoinMs} ms`);
    t.diagnostic(`after rejoin host ${JSON.stringify(h2)}`);
    t.diagnostic(`after rejoin guest ${JSON.stringify(g2)}`);
    assert.ok(g2.events.includes('start:'), 'the rejoined tab got a session');
    assert.ok(h2.events.includes('peer:back'));
    assert.ok(h2.events.filter((e) => e === 'status:countdown').length === 3, '3-2-1 countdown');
    assert.ok(h2.tick - hr0.tick > 8 * 60 * 0.85, `play resumed (${h2.tick - hr0.tick} ticks in 8 s)`);
    assert.ok(g2.tick >= h2.tick && g2.tick - h2.tick < 15, `rejoined guest leads the host (${g2.tick} vs ${h2.tick})`);
    assert.ok(g2.hashes.checks >= 12, `hash checks after rejoin ${g2.hashes.checks}`);
    assert.equal(g2.hashes.mismatches, 0);
    assert.ok(h2.hostStats.rises > h1.hostStats.rises, 'presses from the rejoined guest arrive');

    // ---- clean close by the host ----
    await H.evaluate(() => __R.r.close());
    await G2.waitForFunction(() => __R.r.status === 'closed', null, { timeout: 5000 });
    assert.ok((await info(G2)).events.includes('closed:host-left'));
    for (let i = 0; i < 50 && br.clients.size > 0; i++) await G2.waitForTimeout(50);
    assert.equal(br.clients.size, 0, 'both broker sockets closed (the room code is free again)');
  } finally {
    await browser.close();
    await srv.close();
    await br.close();
  }
  assert.deepEqual(errors, []);
});
