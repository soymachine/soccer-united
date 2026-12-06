// S1 acceptance in headless Chromium (skips without Playwright):
//  - ?scene=pitch at the ref camera (world px 73,315) vs ref/soccer_ref.png:
//    palette 100%, line pixels 100% (incl. D arc + spot), grass exact except
//    the known centre-circle conflict (DECISIONS D-S1-2), and 100%/100% with
//    the 110 m geometry variant;
//  - present is an exact integer upscale of readLowRes at ×1..×6;
//  - the camera scrolls the pitch as a rigid integer block;
//  - context loss → restore renders the identical frame;
//  - 3 draw calls per frame.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { serve, launchChromium, ROOT } from './helpers/browser.mjs';

const analysis = JSON.parse(fs.readFileSync(`${ROOT}/docs/research/ref-crops/analysis.json`, 'utf8'));
const PAL = analysis.palette.map((p) => p.rgb);

async function open(browser, url, w = 960, h = 768) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 15000 });
  await page.waitForFunction(() => window.__SU.renderer?.stats.frames > 2, null, { timeout: 15000 });
  return { page, errors };
}
const lowRes = (page) => page.evaluate(() => Array.from(__SU.renderer.readLowRes()));
/** Wait for at least n further frames. */
const frames = (page, n = 3) => page.evaluate((n) => new Promise((res) => {
  const f0 = __SU.renderer.stats.frames; const tick = () => (__SU.renderer.stats.frames >= f0 + n ? res() : requestAnimationFrame(tick)); tick();
}), n);

/** Palette index per pixel (−1 if off-palette). */
function toIndex(rgba) {
  const n = rgba.length / 4, out = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    out[i] = PAL.findIndex((c) => c[0] === r && c[1] === g && c[2] === b);
  }
  return out;
}

