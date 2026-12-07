#!/usr/bin/env node
// hud-critic.mjs — B3 style/HUD critic probes (reviewer tool, read-only on src/).
//
//   node tools/qa/hud-critic.mjs [--round B3] [--frames 120] [--seed 3]
//
// 1. Marker vs figure (hud.md §2 / §5.2), in the real game flow (title → VS CPU → match):
//    for every frame of a run, the P1 marker ink rows and its shadow rows are measured
//    in the HUD layer and the controlled figure's top row in the G-buffer (objId 40+i).
//    Reports: ink rows rel. the drawn ground row, empty rows between shadow and hair,
//    and the figure's drawn height, per height class.
// 2. UI colour slots in menus: the U1/U2 indices the menus use while no match exists
//    (hud.md §3.3/§3.4: P1 label, option values, READY, locked border are U1/U2).
// 3. Kit pairs (Node, no browser): OKLab ΔE of the resolved shirts and shorts for all
//    552 ordered team pairs (teams.pickKits), and shirt vs grass/shadow ΔE per kit.
// Output: docs/tracking/rounds/<round>/style-hud-critic/hud-critic.json
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene } from './lib/harness.mjs';
import { deltaE, hexToRgb } from '../../src/engine/math/oklab.js';
import { pickKits } from '../../src/game/teams.js';

const a = parseArgs();
if (a.help) { console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 16).join('\n')); process.exit(0); }
const round = a.round || 'B3';
const out = ensureDir(path.join(ROOT, `docs/tracking/rounds/${round}/style-hud-critic`));
const FRAMES = Number(a.frames || 120);
const report = { marker: null, menuU: null, kits: null, errors: [] };

// ---- 3. kit pairs (Node) ----
{
  const T = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/teams.json'), 'utf8')).teams;
  const c = (t, kit, part) => hexToRgb(t.kits[kit].q12[part]);
  const rows = [];
  for (const A of T) for (const B of T) if (A !== B) {
    const { kits } = pickKits(A, B);
    rows.push({ pair: `${A.code}-${B.code}`, awayKit: kits[1],
      shirtDE: +deltaE(c(A, kits[0], 'shirt'), c(B, kits[1], 'shirt')).toFixed(3),
      shortsDE: +deltaE(c(A, kits[0], 'shorts'), c(B, kits[1], 'shorts')).toFixed(3) });
  }
  rows.sort((x, y) => x.shirtDE - y.shirtDE);
  const grass = [[112, 144, 0], [144, 144, 0], [96, 144, 0], [0, 48, 0]];
  const onGrass = [];
  for (const t of T) for (const kit of ['home', 'away']) {
    const d = Math.min(...grass.map((g) => deltaE(c(t, kit, 'shirt'), g)));
    if (d < 0.2) onGrass.push({ team: t.code, kit, shirt: t.kits[kit].q12.shirt, minDE: +d.toFixed(3) });
  }
  report.kits = { pairs: rows.length, shirtBelow015: rows.filter((r) => r.shirtDE < 0.15).length,
    shirtBelow020: rows.filter((r) => r.shirtDE < 0.2).length,
    closestBothParts: rows.filter((r) => r.shirtDE < 0.2 && r.shortsDE < 0.05), worst: rows.slice(0, 12), shirtNearGrass: onGrass };
}

// ---- 1 + 2. browser probes ----
const srv = await startServer();
const browser = await launchBrowser();
try {
  const { page, ok, error } = await openScene(browser, srv.url, { seed: a.seed || 3 }, { hold: true });
  if (!ok) throw new Error(`boot: ${error}`);
  page.on('pageerror', (e) => report.errors.push(String(e)));
  report.menuU = await page.evaluate(() => {
    __SU.loop.stepN(10); __SU.scene.render(1, 0);
    const h = __SU.game.match?.()?.hud;
    return { flow: __SU.game.flow(), matchExists: !!__SU.game.match?.(), hudU: h ? h.U : null };
  });
  // title → play → VS CPU → teams → lock → match
  const nav = (t) => page.evaluate((t) => __SU.game.nav({ type: t }), t);
  const stepN = (n) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); return __SU.game.flow(); }, n);
  await nav('fire'); await stepN(2);
  await page.evaluate(() => { __SU.game.menus.sel = 0; __SU.game.nav({ type: 'fire' }); });
  await stepN(30); await nav('fire'); await stepN(50); await nav('fire');
  await page.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000, polling: 50 });
  await stepN(240);
  for (const key of ['ArrowRight', 'ArrowDown']) {
    await page.keyboard.down(key);
    const r = await page.evaluate((N) => {
      const g = __SU.game, m = g.match(), res = [];
      for (let f = 0; f < N; f++) {
        __SU.loop.stepN(1); __SU.scene.render(1, 0);
        const id = m.state.ctrlOf[0]; if (id < 0) continue;
        const d = m.mv.draws[id], cam = m.view.camPx, gy = d.rootPx[1] - cam[1], hx = d.rootPx[0] - cam[0];
        if (gy < 30 || gy > 250 || hx < 8 || hx > 311) continue;
        const L = g.layer, U1 = m.hud.U[0] + 1, BLK = 3 + 1;
        const gb = __SU.renderer.readGBuffer();
        let inkTop = 999, inkBot = -1, shBot = -1, figTop = 999, figBot = -1;
        for (let y = Math.max(0, gy - 30); y <= Math.min(255, gy + 2); y++) for (let x = Math.max(0, hx - 7); x <= Math.min(319, hx + 7); x++) {
          const v = L.px[y * 320 + x];
          if (v === U1 && y < gy - 8) { inkTop = Math.min(inkTop, y); inkBot = Math.max(inkBot, y); }
          if (v === BLK && y < gy - 8) shBot = Math.max(shBot, y);
          if (gb.id[y * 320 + x] === 40 + id) { figTop = Math.min(figTop, y); figBot = Math.max(figBot, y); }
        }
        if (inkBot < 0 || figBot < 0) continue;
        res.push({ id, h: m.hud.heights ? m.hud.heights[id] : null, act: m.state.players[id].act,
          inkRows: `${inkTop - gy}..${inkBot - gy}`, gapRows: figTop - shBot - 1, figRows: figBot - figTop + 1, figBotRel: figBot - gy });
      }
      return res;
    }, FRAMES);
    await page.keyboard.up(key);
    const agg = {};
    for (const s of r) {
      const k = `id${s.id} figRows${s.figRows}`;
      const e = (agg[k] ||= { n: 0, inkRows: {}, gapRows: {}, figBotRel: {} });
      e.n++; e.inkRows[s.inkRows] = (e.inkRows[s.inkRows] || 0) + 1; e.gapRows[s.gapRows] = (e.gapRows[s.gapRows] || 0) + 1;
      e.figBotRel[s.figBotRel] = (e.figBotRel[s.figBotRel] || 0) + 1;
    }
    (report.marker ||= {})[key] = { samples: r.length, byFigure: agg };
  }
} catch (e) {
  report.errors.push(String(e.stack || e));
} finally {
  await browser.close(); srv.close?.();
}
fs.writeFileSync(path.join(out, 'hud-critic.json'), JSON.stringify(report, null, 1));
console.log(`hud-critic → ${rel(path.join(out, 'hud-critic.json'))}`);
console.log(JSON.stringify({ menuU: report.menuU, marker: report.marker, kits: { ...report.kits, worst: report.kits.worst.slice(0, 6) }, errors: report.errors }, null, 1));
process.exit();
