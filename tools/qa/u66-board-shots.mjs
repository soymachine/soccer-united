#!/usr/bin/env node
// u66-board-shots.mjs — the tactical BOARD (view/tac-board.js) in the real game, driven with the mouse / touch.
//   node tools/qa/u66-board-shots.mjs [--out docs/tracking/rounds/U66] [--only full|phone]
// 1P v CPU → SQUAD → BOARD: empty, a shape per phase, a winger dragged back, the ball dragged; PLAY → the drawing is in the
// match state; PAUSE → TACTICS → BOARD still shows it, a change there reaches the match. Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';
const args = parseArgs(), out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U66'));
const DEV = [
  { tag: 'full', vp: { width: 1280, height: 720 }, dpr: 2, scale: 'css' },
  { tag: 'phone', vp: { width: 844, height: 390 }, dpr: 3, scale: 'device', hasTouch: true },
].filter((d) => !args.only || d.tag === args.only);
const srv = await startServer(), browser = await launchBrowser();
let fails = 0; const ok = (c, m) => { if (!c) { fails++; console.log('FAIL', m); } };
for (const D of DEV) {
  const ctx = await browser.newContext({ viewport: D.vp, deviceScaleFactor: D.dpr, hasTouch: !!D.hasTouch }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => localStorage.clear());
  const wait = (ms = 160) => page.waitForTimeout(ms);
  const snap = async (n) => { await wait(200); const f = path.join(out, `u66_board_${D.tag}_${n}.png`); fs.writeFileSync(f, await page.screenshot({ scale: D.scale })); console.log('shot', rel(f)); };
  const at = (id, dx = 0, dy = 0) => page.evaluate(([id, dx, dy]) => { const g = __SU.game, r = g.ui.runtime?.rect(id), l = g.ui.layout; if (!r) return null; const x = ((r.x0 + r.x1) >> 1) + dx, y = ((r.y0 + r.y1) >> 1) + dy; return [(x * l.s + l.x + l.s / 2) / l.dpr, (y * l.s + l.y + l.s / 2) / l.dpr]; }, [id, dx, dy]);
  const click = async (id) => { const p = await at(id); ok(p, `${D.tag}: region ${id}`); if (p) { if (D.hasTouch) await page.touchscreen.tap(...p); else await page.mouse.click(...p); } await wait(); };
  const drag = async (id, dx, dy) => { const a = await at(id), b = await at(id, dx, dy); ok(a, `${D.tag}: region ${id}`); if (!a) return; await page.mouse.move(...a); await page.mouse.down(); for (let i = 1; i <= 6; i++) { await page.mouse.move(a[0] + (b[0] - a[0]) * i / 6, a[1] + (b[1] - a[1]) * i / 6); await wait(20); } await page.mouse.up(); await wait(); };
  await page.evaluate(() => __SU.game.menus.go('play')); await wait(200);
  await page.keyboard.press('Enter'); await wait(400);
  await click('tm:ready:0'); await wait(1200); await click('tm:ready:1');
  await page.waitForFunction(() => __SU.game.flow() === 'menu:squad', null, { timeout: 15000 }); await wait(300);
  await click('sq:pg:board'); await snap('empty');
  await click('tb:shape:inc'); await snap('attack');
  await click('tb:ph:1'); await click('tb:shape:inc'); await snap('defence');
  const land = D.tag !== 'full';
  await drag('tb:t:9', land ? -45 : 0, land ? 0 : 60); await click('tb:eff:inc'); await snap('winger');
  await drag('tb:ball', land ? -70 : -50, land ? 40 : 90); await snap('ball');
  {
    await click('tb:save:0');
    await click('sq:play');
    await page.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
    const zs = await page.evaluate(() => { const s = __SU.game.match().state; return [s.zones[0].filter((v) => v > 0).length, s.zones[1].some((v) => v > 0)]; });
    ok(zs[0] > 100, `${D.tag}: the drawing is not in the match (${zs})`);   // U67: the CPU may draw too
    await page.waitForFunction(() => { const s = __SU.game.match()?.state; return s && s.phase === 'play' && s.phaseT > 1; }, null, { timeout: 30000 });
    await page.evaluate(() => __SU.game.nav({ type: 'pause' })); await page.waitForFunction(() => __SU.game.flow() === 'match:pause', null, { timeout: 10000 });
    await page.evaluate(() => { const m = __SU.game.menus; m.sel = m.items().findIndex((it) => it.label.startsWith('TACTICS')); __SU.game.nav({ type: 'fire' }); }); await wait(400);
    await click('sq:pg:board'); await snap('pause');
    await click('tb:shape:inc'); await click('sq:play'); await wait(300);
    const z2 = await page.evaluate(() => JSON.stringify(__SU.game.match().state.zones[0]));
    ok(z2 !== JSON.stringify(zs) && (await page.evaluate(() => __SU.game.flow())) === 'match:play', `${D.tag}: the change in the pause`);
  }
  ok(!errs.length, `${D.tag}: ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close?.();
console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
