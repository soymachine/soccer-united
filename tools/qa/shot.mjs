#!/usr/bin/env node
// shot.mjs — deterministic screenshot / video harness (SYNTHESIS §6.2).
//
//   node tools/qa/shot.mjs --scene pitch [--seed 1] [--ticks 0,60,120] [--tape tape.json]
//        [--param key=value ...] [--scale 3] [--out dir] [--name prefix]
//   node tools/qa/shot.mjs --scene pitch --video [--from 0] [--to 300] [--every 1]
//        [--fps 60] [--scale 3] [--format mp4|gif] [--out dir]
//
// Determinism: the page is opened in "hold" mode (requestAnimationFrame is
// queued, so the real-time loop never runs). The sim starts at tick 0 and is
// advanced with loop.stepN(); each capture renders once with alpha 1 and reads
// the exact 320×256 frame with renderer.readLowRes(). Same scene + seed + tape
// → byte-identical PNGs (checked with --check, which captures twice).
//
// Input tape (JSON):
//   { "events": [ { "tick": 0, "type": "keydown", "key": "ArrowRight" },
//                 { "tick": 90, "type": "keyup", "key": "ArrowRight" } ],
//     "inputs": [ { "tick": 0, "p": [ { "ang": 0, "mag": 15, "fire": false, "fire2": false }, null ] } ] }
// `events` are dispatched as KeyboardEvents on window before the step of that
// tick (works for any keyboard-driven scene, e.g. the pitch scene's arrows).
// `inputs` go to scene.setInputs(p) when the scene has it (match scenes, S6);
// otherwise they are reported as ignored.
//
// Match captures: `--scene match` without `--param cpu=1` makes team 0 a HUMAN
// side driven by the (empty) tape, i.e. 11 idle players. For AI vs AI footage
// always pass `--param cpu=1` (B3/motion-perf-critic), e.g.
//   node tools/qa/shot.mjs --scene match --param cpu=1 --video --to 1200 --scale 3
//
// Overlay: scenes that draw on a 2D overlay canvas of the frame size (the
// match scene's player debug markers + score line, until a character view
// hook draws players into the GL frame) are composited over the low-res frame
// (exact pixels, deterministic). --overlay 0 captures the GL frame only.
//
// Output (default docs/tracking/rounds/scratch/shots/): <name>_t<tick>.png
// (exact low-res) and <name>_t<tick>_x<scale>.png, plus shots.json (hashes,
// warnings). --video pipes raw frames to ffmpeg (nearest upscale) and writes
// <name>.mp4 or .gif.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { ROOT, FRAME_W, FRAME_H, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene, stepTo, readLowRes } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const sha = (b) => crypto.createHash('sha1').update(b).digest('hex').slice(0, 12);

/**
 * readLowRes + the scene's 2D overlay canvas (window.__SU.match.overlay, same
 * FRAME_W×FRAME_H size) alpha-composited on top (B2-fix-game: match-scene
 * players were invisible in captures). Without an overlay: readLowRes as is.
 */
async function readFrame(page, overlay) {
  const px = await readLowRes(page);
  if (!overlay) return px;
  const b64 = await page.evaluate(([w, h]) => {
    const ov = (window.__su || window.__SU)?.match?.overlay;
    if (!ov || ov.width !== w || ov.height !== h) return null;
    const d = ov.getContext('2d').getImageData(0, 0, w, h).data;
    let s = '';
    for (let i = 0; i < d.length; i += 0x8000) s += String.fromCharCode.apply(null, d.subarray(i, i + 0x8000));
    return btoa(s);
  }, [FRAME_W, FRAME_H]);
  if (b64 === null) return px;
  const ov = new Uint8Array(Buffer.from(b64, 'base64'));
  for (let i = 0; i < px.length; i += 4) {
    const a = ov[i + 3];
    if (a === 0) continue;
    for (let c = 0; c < 3; c++) px[i + c] = Math.round((ov[i + c] * a + px[i + c] * (255 - a)) / 255);
    px[i + 3] = 255;
  }
  return px;
}

/** Collect repeated --param k=v (parseArgs keeps the last; read argv directly). */
function collectParams(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    let v = null;
    if (argv[i] === '--param') v = argv[i + 1];
    else if (argv[i].startsWith('--param=')) v = argv[i].slice(8);
    if (v && v.includes('=')) { const k = v.slice(0, v.indexOf('=')); out[k] = v.slice(v.indexOf('=') + 1); }
  }
  return out;
}

/**
 * Programmatic API (used by critic-pack.mjs).
 * @param {object} o { scene, seed, ticks:number[], tape, params, scale, outDir, name, video:{from,to,every,fps,format}|null, check, gpu }
 */
