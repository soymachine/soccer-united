// CUP co-op online (browser): PLAY → INTERNATIONAL CUP → PLAYERS: ONLINE CO-OP → nation → draw →
// hub → the CUP CO-OP ROOM CODE screen; the guest joins with the #join link and lands on the
// host's cup hub (read-only mirror); the host starts the match, both play on the user's side
// (team 0 home / 1 away) vs the CPU; the host records the result at full time and pushes the cup.
// Drives the legacy 320×256 cup screens by their items (?ui=legacy; the v2 cup screens: browser-u21-cup).
// Screenshots (deviceScaleFactor 1) go to $SU_SHOTS when set. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { serve, launchChromium } from './helpers/browser.mjs';

const SHOTS = process.env.SU_SHOTS || '';

test('online co-op cup: room from the cup, guest mirrors the hub, both play the user fixture, result pushed', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const port = 20000 + Math.floor(Math.random() * 20000);
  const bp = spawn(process.execPath, [fileURLToPath(new URL('../server/broker.mjs', import.meta.url)), '--port', String(port), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 700));
  const srv = await serve();
  const broker = encodeURIComponent(`ws://127.0.0.1:${port}/peerjs?key=peerjs`);
  const errors = [];
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
  const flow = (p) => p.evaluate(() => __SU.game.flow());
  try {
    const ctx = await browser.newContext({ viewport: { width: 640, height: 512 }, deviceScaleFactor: 1 });
    const host = await ctx.newPage();
    host.on('pageerror', (e) => errors.push(`host: ${e}`));
    await host.goto(`${srv.url}/index.html?seed=5&go=play&ui=legacy&broker=${broker}`);
    await host.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
    await host.evaluate(() => { try { localStorage.removeItem('su.cup.v1'); } catch { /* */ } });
    const pick = (label) => host.evaluate((lab) => { const g = __SU.game; for (let k = 0; k < 14 && g.menus.items()[g.menus.sel]?.label !== lab; k++) g.nav({ type: 'down' }); const l = g.menus.items()[g.menus.sel]?.label; g.nav({ type: 'fire' }); return l; }, label);
    assert.equal(await pick('INTERNATIONAL CUP'), 'INTERNATIONAL CUP');
    assert.equal(await flow(host), 'menu:cupmode');
    await host.evaluate(() => { const g = __SU.game; g.nav({ type: 'down' }); g.nav({ type: 'down' }); });
    await host.waitForTimeout(300);
    await shot(host, '01-host-cupmode');
    await host.evaluate(() => __SU.game.nav({ type: 'fire' }));          // ONLINE CO-OP
    assert.equal(await flow(host), 'menu:cupteam');
    await host.evaluate(() => { const g = __SU.game; g.nav({ type: 'right' }); g.nav({ type: 'fire' }); });   // the first nation
    assert.equal(await flow(host), 'menu:cupdraw');
    await host.evaluate(() => __SU.game.nav({ type: 'fire' }));          // CONTINUE → hub → room
    await host.waitForFunction(() => __SU.game.flow() === 'menu:create' && __SU.game.menus.room.code, null, { timeout: 15000 });
    const code = await host.evaluate(() => __SU.game.menus.room.code);
    await host.waitForTimeout(200);
    await shot(host, '02-host-cup-room-code');

    const guest = await ctx.newPage();
    guest.on('pageerror', (e) => errors.push(`guest: ${e}`));
    await guest.goto(`${srv.url}/index.html?seed=6&ui=legacy&broker=${broker}#join=${code}`);
    await guest.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'menu:cuphub', null, { timeout: 30000 });
    await guest.waitForFunction(() => !!__SU.game.menus.cup.cup, null, { timeout: 10000 });
    const hc = await host.evaluate(() => JSON.stringify(__SU.game.menus.cup.cup));
    const gc = await guest.evaluate(() => JSON.stringify(__SU.game.menus.cup.cup));
    assert.equal(gc, hc, 'the guest sees the host\'s cup');
    assert.equal(await guest.evaluate(() => __SU.game.menus.cup.isGuest()), true);
    assert.deepEqual(await guest.evaluate(() => __SU.game.menus.items().map((i) => i.label)), ['GROUPS', 'BRACKET', 'RESULTS', 'TOP SCORERS', 'LEAVE CUP']);
    await host.waitForTimeout(300);
    await shot(host, '03-host-hub-online');
    await shot(guest, '04-guest-hub-online');

    // the host plays the fixture: SQUAD screen (START = play), then both are in the match
    const mt = await host.evaluate(() => { const c = __SU.game.menus.cup.cup; const f = c.rounds[c.cur].fixtures.find((x) => x.home === c.user || x.away === c.user); return { id: f.id, side: f.home === c.user ? 0 : 1 }; });
    await host.evaluate(() => { const g = __SU.game; g.menus.sel = 0; g.nav({ type: 'fire' }); });
    await host.waitForFunction(() => __SU.game.flow() === 'menu:squad', null, { timeout: 10000 });
    await host.evaluate(() => __SU.game.nav({ type: 'pause' }));
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
    await host.waitForFunction(() => { const s = __SU.game.match().state; return s.phase === 'play' && s.phaseT > 1; }, null, { timeout: 20000 });
    const info = await host.evaluate(() => { const m = __SU.game.match(); return { humans: m.session.setup.humans, cfg: m.session.config }; });
    assert.deepEqual(info.humans, [{ team: mt.side }, { team: mt.side }], 'both humans on the user\'s side');
    assert.equal(info.cfg.coop, true);
    assert.equal(info.cfg.cup.id, mt.id);
    const g = await guest.evaluate(() => { const m = __SU.game.match(); return { team: m.session.team, cup: m.session.config.cup?.id, ko: m.session.view.aux.ko }; });
    assert.equal(g.team, mt.side, 'the guest plays for the user\'s nation');
    assert.equal(g.cup, mt.id);
    assert.equal(g.ko, 0, 'group match: no knockout');
    await guest.keyboard.down('ArrowRight'); await guest.waitForTimeout(800); await guest.keyboard.up('ArrowRight');
    const st = await host.evaluate(() => { const s = __SU.game.match().state; return { c: [s.ctrlOf[0], s.ctrlOf[1]], t: [s.players[s.ctrlOf[0]].team, s.players[s.ctrlOf[1]].team] }; });
    assert.notEqual(st.c[0], st.c[1]);
    assert.deepEqual(st.t, [mt.side, mt.side]);
    await shot(guest, '05-guest-match');

    // short halves: full time on both; the host records and pushes the cup; CONTINUE on both
    await host.evaluate(() => { __SU.game.match().state.aux.halfLen = 2; });
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'match:full', null, { timeout: 60000 });
    await guest.waitForTimeout(300);
    await shot(guest, '06-guest-fulltime');
    assert.deepEqual(await guest.evaluate(() => __SU.game.menus.items().map((i) => i.label)), ['CONTINUE', 'MAIN MENU', 'RATINGS']);
    await guest.waitForFunction(() => __SU.game.menus.cup.cup.cur === 1, null, { timeout: 10000 });
    const hc2 = await host.evaluate(() => JSON.stringify(__SU.game.menus.cup.cup));
    assert.equal(await guest.evaluate(() => JSON.stringify(__SU.game.menus.cup.cup)), hc2, 'result recorded on the host and pushed');
    const rec = await host.evaluate((id) => { const c = __SU.game.menus.cup.cup; return c.rounds[0].fixtures.find((f) => f.id === id).res; }, mt.id);
    assert.ok(rec && Array.isArray(rec.score));
    for (const p of [host, guest]) await p.evaluate(() => __SU.game.actions('cupContinue'));
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'menu:cupresults', null, { timeout: 10000 });
    for (const p of [host, guest]) await p.evaluate(() => __SU.game.nav({ type: 'fire' }));
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'menu:cuphub', null, { timeout: 10000 });
    await host.waitForTimeout(300);
    await shot(guest, '07-guest-hub-after');
    // the next fixture starts on the same room
    await host.evaluate(() => { const g = __SU.game; g.menus.sel = 0; g.nav({ type: 'fire' }); });
    await host.waitForFunction(() => __SU.game.flow() === 'menu:squad', null, { timeout: 10000 });
    await host.evaluate(() => __SU.game.nav({ type: 'pause' }));
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
    const id2 = await guest.evaluate(() => __SU.game.match().session.config.cup.id);
    assert.notEqual(id2, mt.id, 'matchday 2 on the same room');
    assert.deepEqual(errors, []);
  } finally { await browser.close(); await srv.close(); bp.kill(); }
});
