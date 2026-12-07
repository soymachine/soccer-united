#!/usr/bin/env node
// u1-realtime-critic.mjs — U1/player-critic real-time keyboard play in Chromium (no hold
// mode): tap / hold / lob (inside and outside the window) / ±90° curl trials with real
// key presses, key→kick latency, and the camera vs fast long balls (ball screen position
// per rendered frame, frames off-screen). Writes JSON + a video + x1 frames to --out.
//   node tools/qa/u1-realtime-critic.mjs [--out dir]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';

const a = parseArgs();
const out = ensureDir(path.resolve(ROOT, a.out || 'docs/tracking/rounds/U1/player-critic'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = await startServer();
const browser = await launchBrowser();
const ctxB = await browser.newContext({ viewport: { width: 960, height: 768 }, recordVideo: { dir: out, size: { width: 960, height: 768 } } });
const page = await ctxB.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(`${srv.url}/index.html?scene=match&seed=11&home=ENG&away=GER`);
await page.waitForFunction(() => window.__SU?.ready === true && window.__SU.match, null, { timeout: 30000 });
await page.waitForFunction(() => window.__SU.match.state.phase === 'play', null, { timeout: 30000 });
// per rendered frame: ball screen position (px in the 320x256 frame) and camera
await page.evaluate(() => {
  const S = window.__SU, r = S.renderer, orig = r.frame.bind(r);
  S.__rec = []; S.__on = false;
  r.frame = (view, ...rest) => {
    if (S.__on) {
      const st = S.match.state, b = st.ball, P = S.__P;
      S.__rec.push([performance.now(), view.camPx[0], view.camPx[1], b.x, b.y, b.z, Math.hypot(b.vx, b.vy)]);
    }
    return orig(view, ...rest);
  };
});
const { SX, SY } = await page.evaluate(async () => { const m = await import('/src/game/pitch.js'); return { SX: m.SX, SY: m.SY, CX: m.CX, LENGTH: m.LENGTH }; });
const P = await page.evaluate(async () => { const m = await import('/src/game/pitch.js'); return { CX: m.CX, LENGTH: m.LENGTH, WIDTH: m.WIDTH }; });

/** Freeze-place: P1's player i with the ball at (x, y) facing up; mates and opponents placed. */
async function setup(x, y, mates, oppY) {
  await page.evaluate(({ x, y, mates, oppY }) => {
    const st = window.__SU.match.state, b = st.ball;
    const put = (p, px, py) => { p.x = px; p.y = py; p.vx = 0; p.vy = 0; p.face = -Math.PI / 2; p.act = 'idle'; p.actT = 0; };
    for (let k = 1; k < 11; k++) put(st.players[11 + k], 3 + k, oppY);
    for (let k = 1; k < 11; k++) put(st.players[k], 3 + k * 0.9, oppY + 2);
    const i = 9, p = st.players[i];
    put(p, x, y);
    mates.forEach(([j, mx, my]) => put(st.players[j], mx, my));
    b.owner = i; b.flags = 0; b.x = x; b.y = y - 0.4; b.z = 0; b.vx = b.vy = b.vz = 0; b.spin = 0;
    st.aux.kickId = -1; st.aux.noOwnT = 0;
    if (st.ctrlOf[0] !== i) { st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = i; p.ctrl = 0; }
  }, { x, y, mates, oppY });
}
/** One trial: hold dir key, press Space for holdMs, release, then after `afterMs` press `gestKey`. */
async function trial(name, { holdMs, dirKey = 'ArrowUp', gestKey = null, afterMs = 0, releaseDirFirst = true, mates = [], watchMs = 1600, frames = false }) {
  await setup(P.CX, 110, mates, 4);
  await sleep(120);
  await page.evaluate(() => { const S = window.__SU; S.__k = null; S.__apex = 0; S.__xs = []; S.__t0 = performance.now(); S.__kickT = null;
    const st = S.match.state; S.__p0 = { x: st.ball.x, y: st.ball.y };
    S.__iv = setInterval(() => { const st = S.match.state, b = st.ball;
      if (S.__kickT === null && b.owner < 0) { S.__kickT = performance.now(); S.__k = { vx: b.vx, vy: b.vy, passTo: st.aux.passTo }; }
      if (S.__kickT !== null && b.owner < 0) { S.__apex = Math.max(S.__apex, b.z); S.__xs.push([+(b.x - S.__p0.x).toFixed(2), +(b.y - S.__p0.y).toFixed(2), +b.z.toFixed(2)]); }
    }, 16); });
  await page.keyboard.down(dirKey);
  const tPress = Date.now();
  await page.keyboard.down(' ');
  await sleep(holdMs);
  await page.keyboard.up(' ');
  const tRel = Date.now();
  if (gestKey) {
    await sleep(afterMs);
    if (releaseDirFirst) await page.keyboard.up(dirKey);
    await page.keyboard.down(gestKey);
  }
  const shots = [];
  if (frames) for (const ms of [250, 500, 750]) { await sleep(ms === 250 ? 250 : 250); shots.push(await page.screenshot()); }
  await sleep(watchMs);
  await page.keyboard.up(dirKey); if (gestKey) await page.keyboard.up(gestKey);
  const r = await page.evaluate(() => { const S = window.__SU; clearInterval(S.__iv); return { k: S.__k, apex: S.__apex, kickAfterRelMs: S.__kickT ? S.__kickT - 0 : null, xs: S.__xs, st: { passTo: S.match.state.aux.passTo } }; });
  const k = r.k || { vx: 0, vy: 0 };
  const res = { name, holdMs, afterMs, speed: +Math.hypot(k.vx, k.vy).toFixed(2), dirDeg: +(Math.atan2(k.vy, k.vx) * 180 / Math.PI).toFixed(1), passTo: k.passTo,
    apex: +r.apex.toFixed(2), latX: r.xs.length ? r.xs[Math.min(r.xs.length - 1, 40)][0] : null, freeFlightSamples: r.xs.length };
  shots.forEach((b, n) => fs.writeFileSync(path.join(out, `${name}_${n}.png`), b));
  return res;
}
const R = { trials: [] };
const mates = [[6, P.CX + 8, 106], [7, P.CX - 3, 88], [8, P.CX + 2, 70]];   // 7 is nearest in the up cone (22 m), 6 is nearest overall (9 m, 63° off)
R.trials.push(await trial('tap_up', { holdMs: 60, mates }));
R.trials.push(await trial('tap_right', { holdMs: 60, mates, dirKey: 'ArrowRight' }));
R.trials.push(await trial('hold_200', { holdMs: 200, mates }));
R.trials.push(await trial('hold_450', { holdMs: 450, mates }));
R.trials.push(await trial('hold_450_lob_150', { holdMs: 450, gestKey: 'ArrowDown', afterMs: 150, mates, frames: true }));
R.trials.push(await trial('hold_450_lob_late_700', { holdMs: 450, gestKey: 'ArrowDown', afterMs: 700, mates }));
R.trials.push(await trial('tap_lob_150', { holdMs: 60, gestKey: 'ArrowDown', afterMs: 150, mates }));
const far = [[6, P.CX + 30, 120]];
R.trials.push(await trial('hold_400_nogesture', { holdMs: 400, mates: far }));
R.trials.push(await trial('hold_400_curlR_120', { holdMs: 400, gestKey: 'ArrowRight', afterMs: 120, mates: far }));
R.trials.push(await trial('hold_400_curlL_120', { holdMs: 400, gestKey: 'ArrowLeft', afterMs: 120, mates: far }));
R.trials.push(await trial('hold_400_curlR_diag_120', { holdMs: 400, gestKey: 'ArrowRight', afterMs: 120, releaseDirFirst: false, mates: far }));
R.trials.push(await trial('tap_curlR_100', { holdMs: 60, gestKey: 'ArrowRight', afterMs: 100, mates: [[7, P.CX, 80]] }));
R.trials.push(await trial('tap_nogesture', { holdMs: 60, mates: [[7, P.CX, 80]] }));

// camera vs a full-power strong pass up the pitch from deep (ball from y 130 m)
async function camTrial(name, y0) {
  await setup(P.CX - 10, y0, [], 4);
  await sleep(200);
  await page.evaluate(() => { window.__SU.__rec = []; window.__SU.__on = true; });
  await page.keyboard.down('ArrowUp'); await page.keyboard.down(' '); await sleep(650); await page.keyboard.up(' ');
  await sleep(2500); await page.keyboard.up('ArrowUp');
  const rec = await page.evaluate(() => { window.__SU.__on = false; return window.__SU.__rec; });
  let off = 0, edge = 0, maxV = 0; const dts = [];
  for (let n = 0; n < rec.length; n++) {
    const [t, cx, cy, bx, by, bz, v] = rec[n];
    const sx = bx * SX - cx, sy = by * SY - bz * 10.8 - cy;
    if (sx < 0 || sx >= 320 || sy < 0 || sy >= 256) off++; else if (sx < 16 || sx > 304 || sy < 16 || sy > 240) edge++;
    maxV = Math.max(maxV, v); if (n) dts.push(t - rec[n - 1][0]);
  }
  dts.sort((x, y) => x - y);
  return { name, frames: rec.length, ballOffscreen: off, ballWithin16pxOfEdge: edge, maxBallSpeed: +maxV.toFixed(1), frameDtP50: +dts[dts.length >> 1].toFixed(1), frameDtMax: +dts[dts.length - 1].toFixed(1) };
}
R.camera = [await camTrial('strongpass_up_from_130m', 130), await camTrial('strongpass_up_from_90m', 90)];
// AI-vs-AI style idle: let the CPU play 20 s with P1 idle and record camera
await page.evaluate(() => { window.__SU.__rec = []; window.__SU.__on = true; });
await sleep(8000);
R.cpuCam = await page.evaluate(({ SX, SY }) => { const S = window.__SU; S.__on = false; let off = 0; for (const [t, cx, cy, bx, by, bz] of S.__rec) { const sx = bx * SX - cx, sy = by * SY - bz * 10.8 - cy; if (sx < 0 || sx >= 320 || sy < 0 || sy >= 256) off++; } return { frames: S.__rec.length, off }; }, { SX, SY });
await page.screenshot({ path: path.join(out, 'realtime_end.png') });
R.errors = errors;
await ctxB.close();
await browser.close(); srv.close?.(); srv.stop?.();
fs.writeFileSync(path.join(out, 'realtime.json'), JSON.stringify(R, null, 1));
console.log(JSON.stringify(R, null, 1));
process.exit(0);
