// u4-verify-video.mjs — U4-verify: a real-time video of one staged foul + card through the restart.
//
// Real game (?go=match, hold mode, 1920x1080, default zoom → 480x270 frame, CPU vs CPU). Steps
// one tick per rendered frame from --from to --to (60 ticks = 1 s), saves the low-res frame ×2
// (960x540) and encodes a 60 fps H.264 mp4 with ffmpeg. With --forceRed the first carded foul
// in the window is upgraded to a straight red on its foul tick (QA only; same as u4-foul-frames).
//   node tools/qa/u4-verify-video.mjs [--seed 14] [--from 0] [--to 1500] [--forceRed 0]
//        [--out docs/tracking/rounds/U4/foul.mp4]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, parseArgs, rel, startServer, launchBrowser } from './lib/harness.mjs';
import { encodePNG } from './lib/png.mjs';

const args = parseArgs();
const SEED = Number(args.seed || 14), FROM = Number(args.from || 0), TO = Number(args.to || 1500);
const FORCE = !!Number(args.forceRed || 0);
const mp4 = path.resolve(ROOT, args.out || 'docs/tracking/rounds/U4/foul.mp4');
const HOLD = () => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; };
function x2(px, w, h) {
  const o = new Uint8Array(w * h * 16);
  for (let y = 0; y < h * 2; y++) for (let x = 0; x < w * 2; x++) { const s = ((y >> 1) * w + (x >> 1)) * 4, d = (y * w * 2 + x) * 4; o[d] = px[s]; o[d + 1] = px[s + 1]; o[d + 2] = px[s + 2]; o[d + 3] = 255; }
  return o;
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'u4vid-'));
const srv = await startServer(); const browser = await launchBrowser();
const log = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(HOLD);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=${SEED}`);
  await page.waitForFunction(() => window.__SU && window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
  await page.evaluate(async ({ FROM, FORCE }) => {
    const C = await import('/src/game/common.js');
    const st = __SU.game.match().state; C.setControl(st, 0, -1);
    while (st.tick < FROM - 30) __SU.loop.stepN(1);
    while (st.tick < FROM) { __SU.loop.stepN(1); __SU.scene.render(1, 0); }
    window.__FORCE = FORCE; window.__forced = false;
  }, { FROM, FORCE });
  let n = 0;
  for (let t = FROM; t < TO; t += 60) {
    const chunk = await page.evaluate(async ({ N }) => {
      const st = __SU.game.match().state, out = [];
      for (let k = 0; k < N; k++) {
        __SU.loop.stepN(1);
        if (window.__FORCE && !window.__forced && st.phase === 'foul' && st.aux.fsCard) { st.aux.fsCard = 2; st.aux.fsWhy = 3; window.__forced = true; }
        __SU.scene.render(1, 0);
        const px = __SU.renderer.readLowRes(), [w, h] = __SU.renderer.frameSize;
        let s = ''; for (let q = 0; q < px.length; q += 0x8000) s += String.fromCharCode.apply(null, px.subarray(q, q + 0x8000));
        out.push({ w, h, b64: btoa(s), tick: st.tick, phase: st.phase });
      }
      return out;
    }, { N: Math.min(60, TO - t) });
    for (const f of chunk) {
      const low = new Uint8Array(Buffer.from(f.b64, 'base64'));
      fs.writeFileSync(path.join(tmp, `f${String(n++).padStart(5, '0')}.png`), encodePNG(x2(low, f.w, f.h), f.w * 2, f.h * 2));
      if (!log.length || log[log.length - 1].phase !== f.phase) log.push({ tick: f.tick, s: +((f.tick - FROM) / 60).toFixed(2), phase: f.phase });
    }
  }
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '60', '-i', path.join(tmp, 'f%05d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', mp4]);
  if (r.status !== 0) throw new Error('ffmpeg: ' + r.stderr);
  console.log(`${n} frames (${(n / 60).toFixed(1)} s) → ${rel(mp4)}; page errors ${errs.length}`);
  console.log('phases:', log.map((p) => `${p.s}s ${p.phase}`).join(' | '));
} finally { await browser.close(); await srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
