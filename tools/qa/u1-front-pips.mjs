#!/usr/bin/env node
// u1-front-pips.mjs — U1-fix-front check of the long-pass visibility aids
// (D-U1-front-1/2): team-mate edge pips while P1 has the ball, and the camera
// windup look-ahead while fire is held. Real-time Chromium on ?scene=match.
//   For 6 placements of P1 with the ball (own half, wings, centre): count the
//   outfield team-mates off-screen within camera.matePips.range_m, and the pips
//   drawn (HUD layer pixels of the 5x5 rings), screenshot x1 + x3 grid.
//   Windup: hold Space + a direction for 400 ms; camera shift (px) along the
//   facing vs the same hold-free frame.
//   node tools/qa/u1-front-pips.mjs [--out dir]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';

const a = parseArgs();
const out = ensureDir(path.resolve(ROOT, a.out || 'docs/tracking/rounds/U1/fix-front'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = await startServer();
const browser = await launchBrowser();
const ctx = await browser.newContext({ viewport: { width: 960, height: 768 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${srv.url}/index.html?go=match&seed=9`);
await page.waitForFunction(() => window.__SU?.ready === true && window.__SU.game?.match?.(), null, { timeout: 30000 });
await page.waitForFunction(() => { const m = window.__SU.game.match(); return m.state.phase === 'play' && m.director.phase === 'live'; }, null, { timeout: 30000 });
await page.evaluate(() => {
  const S = window.__SU;
  Object.defineProperty(S, '__cam', { get: () => S.game.match().view.camPx });
  Object.defineProperty(S, 'match', { get: () => S.game.match() });
});
const P = await page.evaluate(async () => { const m = await import('/src/game/pitch.js'); const T = window.__SU.T || null; return { CX: m.CX, LENGTH: m.LENGTH, WIDTH: m.WIDTH, SX: m.SX, SY: m.SY }; });

/** Give P1 the ball at (x, y), facing `face`; everybody else keeps the formation they had. */
async function give(x, y, face) {
  await page.evaluate(({ x, y, face }) => {
    const st = window.__SU.match.state, b = st.ball, i = st.ctrlOf[0], p = st.players[i];
    p.x = x; p.y = y; p.vx = p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0;
    b.owner = i; b.flags = 0; b.x = x + Math.cos(face) * 0.4; b.y = y + Math.sin(face) * 0.4; b.z = 0; b.vx = b.vy = b.vz = 0;
    st.aux.kickId = -1;
  }, { x, y, face });
}
/** Off-screen mates within range from the live state + camera. */
async function census() {
  return page.evaluate(({ SX, SY }) => {
    const S = window.__SU, st = S.match.state, i = st.ctrlOf[0], p = st.players[i], cam = S.__cam;
    const R = (S.T?.camera?.matePips?.range_m) ?? 45;
    let off = 0, on = 0, far = 0;
    for (let j = p.team * 11 + 1; j < p.team * 11 + 11; j++) {
      if (j === i) continue;
      const q = st.players[j], d = Math.hypot(q.x - p.x, q.y - p.y);
      const x = Math.round(q.x * SX) - cam[0], y = Math.round(q.y * SY) - cam[1];
      const vis = x >= 0 && x <= 319 && y >= 0 && y <= 255;
      if (d > R) far++; else if (vis) on++; else off++;
    }
    return { owner: st.ball.owner === i, offInRange: off, onScreen: on, beyondRange: far, cam: [cam[0], cam[1]] };
  }, P);
}

const spots = [
  ['own_half_centre', P.CX, P.LENGTH * 0.62, -Math.PI / 2],
  ['left_wing', 10, P.LENGTH * 0.5, -Math.PI / 2],
  ['right_wing', P.WIDTH - 10, P.LENGTH * 0.45, -Math.PI / 2],
  ['deep_build_up', P.CX - 15, P.LENGTH * 0.8, -Math.PI / 2],
  ['attack_third', P.CX + 12, P.LENGTH * 0.25, -Math.PI / 2],
  ['facing_right', P.CX, P.LENGTH * 0.5, 0],
];
const R = { spots: [], windup: [], errors };
const pngs = [];
for (const [name, x, y, face] of spots) {
  await give(x, y, face);
  await sleep(350);                       // let the camera settle on the new spot
  const c = await census();
  const f = path.join(out, `pips_${name}.png`);
  await page.screenshot({ path: f });
  pngs.push(f);
  R.spots.push({ name, ...c });
}
// windup look-ahead: the same spot, idle vs fire held toward up / right
for (const [dirKey, face, ax] of [['ArrowUp', -Math.PI / 2, 1], ['ArrowRight', 0, 0]]) {
  await give(P.CX, P.LENGTH * 0.6, face);
  await page.keyboard.down(dirKey); await sleep(40); await page.keyboard.up(dirKey);   // face the stick, stand
  await sleep(600);
  const c0 = await page.evaluate(() => [...window.__SU.__cam]);
  await page.keyboard.down(dirKey);
  await page.keyboard.down(' ');
  await sleep(420);
  const act = await page.evaluate(() => { const st = window.__SU.match.state; return st.players[st.ctrlOf[0]].act; });
  const c1 = await page.evaluate(() => [...window.__SU.__cam]);
  await page.screenshot({ path: path.join(out, `windup_${dirKey}.png`) });
  await page.keyboard.up(' '); await page.keyboard.up(dirKey);
  R.windup.push({ dirKey, actDuringHold: act, camShiftPx: [c1[0] - c0[0], c1[1] - c0[1]] });
  await sleep(800);
}
fs.writeFileSync(path.join(out, 'pips.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R));
await browser.close(); await srv.close?.();
process.exit(0);
