// u16-solo-shots.mjs — U16 J1 (single-player mode, D-U16-J1-*): screenshots of PLAY → PLAYER MODE → team
// select → CHOOSE YOUR PLAYER, and in-match frames of a keeper and of a striker with the ball far away
// (split framing, ball arrow + distance, radar forced on) and close (together framing). Device px into --out.
//
//   node tools/qa/u16-solo-shots.mjs [--out docs/tracking/rounds/U16/J1] [--w 960 --h 768]
//
// Checks (exit 1 on a failure): no page errors; the menu flow reaches the player list with 11 rows; the
// match starts in single-player mode on the picked slot; control never moves in the frames played; the
// picked player is on screen in every framed frame sampled; a ball arrow is drawn while the ball is off screen.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U16/J1'));
const W = Number(args.w || 960), H = Number(args.h || 768);
const srv = await startServer();
const browser = await launchBrowser();
const report = { shots: [], checks: {} };
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };
try {
  const ctxB = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await ctxB.addInitScript(() => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; });
  const page = await ctxB.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`.slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=5`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } });
  const step = (n = 2) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); }, n);
  const snap = async (name, n = 2) => {
    await step(n);
    const f = path.join(out, `u16_j1_${name}.png`);
    fs.writeFileSync(f, await page.screenshot({ scale: 'device' }));
    report.shots.push(rel(f));
    console.log('shot', rel(f));
  };
  const nav = (...evs) => page.evaluate((evs) => { for (const e of evs) __SU.game.nav(typeof e === 'string' ? { type: e } : e); }, evs);
  const screen = () => page.evaluate(() => __SU.game.menus.screen);

  // ---- menus: PLAY → PLAYER MODE ----
  await page.evaluate(() => { __SU.game.menus.go('play'); });
  await step(4);
  const idx = await page.evaluate(() => __SU.game.menus.items().findIndex((it) => it.label === 'PLAYER MODE'));
  if (idx < 0) fail('no PLAYER MODE item');
  await page.evaluate((i) => { __SU.game.menus.sel = i; }, idx);
  await snap('menu_play', 4);
  await nav('fire');
  await step(4);
  if ((await screen()) !== 'teams') fail(`after PLAYER MODE: ${await screen()}`);
  await nav('fire');            // P1 locks his team, the CPU picks
  await step(60);
  await snap('teams', 2);
  await nav('pause');           // START = quick start (saved / default tactic) → CHOOSE YOUR PLAYER
  await step(4);
  if ((await screen()) !== 'pickplayer') fail(`after quick start: ${await screen()}`);
  const rows = await page.evaluate(() => __SU.game.menus.items().length);
  report.checks.rows = rows;
  if (rows !== 11) fail(`player list rows ${rows}`);
  await snap('pick_forward', 4);
  await nav('up', 'up', 'up', 'up', 'up', 'up', 'up', 'up', 'up');   // to the keeper (sel 9 → 0)
  await snap('pick_keeper', 4);

  /** Play the match until open play, then sample frames; shots when the ball is far / near. */
  async function playAndShoot(tag, slot) {
    const st0 = await page.evaluate(() => { const m = __SU.game.match(); return m ? { ctrl: m.state.ctrlOf[0], solo: m.state.ctl[0].solo, flow: __SU.game.flow() } : null; });
    if (!st0 || st0.ctrl !== slot || st0.solo !== 1) fail(`${tag}: match not in single-player mode on slot ${slot}: ${JSON.stringify(st0)}`);
    let far = 0, near = 0, off = 0, framed = 0, arrows = 0, moved = 0;
    for (let k = 0; k < 900 && (far < 2 || near < 1); k++) {
      const r = await page.evaluate(async () => {
        const P = await import('/src/game/pitch.js');
        __SU.loop.stepN(6); __SU.scene.render(1, 0);
        const m = __SU.game.match(), st = m.state, cam = m.cam, i = st.ctrlOf[0], p = st.players[i];
        const fw = m.view.frameW, fh = m.view.frameH, cp = m.view.camPx;
        const sx = p.x * P.SX - cp[0], sy = p.y * P.SY - 0.85 * P.SZ - cp[1];
        return { tick: st.tick, phase: st.phase, i, on: cam.solo.on, split: cam.solo.split,
          inView: sx >= 0 && sx < fw && sy >= 0 && sy < fh, arrowTick: m.hud._s.ballArrow.tick, flow: __SU.game.flow() };
      });
      if (r.flow !== 'match:play') { await nav('fire'); continue; }
      if (r.i !== slot) moved++;
      if (r.on && r.phase === 'play') { framed++; if (!r.inView) off++; }
      if (r.on && r.arrowTick === r.tick) arrows++;
      if (r.phase === 'play' && r.on && r.split && r.arrowTick === r.tick && far < 2 && k > 20 + far * 60) { far++; await snap(`${tag}_far${far}`, 0); }
      if (r.phase === 'play' && r.on && !r.split && near < 1 && k > 40) { near++; await snap(`${tag}_near`, 0); }
    }
    report.checks[tag] = { framed, off, arrows, far, near, moved };
    if (moved) fail(`${tag}: control moved ${moved} times`);
    if (far < 1) fail(`${tag}: no far-ball frame with an arrow`);
    if (off) fail(`${tag}: the player was off screen in ${off} framed samples (incl. eases after restarts)`);
  }
  // keeper
  await nav('fire');
  await step(4);
  await playAndShoot('keeper', 0);
  // striker: back to the menus and start again with &player=9 through the QA hook
  await page.evaluate(() => __SU.game.startMatch({ solo: { player: 9 } }));
  await step(4);
  await playAndShoot('striker', 9);
  if (errs.length) fail(`page errors: ${errs.slice(0, 3).join(' | ')}`);
} finally {
  await browser.close();
  srv.close?.();
}
fs.writeFileSync(path.join(out, 'u16_j1_report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.checks));
process.exit(fails ? 1 : 0);
