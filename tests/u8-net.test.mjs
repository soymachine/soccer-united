// U8 online co-op: a room created with { coop: true } puts the host and the guest
// on team 0 against the CPU (team 1). Two Chromium pages, the self-hosted broker,
// real WebRTC on localhost: the guest learns the mode from the welcome, both
// sides build humans [{team 0}, {team 0}], the two slots control two different
// team-0 players, nobody controls a team-1 player, the guest's tactic requests
// are refused, and the hashes agree.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';
import { bootRoomPage } from './helpers/room-page.mjs';
import { startBroker } from '../server/broker.mjs';

const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-features=WebRtcHideLocalIpsWithMdns'];

test('room (U8): co-op — host and guest both on team 0 vs the CPU', { timeout: 120000 }, async (t) => {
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
      const r = await __R.room.createRoom({ ...o, T: __R.T, teams: __R.teams, name: 'Host', coop: true });
      __R.watch(r); __R.drive();
      return r.code;
    }, roomOpts);
    const gCoop = await G.evaluate(async ([o, c]) => {
      const r = await __R.room.joinRoom(c, { ...o, T: __R.T, teams: __R.teams, name: 'Guest' });
      __R.watch(r); __R.drive();
      __R.errs = []; r.on('error', (e) => __R.errs.push(e.code));
      r.teamSel({ code: 'ARG', kit: 'home', locked: true });   // the guest picks the CPU side
      return r.coop;
    }, [roomOpts, code]);
    assert.equal(gCoop, true, 'the guest learns co-op from the welcome');

    await H.waitForFunction(() => __R.r.status === 'lobby', null, { timeout: 10000 });
    await H.evaluate(() => __R.r.start({ home: 'BRA', away: 'ARG', halfLength_s: 300, seed: 5 }));
    await G.waitForFunction(() => __R.r.session && __R.r.status === 'playing', null, { timeout: 10000 });
    const cfg = await G.evaluate(() => ({ coop: __R.r.config.coop, humans: __R.r.session.setup.humans, team: __R.r.session.team }));
    assert.equal(cfg.coop, true);
    assert.deepEqual(cfg.humans, [{ team: 0 }, { team: 0 }]);
    assert.equal(cfg.team, 0, 'the guest session plays for team 0');

    // a few seconds of play with both bots driving their slot
    await H.waitForFunction(() => __R.r.session.state.phase === 'play' && __R.r.session.state.phaseT > 4, null, { timeout: 30000 });
    const hs = await H.evaluate(() => {
      const st = __R.r.session.state, c = st.ctrlOf;
      const t1 = st.players.filter((p) => p.team === 1 && p.ctrl >= 0).length;
      return { c: [c[0], c[1]], teams: [st.players[c[0]].team, st.players[c[1]].team], t1 };
    });
    assert.notEqual(hs.c[0], hs.c[1], `two different players ${JSON.stringify(hs)}`);
    assert.deepEqual(hs.teams, [0, 0], 'both slots on team 0');
    assert.equal(hs.t1, 0, 'the CPU team has no human');

    // the guest's tactic change is refused (the CPU side is not his)
    await G.evaluate(() => __R.r.setTactic({ tac: new Array(24).fill(0) }));
    await G.waitForFunction(() => __R.errs.includes('tactic-rejected'), null, { timeout: 5000 });

    // hashes agree (the guest checks the host's periodic hash)
    await G.waitForFunction(() => __R.r.session.hashes.checks >= 2, null, { timeout: 20000 });
    const h = await G.evaluate(() => __R.r.session.hashes);
    assert.equal(h.mismatches, 0, `hash mismatches ${JSON.stringify(h)}`);
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); await br.close?.(); }
});
