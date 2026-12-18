// U18 J3 E2E: online PLAYER MODE through the real menus, the self-hosted broker
// (server/broker.mjs) and WebRTC on localhost. Versus: the host sets CREATE ROOM →
// MODE: PLAYER, the guest joins by the #join= link, each side picks its team and then
// its own footballer; both sides build the same humans (solo, player), the slots never
// move, the guest's CALL INTO SPACE (keyboard C = THRU bit) reaches the host's sim, a
// held LOOK (key B) on the guest is view-only (no hash mismatch). Co-op: two different
// players of one team (the host's pick is taken for the guest). Screenshots of both
// clients go to docs/tracking/rounds/U18/J3/. Skips without Playwright.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { serve, launchChromium } from './helpers/browser.mjs';

const SHOTS = fileURLToPath(new URL('../docs/tracking/rounds/U18/J3/', import.meta.url));
const shot = async (p, name) => { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}${name}.png` }); };

// as tests/u8-net: no mDNS host candidates, so two pages on localhost connect without a STUN server
const ARGS = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
  '--disable-features=WebRtcHideLocalIpsWithMdns'];

async function setup(t) {
  const browser = await launchChromium({ args: ARGS });
  if (!browser) { t.skip('playwright/chromium unavailable'); return null; }
  const port = 20000 + Math.floor(Math.random() * 20000);
  const bp = spawn(process.execPath, [fileURLToPath(new URL('../server/broker.mjs', import.meta.url)), '--port', String(port), '--host', '127.0.0.1'], { stdio: 'ignore' });
  await new Promise((r) => setTimeout(r, 700));
  const srv = await serve();
  const broker = encodeURIComponent(`ws://127.0.0.1:${port}/peerjs?key=peerjs`);
  return { browser, bp, srv, broker };
}

async function openPages(env, errors, { coop }) {
  const { browser, srv, broker } = env;
  const host = await browser.newPage({ viewport: { width: 640, height: 512 } });
  host.on('pageerror', (e) => errors.push(`host: ${e}`));
  await host.goto(`${srv.url}/index.html?seed=5&ui=legacy&go=play&broker=${broker}`);
  await host.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
  const label = coop ? 'ONLINE: CO-OP ROOM' : 'ONLINE: CREATE ROOM';
  await host.evaluate((lab) => { const g = __SU.game; while (g.menus.items()[g.menus.sel]?.label !== lab) g.nav({ type: 'down' }); g.nav({ type: 'fire' }); }, label);
  await host.waitForFunction(() => __SU.game.menus.room.code, null, { timeout: 15000 });
  // MODE row: TEAM → PLAYER
  await host.evaluate(() => { const g = __SU.game; while (!String(g.menus.items()[g.menus.sel]?.label).startsWith('MODE:')) g.nav({ type: 'down' }); g.nav({ type: 'right' }); });
  assert.equal(await host.evaluate(() => __SU.game.menus.items().find((x) => x.label.startsWith('MODE:')).label), 'MODE: PLAYER');
  await shot(host, coop ? 'coop-host-create' : 'host-create-mode-player');
  const code = await host.evaluate(() => __SU.game.menus.room.code);
  const guest = await browser.newPage({ viewport: { width: 640, height: 512 } });
  guest.on('pageerror', (e) => errors.push(`guest: ${e}`));
  await guest.goto(`${srv.url}/index.html?seed=6&ui=legacy&broker=${broker}#join=${code}`);
  await guest.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
  for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'menu:teams', null, { timeout: 30000 });
  return { host, guest };
}

