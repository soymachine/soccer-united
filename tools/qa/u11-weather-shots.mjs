#!/usr/bin/env node
// u11-weather-shots.mjs — U11 QA: one match frame per pitch surface × weather (DSF 1, the exact
// 320×256 low-res frame + a ×3 upscale), a labelled contact sheet (python3 + PIL), and the
// frame time per combination (requestAnimationFrame cadence and renderer CPU ms in headless
// SwiftShader, so only relative numbers mean anything).
//
//   node tools/qa/u11-weather-shots.mjs [--out dir] [--wait 2500] [--view 3d] [--only wet/rain,...]
//
// Each combination opens ?go=match&home=GER&away=ITA&seed=21 with su.options { pitchType,
// weather } (the OPTIONS rows), waits --wait ms of real-time play and reads the frame.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { parseArgs, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const args = parseArgs();
const OUT = ensureDir(path.resolve(args.out || 'docs/tracking/rounds/scratch/u11'));
const WAIT = +(args.wait || 2500);
const view3d = args.view === '3d';
const COMBOS = (args.only ? String(args.only).split(',') : [
  'normal/clear', 'normal/overcast', 'normal/wind', 'hard/clear', 'hard/wind',
  'wet/clear', 'wet/rain', 'wet/storm', 'snow/clear', 'snow/snow', 'muddy/overcast', 'muddy/rain',
]).map((s) => s.split('/'));

const srv = await startServer();
const browser = await launchBrowser();
const rows = [];
for (const [pitchType, weather] of COMBOS) {
  const page = await browser.newPage({ viewport: { width: 960, height: 768 }, deviceScaleFactor: 1 });
  const errs = [];
  page.on('pageerror', (e) => errs.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.addInitScript((o) => { try { localStorage.setItem('su.options', JSON.stringify({ ...o, ov: 4 })); } catch { /* */ } }, { pitchType, weather, radar: true });
  await page.goto(`${srv.url}/index.html?go=match&home=GER&away=ITA&seed=21${view3d ? '&view=3d' : ''}`);
  await page.waitForFunction((v3) => window.__SU?.game?.match?.() && (v3 ? window.__SU.view3d?.stats?.frames > 10 : window.__SU.renderer?.stats?.frames > 10), view3d, { timeout: 30000 });
  await page.waitForTimeout(WAIT);
  const perf = await page.evaluate(() => new Promise((res) => {
    const R = window.__SU.renderer; R.setTiming(true); const R3 = window.__SU.view3d;
    const ts = [], cpu = []; let last = performance.now(), n = 0;
    const f = () => { const t = performance.now(); ts.push(t - last); last = t; cpu.push(R3 ? R3.stats.cpuMs : R.stats.cpuMs); if (++n < 90) requestAnimationFrame(f); else { R.setTiming(false); res({ ts, cpu, gpu: { ...R.stats.gpuMs } }); } };
    requestAnimationFrame(f);
  }));
  const med = (a) => { const s = a.slice(5).sort((x, y) => x - y); return s[s.length >> 1]; };
  const info = await page.evaluate(() => { const m = __SU.game.match(); return { aux: { surf: m.state.aux.surf, wthr: m.state.aux.wthr, windX: m.state.aux.windX, windY: m.state.aux.windY }, cond: m.weather?.cond, pal: __SU.renderer.palette.size }; });
  let rgba;
  if (view3d) {
    const buf = await page.screenshot();
    fs.writeFileSync(path.join(OUT, `3d_${pitchType}_${weather}.png`), buf);
  } else {
    rgba = await page.evaluate(() => Array.from(__SU.renderer.readLowRes()));
    const w = 320, h = rgba.length / 4 / 320;
    const u8 = Uint8Array.from(rgba);
    fs.writeFileSync(path.join(OUT, `${pitchType}_${weather}.png`), encodePNG(u8, w, h, { channels: 4 }));
    const up = upscale(u8, w, h, 3);
    fs.writeFileSync(path.join(OUT, `${pitchType}_${weather}_x3.png`), encodePNG(up, w * 3, h * 3, { channels: 4 }));
  }
  rows.push({ pitchType, weather, ...info, frameMs: +med(perf.ts).toFixed(2), cpuMs: +med(perf.cpu).toFixed(3), gpuMs: perf.gpu, errs });
  console.log(pitchType, weather, JSON.stringify(info), 'frame', med(perf.ts).toFixed(1), 'ms cpu', med(perf.cpu).toFixed(2), errs.length ? errs : '');
  await page.close();
}
fs.writeFileSync(path.join(OUT, `shots${view3d ? '-3d' : ''}.json`), JSON.stringify(rows, null, 1));
await browser.close(); await srv.close();
if (!view3d) {
  // contact sheet (×2, 4 columns, labels)
  const py = `
import sys, json, os
from PIL import Image, ImageDraw
out = sys.argv[1]; rows = json.load(open(os.path.join(out, 'shots.json')))
cols = 4; W, H = 640, 512; pad = 18
n = len(rows); r = (n + cols - 1) // cols
sheet = Image.new('RGB', (cols * W, r * (H + pad)), (16, 16, 16))
d = ImageDraw.Draw(sheet)
for i, row in enumerate(rows):
    im = Image.open(os.path.join(out, f"{row['pitchType']}_{row['weather']}.png")).convert('RGB').resize((W, H), Image.NEAREST)
    x, y = (i % cols) * W, (i // cols) * (H + pad)
    sheet.paste(im, (x, y + pad))
    c = row.get('cond') or {}
    d.text((x + 4, y + 3), f"{row['pitchType']}/{row['weather']} -> {c.get('surface')}/{c.get('weather')} wind {c.get('windStr')}  frame {row['frameMs']} ms", fill=(255, 255, 0))
sheet.save(os.path.join(out, 'contact-sheet.png'))
print('sheet', os.path.join(out, 'contact-sheet.png'))
`;
  try { console.log(execFileSync('python3', ['-c', py, OUT]).toString().trim()); } catch (e) { console.warn('contact sheet failed', e.message); }
}
