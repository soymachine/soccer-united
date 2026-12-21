#!/usr/bin/env node
// u56-body-variants.mjs — U56 (D-U56-1): slimmer / taller model-v2 variants. Each variant is a patch of
// data/model/body-v2.json (girth = radius factors, skeleton.stature = bone-length factors). This tool
//   1. measures the rest figure (idle key 0, facing the camera) per variant: head top, shoulder span,
//      waist and thigh widths (rp, from the built 3D primitives);
//   2. --shots: renders, per variant, the in-match pixel frame (hold mode, fixed seed and ticks; exact
//      320×256 low-res + ×4 crops) and the pose-inspector sheets (run, idle, dive) with the patched
//      body served in place of the file (fetch override; the file itself is not changed).
//   node tools/qa/u56-body-variants.mjs [--shots] [--out docs/tracking/rounds/U56/body] [--only base,A]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene, stepTo, readLowRes } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';
import { createRig, createPose, rotFromFrame, fk } from '../../src/engine/anim/skeleton.js';
import { compileBodyDef, createBodyBuilder, TARGET, PF } from '../../src/engine/model/body-v2.js';

export const VARIANTS = {
  base: { girth: { body: 1, limb: 1 }, stature: {} },   // the pre-U56 figure (body-v2.json ships C since D-U56-1)
  A: { girth: { body: 0.92, limb: 0.9 }, stature: { torso: 1.06, neck: 1.03, leg: 1.07, arm: 1.04, shoulderW: 0.95, hipW: 0.94 } },
  B: { girth: { body: 0.87, limb: 0.85 }, stature: { torso: 1.09, neck: 1.05, leg: 1.09, arm: 1.06, shoulderW: 0.92, hipW: 0.9 } },
  C: { girth: { body: 0.83, limb: 0.8 }, stature: { torso: 1.12, neck: 1.07, leg: 1.12, arm: 1.08, shoulderW: 0.9, hipW: 0.86 } },
};
const read = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
export function patched(v) {
  const j = read('data/model/body-v2.json');
  if (v.girth) j.girth = { ...v.girth };
  if (v.stature) j.skeleton = { ...j.skeleton, stature: { ...v.stature } };   // {} = all 1
  return j;
}

export function measure(json, clip = 'idle', key = 0) {
  const T = { anim: read('data/tuning/anim.json') };
  const rig = createRig(T.anim), pose = createPose(), rot = new Float32Array(48);
  const c = read(`data/anim/${clip}.json`), fr = c.frames[key];
  rotFromFrame(fr, rot);
  fk(rig, rot, new Float32Array(fr.root || [0, 0, 0]), pose, 1);
  const A = new Float32Array(27);
  for (const [a, j] of [[0, 0], [1, 1], [2, 3]]) for (let k = 0; k < 9; k++) A[a * 9 + k] = pose.G[j * 9 + k];
  const def = compileBodyDef(json), B = createBodyBuilder(def), out = new Float32Array(64 * PF);
  const n = B.build(pose.P, A, 1, { keeper: false, sleeves: false, hair: 0 }, TARGET.D3, out);
  let top = -1e9, sw = 0, ww = 0, th = 0;
  for (let k = 0; k < n; k++) {
    const o = k * PF, r = Math.max(out[o + 6], out[o + 7]);
    top = Math.max(top, out[o + 2] + r, out[o + 5] + r);
    const name = def.parts[out[o + 21]]?.name || '';
    if (/deltoid/.test(name)) sw = Math.max(sw, Math.abs(out[o]) + out[o + 6]);
    if (name === 'chest') ww = out[o + 6];
    if (name === 'thighL') th = out[o + 6];
  }
  return { top: +top.toFixed(2), shoulders: +(2 * sw).toFixed(2), waist: +(2 * ww).toFixed(2), thigh: +(2 * th).toFixed(2) };
}

const args = parseArgs();
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  const only = args.only ? String(args.only).split(',') : Object.keys(VARIANTS);
  const base = measure(patched(VARIANTS.base));
  const table = {};
  for (const k of only) {
    const m = measure(patched(VARIANTS[k]));
    table[k] = { ...m, topPct: +((m.top / base.top - 1) * 100).toFixed(1), shPct: +((m.shoulders / base.shoulders - 1) * 100).toFixed(1), waistPct: +((m.waist / base.waist - 1) * 100).toFixed(1), thighPct: +((m.thigh / base.thigh - 1) * 100).toFixed(1) };
  }
  console.table(table);
  if (args.shots) {
    const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U56/body'));
    fs.writeFileSync(path.join(out, 'measure.json'), JSON.stringify(table, null, 1));
    const server = await startServer(), browser = await launchBrowser();
    const init = {
      fn: (body) => {
        const f0 = window.fetch.bind(window);
        window.fetch = (u, o) => (String(u).includes('data/model/body-v2.json') ? Promise.resolve(new Response(JSON.stringify(body), { headers: { 'content-type': 'application/json' } })) : f0(u, o));
      },
    };
    const TICKS = String(args.ticks || '2,240,900').split(',').map(Number);
    try {
      for (const k of only) {
        init.arg = patched(VARIANTS[k]);
        const { page, ok, error } = await openScene(browser, server.url, { scene: 'match', cpu: '1', seed: String(args.seed || 3) }, { hold: true, init });
        if (!ok) throw new Error(`match ${k}: ${error}`);
        for (const t of TICKS) {
          await stepTo(page, t);
          const px = await readLowRes(page);
          fs.writeFileSync(path.join(out, `match-t${t}-${k}-x1.png`), encodePNG(px, 320, 256));
          fs.writeFileSync(path.join(out, `match-t${t}-${k}-x3.png`), encodePNG(upscale(px, 320, 256, 3), 960, 768));
        }
        await page.close();
        const ps = await openScene(browser, server.url, { scene: 'poses', clip: 'run', frames: '1' }, { init, viewport: { width: 1600, height: 1200 } });
        if (!ps.ok) throw new Error(`poses ${k}: ${ps.error}`);
        await ps.page.evaluate(() => { __SU.scene.st.sheetScale = 4; });
        for (const clip of ['idle', 'run', 'dive', 'header']) {
          await ps.page.evaluate((c) => __SU.scene.set({ clip: c, model: 'v2', page: 0, t: 0, phase: 0 }), clip);
          const url = await ps.page.evaluate(() => document.querySelector('#poses-sheet').toDataURL('image/png'));
          fs.writeFileSync(path.join(out, `sheet-${clip}-${k}.png`), Buffer.from(url.split(',')[1], 'base64'));
        }
        await ps.page.close();
        console.log('shots', k);
      }
    } finally { await browser.close(); await server.close(); }
  }
}
