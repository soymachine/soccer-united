// u2-zoom.mjs — U2 fullscreen variable frame + zoom QA (D-U2-front-1..4).
//
// For every viewport (CSS size × DPR) and every zoom level of that screen, opens
// the real game (?go=match, hold mode, a seeded CPU match), steps into play,
// renders, and checks against the device-px screenshot of the page:
//   fill     the canvas covers the viewport and the frame covers the canvas
//            (layout.x/y ≤ 0, fw·s ≥ cw, fh·s ≥ ch): no letterbox;
//   pixels   the screenshot equals the nearest upscale of renderer.readLowRes()
//            (fw × fh) at scale s and offset (x, y): every game pixel is an
//            s × s block (no stretched / uneven pixels, no filtering);
//   hud      the clock (frame right edge) and holder box (left) ink is inside the
//            frame; camera.lim box consistent with the view.
// Writes PNG screenshots + u2-zoom.json into --out (default docs/tracking/rounds/U2/front).
//
//   node tools/qa/u2-zoom.mjs [--out dir] [--quick] [--pitch large] [--ticks 900]

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene } from './lib/harness.mjs';
import { encodePNG, decodePNG } from './lib/png.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U2/front'));
const VIEWPORTS = [
  { name: '1920x1080', width: 1920, height: 1080, dpr: 1 },
  { name: '1366x768', width: 1366, height: 768, dpr: 1 },
  { name: '1280x1024', width: 1280, height: 1024, dpr: 1 },
  { name: '390x844p', width: 390, height: 844, dpr: 3, touch: true },
  { name: '844x390l', width: 844, height: 390, dpr: 3, touch: true },
];
const vps = args.quick ? VIEWPORTS.slice(0, 1) : VIEWPORTS;
const ticks = Number(args.ticks || 900);
const pitch = args.pitch || 'large';

const srv = await startServer();
const browser = await launchBrowser();
const report = { date: new Date().toISOString(), pitch, ticks, viewports: [] };
let fails = 0;
try {
  for (const vp of vps) {
    const ctxB = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr, hasTouch: !!vp.touch, isMobile: !!vp.touch });
    await ctxB.addInitScript((p) => { try { localStorage.setItem('su.options', JSON.stringify({ pitchSize: p })); } catch { /* */ } }, pitch);
    // hold mode (harness): rAF is captured, the test steps the loop itself
    await ctxB.addInitScript(() => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; });
    const page = await ctxB.newPage();
    const errs = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=7`);
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
    await page.waitForFunction(() => window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
    await page.evaluate((n) => { __SU.loop.stepN(n); }, ticks);
    const levels = await page.evaluate(() => __SU.zoomInfo());
    const vr = { ...vp, levels: levels.scales, def: levels.def, shots: [] };
    for (let i = 0; i < levels.n; i++) {
      const info = await page.evaluate((z) => { const zi = __SU.game.setZoom(z); __SU.loop.stepN(2); __SU.scene.render(1, 0); return zi; }, i - levels.def);
      const d = await page.evaluate(() => {
        const L = __SU.layout, r = __SU.renderer, px = r.readLowRes(), [fw, fh] = r.frameSize;
        let s = ''; for (let k = 0; k < px.length; k += 0x8000) s += String.fromCharCode.apply(null, px.subarray(k, k + 0x8000));
        const m = __SU.game.match(), cam = m.cam, lim = cam.lim, layer = __SU.game.layer;
        // HUD ink extent (layer cells ≠ 0) in the top text row (clock / holder box)
        let x0 = 1e9, x1 = -1;
        for (let y = 4; y < 16; y++) for (let x = 0; x < layer.w; x++) if (layer.px[y * layer.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; }
        return { L: { ...L }, fw, fh, b64: btoa(s), cam: [...m.view.camPx], lim: { ...lim }, camWH: [cam.w, cam.h], hudX: [x0, x1], layerWH: [layer.w, layer.h],
          canvas: [__SU.canvas.width, __SU.canvas.height], css: [innerWidth, innerHeight], dpr: devicePixelRatio };
      });
      const low = new Uint8Array(Buffer.from(d.b64, 'base64'));
      const shotBuf = await page.screenshot({ scale: 'device' });
      const shot = decodePNG(shotBuf);
      const L = d.L, sc = L.scale;
      // pixel check: screenshot (device px) vs nearest upscale of the low-res frame
      let bad = 0, n = 0, black = 0;
      const W = shot.w, H = shot.h, ch = 4;
      for (let y = 0; y < H; y += 1) {
        const fy = Math.floor((y - L.y) / sc);
        for (let x = 0; x < W; x += 1) {
          const fx = Math.floor((x - L.x) / sc);
          const o = (y * W + x) * ch;
          const r = shot.rgba[o], g = shot.rgba[o + 1], b = shot.rgba[o + 2];
          if (r === 0 && g === 0 && b === 0 && (x === 0 || y === 0 || x === W - 1 || y === H - 1)) black++;
          if (fx < 0 || fy < 0 || fx >= d.fw || fy >= d.fh) { bad++; n++; continue; }
          const q = (fy * d.fw + fx) * 4;
          if (Math.abs(low[q] - r) > 1 || Math.abs(low[q + 1] - g) > 1 || Math.abs(low[q + 2] - b) > 1) bad++;
          n++;
        }
      }
      const fill = L.x <= 0 && L.y <= 0 && L.fw * sc + L.x >= L.cw && L.fh * sc + L.y >= L.ch && d.canvas[0] === W && d.canvas[1] === H;
      const hudOk = d.hudX[1] >= 0 && d.hudX[1] <= d.fw - 1 && d.hudX[1] >= d.fw - 12 && d.layerWH[0] === d.fw && d.layerWH[1] === d.fh;
      const camOk = d.camWH[0] === d.fw && d.camWH[1] === d.fh && d.cam[0] >= d.lim.x0 && d.cam[0] <= d.lim.x1 && d.cam[1] >= d.lim.y0 && d.cam[1] <= d.lim.y1;
      const name = `${vp.name}_z${i}_s${sc}_${d.fw}x${d.fh}`;
      fs.writeFileSync(path.join(out, `${name}.png`), shotBuf);
      if (i === levels.def || args.lowres) fs.writeFileSync(path.join(out, `${name}_lowres.png`), encodePNG(low, d.fw, d.fh));
      const ok = fill && bad === 0 && hudOk && camOk && !errs.length;
      if (!ok) fails++;
      vr.shots.push({ level: i, scale: sc, frame: [d.fw, d.fh], offset: [L.x, L.y], default: i === levels.def, fill, pixelMismatch: bad, pixels: n, edgeBlack: black, hudX: d.hudX, hudOk, cam: d.cam, lim: d.lim, camOk, file: rel(path.join(out, `${name}.png`)), ok });
      console.log(`${vp.name} level ${i}${i === levels.def ? '*' : ' '} s${sc} frame ${d.fw}x${d.fh} off ${L.x},${L.y} fill ${fill} mismatch ${bad}/${n} hud ${d.hudX} cam ${d.cam} ${ok ? 'OK' : 'FAIL'}`);
    }
    vr.errors = errs;
    report.viewports.push(vr);
    await ctxB.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
report.fails = fails;
fs.writeFileSync(path.join(out, 'u2-zoom.json'), JSON.stringify(report, null, 1));
console.log(`fails ${fails} → ${rel(path.join(out, 'u2-zoom.json'))}`);
process.exit(fails ? 1 : 0);
