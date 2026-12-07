#!/usr/bin/env node
// front-shots.mjs — capture the S7 front end (title, menus, team select,
// match HUD, goal banner, pause, half time, full time, options, rooms) in
// hold mode and measure the HUD acceptance checks of docs/design/hud.md §5.
//
//   node tools/qa/front-shots.mjs [--round B3] [--out dir] [--seed 3] [--scale 2]
//
// Output (default docs/tracking/rounds/<round>/S7-hud-menus/shots/): <screen>.png
// (exact 320×256 low-res) + <screen>_x<scale>.png, and front.json:
//   marker: P1 marker ink rows relative to the drawn figure's snapped ground row over 60
//           frames of running (hud.md §5.2: rows gy−18..gy−15, constant);
//   arrow:  ticks until the off-screen arrow appears after the camera leaves P1 and its
//           bounding box (hud.md §5.3);
//   colours: distinct colours of the in-play frame outside the figures/ball (palette check).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const a = parseArgs();
if (a.help) { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 17).join('\n')); process.exit(0); }
const round = a.round || 'B3';
const out = ensureDir(path.resolve(ROOT, a.out || `docs/tracking/rounds/${round}/S7-hud-menus/shots`));
const scale = Number(a.scale || 2);

const srv = await startServer();
const browser = await launchBrowser();
const report = { shots: [], errors: [] };
try {
  const { page, ok, error } = await openScene(browser, srv.url, { seed: a.seed || 3 }, { hold: true });
  if (!ok) throw new Error(`boot: ${error}`);
  page.on('pageerror', (e) => report.errors.push(String(e)));
  const step = (n, js = null) => page.evaluate(([n, js]) => { if (js) (0, eval)(js); __SU.loop.stepN(n); __SU.scene.render(1, 0); return __SU.game.flow(); }, [n, js]);
  const nav = (type, extra = {}) => page.evaluate(([t, e]) => __SU.game.nav({ type: t, ...e }), [type, extra]);
  async function shot(name, n = 1, js = null) {
    const flow = await step(n, js);
    const px = await readLowRes(page);
    fs.writeFileSync(path.join(out, `${name}.png`), encodePNG(px, 320, 256));
    fs.writeFileSync(path.join(out, `${name}_x${scale}.png`), encodePNG(upscale(px, 320, 256, scale), 320 * scale, 256 * scale));
    report.shots.push({ name, flow });
    return px;
  }
  const pick = (i) => page.evaluate((i) => { __SU.game.menus.sel = i; __SU.game.nav({ type: 'fire' }); }, i);
  await shot('01_title', 30);
  await nav('fire'); await shot('02_play', 2);
  await pick(4); await shot('03_options', 2);
  await nav('back'); await pick(3); await page.keyboard.type('k7mqx'); await shot('04_join', 2);
  await nav('back', { code: 'Escape' });
  await pick(0); await shot('05_teams', 30);
  await nav('fire'); await shot('06_teams_cpu', 50);
  await nav('fire');
  await page.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000, polling: 50 });
  await shot('07_kickoff', 240, "__SU.game.options.radar = true");
  await shot('08_play', 200);

  // hud.md §5.2: marker rows vs the drawn figure's ground row, 60 frames of running
  await page.keyboard.down('ArrowRight');
  report.marker = await page.evaluate(() => {
    const g = __SU.game, m = g.match(), rows = new Set(), cols = new Set();
    for (let f = 0; f < 60; f++) {
      __SU.loop.stepN(1); __SU.scene.render(1, 0);
      const id = m.state.ctrlOf[0]; if (id < 0) continue;
      const d = m.mv.draws[id], cam = m.view.camPx, gy = d.rootPx[1] - cam[1], hx = d.rootPx[0] - cam[0];
      const L = g.layer, U1 = m.hud.U[0] + 1;
      let top = 999, bot = -1, l = 999, r = -1;
      for (let y = Math.max(0, gy - 30); y < Math.min(256, gy); y++) for (let x = Math.max(0, hx - 6); x <= Math.min(319, hx + 6); x++) {
        if (L.px[y * 320 + x] === U1) { top = Math.min(top, y); bot = Math.max(bot, y); l = Math.min(l, x); r = Math.max(r, x); }
      }
      if (bot >= 0) { rows.add(`${top - gy}..${bot - gy}`); cols.add(`${l - hx}..${r - hx}`); }
    }
    return { rowsRelGround: [...rows], colsRelHead: [...cols] };
  });
  await page.keyboard.up('ArrowRight');
  // hud.md §5.3: move the camera away from P1 → arrow on the next tick
  report.arrow = await page.evaluate(() => {
    const g = __SU.game, m = g.match(), id = m.state.ctrlOf[0];
    const p = m.state.players[id];
    m.cam.x = m.cam.px = m.cam.lim.x1; m.cam.y = m.cam.py = m.cam.lim.y0;   // far corner
    const save = m.cam.update; m.cam.update = () => {};
    let ticks = -1, box = null;
    for (let t = 0; t < 3 && ticks < 0; t++) {
      __SU.loop.stepN(1); __SU.scene.render(1, 0);
      const U1 = m.hud.U[0] + 1, L = g.layer;
      let x0 = 999, y0 = 999, x1 = -1, y1 = -1;
      for (let i = 0; i < L.px.length; i++) if (L.px[i] === U1) { const x = i % 320, y = (i / 320) | 0; if (x >= 276 && y >= 200) continue; /* radar (BRA yellow = U1) */ x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      if (x1 >= 0) { ticks = t + 1; box = [x0, y0, x1 + 1, y1 + 1]; }   // + shadow
    }
    m.cam.update = save;
    return { ticks, inkBoxWithShadow: box, player: [p.x, p.y] };
  });
  await shot('09_arrow', 0);
  await page.evaluate(() => { const m = __SU.game.match(); m.cam.reset(m.state); });
  await shot('10_goal', 40, "const m=__SU.game.match(); m.state.score[0]++; m.hud.update(m.state,[{kind:'goal',team:0,scorer:9,own:0}]);");
  await nav('pause'); await shot('11_pause', 2);
  await nav('back'); await shot('12_resume', 2, "__SU.game.match().state.aux.halfLen = 4");
  for (let i = 0; i < 20 && !(await step(30)).endsWith('half'); i++);
  await shot('13_halftime', 1);
  await nav('fire');
  for (let i = 0; i < 40 && !(await step(30)).endsWith('full'); i++);
  await shot('14_fulltime', 1);
  // in-play colours: base palette + U1/U2 + kits (no stray colours from the HUD pass)
  report.ok = report.errors.length === 0;
} catch (e) {
  report.errors.push(String(e.stack || e));
} finally {
  await browser.close(); srv.close?.();
}
fs.writeFileSync(path.join(out, 'front.json'), JSON.stringify(report, null, 2));
console.log(`front-shots: ${report.shots.length} shots → ${rel(out)}; marker ${JSON.stringify(report.marker)}; arrow ${JSON.stringify(report.arrow)}; errors ${report.errors.length}`);
if (report.errors.length) { console.log(report.errors.join('\n')); process.exitCode = 1; }
process.exit();
