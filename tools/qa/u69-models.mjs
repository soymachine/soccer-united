#!/usr/bin/env node
// u69-models.mjs — U69: the pixel figure of model v2 (class priorities) against v3 (anatomical body, exact occlusion),
// next to the anatomical 3D seen from the game's own camera. One row per pose.
//   node tools/qa/u69-models.mjs --out dir [--poses "roll:0.3:2,slide:0.4:0,…"] (clip:part of the clip 0..1:direction 0..7[:team:kit:hair:skin])
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';
const args = parseArgs(), out = ensureDir(path.resolve(ROOT, args.out));
const poses = String(args.poses || 'loco:0.1:2,loco:0.35:0,loco:0.6:4,loco:0.2:6,roll:0.2:2,roll:0.35:2,roll:0.5:2,roll:0.65:2,roll:0.35:0,roll:0.5:6,slide:0.5:2,slide:0.5:0,slide:0.5:6,fall:0.6:2,fall:0.9:0,fall:0.9:6,divehead:0.5:2,divehead:0.6:0,skill_elastico_R:0.4:2,skill_elastico_R:0.6:2,skill_elastico_R:0.4:0,skill_elastico_R:0.5:6,skill_roulette:0.5:2,skill_roulette:0.3:0').split(',').map((s) => { const [c, t, f, team, kit, hairStyle, skin] = s.split(':'); return { c, t: +t, f: +f, ...(team ? { team, kit: kit || 'home', look: { hairStyle: hairStyle || 'short', hairColor: hairStyle === 'long' ? 'blond' : 'black', skin: +(skin || 1) } } : {}) }; });
const srv = await startServer(), browser = await launchBrowser();
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } }); const err = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') err.push(m.text()); }); page.on('pageerror', (e) => err.push(String(e)));
  await page.goto(`${srv.url}/index.html?scene=poses&model=compare3`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
  for (const [n, p] of poses.entries()) {
    const r = await page.evaluate((p) => window.__SU.scene.modelShot(p), p);
    for (const k of Object.keys(r)) fs.writeFileSync(path.join(out, `${String(n).padStart(2, '0')}_${k}.png`), Buffer.from(r[k].split(',')[1], 'base64'));
  }
  fs.writeFileSync(path.join(out, 'poses.json'), JSON.stringify(poses));
  if (err.length) console.log(err.slice(0, 5).join('\n').slice(0, 3000));
} finally { await browser.close(); srv.close?.(); }