export async function shoot(o) {
  const outDir = ensureDir(path.resolve(ROOT, o.outDir));
  const name = o.name || o.scene;
  const report = { tool: 'shot.mjs', scene: o.scene, seed: o.seed, params: o.params || {}, tape: o.tapePath || null, shots: [], video: null, warnings: [], deterministic: null };
  const srv = await startServer();
  const browser = await launchBrowser({ gpu: !!o.gpu });
  try {
    const open = async () => {
      const r = await openScene(browser, srv.url, { scene: o.scene, seed: String(o.seed), ...(o.params || {}) }, { hold: true });
      if (!r.ok) throw new Error(`scene '${o.scene}' failed to boot: ${r.error}`);
      if (!r.info.hasStepN) throw new Error('loop.stepN() missing: cannot capture deterministically');
      return r;
    };
    const capture = async (page, ticks) => {
      const frames = [];
      for (const t of [...ticks].sort((a, b) => a - b)) {
        const st = await stepTo(page, t, o.tape);
        for (const w of st.warnings) if (!report.warnings.includes(w)) report.warnings.push(w);
        frames.push({ tick: st.tick, px: await readFrame(page, o.overlay) });
      }
      return frames;
    };

    if (o.ticks?.length) {
      const a = await open();
      report.renderer = a.info.rendererString;
      const frames = await capture(a.page, o.ticks);
      report.console = a.console;
      await a.page.close();
      for (const f of frames) {
        const base = path.join(outDir, `${name}_t${f.tick}`);
        const png = encodePNG(f.px, FRAME_W, FRAME_H);
        fs.writeFileSync(`${base}.png`, png);
        const s = o.scale || 3;
        fs.writeFileSync(`${base}_x${s}.png`, encodePNG(upscale(f.px, FRAME_W, FRAME_H, s), FRAME_W * s, FRAME_H * s));
        report.shots.push({ tick: f.tick, png: rel(`${base}.png`), up: rel(`${base}_x${s}.png`), sha1: sha(f.px) });
      }
      if (o.check) {   // second, independent page: must be byte-identical
        const b = await open();
        const again = await capture(b.page, o.ticks);
        await b.page.close();
        report.deterministic = again.every((f, i) => sha(f.px) === report.shots[i].sha1);
      }
    }

    if (o.video) {
      const v = { from: 0, to: 180, every: 1, fps: 60, format: 'mp4', ...o.video };
      const s = o.scale || 3;
      const file = path.join(outDir, `${name}.${v.format}`);
      const a = await open();
      const vf = v.format === 'gif'
        ? `scale=iw*${s}:ih*${s}:flags=neighbor,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=none`
        : `scale=iw*${s}:ih*${s}:flags=neighbor`;
      const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${FRAME_W}x${FRAME_H}`, '-r', String(v.fps), '-i', '-',
        '-vf', vf, ...(v.format === 'gif' ? [] : ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '12']), file], { stdio: ['pipe', 'ignore', 'pipe'] });
      let ffErr = '';
      ff.stderr.on('data', (d) => { ffErr += d; });
      const done = new Promise((r) => ff.on('exit', r));
      ff.on('error', (e) => { ffErr += String(e); });
      let n = 0;
      for (let t = v.from; t <= v.to; t += v.every) {
        const st = await stepTo(a.page, t, o.tape);
        for (const w of st.warnings) if (!report.warnings.includes(w)) report.warnings.push(w);
        const px = await readFrame(a.page, o.overlay);
        if (!ff.stdin.write(Buffer.from(px.buffer, px.byteOffset, px.byteLength))) await new Promise((r) => ff.stdin.once('drain', r));
        n++;
      }
      ff.stdin.end();
      const code = await done;
      await a.page.close();
      if (code !== 0) report.warnings.push(`ffmpeg failed (${code}): ${ffErr.trim()}`);
      else report.video = { file: rel(file), frames: n, fps: v.fps, ticks: [v.from, v.to, v.every] };
    }
  } finally {
    await browser.close();
    await srv.close();
  }
  fs.writeFileSync(path.join(outDir, `${name}_shots.json`), JSON.stringify(report, null, 1));
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2);
  const a = parseArgs(argv);
  if (a.help || !a.scene) {
    console.log(fs.readFileSync(new URL(import.meta.url)).toString().split('\n').slice(1, 30).join('\n'));
    process.exit(a.help ? 0 : 1);
  }
  const tapePath = a.tape ? path.resolve(a.tape) : null;
  const o = {
    scene: a.scene, seed: a.seed ?? 1, params: collectParams(argv),
    ticks: a.ticks ? String(a.ticks).split(',').map(Number).filter(Number.isFinite) : (a.video ? [] : [0]),
    tape: tapePath ? JSON.parse(fs.readFileSync(tapePath, 'utf8')) : null, tapePath: tapePath && rel(tapePath),
    scale: Number(a.scale || 3), outDir: a.out || `docs/tracking/rounds/${a.round || 'scratch'}/shots`, name: a.name,
    check: !!a.check, gpu: !!a.gpu, overlay: a.overlay === undefined ? true : !['0', 'false', 'no'].includes(String(a.overlay)),
    video: a.video ? { from: Number(a.from ?? 0), to: Number(a.to ?? 180), every: Number(a.every ?? 1), fps: Number(a.fps ?? 60), format: a.format || 'mp4' } : null,
  };
  try {
    const t0 = Date.now();
    const r = await shoot(o);
    for (const s of r.shots) console.log(`shot t=${s.tick} → ${s.png} (+${path.basename(s.up)}) sha1 ${s.sha1}`);
    if (r.video) console.log(`video → ${r.video.file} (${r.video.frames} frames @ ${r.video.fps} fps)`);
    if (r.deterministic !== null) console.log(`deterministic (second capture identical): ${r.deterministic}`);
    for (const w of r.warnings) console.log(`warning: ${w}`);
    console.log(`done in ${Date.now() - t0} ms`);
    process.exit(r.deterministic === false ? 1 : 0);
  } catch (e) {
    console.error(`shot: ERROR ${e.message}`);
    process.exit(1);
  }
}
