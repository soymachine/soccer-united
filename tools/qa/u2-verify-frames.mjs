// u2-verify-frames.mjs — U2 verify captures (reviewer tool, no src changes).
//
// Stills (hold mode, seeded match, device-px screenshots) into --out:
//   1920x1080 default pitch at the closest / default / farthest zoom,
//   CLASSIC and HUGE at the farthest zoom, 390x844@3 portrait default zoom,
//   OPTIONS with the PITCH SIZE row selected, team select with the pitch line.
// Persistence: zoom step + pitch preset are chosen through the game, the page is
// reloaded, and the stored options / zoom level / next match's pitch are checked.
// Video (--video): 15 s real-time play at 1920x1080 zooming in/out with keys and
// the mouse wheel → webm → ffmpeg → --video path (mp4).
//
//   node tools/qa/u2-verify-frames.mjs [--out docs/tracking/rounds/U2/frames] [--video docs/tracking/rounds/U2/zoom.mp4] [--no-stills]

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U2/frames'));
const report = { date: new Date().toISOString(), stills: [], persistence: null, video: null, errors: [] };
let fails = 0;
const HOLD = () => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; };

const srv = await startServer();
const browser = await launchBrowser();

async function newPage(vp, { hold = true, pitch = null, video = null } = {}) {
  const ctxB = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.dpr || 1, hasTouch: !!vp.touch, isMobile: !!vp.touch,
    ...(video ? { recordVideo: { dir: video, size: { width: vp.width, height: vp.height } } } : {}) });
  if (pitch) await ctxB.addInitScript((p) => { try { localStorage.setItem('su.options', JSON.stringify({ pitchSize: p })); } catch { /* */ } }, pitch);
  if (hold) await ctxB.addInitScript(HOLD);
  const page = await ctxB.newPage();
  page.on('pageerror', (e) => { report.errors.push(`${vp.width}x${vp.height}: ${e.message}`); });
  return { ctxB, page };
}
async function ready(page) { await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 }); }
async function snap(page, name, js, n = 2) {
  const info = await page.evaluate(async ([js, n]) => {
    if (js) await (0, eval)(js);
    __SU.loop.stepN(n); __SU.scene.render(1, 0);
    const P = await import('/src/game/pitch.js');
    const m = __SU.game.match?.();
    return { flow: __SU.game.flow(), frame: [__SU.layout.fw, __SU.layout.fh], scale: __SU.layout.scale, zoom: __SU.zoomInfo(),
      pitchScale: P.PITCH_SCALE, pitch_m: [P.PITCH?.WIDTH ?? null, P.PITCH?.LENGTH ?? null], aux: m?.state?.aux?.pitch ?? null };
  }, [js, n]);
  const f = path.join(out, `${name}.png`);
  fs.writeFileSync(f, await page.screenshot({ scale: 'device' }));
  report.stills.push({ name, ...info, file: rel(f) });
  console.log(name, JSON.stringify({ frame: info.frame, scale: info.scale, off: info.zoom?.offset, levels: info.zoom?.scales, pitch: info.pitchScale, aux: info.aux }));
  return info;
}

