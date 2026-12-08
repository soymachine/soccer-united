// u4-count.mjs — U4 owner item 4 ("check it is 11 vs 11, it looks like fewer"), render side.
//
// Real game (?go=match, hold mode, 1920x1080, CPU vs CPU), for every pitch preset:
//   state     players per team that are not sent off, at kick-off and every --every ticks
//   view      figures in view.characters (players; the referee is counted apart)
//   screen    distinct player objIds (40..61) in the G-buffer at the DEFAULT zoom and at the
//             FARTHEST zoom (the camera at its normal follow position), plus the visible area in m
// and a farthest-zoom screenshot at kick-off (+ the _x2 low-res frame) where all 22 are counted.
//   node tools/qa/u4-count.mjs [--out docs/tracking/rounds/U4/front] [--ticks 5400] [--every 600] [--seed 7]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';
import { encodePNG } from './lib/png.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U4/front'));
const TICKS = Number(args.ticks || 5400), EVERY = Number(args.every || 600), SEED = Number(args.seed || 7);
const presets = String(args.presets || 'classic,medium,large,huge').split(',');
const HOLD = () => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; };

function x2(px, w, h) {
  const o = new Uint8Array(w * h * 16);
  for (let y = 0; y < h * 2; y++) for (let x = 0; x < w * 2; x++) { const s = ((y >> 1) * w + (x >> 1)) * 4, d = (y * w * 2 + x) * 4; o[d] = px[s]; o[d + 1] = px[s + 1]; o[d + 2] = px[s + 2]; o[d + 3] = 255; }
  return o;
}

