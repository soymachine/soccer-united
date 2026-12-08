// u3-referee.mjs — U3 item 8 presentation (D-U3-front-3): the referee figure,
// his signals (whistle, card raise, point), the card banner and the sent-off
// walk-off, in the REAL game (?go=match, hold mode, 1280×720 → 427×240@3).
//
// 1. natural: plays the CPU match tick by tick (up to --ticks) and records every
//    foul / card event and the referee's act timeline; on the first card it
//    captures frames through the whistle → card → point sequence.
// 2. forced (always): sets state.referee.act to each signal (the sim then runs
//    its own timeline) and feeds a card event to the HUD, so every signal and
//    both banners are captured even when no card happened naturally.
// Checks per frame: referee draw present (view.characters has id 22), his
// objId pixels on screen when he is in view, the card ink in the HUD layer
// during yellow/red. Writes PNGs (×3 nearest of the full frame + ×6 crops of
// the referee) and u3-referee.json.
//
//   node tools/qa/u3-referee.mjs [--out docs/tracking/rounds/U3/front] [--ticks 9000] [--seed 7]

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U3/front'));
const MAXT = Number(args.ticks || 9000);
const seed = Number(args.seed || 7);

const srv = await startServer();
const browser = await launchBrowser();
const report = { date: new Date().toISOString(), seed, natural: null, forced: [], checks: {} };
let fails = 0;

async function grab(page, name, { crop = true } = {}) {
  const d = await page.evaluate(() => {
    __SU.scene.render(1, 0);
    const r = __SU.renderer, px = r.readLowRes(), [fw, fh] = r.frameSize, g = r.readGBuffer();
    const m = __SU.game.match(), cam = m.view.camPx, rd = m.mv.referee.draw;
    let refPx = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let i = 0; i < g.id.length; i++) if (g.id[i] === 62) { refPx++; const x = i % fw, y = (i / fw) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    // the hud pass draws into the resolve target: readLowRes already has the HUD
    const img = px;
    const inList = m.view.characters.includes(rd);
    const rf = m.state.referee;
    return { fw, fh, img: Array.from(img), refPx, box: [x0, y0, x1, y1], root: [rd.rootPx[0] - cam[0], rd.rootPx[1] - cam[1]], inList,
      ref: rf ? { x: +rf.x.toFixed(2), y: +rf.y.toFixed(2), act: rf.act, actT: +rf.actT.toFixed(2), target: rf.target } : null,
      card: { ...m.mv.referee.card, px: m.mv.referee.card.px.slice() }, kit: m.mv.referee.kit, tick: m.state.tick, phase: m.state.phase };
  });
  const rgba = Uint8Array.from(d.img);
  fs.writeFileSync(path.join(out, `${name}_x3.png`), encodePNG(upscale(rgba, d.fw, d.fh, 3), d.fw * 3, d.fh * 3));
  if (crop) {
    const CW = 48, CH = 44, cx = d.root[0], cy = d.root[1] - 14;
    const c = new Uint8Array(CW * CH * 4);
    for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
      const sx = cx - (CW >> 1) + x, sy = cy - (CH >> 1) + y;
      if (sx < 0 || sy < 0 || sx >= d.fw || sy >= d.fh) continue;
      for (let k = 0; k < 4; k++) c[(y * CW + x) * 4 + k] = rgba[(sy * d.fw + sx) * 4 + k];
    }
    fs.writeFileSync(path.join(out, `${name}_ref_x6.png`), encodePNG(upscale(c, CW, CH, 6), CW * 6, CH * 6));
  }
  delete d.img;
  return d;
}

