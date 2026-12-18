// u21-menus-shots.mjs — U21 G1: screenshots of the v2 general menus in the real game, driven with the
// real mouse / keyboard (Playwright).
//
//   node tools/qa/u21-menus-shots.mjs [--out docs/tracking/rounds/U21/G1] [--only full|compact]
//
// Two devices: full = 1280×720 dpr 2 (UI 640×360, saved at CSS size) and compact = 844×390 dpr 3
// (touch, UI ≈ 480×270, saved at device size). Per device: PLAY (+ keyboard focus), OPTIONS
// (+ a tooltip, + UI SIZE switched live with the mouse and back), CONTROLS (+ waiting for a key),
// HOW TO PLAY, BALL PHYSICS, team select vs CPU (3D figures through HOLE + zoom windows), LOCAL 2
// PLAYERS, PLAYER MODE → CHOOSE YOUR PLAYER, JOIN (typed code), CREATE (room screen).
// Checks (exit 1): no page errors; the v2 screens are active; UI SIZE changes the live layout mode;
// the team-select figures are on (zoom windows set).

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U21/G1'));
const DEVICES = [
  { tag: 'full', vp: { width: 1280, height: 720 }, dpr: 2, scale: 'css' },
  { tag: 'compact', vp: { width: 844, height: 390 }, dpr: 3, scale: 'device', hasTouch: true },
].filter((d) => !args.only || d.tag === args.only);
const srv = await startServer();
const browser = await launchBrowser();
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };
const shots = [];