const srv = await startServer(); const browser = await launchBrowser();
const report = { date: new Date().toISOString(), seed: SEED, ticks: TICKS, presets: [] };
try {
  for (const pz of presets) {
    const ctxB = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    await ctxB.addInitScript((p) => { try { localStorage.setItem('su.options', JSON.stringify({ pitchSize: p })); } catch { /* */ } }, pz);
    await ctxB.addInitScript(HOLD);
    const page = await ctxB.newPage();
    const errs = []; page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=${SEED}`);
    await page.waitForFunction(() => window.__SU && window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
    const r = await page.evaluate(async ({ TICKS, EVERY }) => {
      const C = await import('/src/game/common.js');
      const P = await import('/src/game/pitch.js');
      const m = __SU.game.match(), st = m.state; C.setControl(st, 0, -1);
      const zi0 = __SU.zoomInfo(), far = -zi0.def;            // offset of the farthest level (level 0)
      const onScreen = () => {
        __SU.scene.render(1, 0);
        const g = __SU.renderer.readGBuffer(), seen = new Uint8Array(64);
        for (let i = 0; i < g.id.length; i++) seen[g.id[i]] = 1;
        let a = 0, b = 0; for (let i = 0; i < 22; i++) if (seen[40 + i]) { if (i < 11) a++; else b++; }
        return [a, b, seen[62]];
      };
      const sample = (label) => {
        const active = [0, 0], sent = [0, 0];
        for (const p of st.players) { if (p.sentOff) sent[p.team]++; else active[p.team]++; }
        __SU.game.setZoom(0); __SU.scene.render(1, 0);
        const chars = m.view.characters.length, ref = m.view.characters.some((d) => d.objId === 62) ? 1 : 0;
        const def = onScreen(); const [fw, fh] = __SU.renderer.frameSize;
        __SU.game.setZoom(far); __SU.loop.stepN(0); const farS = onScreen(); const [Fw, Fh] = __SU.renderer.frameSize;
        __SU.game.setZoom(0); __SU.scene.render(1, 0);
        return { label, tick: st.tick, phase: st.phase, active, sentOff: sent, viewFigures: chars - ref, referee: ref,
          defZoom: { frame: [fw, fh], m: [+(fw / P.SX).toFixed(1), +(fh / P.SY).toFixed(1)], onScreen: def.slice(0, 2), ref: def[2] },
          farZoom: { frame: [Fw, Fh], m: [+(Fw / P.SX).toFixed(1), +(Fh / P.SY).toFixed(1)], onScreen: farS.slice(0, 2), ref: farS[2] } };
      };
      const rows = [sample('kickoff')];
      while (st.tick < TICKS && st.phase !== 'end') {
        if (st.phase === 'halftime') __SU.game.actions('continue');
        __SU.loop.stepN(EVERY);
        rows.push(sample('play'));
      }
      return { pitch: [+P.WIDTH.toFixed(1), +P.LENGTH.toFixed(1)], rows };
    }, { TICKS, EVERY });
    // farthest-zoom kick-off frame: a fresh match at its first tick
    await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=${SEED}`);
    await page.waitForFunction(() => window.__SU && window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
    const shot = await page.evaluate(async () => {
      const zi = __SU.zoomInfo(); __SU.game.setZoom(-zi.def);
      __SU.loop.stepN(100); __SU.scene.render(1, 0);
      const g = __SU.renderer.readGBuffer(), seen = new Uint8Array(64);
      for (let i = 0; i < g.id.length; i++) seen[g.id[i]] = 1;
      let n = 0; for (let i = 0; i < 22; i++) n += seen[40 + i];
      const px = __SU.renderer.readLowRes(), [w, h] = __SU.renderer.frameSize;
      let s = ''; for (let k = 0; k < px.length; k += 0x8000) s += String.fromCharCode.apply(null, px.subarray(k, k + 0x8000));
      return { n, w, h, b64: btoa(s), tick: __SU.game.match().state.tick };
    });
    // whole-pitch overview at the farthest zoom: the same tick rendered with the camera at
    // several heights (stitched), every player counted in the union of the G-buffers
    const ov = await page.evaluate(async () => {
      const P = await import('/src/game/pitch.js');
      const m = __SU.game.match(), v = m.view, r = __SU.renderer;
      __SU.loop.stepN(300); __SU.scene.render(1, 0);       // into play (5 s after kick-off)
      const [w, h] = r.frameSize, Hpx = Math.ceil(P.LENGTH * P.SY) + 60, x0 = Math.round((P.WIDTH * P.SX - w) / 2);
      const seen = new Uint8Array(64), tiles = [];
      for (let y = -40; y < Hpx; y += h) {
        v.camPx[0] = x0; v.camPx[1] = y; v.hudLayer = null;
        r.frame(v);
        const g = r.readGBuffer(); for (let i = 0; i < g.id.length; i++) seen[g.id[i]] = 1;
        const px = r.readLowRes(); let s = ''; for (let k = 0; k < px.length; k += 0x8000) s += String.fromCharCode.apply(null, px.subarray(k, k + 0x8000));
        tiles.push(btoa(s));
      }
      let n = 0; for (let i = 0; i < 22; i++) n += seen[40 + i];
      return { n, ref: seen[62], w, h, tiles, tick: m.state.tick, crop: Hpx + 40 };
    });
    {
      const W = ov.w, H = Math.min(ov.crop, ov.h * ov.tiles.length), img = new Uint8Array(W * ov.h * ov.tiles.length * 4);
      ov.tiles.forEach((b64, k) => img.set(new Uint8Array(Buffer.from(b64, 'base64')), k * W * ov.h * 4));
      const fo = path.join(out, `count_${pz}_overview_t${ov.tick}.png`);
      fs.writeFileSync(fo, encodePNG(img.subarray(0, W * H * 4), W, H));
      ov.file = rel(fo); delete ov.tiles;
    }
    const low = new Uint8Array(Buffer.from(shot.b64, 'base64'));
    const fn = path.join(out, `count_${pz}_farzoom_kickoff_x2.png`);
    fs.writeFileSync(fn, encodePNG(x2(low, shot.w, shot.h), shot.w * 2, shot.h * 2));
    const rows = r.rows;
    const s = {
      preset: pz, pitch_m: r.pitch, errors: errs,
      minActive: [Math.min(...rows.map((q) => q.active[0])), Math.min(...rows.map((q) => q.active[1]))],
      sentOffEnd: rows.at(-1).sentOff,
      viewFiguresMin: Math.min(...rows.map((q) => q.viewFigures)),
      viewFiguresEqActive: rows.every((q) => q.viewFigures >= q.active[0] + q.active[1]),
      defZoomOnScreenMean: +(rows.reduce((a, q) => a + q.defZoom.onScreen[0] + q.defZoom.onScreen[1], 0) / rows.length).toFixed(1),
      farZoomOnScreenMean: +(rows.reduce((a, q) => a + q.farZoom.onScreen[0] + q.farZoom.onScreen[1], 0) / rows.length).toFixed(1),
      defView_m: rows[0].defZoom.m, farView_m: rows[0].farZoom.m,
      farKickoffShot: { file: rel(fn), playersOnScreen: shot.n, frame: [shot.w, shot.h] },
      overview: { file: ov.file, tick: ov.tick, players: ov.n, referee: ov.ref },
      rows,
    };
    report.presets.push(s);
    console.log(`${pz}: pitch ${r.pitch} m, active min ${s.minActive}, view figs min ${s.viewFiguresMin} (≥active: ${s.viewFiguresEqActive}), on screen mean default ${s.defZoomOnScreenMean} (view ${s.defView_m} m) / far ${s.farZoomOnScreenMean} (view ${s.farView_m} m), far kick-off shot ${shot.n}/22, whole-pitch overview ${ov.n}/22 (+ref ${ov.ref}), errors ${errs.length}`);
    await ctxB.close();
  }
} finally { await browser.close(); await srv.close(); }
fs.writeFileSync(path.join(out, 'u4-count.json'), JSON.stringify(report, null, 1));
console.log('→', rel(path.join(out, 'u4-count.json')));