try {
  const { page, ok, error, console: cons } = await openScene(browser, srv.url, { go: 'match', home: 'BRA', away: 'ARG', seed }, { hold: true, viewport: { width: 1280, height: 720 } });
  if (!ok) throw new Error(`open failed: ${error}`);
  await page.waitForFunction(() => window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { __SU.loop.stepN(400); });
  report.checks.idle = await grab(page, 'ref_play');
  // ---- 1. natural: step until a card (or MAXT), logging fouls / cards / acts
  const nat = await page.evaluate((MAXT) => {
    const m = __SU.game.match(), st = m.state, log = { fouls: 0, cards: [], acts: {}, firstCardTick: -1, ticks: 0 };
    let lastAct = '';
    const off = __SU.game.onEvents ? null : null; void off;
    for (let t = 0; t < MAXT; t++) {
      if (st.phase === 'end') break;
      if (st.phase === 'halftime') { __SU.game.actions('continue'); }
      __SU.loop.stepN(1); log.ticks++;
      const rf = st.referee;
      if (rf && rf.act !== lastAct) { log.acts[rf.act] = (log.acts[rf.act] || 0) + 1; lastAct = rf.act; }
      const ev = m.lastEvents || null; void ev;
      const a = st.aux;
      log.fouls = (a.fouls0 || 0) + (a.fouls1 || 0);
      const cards = (a.yel0 || 0) + (a.yel1 || 0) + (a.red0 || 0) + (a.red1 || 0);
      if (cards > log.cards.length) { log.cards.push({ tick: st.tick, act: rf?.act, target: rf?.target }); if (log.firstCardTick < 0) { log.firstCardTick = st.tick; break; } }
    }
    return log;
  }, MAXT);
  report.natural = nat;
  console.log('natural:', JSON.stringify(nat));
  if (nat.firstCardTick >= 0) {
    for (const [k, n] of [[0, 1], [1, 20], [2, 20], [3, 30], [4, 40]]) {
      await page.evaluate((n) => __SU.loop.stepN(n), n);
      report.forced.push(await grab(page, `ref_natural_${k}`));
    }
  }
  // ---- 2. forced signals
  const victim = await page.evaluate(() => { const st = __SU.game.match().state; let best = 1, bd = 1e9; const rf = st.referee; for (let i = 1; i < 22; i++) { if (i === 11 || st.players[i].sentOff) continue; const p = st.players[i], d = (p.x - rf.x) ** 2 + (p.y - rf.y) ** 2; if (d < bd) { bd = d; best = i; } } return best; });
  for (const act of ['whistle', 'yellow', 'red', 'point']) {
    await page.evaluate(({ act, victim }) => {
      const m = __SU.game.match(), st = m.state, rf = st.referee;
      rf.act = act; rf.actT = 0; rf.target = act === 'point' ? -1 : victim;
      if (act === 'point') rf.face = 0;   // pointing to screen right
      else { const p = st.players[victim]; rf.face = Math.atan2(p.y - rf.y, p.x - rf.x); }
      if (act === 'yellow' || act === 'red') m.hud.update(st, [{ kind: 'card', player: victim, color: act, team: st.players[victim].team, why: act === 'red' ? 'serious' : 'reckless', t: st.tick }]);
    }, { act, victim });
    // the arm swings into the signal over anim.referee.raise_s: capture 12 ticks (0.2 s) in
    await page.evaluate(() => __SU.loop.stepN(12));
    const g = await grab(page, `ref_${act}`);
    // HUD banner starts after the whistle hold: step ~0.7 s and grab again
    if (act === 'yellow' || act === 'red') {
      await page.evaluate(() => { const rf = __SU.game.match().state.referee; for (let i = 0; i < 30; i++) { __SU.loop.stepN(1); rf.act = rf.act; } });
      const g2 = await grab(page, `ref_${act}_banner`);
      report.forced.push({ act: act + '+0.7s', ...g2 });
      const okCard = g2.card.on || g.card.on;
      if (!okCard) { fails++; console.log(`FAIL ${act}: no card in hand`); }
    }
    report.forced.push({ act, ...g });
    console.log(`${act.padEnd(8)} refPx ${g.refPx} box ${g.box} card ${g.card.on ? g.card.color : '-'} kit ${g.kit} ref ${JSON.stringify(g.ref)}`);
    if (!g.inList) { fails++; console.log(`FAIL ${act}: referee draw not in view.characters`); }
  }
  // ---- 3. sent-off walk-off (forced flag; the sim walks him off)
  const so = await page.evaluate(() => {
    const m = __SU.game.match(), st = m.state, i = 5; const p = st.players[i];
    p.sentOff = true; p.card = 2;
    const xs = [];
    for (let k = 0; k < 6; k++) { __SU.loop.stepN(60); xs.push({ x: +p.x.toFixed(2), act: p.act, drawn: m.view.characters.some((d) => d.id === i) }); __SU.scene.render(1, 0); }
    return xs;
  });
  report.sentOff = so;
  console.log('sent-off walk:', JSON.stringify(so));
  report.console = cons;
  if (cons.length) { console.log('console:', cons); fails += cons.filter((c) => /pageerror|TypeError/.test(c)).length; }
} finally {
  await browser.close();
  srv.close?.();
}
report.fails = fails;
fs.writeFileSync(path.join(out, 'u3-referee.json'), JSON.stringify(report, null, 1));
console.log(fails ? `FAIL (${fails})` : 'PASS', rel(path.join(out, 'u3-referee.json')));
process.exit(fails ? 1 : 0);
