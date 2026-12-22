// U6-fix-game: critic fixes on the GAME side.
//  - room: a second room.start() (PLAY pressed twice) returns the running session, never throws, the
//    match keeps running on both peers; the guest's 'pick' and mid-match 'tac' (per-player orders)
//    raise no page error (the U5 handlers map had no 'pick' / 'tactic' Set → TypeError in onmessage);
//    a guest custom team whose code collides with a shipped team is re-coded;
//    a guest sub sent with the ball in play is queued by the host and applied at the next dead ball.
//  - squadCheck: subs at a dead ball only; keeper slot takes a keeper only (host side).
//  - strong pass receiver cone 22.5°; receiver-less human lobs / throws get a receiver.
// Browser part skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { serve, launchChromium } from './helpers/browser.mjs';
import { bootRoomPage } from './helpers/room-page.mjs';
import { startBroker } from '../server/broker.mjs';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { strongPass } from '../src/game/actions.js';

const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-features=WebRtcHideLocalIpsWithMdns'];

test('room: PLAY twice, guest pick + mid-match orders + sub → no page error, match runs, sub lands at a dead ball', { timeout: 120000 }, async (t) => {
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
      await p.evaluate(async () => { const { attachTactics } = await import('/src/game/tactics.js'); attachTactics(__R.T, await (await fetch('/data/tactics.json')).json()); });
      return p;
    };
    const H = await page(), G = await page();
    const roomOpts = { brokers: [br.url], iceServers: [] };
    const code = await H.evaluate(async (o) => {
      const r = await __R.room.createRoom({ ...o, T: __R.T, teams: __R.teams, name: 'Host' });
      __R.watch(r); __R.drive();
      __R.picks = 0; r.on('pick', () => __R.picks++); r.on('tactic', () => __R.picks++);
      return r.code;
    }, roomOpts);
    await G.evaluate(async ([o, c]) => {
      const r = await __R.room.joinRoom(c, { ...o, T: __R.T, teams: __R.teams, name: 'Guest' });
      __R.watch(r); __R.drive();
      // guest pre-match pick carrying a custom team whose code collides with a shipped one (BRA)
      const { encodeTac, makeTacRec } = await import('/src/game/tactics.js');
      const bra = __R.teams.teams.find((x) => x.code === 'BRA');
      r.pick({ tac: encodeTac(makeTacRec(__R.T, 'equilibrado')), custom: { ...structuredClone(bra), name: 'Guest Club', custom: true, year: 1986 } });
    }, [roomOpts, code]);
    await H.waitForFunction(() => __R.picks >= 1, null, { timeout: 10000 });
    // seed 10: both humans stand still here; with seed 9 nobody takes the ball off them and it may never go dead (U68)
    const starts = await H.evaluate(() => {
      const r = __R.r, out = [];
      for (let k = 0; k < 3; k++) { try { const s = r.start({ home: 'BRA', halfLength_s: 300, seed: 10 }); out.push(!!s); } catch (e) { out.push('throw:' + e.message); } }
      return { out, away: r.config.away, home: r.config.home, same: r.session === r.start({}) };
    });
    t.diagnostic(`starts ${JSON.stringify(starts)}`);
    assert.deepEqual(starts.out, [true, true, true], 'start is idempotent');
    assert.ok(starts.same);
    assert.notEqual(starts.away, 'BRA', 'the guest custom team was re-coded');
    await G.waitForFunction(() => __R.r.session && __R.r.status === 'playing', null, { timeout: 10000 });
    const names = await Promise.all([H, G].map((p) => p.evaluate(() => { const s = __R.r.session; return s.setup.teams.map((x) => x.name); })));
    assert.deepEqual(names[0], names[1]); assert.equal(names[0][0], 'Brazil'); assert.equal(names[0][1], 'Guest Club');
    await H.waitForTimeout(3000);
    // mid-match: guest per-player orders (tac path) and a sub (queued until a dead ball)
    const sub = await G.evaluate(async () => {
      const { encodeTac, makeTacRec, defaultInsts, encodeInst } = await import('/src/game/tactics.js');
      const inst = defaultInsts(); inst[2] = encodeInst({ move: 1 });
      __R.r.setTactic({ tac: encodeTac(makeTacRec(__R.T, 'equilibrado')), inst });
      const v = __R.r.session.view, on = v.players.slice(11).map((p) => p.num);
      const bench = __R.r.session.setup.teams[1].players.find((p) => !on.includes(p.num) && p.pos !== 'GK');
      const out = v.players[11 + 5].num;
      __R.r.squad({ kind: 'sub', out, in: bench.num });
      return { out, in: bench.num };
    });
    await H.waitForFunction((s) => __R.r.session.state.players.slice(11).some((p) => p.num === s.in), sub, { timeout: 60000 });
    const h = await H.evaluate(() => ({ tick: __R.r.session.state.tick, inst: __R.r.session.state.inst[1][2], picks: __R.picks, subs: __R.r.session.state.aux.subs1 }));
    await H.waitForTimeout(1000);
    const h2 = await H.evaluate(() => __R.r.session.state.tick);
    const g = await G.evaluate(() => ({ tick: __R.r.session.guest.tick, mism: __R.r.session.hashes.mismatches, checks: __R.r.session.hashes.checks }));
    t.diagnostic(`host ${JSON.stringify(h)} → ${h2}; guest ${JSON.stringify(g)}; errors ${errors.length}`);
    assert.ok(h2 > h.tick + 30, 'the match keeps running');
    assert.equal(h.subs, 1); assert.ok(h.inst > 0); assert.ok(h.picks >= 2);
    assert.equal(g.mism, 0); assert.ok(g.checks > 3);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close(); await srv.close?.(); await br.close?.();
  }
});

