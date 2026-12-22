#!/usr/bin/env node
// u67-set-shots.mjs — the SET PLAYS tab of the tactical board (view/set-board.js) in the real game, driven with the mouse / touch.
//   node tools/qa/u67-set-shots.mjs [--out docs/tracking/rounds/U67] [--only full|phone]
// 1P v CPU → SQUAD → BOARD → SET PLAYS: a plan for each kick, a man dragged; PLAY → it is in the match state, and the CPU has
// its own drawings. Exit 1 on any failure.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';
const args = parseArgs(), out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U67'));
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
  const snap = async (n) => { await wait(200); const f = path.join(out, `u67_set_${D.tag}_${n}.png`); fs.writeFileSync(f, await page.screenshot({ scale: D.scale })); console.log('shot', rel(f)); };
  const at = (id, dx = 0, dy = 0) => page.evaluate(([id, dx, dy]) => { const g = __SU.game, r = g.ui.runtime?.rect(id), l = g.ui.layout; if (!r) return null; const x = ((r.x0 + r.x1) >> 1) + dx, y = ((r.y0 + r.y1) >> 1) + dy; return [(x * l.s + l.x + l.s / 2) / l.dpr, (y * l.s + l.y + l.s / 2) / l.dpr]; }, [id, dx, dy]);
  const click = async (id) => { const p = await at(id); ok(p, `${D.tag}: region ${id}`); if (p) { if (D.hasTouch) await page.touchscreen.tap(...p); else await page.mouse.click(...p); } await wait(); };
  const drag = async (id, dx, dy) => { const a = await at(id), b = await at(id, dx, dy); ok(a, `${D.tag}: region ${id}`); if (!a) return; await page.mouse.move(...a); await page.mouse.down(); for (let i = 1; i <= 6; i++) { await page.mouse.move(a[0] + (b[0] - a[0]) * i / 6, a[1] + (b[1] - a[1]) * i / 6); await wait(20); } await page.mouse.up(); await wait(); };
  await page.evaluate(() => __SU.game.menus.go('play')); await wait(200);
  await page.keyboard.press('Enter'); await wait(400);
  await click('tm:ready:0'); await wait(1200); await click('tm:ready:1');
  await page.waitForFunction(() => __SU.game.flow() === 'menu:squad', null, { timeout: 15000 }); await wait(300);
  await click('sq:pg:board'); await snap('empty');
  await click('tb:ph:2'); await snap('none');
  await click('tb:plan:inc'); await snap('our_corner');
  await click('tb:set:1'); await click('tb:plan:inc'); await snap('their_corner');
  await click('tb:set:2'); await click('tb:plan:inc'); await drag('tb:t:9', 30, 20); await snap('our_fk');
  await click('tb:set:3'); await click('tb:plan:inc'); await snap('their_fk');
  await click('sq:play');
  await page.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
  const zs = await page.evaluate(() => { const s = __SU.game.match().state; return [s.zones[0].slice(176).filter((v) => v > 0).length, s.zones[1].filter((v) => v > 0).length]; });
  ok(zs[0] > 80 && zs[1] > 80, `${D.tag}: the drawings are not in the match (${zs})`); console.log('drawn', zs);
  ok(!errs.length, `${D.tag}: ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close?.();
console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
