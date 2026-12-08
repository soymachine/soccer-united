// u3-crash.mjs — U3 owner bug "Game stopped: Cannot read properties of null
// (reading 'fbo')" (D-U3-front-4). Hammers every path that creates, resizes or
// disposes render targets in the REAL game (real rAF loop, not hold mode) and
// reports page errors / console errors / the "Game stopped" message. Must be 0.
//
// Root cause found: scenes/game.js startDemo() disposed the attract demo's
// renderer BEFORE awaiting the next demo, while the old `demo` was still drawn
// every frame → renderer.frame() on disposed targets. It fires ~2 min after
// opening the menus (the 2 × 60 s demo match ends and restarts). Phase 1
// forces that restart directly.
//
// Phases: demo restarts in the menus · team select figures · match start ·
// zoom +/- spam · window resizes · goal replay with zoom/resizes · pause menu
// (zoom + resize while paused) · context loss/restore · hidden tab ·
// half-time · full-time → REMATCH ×2 → NEW TEAMS → MAIN MENU → demo restart.
//
//   node tools/qa/u3-crash.mjs [--out docs/tracking/rounds/U4/front] [--rounds 2]

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U4/front'));
const ROUNDS = Number(args.rounds || 2);

const srv = await startServer();
const browser = await launchBrowser();
const errors = [];
const log = [];
const step = (s) => { log.push(s); console.log('·', s); };
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().split('\n')[0]}`); });
  await page.goto(`${srv.url}/index.html?seed=3`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 100 });
  const stopped = () => page.evaluate(() => window.__SU.error || (/Game stopped|could not be restored/.test(document.body.innerText) ? document.body.innerText.slice(0, 200) : null));
  const wait = (ms) => page.waitForTimeout(ms);
  const flow = () => page.evaluate(() => __SU.game.flow());
  const resizes = [[1280, 720], [800, 600], [1920, 1080], [390, 844], [1366, 768], [1280, 720]];
  async function resizeSpam() { for (const [w, h] of resizes) { await page.setViewportSize({ width: w, height: h }); await wait(60); } }
  async function zoomSpam(n = 16) { for (let i = 0; i < n; i++) { await page.evaluate((d) => __SU.game.zoomStep(d), i % 4 < 2 ? 1 : -1); await wait(16); } }

  for (let r = 0; r < ROUNDS; r++) {
    // 1. attract demo restarts (the owner's crash)
    for (let k = 0; k < 3; k++) {
      await page.evaluate(() => { const d = __SU.game.demo(); if (d) d.state.phase = 'end'; });
      await wait(400);
      if (k === 1) await resizeSpam();          // resize while the next demo is being built
      await wait(900);
    }
    step(`r${r} demo restarts ×3 (+resize mid-build) flow=${await flow()}`);
    // 2. team select figures
    await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.openTeams('cpu'); });
    await wait(500); await resizeSpam();
    step(`r${r} team select flow=${await flow()}`);
    // 3. match
    await page.evaluate(() => __SU.game.startMatch({}));
    await page.waitForFunction(() => __SU.game.match(), null, { timeout: 20000 });
    await wait(800);
    await page.evaluate(() => __SU.loop.stepN(600));
    await zoomSpam(); await resizeSpam();
    step(`r${r} match + zoom/resize flow=${await flow()}`);
    // 4. replay + zoom + resize
    await page.evaluate(() => __SU.game.match().forceReplay());
    await wait(200); await zoomSpam(24); await resizeSpam(); await wait(500);
    step(`r${r} replay + zoom/resize`);
    // 5. pause menu
    await page.evaluate(() => __SU.game.nav({ type: 'pause' }));
    await wait(200); await zoomSpam(8); await resizeSpam();
    await page.evaluate(() => __SU.game.actions('resume'));
    await wait(300);
    step(`r${r} pause/resume flow=${await flow()}`);
    // 6. context loss / restore during play and zoom
    await page.evaluate(() => __SU.glc?.debugLoseContext?.() ?? document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context')?.loseContext());
    await wait(200); await zoomSpam(4);
    await page.evaluate(() => __SU.glc?.debugRestoreContext?.() ?? document.querySelector('canvas').getContext('webgl2').getExtension('WEBGL_lose_context')?.restoreContext());
    await wait(600);
    step(`r${r} context lost+restored`);
    // 7. hidden tab
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await wait(300);
    await page.evaluate(() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); });
    await wait(300);
    step(`r${r} visibility hidden/visible`);
    // 8. half-time → full-time → rematch ×2 → new teams → main menu
    await page.evaluate(() => { const s = __SU.game.match().state; s.aux.halfLen = Math.max(1, s.clock + 0.5); });
    await page.waitForFunction(() => /half/.test(__SU.game.flow()), null, { timeout: 20000 }).catch(() => {});
    await zoomSpam(4); await resizeSpam();
    step(`r${r} half-time flow=${await flow()}`);
    await page.evaluate(() => __SU.game.actions('continue'));
    for (let k = 0; k < 2; k++) {
      await page.evaluate(() => { const s = __SU.game.match().state; s.aux.halfLen = 1; if (s.half < 2) s.half = 2; });
      await page.waitForFunction(() => /full/.test(__SU.game.flow()), null, { timeout: 20000 }).catch(() => {});
      step(`r${r} full-time ${k} flow=${await flow()}`);
      await page.evaluate(() => __SU.game.actions('rematch'));
      await wait(300); await resizeSpam(); await wait(600);
      step(`r${r} rematch ${k} flow=${await flow()}`);
    }
    await page.evaluate(() => { const s = __SU.game.match().state; s.aux.halfLen = 1; s.half = 2; });
    await page.waitForFunction(() => /full/.test(__SU.game.flow()), null, { timeout: 20000 }).catch(() => {});
    await page.evaluate(() => __SU.game.actions('newTeams'));
    await wait(1200);
    step(`r${r} new teams flow=${await flow()}`);
    await page.evaluate(() => __SU.game.actions('mainMenu'));
    await wait(1200);
    step(`r${r} main menu flow=${await flow()}`);
    const s = await stopped();
    if (s) { errors.push(`stopped: ${s}`); break; }
  }
  const st = await page.evaluate(() => ({ error: __SU.error || null, disposedFrames: __SU.renderer?.stats?.disposedFrames ?? null, frames: __SU.loop.tick }));
  step(`final ${JSON.stringify(st)}`);
  if (st.error) errors.push(`__SU.error: ${st.error}`);
} finally {
  await browser.close();
  srv.close?.();
}
const report = { date: new Date().toISOString(), rounds: ROUNDS, errors, log };
fs.writeFileSync(path.join(out, 'u3-crash.json'), JSON.stringify(report, null, 1));
console.log(errors.length ? `FAIL: ${errors.length} error(s)\n${errors.slice(0, 10).join('\n')}` : 'PASS: 0 page errors', rel(path.join(out, 'u3-crash.json')));
process.exit(errors.length ? 1 : 0);