test('strong pass: a receiver 18° off a keyboard direction is found (cone 22.5°)', () => {
  const { T, teams } = loadData();
  const st = createMatch(matchSetup(teams, { seed: 3, home: 'BRA', away: 'SCO', humans: [{ team: 0 }, null], T }));
  const sim = createSim(T);
  for (let k = 0; k < 400 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  const i = 5, j = 7, p = st.players[i], q = st.players[j];
  st.ball.owner = i; st.ball.x = p.x; st.ball.y = p.y; st.ball.z = 0;
  const ang = 0;   // stick east
  q.x = p.x + 20 * Math.cos(18 * Math.PI / 180); q.y = p.y + 20 * Math.sin(18 * Math.PI / 180);
  for (let k = 0; k < 22; k++) if (k !== i && k !== j && st.players[k].team === 0) { st.players[k].x = 2; st.players[k].y = 2 + k; }
  const ctx = sim.ctx ?? sim;
  strongPass(ctx, st, i, ang, 0.5);
  assert.equal(st.aux.passTo, j);
});

test('normalizeTeam makes repeated shirt names distinct (initial, then a digit) and is idempotent', async () => {
  const { distinctShorts, normalizeTeam, packTeam, unpackTeam } = await import('../src/game/teamimport/index.js');
  const ps = [['Javier Zanetti', 'ZANETTI'], ['Cristian Zanetti', 'ZANETTI'], ['Juan Gorrin', 'GORRIN'], ['Jose Gorrin', 'GORRIN']].map(([name, s]) => ({ name, short: s, shortAscii: s }));
  distinctShorts(ps);
  assert.deepEqual(ps.map((p) => p.short), ['J.ZANETTI', 'C.ZANETTI', 'J.GORRIN', 'J.GORRIN2']);
  const { T, teams } = loadData();
  const raw = structuredClone(teams.teams[0]);
  raw.players[3].short = raw.players[4].short = 'SAME'; raw.players[3].shortAscii = raw.players[4].shortAscii = 'SAME';
  const n = normalizeTeam(raw, { formations: T.formations });
  assert.equal(new Set(n.players.map((p) => p.shortAscii)).size, n.players.length);
  assert.deepEqual(packTeam(unpackTeam(packTeam(n), { formations: T.formations })), packTeam(n));
});