async function run(D) {
  const ctx = await browser.newContext({ viewport: D.vp, deviceScaleFactor: D.dpr, hasTouch: !!D.hasTouch });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/signal|WebSocket|ERR_|net::/i.test(m.text())) errs.push(`console: ${m.text()}`.slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } });
  const wait = (ms = 160) => page.waitForTimeout(ms);
  const snap = async (name, ms = 260) => {
    await wait(ms);
    const f = path.join(out, `g1_${D.tag}_${name}.png`);
    fs.writeFileSync(f, await page.screenshot({ scale: D.scale }));
    shots.push(rel(f)); console.log('shot', rel(f));
  };
  const screen = () => page.evaluate(() => __SU.game.menus.screen);
  const expect = async (sc) => {
    const s = await screen(), a = await page.evaluate(() => __SU.game.ui.active);
    if (s !== sc || !a) fail(`${D.tag}: expected v2 ${sc}, on ${s} (v2 ${a})`);
  };
  const lay = () => page.evaluate(() => ({ ...__SU.game.ui.layout }));
  const rect = (id) => page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 } : null; }, id);
  const centre = async (id) => {
    const r = await rect(id), l = await lay();
    if (!r) { fail(`${D.tag}: no region ${id} on ${await screen()}`); return null; }
    const ux = (r.x0 + r.x1) >> 1, uy = (r.y0 + r.y1) >> 1;
    return [(ux * l.s + l.x + l.s / 2) / l.dpr, (uy * l.s + l.y + l.s / 2) / l.dpr];
  };
  const move = async (id) => { const p = await centre(id); if (p) await page.mouse.move(p[0], p[1]); await wait(); return p; };
  const click = async (id) => { const p = await centre(id); if (p) await page.mouse.click(p[0], p[1]); await wait(); return p; };
  const park = async () => { const l = await lay(); await page.mouse.move((l.uw * l.s / 2) / l.dpr, 2); await wait(80); };
  const key = async (...ks) => { for (const k of ks) { await page.keyboard.press(k); await wait(70); } await wait(); };
  const go = async (sc) => { await page.evaluate((sc) => __SU.game.menus.go(sc), sc); await wait(); };
  const pickPlay = async (label) => {   // PLAY menu entry by its legacy label (m.sel + FIRE: the compat path)
    await page.evaluate((label) => { const m = __SU.game.menus; m.go('play'); m.sel = m.items().findIndex((it) => it.label.startsWith(label)); }, label);
    await wait();
    await page.evaluate(() => __SU.game.nav({ type: 'fire' }));
    await wait(300);
  };

  // ---- PLAY
  await go('play'); await park();
  await expect('play'); await snap('play');
  await key('ArrowDown', 'ArrowDown');
  await snap('play_keyfocus');
  // ---- OPTIONS (+ tooltip, + UI SIZE live)
  await go('options'); await park(); await expect('options'); await snap('options');
  await move('op:difficulty'); await snap('options_tooltip', 900);
  const m0 = (await lay()).mode;
  await click('op:uiSize:inc');   // AUTO → FULL
  await click('op:uiSize:inc');   // FULL → COMPACT
  await wait(300);
  const m1 = (await lay()).mode;
  if (m1 !== 'compact') fail(`${D.tag}: UI SIZE COMPACT → layout mode ${m1}`);
  await park(); await snap('options_uisize_compact');
  await click('op:uiSize:inc');   // COMPACT → AUTO
  await click('op:uiSize:inc');   // AUTO → FULL
  await wait(300);
  const m2 = (await lay()).mode;
  if (m2 !== 'full') fail(`${D.tag}: UI SIZE FULL → layout mode ${m2}`);
  await park(); await snap('options_uisize_full');
  await click('op:uiSize:inc'); await click('op:uiSize:inc');   // FULL → COMPACT → AUTO
  await wait(300);
  const opt = await page.evaluate(() => __SU.game.menus.options.uiSize);
  if (opt !== 'auto' || (await lay()).mode !== m0) fail(`${D.tag}: UI SIZE back to AUTO → ${opt} / ${(await lay()).mode} (was ${m0})`);
  // ---- CONTROLS
  await go('controls'); await park(); await expect('controls'); await snap('controls');
  await click('ct:fire:0'); await snap('controls_capture');
  await key('Escape');
  // ---- HOW TO PLAY / BALL PHYSICS
  await go('howto'); await park(); await expect('howto'); await snap('howto');
  await go('ball'); await park(); await expect('ball'); await snap('ball');
  // ---- team select vs CPU (3D figures)
  await pickPlay('VS CPU'); await park(); await expect('teams');
  await wait(500);
  const zn = await page.evaluate(() => { const L = __SU.game.layer; return { n: L.zoomN, z: [...L.zoom] }; });
  if (zn.n !== 2 || zn.z[6] < 1 || zn.z[13] < 1) fail(`${D.tag}: team-select figure windows ${JSON.stringify(zn)}`);
  else console.log(D.tag, 'figure windows', JSON.stringify(zn.z));
  await snap('teams', 500);
  await click('tm:next:0'); await click('tm:kit:0:away'); await park(); await snap('teams_next');
  // ---- local 2 players
  await key('Escape'); await pickPlay('LOCAL 2'); await park(); await expect('teams'); await snap('teams_local2', 500);
  await key('Escape');
  // ---- PLAYER MODE → CHOOSE YOUR PLAYER
  await pickPlay('PLAYER MODE'); await park();
  await key('Enter'); await wait(300);   // P1 READY (the legacy key model of the team select)
  await key('p'); await wait(600);   // P = quick start (saved / default tactics) → CHOOSE YOUR PLAYER
  await expect('pickplayer'); await park(); await snap('pick');
  await key('Escape'); await key('Escape'); await key('Escape');
  // ---- JOIN / CREATE
  await pickPlay('ONLINE: JOIN'); await park(); await expect('join');
  await page.keyboard.type('K7M', { delay: 60 }); await snap('join');
  await key('Escape');
  await pickPlay('ONLINE: CREATE'); await park(); await expect('create'); await snap('create', 900);
  await key('Escape');
  if (errs.length) fail(`${D.tag}: page errors: ${errs.slice(0, 5).join(' | ')}`);
  await ctx.close();
}

try {
  for (const D of DEVICES) await run(D);
} finally {
  await browser.close();
  await srv.close();
}
console.log(JSON.stringify({ shots: shots.length, fails }));
process.exit(fails ? 1 : 0);
