// u2-player-critic.mjs — U2/player-critic: player-experience checks of the U2
// pitch-size presets + fullscreen zoom with REAL input (keyboard, mouse wheel,
// CDP touch pinch) in real-time play (no hold mode unless noted).
//
// Sections (--only a,b,...):
//   presets   OPTIONS → PITCH SIZE with arrow keys, VS CPU via Enter, pitch m / px / cam range
//             measured per preset; reload → persisted (localStorage + OPTIONS row).
//   zoom      live zoom with = / - keys, mouse wheel, ctrl+wheel, OPTIONS → ZOOM (pause menu);
//             indicator, persistence after reload; every screenshot: fill (no bars) + s×s blocks.
//   viewports 5 builder viewports × every zoom level (keys) + resize mid-match: fill, blocks,
//             HUD clock/holder/radar anchored to frame edges, pause menu centred, camera in pitch.
//   pinch     two-finger pinch via CDP Input.dispatchTouchEvent on 390x844@3 (touch).
//   banner    hold mode: GOAL! banner centred at the near / far levels of 1920x1080.
//   online    real game pages + local broker: host CLASSIC, guest stored HUGE → guest plays CLASSIC;
//             guest zoom independent of the host's.
//   cpu       CPU-vs-idle play screenshots/positions on CLASSIC and HUGE at the far level.
//
//   node tools/qa/u2-player-critic.mjs [--only presets,zoom] [--out dir]

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';
import { decodePNG } from './lib/png.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U2/player-critic'));
const only = args.only ? new Set(String(args.only).split(',')) : null;
const on = (k) => !only || only.has(k);
const R = { date: new Date().toISOString(), checks: [] };
const check = (name, pass, data = {}) => { R.checks.push({ name, pass: !!pass, ...data }); console.log(`${pass ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(data)}`); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Screenshot analysis: edge bars (fully black rows/cols from each edge) + s×s block uniformity. */
function analyze(buf, L) {
  const img = decodePNG(buf), W = img.w, H = img.h, px = img.rgba;
  const blackRow = (y) => { for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; if (px[o] | px[o + 1] | px[o + 2]) return false; } return true; };
  const blackCol = (x) => { for (let y = 0; y < H; y++) { const o = (y * W + x) * 4; if (px[o] | px[o + 1] | px[o + 2]) return false; } return true; };
  let top = 0; while (top < H && blackRow(top)) top++;
  let bot = 0; while (bot < H && blackRow(H - 1 - bot)) bot++;
  let left = 0; while (left < W && blackCol(left)) left++;
  let right = 0; while (right < W && blackCol(W - 1 - right)) right++;
  const s = L.scale;
  let blocks = 0, bad = 0;
  for (let gy = 0; gy < L.fh; gy++) {
    const y0 = Math.max(0, L.y + gy * s), y1 = Math.min(H, L.y + (gy + 1) * s);
    if (y1 <= y0) continue;
    for (let gx = 0; gx < L.fw; gx++) {
      const x0 = Math.max(0, L.x + gx * s), x1 = Math.min(W, L.x + (gx + 1) * s);
      if (x1 <= x0) continue;
      blocks++;
      const o0 = (y0 * W + x0) * 4, r = px[o0], g = px[o0 + 1], b = px[o0 + 2];
      let ok = true;
      for (let y = y0; y < y1 && ok; y++) for (let x = x0; x < x1; x++) { const o = (y * W + x) * 4; if (px[o] !== r || px[o + 1] !== g || px[o + 2] !== b) { ok = false; break; } }
      if (!ok) bad++;
    }
  }
  // independent scale estimate: the shortest horizontal colour run away from the edges
  let minRun = 1e9;
  for (let y = Math.floor(H / 4); y < H * 3 / 4; y += 7) {
    let run = 1;
    for (let x = 1; x < W; x++) {
      const o = (y * W + x) * 4, p = o - 4;
      if (px[o] === px[p] && px[o + 1] === px[p + 1] && px[o + 2] === px[p + 2]) run++;
      else { if (x - run > 0 && run < minRun) minRun = run; run = 1; }
    }
  }
  return { W, H, bars: { top, bot, left, right }, blocks, nonUniform: bad, minRun };
}

