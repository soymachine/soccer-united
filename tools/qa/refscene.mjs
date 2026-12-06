#!/usr/bin/env node
// refscene.mjs — render the ref-scene fixture (data/refscene.json) in headless
// Chromium and save the exact 320×256 low-res frame (SYNTHESIS §6.1).
//
//   node tools/qa/refscene.mjs [--round B1] [--out <png>] [--score] [--gpu] [--seed 1]
//
// Loads index.html?scene=ref (the ref scene reads data/refscene.json). If the
// ref scene does not exist yet it falls back to ?scene=pitch at the fixture
// camera (pitch only) and records that in meta.json, so the scorer reports the
// sprite metrics as n/a instead of failing.
//
// Outputs (default dir docs/tracking/rounds/<round>/refcompare/):
//   render.png     exact low-res frame (RGB)
//   render_x4.png  nearest ×4 for viewing
//   meta.json      { scene, fallback, features, renderer, console, ... } (read by score.py --meta)
// With --score it then runs tools/ref/score.py on render.png (same out dir).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, FRAME_W, FRAME_H, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene, stepTo, readLowRes, run } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const args = parseArgs();
if (args.help) { console.log(fs.readFileSync(new URL(import.meta.url)).toString().split('\n').slice(1, 20).join('\n')); process.exit(0); }
const round = args.round || 'scratch';
const outPng = path.resolve(ROOT, args.out || `docs/tracking/rounds/${round}/refcompare/render.png`);
const outDir = ensureDir(path.dirname(outPng));
const fixturePath = path.join(ROOT, 'data/refscene.json');
const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));
const seed = String(args.seed ?? 1);

export async function renderRefScene() {
  const t0 = Date.now();
  const srv = await startServer();
  const browser = await launchBrowser({ gpu: !!args.gpu });
  const meta = { tool: 'refscene.mjs', fixture: rel(fixturePath), time: new Date().toISOString(), scene: 'ref', fallback: null, warnings: [] };
  try {
    let o = await openScene(browser, srv.url, { scene: 'ref', seed }, { hold: true });
    if (!o.ok) {
      meta.warnings.push(`scene=ref unavailable (${o.error}); falling back to scene=pitch at the fixture camera (pitch only)`);
      await o.page.close();
      o = await openScene(browser, srv.url, { scene: 'pitch', seed, cam: fixture.camPx.join(',') }, { hold: true });
      meta.scene = 'pitch'; meta.fallback = 'pitch';
      if (!o.ok) throw new Error(`fallback scene=pitch failed too: ${o.error}`);
    }
    const { page, info } = o;
    if (meta.fallback && !info.sceneApi.includes('setCam')) meta.warnings.push('pitch scene has no setCam(); relying on ?cam=');
    if (meta.fallback && info.sceneApi.includes('setCam')) await page.evaluate((c) => (window.__su || window.__SU).scene.setCam(c[0], c[1]), fixture.camPx);
    const st = await stepTo(page, 0);
    meta.warnings.push(...st.warnings);
    const px = await readLowRes(page);
    const has = (n) => info.passes.includes(n);
    const ref = meta.scene === 'ref';
    meta.features = {
      pitch: has('pitch'),
      characters: ref && has('characters'),
      props: ref && has('props'),
      shadow: ref && has('shadow'),
      ball: ref && (has('ball') || has('characters')),   // S3 ball pass (passes/ball.js); older builds drew it in characters
    };
    meta.sceneReport = info.sceneReport;   // the ref scene may list figures it could not pose (n/a)
    meta.passes = info.passes;
    meta.renderer = info.rendererString; meta.software = info.software;
    meta.console = o.console;
    meta.ms = Date.now() - t0;
    fs.writeFileSync(outPng, encodePNG(px, FRAME_W, FRAME_H));
    const x4 = outPng.replace(/\.png$/, '_x4.png');
    fs.writeFileSync(x4, encodePNG(upscale(px, FRAME_W, FRAME_H, 4), FRAME_W * 4, FRAME_H * 4));
    fs.writeFileSync(path.join(outDir, 'meta.json'), JSON.stringify(meta, null, 1));
    await page.close();
    return { png: outPng, meta };
  } finally {
    await browser.close();
    await srv.close();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const { png, meta } = await renderRefScene();
    console.log(`refscene: scene=${meta.scene}${meta.fallback ? ' (FALLBACK: pitch only)' : ''} → ${rel(png)} (${meta.ms} ms)`);
    for (const w of meta.warnings) console.log(`  warning: ${w}`);
    if (meta.console.length) console.log(`  console: ${meta.console.length} warnings/errors (see meta.json)`);
    if (args.score) {
      const r = await run('python3', [path.join(ROOT, 'tools/ref/score.py'), '--img', png, '--meta', path.join(outDir, 'meta.json'), '--out', outDir, '--round', round], { echo: true });
      process.exit(r.code ?? 1);
    }
  } catch (e) {
    console.error(`refscene: ERROR ${e.message}`);
    process.exit(1);
  }
}
