#!/usr/bin/env node
// facings.mjs — style-critic sweep of the character silhouettes (B2 style critic).
//
//   node tools/qa/facings.mjs [--round B2] [--clips idle,run] [--classes 0,1,2] [--gpu]
//        [--shape '<json>'] [--pivot <m>]   (B3: live characters-pass shape / depth-pivot overrides)
//
// Uses the chars scene QA call `scene.figure({ face, continuous, clip, key, heightClass })`
// (src/scenes/chars.js) to render ONE figure per (clip, key, facing step 0..7,
// height class) and reports the body bbox height/width in rows/px (G-buffer ids,
// shadows excluded). Also a 1° sweep per facing step (quantized, idle key 0):
// the number of distinct masks inside one step (1 = no flicker).
// DESIGN §3 targets: 12–13 rows (class 1), ±1 row per class; width 8–9 front/back,
// 8 at 3/4, 5–6 in profile.
// Writes <round>/style/facings.json and prints a table.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene } from './lib/harness.mjs';

const a = parseArgs();
const round = String(a.round || 'scratch');
const clips = String(a.clips || 'idle,run').split(',');
const classes = String(a.classes || '1').split(',').map(Number);
const out = ensureDir(path.join(ROOT, 'docs/tracking/rounds', round, 'style'));

const srv = await startServer();
const browser = await launchBrowser({ gpu: !!a.gpu });
try {
  const { page, ok, error } = await openScene(browser, srv.url, { scene: 'chars', spin: '0', profile: a.profile || 'legacy' });   // U1: row budgets are specified at the legacy scale
  if (!ok) throw new Error(`chars scene: ${error}`);
  const res = await page.evaluate(({ clips, classes, shape, pivot }) => {
    const sc = (window.__SU || window.__su).scene, D = Math.PI / 180;
    const cp = (window.__SU || window.__su).renderer.getPass('characters');
    if (shape) cp.setShape(shape);
    if (pivot != null) cp.setDepthPivot(pivot);
    const rows = [];
    // yawStep 0 = facing screen-right (+x), 2 = toward the viewer; face angle = step·45°.
    for (const clip of clips) {
      const nKeys = clip === 'idle' ? 1 : 8;
      for (const hc of classes) for (let k = 0; k < nKeys; k++) for (let s = 0; s < 8; s++) {
        const f = sc.figure({ face: s * 45 * D, continuous: false, clip, key: k, heightClass: hc });
        rows.push({ clip, key: k, hc, step: f.yawStep, h: f.h, w: f.w });
      }
    }
    const flick = [];
    for (let s = 0; s < 8; s++) {
      const masks = new Set();
      for (let d = -20; d <= 20; d += 1) masks.add(sc.figure({ face: (s * 45 + d) * D, continuous: false, clip: 'idle', key: 0 }).mask.join(''));
      flick.push(masks.size);
    }
    return { rows, flick };
  }, { clips, classes, shape: a.shape ? JSON.parse(a.shape) : null,
    pivot: a.pivot === undefined ? null : +a.pivot });
  await page.close();
  fs.writeFileSync(path.join(out, 'facings.json'), JSON.stringify(res, null, 1));
  const NAMES = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  for (const clip of clips) for (const hc of classes) {
    const r = res.rows.filter((x) => x.clip === clip && x.hc === hc);
    console.log(`\n${clip} class ${hc}: h (rows) / w (px) per facing, keys as lines`);
    console.log('key ' + NAMES.map((n) => n.padStart(6)).join(''));
    const keys = [...new Set(r.map((x) => x.key))];
    for (const k of keys) console.log(String(k).padStart(3) + ' ' + r.filter((x) => x.key === k).map((x) => `${x.h}/${x.w}`.padStart(6)).join(''));
    const hs = r.map((x) => x.h);
    console.log(`min ${Math.min(...hs)} max ${Math.max(...hs)}; >13 rows: ${hs.filter((h) => h > 13 + (hc - 1)).length}/${hs.length}`);
  }
  console.log(`\nflicker (distinct masks over ±20° around each step, quantized idle): ${res.flick.join(' ')}`);
  console.log(`wrote ${rel(path.join(out, 'facings.json'))}`);
} finally { await browser.close(); await srv.close?.(); }