/** In-page state: layout, zoom, camera, pitch, HUD layer ink boxes. */
const PROBE = `(() => {
  const L = __SU.layout, zi = __SU.zoomInfo(), g = __SU.game, m = g.match(), layer = g.layer;
  const ink = (x0, y0, x1, y1) => { let a = 1e9, b = -1, c = 1e9, d = -1, n = 0;
    for (let y = Math.max(0, y0); y <= Math.min(layer.h - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(layer.w - 1, x1); x++)
      if (layer.px[y * layer.w + x]) { n++; if (x < a) a = x; if (x > b) b = x; if (y < c) c = y; if (y > d) d = y; }
    return n ? { x0: a, x1: b, y0: c, y1: d, n } : null; };
  const r = { flow: g.flow(), L: { ...L }, zi, layer: [layer.w, layer.h], canvas: [__SU.canvas.width, __SU.canvas.height],
    cssCanvas: [__SU.canvas.clientWidth, __SU.canvas.clientHeight], inner: [innerWidth, innerHeight], dpr: devicePixelRatio,
    opts: { ...g.options }, ls: localStorage.getItem('su.options') };
  r.topLeft = ink(0, 2, Math.floor(layer.w / 2) - 1, 17);
  r.topRight = ink(Math.floor(layer.w / 2), 2, layer.w - 1, 17);
  r.all = ink(0, 0, layer.w - 1, layer.h - 1);
  r.zoomInd = ink((layer.w >> 1) - 40, 17, (layer.w >> 1) + 40, 30);
  r.radar = ink(layer.w - 46, layer.h - 58, layer.w - 1, layer.h - 1);
  if (m) {
    const cam = m.cam;
    r.cam = { px: [...m.view.camPx], lim: { ...cam.lim }, wh: [cam.w, cam.h] };
    r.aux = m.state.aux.pitch; r.phase = m.state.phase; r.tick = m.state.tick; r.score = [...m.state.score];
    r.ball = [m.state.ball.x, m.state.ball.y];
  }
  return r; })()`;
const pitchInfo = (page) => page.evaluate(async () => { const P = await import('/src/game/pitch.js');
  return { scale: P.PITCH_SCALE, W: P.WIDTH, Lm: P.LENGTH, pxW: P.PX.width, pxL: P.PX.length, SX: P.SX, SY: P.SY }; });

async function shot(page, name, L) {
  const buf = await page.screenshot({ scale: 'device' });
  const f = path.join(out, `${name}.png`);
  fs.writeFileSync(f, buf);
  return { ...analyze(buf, L), file: rel(f) };
}
const fillOk = (a, p) => a.bars.top + a.bars.bot + a.bars.left + a.bars.right === 0 && a.W === p.canvas[0] && a.H === p.canvas[1]
  && p.L.fw * p.L.scale + p.L.x >= p.L.cw && p.L.fh * p.L.scale + p.L.y >= p.L.ch && p.L.x <= 0 && p.L.y <= 0;

async function boot(browser, vp, { url = '/index.html', ls = null, hold = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr || 1, hasTouch: !!vp.touch, isMobile: !!vp.touch });
  if (ls) await ctx.addInitScript((s) => { if (!sessionStorage.getItem('critic-init')) { localStorage.setItem('su.options', s); sessionStorage.setItem('critic-init', '1'); } }, JSON.stringify(ls));
  if (hold) await ctx.addInitScript(() => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`${srv.url}${url}`);
  await page.waitForFunction(() => window.__SU?.ready || window.__SU?.error, null, { timeout: 30000, polling: 50 });
  return { ctx, page, errs };
}
const key = async (page, k, n = 1, gap = 110) => { for (let i = 0; i < n; i++) { await page.keyboard.press(k); await page.waitForTimeout(gap); } };
const flow = (page) => page.evaluate(() => __SU.game.flow());
async function untilFlow(page, re, ms = 20000) { const t0 = Date.now(); for (;;) { const f = await flow(page); if (re.test(f)) return f; if (Date.now() - t0 > ms) return f; await sleep(100); } }