/** Compare mask: drop sprite bboxes (+1 px) and the goal/net/goal-shadow block (rows 218–255, x 128–225). */
function compareMask() {
  const m = new Uint8Array(320 * 256).fill(1);
  const cut = (x0, y0, x1, y1) => {
    for (let y = Math.max(0, y0); y <= Math.min(255, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(319, x1); x++) m[y * 320 + x] = 0;
  };
  for (const o of analysis.objects) if (o.kind !== 'spot') cut(o.bbox[0] - 1, o.bbox[1] - 1, o.bbox[2] + 1, o.bbox[3] + 1);
  cut(128, 218, 225, 255);
  return m;
}

function score(render, ref) {
  const ri = toIndex(ref), li = toIndex(render), mask = compareMask();
  const s = { offPalette: 0, grass: 0, grassOk: 0, line: 0, lineOk: 0, arc: 0, arcOk: 0, bad: [] };
  for (let i = 0; i < li.length; i++) if (li[i] < 0) s.offPalette++;
  for (let i = 0; i < ri.length; i++) {
    if (!mask[i]) continue;
    const ok = ri[i] === li[i], y = (i / 320) | 0;
    if (ri[i] <= 2) { s.grass++; s.grassOk += ok; } else { s.line++; s.lineOk += ok; }
    if (ri[i] > 2 && y >= 131 && y <= 151) { s.arc++; s.arcOk += ok; }
    if (!ok) s.bad.push([i % 320, y]);
  }
  return s;
}

test('pitch scene reproduces the ref grass and lines; present, scroll, context loss, draw calls', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const { page, errors } = await open(browser, `${srv.url}/index.html?scene=pitch&cam=73,315&seed=1`);
    const ref = await page.evaluate(async () => {
      const img = new Image(); img.src = 'ref/soccer_ref.png'; await img.decode();
      const c = new OffscreenCanvas(320, 256), g = c.getContext('2d'); g.drawImage(img, 0, 0);
      return Array.from(g.getImageData(0, 0, 320, 256).data);
    });
    assert.equal(toIndex(ref).filter((v) => v < 0).length, 0, 'ref decodes to the 11 colours');

    // ---- ref comparison (locked 105 m geometry) ----
    const a = await lowRes(page);
    const s = score(a, ref);
    t.diagnostic(`locked: grass ${s.grassOk}/${s.grass}, lines ${s.lineOk}/${s.line}, D arc ${s.arcOk}/${s.arc}, off-palette ${s.offPalette}`);
    assert.equal(s.offPalette, 0, 'palette 100%');
    assert.equal(s.lineOk, s.line, 'line pixels 100%');
    assert.equal(s.arc, 87); assert.equal(s.arcOk, 87, 'D arc 100%');
    // Known conflict (D-S1-2): the locked 554-px pitch puts the centre circle's
    // bottom arc on screen rows 0–12, where the ref has plain grass.
    assert.ok(s.bad.every(([, y]) => y <= 12), 'only centre-circle rows differ');
    assert.ok(s.grassOk / s.grass > 0.999);

    // ---- 110 m variant (580 px): 100% / 100% ----
    await page.evaluate(() => {
      const P = __SU.renderer.getPass('pitch'), g = P.geometry, d = 26;
      P.setGeometry({ ...g, length: 580, halfway: 290, centreSpot: [241, 290],
        penaltyBox: { ...g.penaltyBox, y0: g.penaltyBox.y0 + d }, goalArea: { ...g.goalArea, y0: g.goalArea.y0 + d },
        penaltySpot: [241, g.penaltySpot[1] + d] });
      __SU.scene.view.pitch.tileOffset = [7, 5 - d];
      __SU.scene.limits.y1 = 400; __SU.scene.setCam(73, 315 + d);
    });
    await frames(page);
    const s110 = score(await lowRes(page), ref);
    t.diagnostic(`110 m: grass ${s110.grassOk}/${s110.grass}, lines ${s110.lineOk}/${s110.line}`);
    assert.equal(s110.grassOk, s110.grass, 'grass 100% (110 m)');
    assert.equal(s110.lineOk, s110.line, 'lines 100% (110 m)');
    await page.close();

    // ---- rigid integer scroll + draw calls ----
    const p2 = await open(browser, `${srv.url}/index.html?scene=pitch&cam=100,200`);
    const img0 = await lowRes(p2.page);
    await p2.page.evaluate(() => __SU.scene.setCam(101, 203)); await frames(p2.page);
    const img1 = await lowRes(p2.page);
    let diff = 0;
    for (let y = 0; y < 253; y++) for (let x = 0; x < 319; x++) {
      const i = ((y + 3) * 320 + x + 1) * 4, j = (y * 320 + x) * 4;
      if (img0[i] !== img1[j] || img0[i + 1] !== img1[j + 1] || img0[i + 2] !== img1[j + 2]) diff++;
    }
    assert.equal(diff, 0, 'camera (+1,+3) shifts the image by exactly (−1,−3)');
    // arrow key scrolls by whole pixels
    await p2.page.keyboard.down('ArrowLeft'); await p2.page.waitForTimeout(250); await p2.page.keyboard.up('ArrowLeft');
    const cam = await p2.page.evaluate(() => [...__SU.scene.view.camPx]);
    assert.ok(cam[0] < 101 && Number.isInteger(cam[0]) && cam[1] === 203, `arrow scroll ${cam}`);
    assert.equal(await p2.page.evaluate(() => __SU.renderer.stats.drawCalls), 3, 'draw calls');

    // ---- context loss → restore ----
    await p2.page.evaluate(() => __SU.scene.setCam(73, 315)); await frames(p2.page);
    const before = await lowRes(p2.page);
    await p2.page.evaluate(() => __SU.glc.debugLoseContext());
    await p2.page.waitForFunction(() => __SU.glc.lost === true);
    await p2.page.evaluate(() => __SU.glc.debugRestoreContext());
    await p2.page.waitForFunction(() => __SU.glc.restoreCount === 1 && !__SU.glc.lost);
    await frames(p2.page);
    const after = await lowRes(p2.page);
    assert.deepEqual(after, before, 'identical frame after context restore');
    assert.deepEqual(p2.errors.filter((e) => !/GPU stall|lost|CONTEXT_LOST/i.test(e)), []);
    await p2.page.close();
    assert.deepEqual(errors.filter((e) => !/GPU stall/i.test(e)), []);
  } finally {
    await browser.close();
    await srv.close();
  }
});

test('present is an exact integer upscale at x1..x6', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    for (const [w, h, s] of [[320, 256, 1], [700, 560, 2], [1000, 800, 3], [1300, 1100, 4], [1700, 1300, 5], [1920, 1600, 6]]) {
      const { page } = await open(browser, `${srv.url}/index.html?scene=pitch&cam=81,149`, w, h);
      const L = await page.evaluate(() => ({ ...__SU.layout }));
      assert.equal(L.scale, s);
      const low = await lowRes(page);
      const shot = await page.screenshot();
      const res = await page.evaluate(async ({ b64, L, low }) => {
        const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode();
        const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, img.width, img.height).data;
        let bad = 0, n = 0;
        for (let y = 0; y < img.height; y += 1) for (let x = 0; x < img.width; x += 1) {
          const i = (y * img.width + x) * 4;
          const fx = x - L.x, fy = y - L.y;
          let e = [0, 0, 0];
          if (fx >= 0 && fy >= 0 && fx < L.w && fy < L.h) { const j = (((fy / L.scale) | 0) * 320 + ((fx / L.scale) | 0)) * 4; e = [low[j], low[j + 1], low[j + 2]]; }
          n++; if (d[i] !== e[0] || d[i + 1] !== e[1] || d[i + 2] !== e[2]) bad++;
        }
        return { bad, n };
      }, { b64: shot.toString('base64'), L, low });
      t.diagnostic(`${w}x${h}: scale ${s}, ${res.n} device px, ${res.bad} mismatched`);
      assert.equal(res.bad, 0, `${w}x${h} exact upscale`);
      await page.close();
    }
  } finally {
    await browser.close();
    await srv.close();
  }
});
