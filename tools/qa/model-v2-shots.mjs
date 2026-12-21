#!/usr/bin/env node
// model-v2-shots.mjs — character model v2 QA screenshots (deviceScaleFactor 1): through the POSE
// INSPECTOR (?scene=poses) for each clip, the 8-facing sheet in model v1 and v2 (pixel, real
// pipeline, ×scale nearest), the detail v1 | v2 compare + 3D reference for a list of cases
// (incl. the fall / slide defects), and the ?view=3d match in v1 and v2.
//
//   node tools/qa/model-v2-shots.mjs [--out dir] [--clips run,idle,shot,slide,fall,dive] [--scale 3] [--no3d]
import fs from 'node:fs';
import path from 'node:path';
import { serve, launchChromium } from '../../tests/helpers/browser.mjs';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const OUT = opt('out', 'docs/tracking/rounds/scratch/model-v2');
const CLIPS = opt('clips', 'run,idle,shot,slide,fall,dive').split(',');
const SCALE = +opt('scale', 3);
const CASES = (opt('cases', 'fall:2:2,fall:5:2,slide:3:6,slide:5:6,slide:7:6,run:2:2,run:6:6,shot:5:1,dive:4:2,idle:0:3')).split(',').map((c) => { const [clip, key, face] = c.split(':'); return { clip, key: +key, face: +face }; });
fs.mkdirSync(OUT, { recursive: true });

const browser = await launchChromium();
if (!browser) { console.error('playwright/chromium unavailable'); process.exit(1); }
const srv = await serve();
const errors = [];
/** Save a canvas' own pixels (not clipped by the page layout). */
async function saveCanvas(page, sel, file) {
  const url = await page.evaluate((q) => document.querySelector(q).toDataURL('image/png'), sel);
  fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
}
try {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${srv.url}/index.html?scene=poses&model=v2&clip=run`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 60000 });
  await page.evaluate((s) => { __SU.scene.st.sheetScale = s; }, SCALE);
  for (const clip of CLIPS) {
    for (const model of ['v1', 'v2']) {
      await page.evaluate(([c, m]) => __SU.scene.set({ clip: c, model: m, page: 0, t: 0, phase: 0 }), [clip, model]);
      await saveCanvas(page, '#poses-sheet', path.join(OUT, `sheet-${clip}-${model}.png`));
    }
  }
  for (const c of CASES) {
    await page.evaluate((o) => {
      const S = __SU.scene; S.set({ clip: o.clip, model: 'compare', zoom: 4, refView: 'game' });
      return S.selectCell(o.face, o.key % 10);
    }, c);
    // the detail column: pixel compare + 3D reference
    await saveCanvas(page, '#poses-pix', path.join(OUT, `case-${c.clip}-k${c.key}-f${c.face}-pixel.png`));
    await saveCanvas(page, '#poses-stage', path.join(OUT, `case-${c.clip}-k${c.key}-f${c.face}-ref3d-v2.png`));
    await page.evaluate(() => __SU.scene.set({ model: 'v1' }));
    await saveCanvas(page, '#poses-stage', path.join(OUT, `case-${c.clip}-k${c.key}-f${c.face}-ref3d-v1.png`));
  }
  if (!args.includes('--no3d')) {
    for (const model of ['v1', 'v2']) {
      const p2 = await ctx.newPage();
      p2.on('pageerror', (e) => errors.push(String(e)));
      await p2.goto(`${srv.url}/index.html?view=3d&cam=low&model=${model}&seed=3`);
      await p2.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 60000 });
      await p2.waitForTimeout(6000);
      await p2.screenshot({ path: path.join(OUT, `view3d-${model}.png`) });
      await p2.close();
    }
    for (const model of ['v1', 'v2']) {
      const p2 = await ctx.newPage();
      p2.on('pageerror', (e) => errors.push(String(e)));
      await p2.setViewportSize({ width: 960, height: 768 });
      await p2.goto(`${srv.url}/index.html?scene=match&cpu=1&seed=3&model=${model}`);
      await p2.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 60000 });
      await p2.waitForTimeout(6000);
      await p2.screenshot({ path: path.join(OUT, `pixel-match-${model}.png`) });
      await p2.close();
    }
  }
} finally {
  await browser.close(); await srv.close();
}
console.log(`shots → ${OUT}`, errors.length ? `errors: ${errors.slice(0, 5).join(' | ')}` : 'no page errors');
