#!/usr/bin/env node
// motion-sheet.mjs — motion-critic capture of the ?scene=anim clip viewer.
//
//   node tools/qa/motion-sheet.mjs [--clips shot,pass,...] [--out docs/tracking/rounds/B2/motion]
//        [--stepped 1|0] [--speeds idle=0,jog=1.5,run=5,sprint=8] [--gif 1]
//
// For every clip it plays one cycle in the viewer (hold mode, deterministic),
// one capture per anim frame (1/12 s = 5 sim ticks), and writes:
//   <clip>_sheet_x1.png  rows = the 8 facings (E, SE, S, SW, W, NW, N, NE),
//                        columns = anim frames, each cell the 1× crop on grass
//   <clip>_sheet_x4.png  the same, nearest ×4 (with 1-px cell gutters)
//   <clip>_main_x4.gif   the main (moving, IK) figure, ×4, at 12 fps (ffmpeg)
//   metrics.json         per clip/facing/frame: figure bbox (G-buffer id) w/h,
//                        plus the main figure's bbox and the animator state
// The cells are cropped from the exact 320×256 low-res frame (readLowRes), so
// what you see is what the player sees at 1×.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const args = parseArgs();
const outDir = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/B2/motion'));
const stepped = args.stepped !== '0';
const speeds = Object.fromEntries((args.speeds || 'idle=0,jog=1.5,run=5,sprint=8').split(',').map((s) => s.split('=')).map(([k, v]) => [k, +v]));
const CW = 28, CH = 30, ROW_Y0 = 22;          // row cell: x = 24+k*38 −12 .. +16, y 22..52 (shadow falls right)
const MW = 48, MH = 36;                       // main cell around (160,168)

const srv = await startServer();
const browser = await launchBrowser({});
const metrics = {};
try {
  const { page, ok, error } = await openScene(browser, srv.url, { scene: 'anim', pause: '1', zoom: '0', stepped: stepped ? '1' : '0' }, { hold: true });
  if (!ok) throw new Error(error);
  const all = await page.evaluate(() => __SU.scene.lib.names());
  const clips = args.clips ? args.clips.split(',') : ['idle', 'jog', 'run', 'sprint', ...all.filter((n) => !['idle', 'jog', 'run', 'sprint'].includes(n))];
  for (const clip of clips) {
    const res = await page.evaluate(({ clip, speed, CW, CH, ROW_Y0, MW, MH }) => {
      const S = __SU, s = S.scene;
      s.set({ clip, speed, face: 2, paused: true });
      const c = s.lib.get(clip);
      const loco = ['idle', 'jog', 'run', 'sprint'].includes(clip);
      let n;
      if (loco) {
        const cyc = clip === 'idle' ? (c.cycle_s || 2) * 60 : Math.max(1, (c.cycleLength_m || 2) / Math.max(speed, 0.1) * 60);
        // the animator's cycle length can be a tuning override; one cycle = phase 0→1
        n = Math.min(24, Math.max(8, Math.ceil(cyc / 5) + 1));
      } else n = Math.ceil((c.duration_s + 0.25) * 12) + 1;
      const W = 320, frames = [];
      for (let f = 0; f < n; f++) {
        if (f) s.stepFrames(5);
        const m = s.measure();                     // renders + G-buffer boxes
        const px = S.renderer.readLowRes();
        const cells = [];
        for (let k = 0; k < 8; k++) {
          const x0 = 24 + k * 38 - 12, a = new Array(CW * CH * 4);
          for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
            const i = ((ROW_Y0 + y) * W + x0 + x) * 4, o = (y * CW + x) * 4;
            a[o] = px[i]; a[o + 1] = px[i + 1]; a[o + 2] = px[i + 2]; a[o + 3] = 255;
          }
          cells.push(a);
        }
        const mc = new Array(MW * MH * 4);
        for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
          const i = ((168 - 26 + y) * W + 160 - MW / 2 + x) * 4, o = (y * MW + x) * 4;
          mc[o] = px[i]; mc[o + 1] = px[i + 1]; mc[o + 2] = px[i + 2]; mc[o + 3] = 255;
        }
        const st = s.state();
        frames.push({ cells, main: mc, m: { main: m.main, row: m.row }, st: { t: st.t, key: st.key, plant: st.plant, kick: st.kick, kickMiss: st.kickMiss, lean: st.lean } });
      }
      return { frames, mode: c.mode, nKeys: c.nKeys, events: c.events };
    }, { clip, speed: speeds[clip] ?? 0, CW, CH, ROW_Y0, MW, MH });

    const F = res.frames.length, G = 1;
    // 1× sheet: 8 rows × F cols with 1-px black gutters
    const sw = F * (CW + G) + G, sh = 8 * (CH + G) + G;
    const sheet = new Uint8Array(sw * sh * 4);
    res.frames.forEach((fr, c) => fr.cells.forEach((cell, r) => {
      for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
        const o = ((r * (CH + G) + G + y) * sw + c * (CW + G) + G + x) * 4, i = (y * CW + x) * 4;
        sheet[o] = cell[i]; sheet[o + 1] = cell[i + 1]; sheet[o + 2] = cell[i + 2]; sheet[o + 3] = 255;
      }
    }));
    fs.writeFileSync(path.join(outDir, `${clip}_sheet_x1.png`), encodePNG(sheet, sw, sh));
    fs.writeFileSync(path.join(outDir, `${clip}_sheet_x4.png`), encodePNG(upscale(sheet, sw, sh, 4), sw * 4, sh * 4));
    // main figure strip (all frames left → right, moving figure with IK, ball)
    { const w = F * (MW + G) + G, h = MH + 2 * G, st = new Uint8Array(w * h * 4);
      res.frames.forEach((fr, c) => { for (let y = 0; y < MH; y++) for (let x = 0; x < MW; x++) {
        const o = ((G + y) * w + c * (MW + G) + G + x) * 4, i = (y * MW + x) * 4;
        st[o] = fr.main[i]; st[o + 1] = fr.main[i + 1]; st[o + 2] = fr.main[i + 2]; st[o + 3] = 255; } });
      fs.writeFileSync(path.join(outDir, `${clip}_main_x4.png`), encodePNG(upscale(st, w, h, 4), w * 4, h * 4)); }
    // main figure ×4 GIF (12 fps)
    if (args.gif !== '0') {
      const tmp = ensureDir(path.join(outDir, '.tmp_' + clip));
      res.frames.forEach((fr, i) => fs.writeFileSync(path.join(tmp, `f${String(i).padStart(3, '0')}.png`),
        encodePNG(upscale(Uint8Array.from(fr.main), MW, MH, 4), MW * 4, MH * 4)));
      spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '12', '-i', path.join(tmp, 'f%03d.png'),
        '-vf', 'split[a][b];[a]palettegen=max_colors=32[p];[b][p]paletteuse=dither=none', '-loop', '0', path.join(outDir, `${clip}_main_x4.gif`)]);
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    metrics[clip] = { mode: res.mode, nKeys: res.nKeys, events: res.events, speed: speeds[clip] ?? 0,
      frames: res.frames.map((f) => ({ ...f.st, main: f.m.main, row: f.m.row })) };
    console.log(`${clip}: ${F} frames`);
  }
  fs.writeFileSync(path.join(outDir, `metrics${stepped ? '' : '_smooth'}.json`), JSON.stringify(metrics));
} finally {
  await browser.close();
  srv.close?.();
}
process.exit(0);