test('online PLAYER MODE (versus): MODE row → teams → each side picks its player → match', { timeout: 180000 }, async (t) => {
  const env = await setup(t); if (!env) return;
  const errors = [];
  try {
    const { host, guest } = await openPages(env, errors, { coop: false });
    assert.equal(await guest.evaluate(() => __SU.game.menus.ts.online.solo), true, 'the guest learns PLAYER MODE');
    await guest.evaluate(() => { __SU.game.nav({ type: 'right' }); __SU.game.nav({ type: 'right' }); });
    await host.evaluate(() => __SU.game.nav({ type: 'fire' }));
    await guest.evaluate(() => __SU.game.nav({ type: 'fire' }));
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'menu:pickplayer', null, { timeout: 15000 });
    await shot(guest, 'guest-teams-pick');
    // host: the centre forward (slot 9) — then waits; guest: slot 6
    await host.evaluate(() => { __SU.game.menus.sel = 9; __SU.game.nav({ type: 'fire' }); });
    await host.waitForTimeout(300);
    assert.equal(await host.evaluate(() => __SU.game.flow()), 'menu:pickplayer', 'waits for the opponent');
    await guest.evaluate(() => { __SU.game.menus.sel = 6; });
    await guest.waitForTimeout(200);
    await shot(guest, 'guest-pick-screen');
    await shot(host, 'host-pick-waiting');
    await guest.evaluate(() => __SU.game.nav({ type: 'fire' }));
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
    const humans = await Promise.all([host, guest].map((p) => p.evaluate(() => __SU.game.match().session.setup.humans)));
    const want = [{ team: 0, solo: true, player: 9, gkAssist: true }, { team: 1, solo: true, player: 6, gkAssist: true }];
    assert.deepEqual(humans[0], want); assert.deepEqual(humans[1], want);
    // play: the guest runs and calls for a through ball (C = THRU) now and then, and holds LOOK (B) for a while
    await host.waitForFunction(() => __SU.game.match().state.phase === 'play', null, { timeout: 30000 });
    const probe = () => __SU.game.match().state.ctl.map((c) => c.call);
    await host.evaluate(() => { window.__calls = new Set(); window.__ctrl = new Set(); const f = () => { const st = __SU.game.match()?.state; if (!st) return; window.__calls.add(st.ctl[1].call); window.__ctrl.add(st.ctrlOf.join(',')); requestAnimationFrame(f); }; f(); });
    await guest.keyboard.down('ArrowUp');
    for (let k = 0; k < 6; k++) {
      await guest.keyboard.press('KeyC', { delay: 60 });
      await guest.waitForTimeout(450);
    }
    await guest.keyboard.down('KeyB');
    await guest.waitForTimeout(900);
    const look = await guest.evaluate(() => __SU.game.match().cam.look ?? __SU.game.match().cam.lookOn ?? null);
    await shot(guest, 'guest-match-look');
    await guest.keyboard.up('KeyB');
    await guest.keyboard.up('ArrowUp');
    await guest.waitForTimeout(1200);
    await shot(guest, 'guest-match');
    await shot(host, 'host-match');
    const hc = await host.evaluate(() => ({ calls: [...window.__calls], ctrl: [...window.__ctrl] }));
    assert.deepEqual(hc.ctrl, ['9,17'], `slots never move (${hc.ctrl})`);
    assert.ok(hc.calls.includes(2) || hc.calls.includes(1), `the guest's call reaches the host sim (${hc.calls})`);
    await guest.waitForFunction(() => __SU.game.match().session.hashes.checks >= 2, null, { timeout: 30000 });
    const h = await guest.evaluate(() => __SU.game.match().session.hashes);
    assert.equal(h.mismatches, 0, `hash mismatches ${JSON.stringify(h)} (LOOK held: ${look})`);
    const radar = await guest.evaluate(() => __SU.game.match().solo);
    assert.equal(radar, true, 'the guest view is in single-player mode (radar, ball arrow, solo camera)');
    void probe;
    assert.deepEqual(errors, []);
  } finally { await env.browser.close(); await env.srv.close(); env.bp.kill(); }
});

test('online PLAYER MODE (co-op): two different players of one team vs the CPU', { timeout: 180000 }, async (t) => {
  const env = await setup(t); if (!env) return;
  const errors = [];
  try {
    const { host, guest } = await openPages(env, errors, { coop: true });
    await host.evaluate(() => __SU.game.nav({ type: 'fire' }));
    await guest.evaluate(() => __SU.game.nav({ type: 'fire' }));
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'menu:pickplayer', null, { timeout: 15000 });
    await host.evaluate(() => { __SU.game.menus.sel = 10; __SU.game.nav({ type: 'fire' }); });
    await guest.waitForFunction(() => __SU.game.menus.items()[10]?.disabled === true, null, { timeout: 10000 });
    await guest.evaluate(() => { __SU.game.menus.sel = 8; });
    await guest.waitForTimeout(200);
    await shot(guest, 'coop-guest-pick-taken');
    await guest.evaluate(() => __SU.game.nav({ type: 'fire' }));
    for (const p of [host, guest]) await p.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
    const humans = await Promise.all([host, guest].map((p) => p.evaluate(() => __SU.game.match().session.setup.humans)));
    const want = [{ team: 0, solo: true, player: 10, gkAssist: true }, { team: 0, solo: true, player: 8, gkAssist: true }];
    assert.deepEqual(humans[0], want); assert.deepEqual(humans[1], want);
    await host.waitForFunction(() => __SU.game.match().state.phase === 'play', null, { timeout: 30000 });
    await guest.keyboard.down('ArrowRight'); await guest.waitForTimeout(1500); await guest.keyboard.up('ArrowRight');
    await shot(guest, 'coop-guest-match');
    await shot(host, 'coop-host-match');
    const c = await host.evaluate(() => __SU.game.match().state.ctrlOf.slice());
    assert.deepEqual(c, [10, 8]);
    await guest.waitForFunction(() => __SU.game.match().session.hashes.checks >= 2, null, { timeout: 30000 });
    assert.equal(await guest.evaluate(() => __SU.game.match().session.hashes.mismatches), 0);
    assert.deepEqual(errors, []);
  } finally { await env.browser.close(); await env.srv.close(); env.bp.kill(); }
});