try {
  if (!args['no-stills']) {
    // 1920x1080 default pitch: closest / default / farthest
    const W = { width: 1920, height: 1080 };
    for (const [pitch, zooms] of [['large', [['closest', 9], ['default', 0], ['farthest', -9]]], ['classic', [['farthest', -9]]], ['huge', [['farthest', -9]]]]) {
      const { ctxB, page } = await newPage(W, { pitch });
      await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=7`);
      await ready(page);
      await page.waitForFunction(() => window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
      await page.evaluate(() => __SU.loop.stepN(900));
      for (const [label, z] of zooms) {
        const i = await snap(page, `1920x1080_${pitch}_${label}`, `__SU.game.setZoom(${z})`, 30);
        if (Math.abs(i.pitchScale - i.aux) > 1e-9) { fails++; console.log('FAIL pitch/aux mismatch', pitch); }
      }
      await ctxB.close();
    }
    // portrait phone
    {
      const { ctxB, page } = await newPage({ width: 390, height: 844, dpr: 3, touch: true }, { pitch: 'large' });
      await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=7`);
      await ready(page);
      await page.waitForFunction(() => window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
      await page.evaluate(() => __SU.loop.stepN(900));
      await snap(page, '390x844p_large_default', '__SU.game.setZoom(0)', 30);
      await ctxB.close();
    }
    // menus: OPTIONS with PITCH SIZE selected (cycled to HUGE), team select
    {
      const { ctxB, page } = await newPage(W);
      await page.goto(`${srv.url}/index.html?seed=3`);
      await ready(page);
      await snap(page, 'menu_options_pitchsize', `__SU.game.nav({type:'fire'}); __SU.game.menus.go('options');
        { const m = __SU.game.menus; for (let k = 0; k < 20 && !/PITCH SIZE/.test(String(m.items?.()[m.sel]?.label ?? '')); k++) __SU.game.nav({type:'down'}); }`, 30);
      await snap(page, 'menu_teams_pitchline', "__SU.game.menus.go('play'); __SU.game.menus.openTeams('cpu')", 60);
      await ctxB.close();
    }
    // persistence: zoom −1 step and pitch CLASSIC via the game, reload, check
    {
      const { ctxB, page } = await newPage(W);
      await page.goto(`${srv.url}/index.html?go=match&seed=7`);
      await ready(page);
      await page.waitForFunction(() => window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
      const before = await page.evaluate(() => {
        __SU.game.zoomStep(-1);
        // pitch size through the real menu: pause → OPTIONS → PITCH SIZE row → right until CLASSIC
        __SU.game.nav({ type: 'pause' }); __SU.loop.stepN(2);
        const m = __SU.game.menus; m.go('options');
        for (let k = 0; k < 20 && !/PITCH SIZE/.test(String(m.items()[m.sel]?.label ?? '')); k++) __SU.game.nav({ type: 'down' });
        const row = String(m.items()[m.sel]?.label ?? '');
        for (let k = 0; k < 4 && __SU.game.options.pitchSize !== 'classic'; k++) __SU.game.nav({ type: 'right' });
        return { row, zoom: __SU.zoomInfo(), stored: localStorage.getItem('su.options') };
      });
      await page.reload();
      await ready(page);
      await page.waitForFunction(() => window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
      const after = await page.evaluate(async () => { const P = await import('/src/game/pitch.js'); return { zoom: __SU.zoomInfo(), stored: localStorage.getItem('su.options'), pitchScale: P.PITCH_SCALE, aux: __SU.game.match().state.aux.pitch }; });
      const ok = after.zoom.offset === before.zoom.offset && after.zoom.scale === before.zoom.scale && after.aux === 1 && after.pitchScale === 1;
      if (!ok) fails++;
      report.persistence = { ok, before, after };
      console.log('persistence', ok, JSON.stringify({ before: before.zoom, after: after.zoom, aux: after.aux }));
      await ctxB.close();
    }
  }
  if (args.video) {
    const vdir = ensureDir(path.resolve(ROOT, 'docs/tracking/rounds/scratch/u2-video'));
    for (const f of fs.readdirSync(vdir)) fs.unlinkSync(path.join(vdir, f));
    const { ctxB, page } = await newPage({ width: 1920, height: 1080 }, { hold: false, pitch: 'large', video: vdir });
    await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=7`);
    await ready(page);
    await page.waitForFunction(() => window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
    const t0 = Date.now(); const log = [];
    const at = async (ms) => { const w = ms - (Date.now() - t0); if (w > 0) await page.waitForTimeout(w); };
    const zi = async (how) => { const z = await page.evaluate(() => __SU.zoomInfo()); log.push({ t: Date.now() - t0, how, fw: z.fw, fh: z.fh, s: z.scale }); };
    await page.keyboard.down('ArrowUp');
    await at(1500); await zi('start');
    // keys: out to the farthest, then in to the closest, then wheel back to default
    for (let k = 0; k < 4; k++) { await page.keyboard.press('Minus'); await page.waitForTimeout(700); await zi('key -'); }
    await page.keyboard.up('ArrowUp'); await page.keyboard.down('ArrowRight');
    for (let k = 0; k < 4; k++) { await page.keyboard.press('Equal'); await page.waitForTimeout(700); await zi('key +'); }
    await page.keyboard.up('ArrowRight'); await page.keyboard.down('ArrowDown');
    await page.mouse.move(960, 540);
    for (let k = 0; k < 4; k++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(700); await zi('wheel down'); }
    await page.keyboard.up('ArrowDown');
    for (let k = 0; k < 2; k++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(700); await zi('wheel up'); }
    await at(16000);
    const fps = await page.evaluate(() => __SU.loop?.stats?.fps ?? null);
    const vpath = await page.video().path();
    await ctxB.close();
    const mp4 = path.resolve(ROOT, args.video);
    // the first ~1 s of the webm is page load: keep 15 s from the match start
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-15.5', '-i', vpath, '-t', '15', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '20', '-r', '30', mp4]);
    report.video = { file: rel(mp4), steps: log, fps };
    console.log('video', rel(mp4), JSON.stringify(log.map((l) => `${l.how}@${(l.t / 1000).toFixed(1)}s ${l.fw}x${l.fh}`)));
  }
} finally { await browser.close(); await srv.close(); }
if (report.errors.length) { fails++; console.log('page errors', report.errors); }
report.fails = fails;
const jf = path.join(out, 'u2-verify-frames.json');
// keep the other half of an earlier run (stills-only / video-only runs)
if (fs.existsSync(jf)) { try { const old = JSON.parse(fs.readFileSync(jf, 'utf8')); if (args['no-stills']) { report.stills = old.stills; report.persistence = old.persistence; } if (!args.video) report.video = old.video; } catch { /* */ } }
fs.writeFileSync(jf, JSON.stringify(report, null, 1));
console.log(`fails ${fails}`);
process.exit(fails ? 1 : 0);
