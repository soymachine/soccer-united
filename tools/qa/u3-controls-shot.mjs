// u3-controls-shot.mjs — U3-fix-front: screenshot of the CONTROLS help page
// (1920×1080, held rAF) so the text layout can be looked at; fails on page errors.
//
//   node tools/qa/u3-controls-shot.mjs [--out dir]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U3/front'));
const srv = await startServer();
const browser = await launchBrowser();
let fails = 0;
try {
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 1024 }, deviceScaleFactor: 1 });
  await ctxB.addInitScript(() => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; });
  const page = await ctxB.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${srv.url}/index.html?seed=3`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { __SU.game.nav({ type: 'fire' }); __SU.game.menus.go('controls'); __SU.loop.stepN(30); __SU.scene.render(1, 0); });
  const f = path.join(out, 'controls_1280x1024.png');
  fs.writeFileSync(f, await page.screenshot());
  console.log('controls', rel(f), 'errors', errs.length);
  if (errs.length) { fails++; console.log(errs); }
} finally { await browser.close(); await srv.close(); }
process.exit(fails ? 1 : 0);
