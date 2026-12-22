// u65-boards.mjs — U65: screenshots of both goals with the boards.  node tools/qa/u65-boards.mjs [--out dir]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';
const args = parseArgs(), out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U65'));
const srv = await startServer(), browser = await launchBrowser(); let bad = 0;
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 400)); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  // U67: --ads ENG:0 | ESP:3 | EURO:90 = the boards of a country's step / of a European night; --tag names the shots
  const { countryAds, euroAds } = await import('../../src/game/ads.js'), [k, v] = String(args.ads || '').split(':'), ads = args.ads ? (k === 'EURO' ? euroAds(+v, 'qa') : countryAds(k, +v, 'qa')) : null, tag = args.tag || 'u65';
  await page.evaluate((ads) => __SU.game.startMatch(ads ? { ads } : {}), ads);
  for (let i = 0; i < 200 && !(await page.evaluate(() => !!__SU.game.match())); i++) await page.waitForTimeout(30);
  const step = (n) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); }, n);
  await step(400);
  for (const [name, end] of [['top', 0], ['bottom', 1]]) {
    for (let k = 0; k < 40; k++) await page.evaluate(async (end) => { const P = await import('/src/game/pitch.js'), m = __SU.game.match(), b = m.state.ball; b.owner = -1; b.x = P.CX + 6; b.y = end ? P.LENGTH - 9 : 9; b.z = 0; b.vx = b.vy = b.vz = 0; __SU.loop.stepN(3); __SU.scene.render(1, 0); }, end);
    fs.writeFileSync(path.join(out, `${tag}_${name}.png`), await page.screenshot({ scale: 'device' }));
  }
  if (errs.length) { bad = 1; console.log('ERR', errs.slice(0, 4).join('\n')); }
} finally { await browser.close(); srv.close?.(); }
console.log(bad ? 'FAILED' : 'OK'); process.exit(bad);
