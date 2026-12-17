// u17-solo-shots.mjs — U17 J2 (single-player keeper, LOOK at the play, position aid; D-U17-J2-*): in-match
// screenshots in the real game (headless Chromium), device px into --out.
//
//   node tools/qa/u17-solo-shots.mjs [--out docs/tracking/rounds/U17/J2] [--w 960 --h 768]
//
// Shots: keeper with the ball far (assisted repositioning, position aid ring), keeper holding the ball with the
// B (lofted) bar charging, a striker far out of position (ring + arrow), LOOK held (the view on the ball) and
// released (eased back), OPTIONS (the two new toggles), CONTROLS (LOOK row), CHOOSE YOUR PLAYER (keeper hint).
// Checks (exit 1): no page errors; the position aid is drawn (ring / arrow) where expected; LOOK brings the ball
// on screen and the player is back on screen after the release; the keeper bar is charging.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U17/J2'));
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
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } });
  const step = (n = 2) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); }, n);
  const snap = async (name, n = 2) => {
    await step(n);
    const f = path.join(out, `u17_j2_${name}.png`);
    fs.writeFileSync(f, await page.screenshot({ scale: 'device' }));
    report.shots.push(rel(f));
    console.log('shot', rel(f));
  };
  const nav = (...evs) => page.evaluate((evs) => { for (const e of evs) __SU.game.nav(typeof e === 'string' ? { type: e } : e); }, evs);
  /** Step until open play with the camera framing the solo player. */
  async function toPlay() {
    for (let k = 0; k < 400; k++) {
      const r = await page.evaluate(() => { __SU.loop.stepN(6); __SU.scene.render(1, 0); const m = __SU.game.match(); return { ph: m.state.phase, on: m.cam.solo.on, flow: __SU.game.flow() }; });
      if (r.flow !== 'match:play') { await nav('fire'); continue; }
      if (r.ph === 'play' && r.on) return true;
    }
    return false;
  }
  const info = () => page.evaluate(async () => {
    const P = await import('/src/game/pitch.js');
    const m = __SU.game.match(), st = m.state, i = st.ctrlOf[0], p = st.players[i], b = st.ball, cp = m.view.camPx;
    const fw = m.view.frameW, fh = m.view.frameH;
    const on = (x, y) => x >= 0 && x < fw && y >= 0 && y < fh;
    return { tick: st.tick, phase: st.phase, i, aid: { ...m.hud._s.posAid }, look: m.cam.look,
      pOn: on(p.x * P.SX - cp[0], p.y * P.SY - 0.85 * P.SZ - cp[1]), bOn: on(b.x * P.SX - cp[0], b.y * P.SY - cp[1]),
      dBall: Math.hypot(b.x - p.x, b.y - p.y), owner: b.owner, held: !!(b.flags & 2), loftT: st.ctl[0].loftT };
  });

  // ---- menus: OPTIONS (the two toggles), CONTROLS (LOOK row), PLAYER MODE → CHOOSE YOUR PLAYER (keeper) ----
  await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.go('options'); });
  await snap('options', 4);
  await page.evaluate(() => { __SU.game.menus.go('controls'); });
  await snap('controls', 4);
  await page.evaluate(() => { __SU.game.menus.go('play'); });
  await step(4);
  const idx = await page.evaluate(() => __SU.game.menus.items().findIndex((it) => it.label === 'PLAYER MODE'));
  await page.evaluate((i) => { __SU.game.menus.sel = i; }, idx);
  await nav('fire'); await step(4);
  await nav('fire'); await step(60);
  await nav('pause'); await step(4);
  if ((await page.evaluate(() => __SU.game.menus.screen)) !== 'pickplayer') fail('no CHOOSE YOUR PLAYER screen');
  await nav('up', 'up', 'up', 'up', 'up', 'up', 'up', 'up', 'up');   // to the keeper
  await snap('pick_keeper', 4);

  // ---- keeper: ball far, assisted repositioning + the position aid ring ----
  await nav('fire'); await step(4);
  if (!(await toPlay())) fail('keeper: no open play');
  let r = null;
  for (let k = 0; k < 300; k++) { await step(6); r = await info(); if (r.phase === 'play' && r.dBall > 45 && r.aid.tick === r.tick && r.aid.mark) break; }
  report.checks.keeperFar = r;
  if (!(r && r.aid.mark)) fail(`keeper far: no aid ring ${JSON.stringify(r?.aid)}`);
  await snap('keeper_far_aid', 0);

  // ---- keeper holding the ball, B bar charging ----
  await page.evaluate(async () => {
    const A = await import('/src/game/actions.js');
    const m = __SU.game.match(), st = m.state, p = st.players[0], b = st.ball;
    b.x = p.x; b.y = p.y; b.z = 0; b.owner = -1;
    A.catchBall(m.sim, st, 0);
  });
  await step(40);
  await page.keyboard.down('KeyZ');            // P1 B = the lofted bar
  await step(20);
  r = await info();
  report.checks.keeperBar = r;
  if (!(r.held && r.loftT > 0)) fail(`keeper bar: ${JSON.stringify(r)}`);
  await snap('keeper_ball_bar', 0);
  await page.keyboard.up('KeyZ');
  await step(30);

  // ---- striker far out of position: ring + arrow ----
  await page.evaluate(() => __SU.game.startMatch({ solo: { player: 9 } }));
  if (!(await toPlay())) fail('striker: no open play');
  for (let k = 0; k < 200; k++) {
    await step(6); r = await info();
    if (r.phase === 'play' && r.owner !== r.i) break;
  }
  // move him 25 m sideways from where he stands (the AI never moves a human-run player): far from his spot
  await page.evaluate(async () => {
    const P = await import('/src/game/pitch.js');
    const m = __SU.game.match(), st = m.state, p = st.players[st.ctrlOf[0]];
    p.x = p.x < P.CX ? Math.min(P.WIDTH - 3, p.x + 25) : Math.max(3, p.x - 25);
  });
  let aidShot = false;
  for (let k = 0; k < 60 && !aidShot; k++) {
    await step(2); r = await info();
    if (r.aid.tick === r.tick && r.aid.dir >= 0) { aidShot = true; await snap('striker_aid_arrow', 0); }
  }
  report.checks.strikerAid = r;
  if (!aidShot) fail(`striker: no aid arrow ${JSON.stringify(r?.aid)}`);
  // 14 m from his spot (sideways, toward the middle): the ring and the arrow both on screen
  await page.evaluate(async () => {
    const A = await import('/src/game/posaid.js'), P = await import('/src/game/pitch.js');
    const m = __SU.game.match(), st = m.state, p = st.players[st.ctrlOf[0]], o = new Float64Array(3);
    if (A.posAid(m.sim, st, 0, o)) { p.x = o[0] + (o[0] > P.CX ? -14 : 14); p.y = o[1] + 2; }
  });
  let ringShot = false;
  for (let k = 0; k < 30 && !ringShot; k++) {
    await step(1); r = await info();
    if (r.aid.tick === r.tick && r.aid.dir >= 0 && r.aid.mark) { ringShot = true; await snap('striker_aid_ring', 0); }
  }
  report.checks.strikerRing = r;
  if (!ringShot) fail(`striker: no ring + arrow frame ${JSON.stringify(r?.aid)}`);

  // ---- LOOK at the play: find a split frame (ball off screen), hold LOOK, release ----
  let split = false;
  for (let k = 0; k < 400 && !split; k++) {
    await step(6); r = await info();
    split = r.phase === 'play' && !r.bOn && r.pOn;
  }
  if (!split) fail('look: no frame with the ball off screen');
  await snap('look_before', 0);
  await page.evaluate(() => { __SU.game.match().qaLook = true; });
  await step(50); r = await info();
  report.checks.lookHeld = r;
  if (!r.bOn) fail(`look held: the ball is not on screen ${JSON.stringify(r)}`);
  await snap('look_held', 0);
  await page.evaluate(() => { __SU.game.match().qaLook = false; });
  await step(10); await snap('look_return_10', 0);
  await step(60); r = await info();
  report.checks.lookReleased = r;
  if (!r.pOn) fail('look released: the player is not back on screen');
  await snap('look_released', 0);

  if (errs.length) fail(`page errors: ${errs.slice(0, 3).join(' | ')}`);
} finally {
  await browser.close();
  srv.close?.();
}
fs.writeFileSync(path.join(out, 'u17_j2_report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.checks, null, 1).slice(0, 2000));
process.exit(fails ? 1 : 0);