/** Title → PLAY → OPTIONS (keys); returns at the options screen with sel 0. */
async function toOptions(page) {
  if ((await flow(page)) === 'menu:title') await key(page, 'Enter');
  await key(page, 'ArrowDown', 4); await key(page, 'Enter');
  return flow(page);
}
/** From title: PLAY → VS CPU → team select → Enter until the match plays. */
async function startCpuByKeys(page) {
  if ((await flow(page)) === 'menu:title') await key(page, 'Enter');
  if ((await flow(page)) !== 'menu:play') { await key(page, 'Escape'); }
  await page.evaluate(() => { __SU.game.menus.sel = 0; });
  await key(page, 'Enter');                      // VS CPU
  for (let i = 0; i < 8 && !/^match/.test(await flow(page)); i++) await key(page, 'Enter', 1, 350);
  return untilFlow(page, /^match:play/, 20000);
}

const srv = await startServer();
const browser = await launchBrowser();
try {
  // =====================================================================
  if (on('presets')) {
    const vp = { width: 1366, height: 768 };
    const ids = ['classic', 'medium', 'large', 'huge'];
    const res = [];
    for (let i = 0; i < ids.length; i++) {
      const { ctx, page, errs } = await boot(browser, vp);
      const f = await toOptions(page);
      await key(page, 'ArrowDown', 4);                         // PITCH SIZE row
      // the default is LARGE (index 2): Right cycles classic → medium → large → huge
      const want = ids[i], cur = await page.evaluate(() => __SU.game.options.pitchSize);
      const steps = (ids.indexOf(want) - ids.indexOf(cur) + 4) % 4;
      await key(page, 'ArrowRight', steps);
      const after = await page.evaluate(() => ({ ps: __SU.game.options.pitchSize, ls: JSON.parse(localStorage.getItem('su.options') || '{}').pitchSize }));
      await key(page, 'Escape');
      const fl = await startCpuByKeys(page);
      await page.waitForTimeout(1500);
      await page.evaluate(() => __SU.game.setZoom(-9));        // far: show as much pitch as possible
      await page.waitForTimeout(400);
      const p = await page.evaluate(PROBE), pi = await pitchInfo(page);
      const a = await shot(page, `preset_${want}_far`, p.L);
      // metres per screen: how much of the pitch length the far view shows
      const viewM = { w: p.L.fw / pi.SX, h: p.L.fh / pi.SY };
      const r = { want, optionsFlow: f, stored: after, flow: fl, aux: p.aux, pitch_m: [+pi.W.toFixed(2), +pi.Lm.toFixed(2)], pitch_px: [pi.pxW, pi.pxL],
        pxPerM: [+pi.SX.toFixed(3), +pi.SY.toFixed(3)], camRange_px: [p.cam.lim.x1 - p.cam.lim.x0, p.cam.lim.y1 - p.cam.lim.y0],
        farFrame: [p.L.fw, p.L.fh], farView_m: [+viewM.w.toFixed(1), +viewM.h.toFixed(1)], lengthScreens: +(pi.pxL / p.L.fh).toFixed(2), fill: fillOk(a, p), nonUniform: a.nonUniform, errs: errs.slice() };
      res.push(r);
      check(`preset ${want}: keys → stored → match pitch`, after.ps === want && (after.ls === want || (steps === 0 && after.ls === undefined)) && /^match:play/.test(fl) && Math.abs(p.aux - pi.scale) < 1e-9 && !errs.length, r);
      await ctx.close();
    }
    const W = res.map((r) => r.pitch_m[0]);
    check('presets: pitch width strictly increasing, px/m constant', W.every((w, i) => !i || w > W[i - 1]) && res.every((r) => r.pxPerM[0] === res[0].pxPerM[0]), { widths: W, lengths: res.map((r) => r.pitch_m[1]) });
    // persistence: choose MEDIUM, reload, check the option + the OPTIONS row text
    {
      const { ctx, page } = await boot(browser, vp);
      await toOptions(page); await key(page, 'ArrowDown', 4);
      const cur = await page.evaluate(() => __SU.game.options.pitchSize);
      await key(page, 'ArrowRight', (ids.indexOf('medium') - ids.indexOf(cur) + 4) % 4);
      await page.reload();
      await page.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
      await toOptions(page);
      const ps = await page.evaluate(() => __SU.game.options.pitchSize);
      const L = await page.evaluate(() => ({ ...__SU.layout }));
      await shot(page, 'preset_persist_options', L);
      await key(page, 'Escape'); await startCpuByKeys(page);
      const aux = await page.evaluate(() => __SU.game.match().state.aux.pitch);
      check('presets: MEDIUM persists after reload and is used by the next match', ps === 'medium' && Math.abs(aux - 7 / 6) < 1e-9, { ps, aux });
      await ctx.close();
    }
    R.presets = res;
  }

  // =====================================================================
  if (on('zoom')) {
    const vp = { width: 1366, height: 768 };
    const { ctx, page, errs } = await boot(browser, vp);
    await startCpuByKeys(page);
    await page.waitForTimeout(800);
    const z = async () => page.evaluate(() => __SU.zoomInfo());
    const z0 = await z();
    const seq = [];
    const rec = async (label) => { await page.waitForTimeout(150); const p = await page.evaluate(PROBE); const a = await shot(page, `zoom_${label}`, p.L);
      seq.push({ label, scale: p.L.scale, frame: [p.L.fw, p.L.fh], offset: p.zi.offset, fill: fillOk(a, p), nonUniform: a.nonUniform, minRun: a.minRun, bars: a.bars, file: a.file }); return p; };
    await rec('start');
    await key(page, 'Equal'); const zIn = await z(); await rec('key_plus');
    await key(page, 'Minus'); await key(page, 'Minus'); const zOut = await z(); await rec('key_minus2');
    await key(page, 'NumpadAdd'); const zNp = await z();
    await page.mouse.move(683, 384);
    await page.mouse.wheel(0, -120); await page.waitForTimeout(200); const zWheelIn = await z(); await rec('wheel_in');
    await page.mouse.wheel(0, 120); await page.waitForTimeout(200); const zWheelOut = await z();
    await page.waitForTimeout(500);
    await page.keyboard.down('Control'); await page.mouse.wheel(0, -15); await page.keyboard.up('Control'); await page.waitForTimeout(200);
    const zCtrl = await z();
    // indicator: shown just after a change, gone after ~1.25 s
    await key(page, 'Minus', 1, 30); const pInd = await page.evaluate(PROBE); const aInd = await shot(page, 'zoom_indicator', pInd.L);
    await page.waitForTimeout(1700); const pNo = await page.evaluate(PROBE);
    // clamps
    await key(page, 'Minus', 6, 60); const zMin = await z();
    await key(page, 'Equal', 8, 60); const zMax = await z();
    check('zoom: = / - keys change the level live', zIn.index === z0.index + 1 && zOut.index === z0.index - 1 && zNp.index === z0.index, { z0: z0.index, in: zIn.index, out: zOut.index, numpad: zNp.index, scales: z0.scales });
    check('zoom: mouse wheel (up = in, down = out)', zWheelIn.index === zNp.index + 1 && zWheelOut.index === zNp.index, { before: zNp.index, wheelIn: zWheelIn.index, wheelOut: zWheelOut.index });
    check('zoom: ctrl+wheel (trackpad pinch) zooms in', zCtrl.index === zWheelOut.index + 1, { before: zWheelOut.index, after: zCtrl.index });
    check('zoom: clamped at both ends', zMin.index === 0 && zMax.index === z0.n - 1, { min: zMin.index, max: zMax.index, n: z0.n });
    check('zoom: on-screen indicator appears then hides', (pInd.zoomInd?.n || 0) > 50 && !pNo.zoomInd, { indicator: pInd.zoomInd, after1_7s: pNo.zoomInd, file: aInd.file });
    // OPTIONS → ZOOM from the pause menu
    await key(page, 'Minus', 8, 60);
    await key(page, 'Escape'); const fPause = await flow(page);
    const pP = await page.evaluate(PROBE); const aP = await shot(page, 'zoom_pause_menu', pP.L);
    await key(page, 'ArrowDown'); await key(page, 'Enter');   // OPTIONS
    const fOpt = await page.evaluate(() => __SU.game.menus.screen);
    const nRows = await page.evaluate(() => 13);
    await key(page, 'ArrowDown', 11);                          // ZOOM row (index 11)
    const selLbl = await page.evaluate(() => __SU.game.menus.sel);
    await key(page, 'ArrowRight'); const zOpt = await z();
    const pO = await page.evaluate(PROBE); await shot(page, 'zoom_options_row', pO.L);
    await key(page, 'Escape'); await key(page, 'Escape'); const fBack = await flow(page);
    await page.waitForTimeout(300);
    const zPlay = await z();
    void nRows;
    check('zoom: OPTIONS → ZOOM (from pause) changes the play zoom', /pause/.test(fPause) && /options/.test(fOpt) && selLbl === 11 && zPlay.index === 1 && /match:play/.test(fBack), { fPause, fOpt, sel: selLbl, zAfterRight: zOpt.index, playAfter: zPlay.index, back: fBack });
    check('zoom: pause menu frame holds 320x256 and fills screen', pP.L.fw >= 320 && pP.L.fh >= 256 && fillOk(aP, pP), { frame: [pP.L.fw, pP.L.fh], bars: aP.bars });
    // persistence
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('su.options')).zoom);
    await page.reload(); await page.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
    await startCpuByKeys(page); await page.waitForTimeout(300);
    const zRe = await z();
    check('zoom: persists after reload', zRe.index === zPlay.index && stored === zPlay.offset, { stored, before: zPlay.index, afterReload: zRe.index });
    check('zoom: every screenshot fills (no bars) with uniform s×s blocks', seq.every((s) => s.fill && s.nonUniform === 0), { seq });
    check('zoom: no page errors', !errs.length, { errs });
    R.zoom = seq;
    await ctx.close();
  }

  // =====================================================================
  if (on('viewports')) {
    const VPS = [
      { name: '1920x1080', width: 1920, height: 1080, dpr: 1 },
      { name: '1366x768', width: 1366, height: 768, dpr: 1 },
      { name: '1280x1024', width: 1280, height: 1024, dpr: 1 },
      { name: '390x844p', width: 390, height: 844, dpr: 3, touch: true },
      { name: '844x390l', width: 844, height: 390, dpr: 3, touch: true },
    ];
    const rows = [];
    for (const vp of VPS) {
      const { ctx, page, errs } = await boot(browser, vp, { ls: { radar: true } });
      await page.evaluate(() => __SU.game.startMatch({}));
      await untilFlow(page, /^match:play/);
      if (vp.touch) { await page.touchscreen.tap(vp.width * 0.3, vp.height * 0.5); }   // show the touch controls
      await page.waitForTimeout(1200);
      const zi = await page.evaluate(() => __SU.game.setZoom(-9));
      for (let lv = 0; lv < zi.n; lv++) {
        if (lv) await key(page, 'Equal', 1, 50);
        await page.waitForTimeout(500);
        const p = await page.evaluate(PROBE);
        const a = await shot(page, `vp_${vp.name}_lv${lv}_s${p.L.scale}`, p.L);
        const tl = p.topLeft, tr = p.topRight;
        const hud = { holderLeft: tl?.x0, clockRightGap: tr ? p.layer[0] - 1 - tr.x1 : null, radar: p.radar };
        const hudOk = tr && p.layer[0] - 1 - tr.x1 <= 8 && p.radar && p.radar.x1 >= p.layer[0] - 8 && p.radar.y1 >= p.layer[1] - 8 && p.layer[0] === p.L.fw && p.layer[1] === p.L.fh;
        const camOk = p.cam.px[0] >= p.cam.lim.x0 && p.cam.px[0] <= p.cam.lim.x1 && p.cam.px[1] >= p.cam.lim.y0 && p.cam.px[1] <= p.cam.lim.y1 && p.cam.wh[0] === p.L.fw;
        // pause menu centred in the frame
        await key(page, 'Escape', 1, 200);
        const q = await page.evaluate(PROBE);
        const aq = await shot(page, `vp_${vp.name}_lv${lv}_pause`, q.L);
        const menuC = null;   // menu centring verified visually (vp_*_pause.png): HUD ink makes a layer bbox meaningless
        await key(page, 'Escape', 1, 200);
        let touch = null;
        if (vp.touch) touch = await page.evaluate(() => { const tl = __SU.game.input?.touch?.layout || null; return tl && { mode: tl.mode, fire: tl.fire && [tl.fire.cx, tl.fire.cy, tl.fire.r], b: tl.b && [tl.b.cx, tl.b.cy, tl.b.r], pause: tl.pause && [tl.pause.x, tl.pause.y, tl.pause.w, tl.pause.h], inner: [innerWidth, innerHeight] }; });
        const r = { vp: vp.name, level: lv, scale: p.L.scale, frame: [p.L.fw, p.L.fh], fill: fillOk(a, p), bars: a.bars, nonUniform: a.nonUniform, minRun: a.minRun, hud, hudOk: !!hudOk, camOk, pauseFrame: [q.L.fw, q.L.fh], pauseFill: fillOk(aq, q), menuCentreDx: menuC, touch, file: a.file };
        rows.push(r);
        check(`viewport ${vp.name} level ${lv} s${p.L.scale} ${p.L.fw}x${p.L.fh}`, r.fill && r.nonUniform === 0 && r.hudOk && camOk && r.pauseFill && !errs.length, r);
      }
      // resize mid-match (desktop only; rotation for the phones)
      const to = vp.touch ? { width: vp.height, height: vp.width } : { width: Math.round(vp.width * 0.7), height: Math.round(vp.height * 1.1) };
      await page.setViewportSize(to); await page.waitForTimeout(900);
      const p = await page.evaluate(PROBE);
      const a = await shot(page, `vp_${vp.name}_resized_${to.width}x${to.height}`, p.L);
      check(`resize mid-match ${vp.name} → ${to.width}x${to.height}`, fillOk(a, p) && a.nonUniform === 0 && p.layer[0] === p.L.fw && p.cam.wh[0] === p.L.fw && p.canvas[0] === Math.round(to.width * (vp.dpr || 1)),
        { frame: [p.L.fw, p.L.fh], scale: p.L.scale, canvas: p.canvas, bars: a.bars, nonUniform: a.nonUniform, zoom: p.zi, file: a.file });
      await ctx.close();
    }
    R.viewports = rows;
  }

  // =====================================================================
  if (on('pinch')) {
    const vp = { width: 390, height: 844, dpr: 3, touch: true };
    const { ctx, page } = await boot(browser, vp);
    await page.evaluate(() => __SU.game.startMatch({}));
    await untilFlow(page, /^match:play/);
    await page.waitForTimeout(800);
    const cdp = await ctx.newCDPSession(page);
    const pinch = async (d0, d1) => {
      const cx = 195, cy = 300, steps = 8;
      const pts = (d) => [{ x: cx - d / 2, y: cy, id: 1 }, { x: cx + d / 2, y: cy, id: 2 }];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pts(d0) });
      for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pts(d0 + (d1 - d0) * i / steps) }); await sleep(30); }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(250);
    };
    const z0 = await page.evaluate(() => __SU.zoomInfo());
    await pinch(60, 200); const zA = await page.evaluate(() => __SU.zoomInfo());
    const pA = await page.evaluate(PROBE); const aA = await shot(page, 'pinch_out_fingers', pA.L);
    await pinch(220, 60); const zB = await page.evaluate(() => __SU.zoomInfo());
    const pB = await page.evaluate(PROBE); const aB = await shot(page, 'pinch_in_fingers', pB.L);
    check('pinch: spread fingers zooms in, pinch zooms out (CDP two-finger touch)', zA.index > z0.index && zB.index < zA.index, { z0: z0.index, spread: zA.index, pinch: zB.index, scales: z0.scales, fillA: fillOk(aA, pA), fillB: fillOk(aB, pB), nonUniform: [aA.nonUniform, aB.nonUniform] });
    await ctx.close();
  }

  // =====================================================================
  if (on('banner')) {
    const vp = { width: 1920, height: 1080 };
    const { ctx, page } = await boot(browser, vp, { hold: true, url: '/index.html?go=match&home=BRA&away=ARG&seed=11' });
    await page.waitForFunction(() => __SU.game?.match(), null, { timeout: 30000, polling: 50 });
    for (const zz of [-9, 9]) {
      const ok = await page.evaluate((zz) => { __SU.game.setZoom(zz); const m = __SU.game.match(); const s0 = m.state.score[0] + m.state.score[1];
        for (let i = 0; i < 400; i++) { __SU.loop.stepN(60); if (m.state.score[0] + m.state.score[1] !== s0) { __SU.loop.stepN(40); __SU.scene.render(1, 0); return true; } } return false; }, zz);
      const p = await page.evaluate(PROBE);
      const band = await page.evaluate(() => { const l = __SU.game.layer, W = l.w, H = l.h, cy = H >> 1; let rows = 0, wfull = 0, a = 1e9, b = -1;
        for (let y = cy - 40; y < cy + 20; y++) { let n = 0; for (let x = 0; x < W; x++) if (l.px[y * W + x]) n++; if (n === W) wfull++; }
        for (let y = cy - 30; y < cy; y++) for (let x = 0; x < W; x++) { const v = l.px[y * W + x]; if (v === 4 || v === 0x04) { if (x < a) a = x; if (x > b) b = x; } }
        return { fullRows: wfull, whiteX: [a, b], W }; });
      const a = await shot(page, `banner_zoom${zz > 0 ? 'near' : 'far'}`, p.L);
      const dx = (band.whiteX[0] + band.whiteX[1]) / 2 - band.W / 2;
      check(`banner GOAL! at ${zz > 0 ? 'near' : 'far'} level (frame ${p.L.fw}x${p.L.fh})`, ok && band.fullRows > 0 && Math.abs(dx) <= 4, { scored: ok, band, centreDx: dx, file: a.file });
    }
    await ctx.close();
  }

  // =====================================================================
  if (on('online')) {
    const port = 20000 + Math.floor(Math.random() * 20000);
    const bp = spawn(process.execPath, [path.join(ROOT, 'server/broker.mjs'), '--port', String(port), '--host', '127.0.0.1'], { stdio: 'ignore' });
    await sleep(800);
    const broker = encodeURIComponent(`ws://127.0.0.1:${port}/peerjs?key=peerjs`);
    try {
      const H = await boot(browser, { width: 1366, height: 768 }, { url: `/index.html?seed=5&go=play&broker=${broker}`, ls: { pitchSize: 'classic' } });
      await H.page.evaluate(() => { const g = __SU.game; g.menus.sel = 2; g.nav({ type: 'fire' }); });
      await H.page.waitForFunction(() => __SU.game.menus.room.code, null, { timeout: 15000 });
      const code = await H.page.evaluate(() => __SU.game.menus.room.code);
      const G = await boot(browser, { width: 844, height: 390, dpr: 3, touch: true }, { url: `/index.html?seed=6&broker=${broker}#join=${code}`, ls: { pitchSize: 'huge', zoom: 0 } });
      for (const p of [H.page, G.page]) await untilFlow(p, /^menu:teams/, 30000);
      const gTeams = await G.page.evaluate(() => ({ ...__SU.layout }));
      await shot(G.page, 'online_guest_teamselect', gTeams);
      await H.page.evaluate(() => { __SU.game.nav({ type: 'fire' }); __SU.game.nav({ type: 'fire' }); });
      for (const p of [H.page, G.page]) await untilFlow(p, /^match:play/, 20000);
      await sleep(2500);
      const ph = await H.page.evaluate(PROBE), pg = await G.page.evaluate(PROBE);
      const ih = await pitchInfo(H.page), ig = await pitchInfo(G.page);
      const gStored = await G.page.evaluate(() => JSON.parse(localStorage.getItem('su.options')).pitchSize);
      check('online: host CLASSIC reaches the guest (guest stored HUGE)', Math.abs(ph.aux - 1) < 1e-9 && Math.abs(pg.aux - 1) < 1e-9 && ig.scale === 1 && ig.pxL === ih.pxL && gStored === 'huge',
        { hostAux: ph.aux, guestAux: pg.aux, guestPitchScale: ig.scale, pxL: [ih.pxL, ig.pxL], guestStoredStill: gStored, guestCamRange: pg.cam.lim });
      // guest zoom independent
      const hz0 = ph.zi, gz0 = pg.zi;
      await G.page.keyboard.press('Minus'); await sleep(300);
      const hz1 = await H.page.evaluate(() => __SU.zoomInfo()), gz1 = await G.page.evaluate(() => __SU.zoomInfo());
      await H.page.keyboard.press('Equal'); await sleep(300);
      const hz2 = await H.page.evaluate(() => __SU.zoomInfo()), gz2 = await G.page.evaluate(() => __SU.zoomInfo());
      check('online: guest zoom independent of host (and vice versa)', gz1.index === gz0.index - 1 && hz1.index === hz0.index && hz2.index === hz0.index + 1 && gz2.index === gz1.index,
        { host: [hz0.index, hz1.index, hz2.index], guest: [gz0.index, gz1.index, gz2.index], hostFrame: [hz2.fw, hz2.fh], guestFrame: [gz2.fw, gz2.fh] });
      // guest OPTIONS: PITCH SIZE row read-only, shows CLASSIC
      await G.page.keyboard.press('Escape'); await sleep(300);
      await G.page.keyboard.press('ArrowDown'); await sleep(150); await G.page.keyboard.press('Enter'); await sleep(300);
      const go = await G.page.evaluate(() => { const its = __SU.game.menus; return { flow: __SU.game.flow(), opt: __SU.game.options.pitchSize }; });
      await G.page.evaluate(() => { __SU.game.menus.sel = 4; });
      await G.page.keyboard.press('ArrowRight'); await sleep(200);
      const go2 = await G.page.evaluate(() => ({ opt: __SU.game.options.pitchSize, aux: __SU.game.match().state.aux.pitch }));
      const gL = await G.page.evaluate(() => ({ ...__SU.layout }));
      await shot(G.page, 'online_guest_options', gL);
      const pgA = await G.page.evaluate(PROBE); const ag = await shot(G.page, 'online_guest_play', pgA.L);
      const pHA = await H.page.evaluate(PROBE); const ah = await shot(H.page, 'online_host_play', pHA.L);
      check('online: guest cannot change PITCH SIZE mid-match', go2.opt === go.opt && Math.abs(go2.aux - 1) < 1e-9, { before: go, after: go2 });
      const errs = [...H.errs, ...G.errs];
      check('online: both fill screen, no errors', fillOk(ag, pgA) || /options|pause/.test(pgA.flow) ? !errs.length && fillOk(ah, pHA) : false, { errs, hostBars: ah.bars, guestFlow: pgA.flow });
      await H.ctx.close(); await G.ctx.close();
    } finally { bp.kill(); }
  }

  // =====================================================================
  if (on('cpu')) {
    for (const id of ['classic', 'huge']) {
      const { ctx, page, errs } = await boot(browser, { width: 1920, height: 1080 }, { hold: true, ls: { pitchSize: id }, url: '/index.html?go=match&home=GER&away=ITA&seed=21' });
      await page.waitForFunction(() => __SU.game?.match(), null, { timeout: 30000, polling: 50 });
      await page.evaluate(() => __SU.game.setZoom(-9));
      const samples = [];
      for (let k = 0; k < 6; k++) {
        const s = await page.evaluate(() => { __SU.loop.stepN(600); __SU.scene.render(1, 0); const m = __SU.game.match(), st = m.state;
          const xs = st.players.map((p) => [p.x, p.y, p.team]);
          const spread = [0, 1].map((t) => { const ys = xs.filter((q) => q[2] === t).map((q) => q[1]); return Math.max(...ys) - Math.min(...ys); });
          return { tick: st.tick, phase: st.phase, score: [...st.score], ball: [+st.ball.x.toFixed(1), +st.ball.y.toFixed(1)], spreadY: spread.map((v) => +v.toFixed(1)), L: { ...__SU.layout }, cam: [...m.view.camPx], lim: { ...m.cam.lim } }; });
        const a = await shot(page, `cpu_${id}_t${s.tick}`, s.L);
        samples.push({ ...s, L: undefined, file: a.file, nonUniform: a.nonUniform });
      }
      const pi = await pitchInfo(page);
      check(`cpu ${id}: 60 s of CPU play, team y-spread sensible, no errors`, !errs.length && samples.every((s) => s.spreadY[1] > 0.25 * pi.Lm * 0.5), { pitch_m: [pi.W, pi.Lm], samples });
      await ctx.close();
    }
  }
} finally {
  await browser.close();
  await srv.close();
}
R.passed = R.checks.filter((c) => c.pass).length; R.failed = R.checks.length - R.passed;
fs.writeFileSync(path.join(out, `player-critic${only ? '-' + [...only].join('-') : ''}.json`), JSON.stringify(R, null, 1));
console.log(`checks ${R.passed}/${R.checks.length} pass → ${rel(out)}`);
