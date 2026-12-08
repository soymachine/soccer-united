// u5-front-shots.mjs — U5 FRONT (docs/design/tactics.md §7): screenshots of the SQUAD /
// TACTIC screen before a match (squad stats, a player's stats panel, the preset picker),
// the pause → TACTICS change mid-match (+ the HUD notice), a real offside call (OFFSIDE
// caption, radar lines) and a CPU team's game-state band notice. Device px into --out.
//
//   node tools/qa/u5-front-shots.mjs [--out dir] [--w 1920 --h 1080] [--dpr 1]
//
// Checks (exit 1 on a failure): no page errors / console errors; the match setup carries the
// tactic picked on the screen (state.tac[0], state.duty, aux.offRule); the pause change reaches
// state.tac; an offside event is shown as the OFFSIDE caption.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U5/front'));
const W = Number(args.w || 1920), H = Number(args.h || 1080), DPR = Number(args.dpr || 1);
const tag = `${W}x${H}${DPR !== 1 ? `@${DPR}` : ''}`;
const srv = await startServer();
const browser = await launchBrowser();
const report = [];
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };
try {
  const ctxB = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  await ctxB.addInitScript(() => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; });
  // a fresh profile: no saved options / tactics
  const page = await ctxB.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`.slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=5`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  const snap = async (name, js, n = 4) => {
    const info = await page.evaluate(async ([js, n]) => {
      if (js) await (0, eval)(js);
      __SU.loop.stepN(n); __SU.scene.render(1, 0);
      const g = __SU.game, sq = g.menus.squad;
      return { flow: g.flow(), tab: sq?.tab ?? null, preset: sq?.cfg ? __SU.tactics.presetName(sq.cfg.rec.preset) : null };
    }, [js, n]);
    const f = path.join(out, `u5_${name}_${tag}.png`);
    fs.writeFileSync(f, await page.screenshot({ scale: 'device' }));
    report.push({ name, ...info, file: rel(f) });
    console.log(name, JSON.stringify(info));
    return info;
  };
  const nav = (...evs) => evs.map((e) => `__SU.game.nav(${JSON.stringify(typeof e === 'string' ? { type: e } : e)});`).join('');
  const api = await page.evaluate(() => ({ real: __SU.tactics.real, presets: __SU.tactics.presetList().length }));
  console.log('tactics api', JSON.stringify(api));
  report.push({ api });

  // ---- 1. team select → SQUAD (BRA vs ARG, keyboard) ----
  await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.openTeams('cpu'); });
  await page.evaluate(() => { __SU.game.input.keyboard.lastUse = performance.now(); });
  await snap('teams', nav('fire'), 50);
  const sq1 = await snap('squad', nav('fire'), 4);
  if (sq1.flow !== 'menu:squad' || sq1.tab !== 'squad') fail(`squad screen not open: ${JSON.stringify(sq1)}`);
  // ---- 2. a forward's stats (select the 10th starter) and the AUTO line-up ----
  await snap('stats', nav(...Array(9).fill('down')), 4);
  // ---- 3. TACTIC tab: preset picker → CONTRAGOLPE, block HIGH change → PERSONAL ----
  const pre = await snap('preset', nav('tabNext', ...Array(8).fill('right')), 4);
  if (pre.tab !== 'tactic') fail('tactic tab');
  await snap('tactic_personal', nav('down', 'down', 'right'), 4);
  const chosen = await page.evaluate(() => ({ ...__SU.game.menus.squad.cfg.rec }));
  // ---- PLAY: the match starts with that tactic ----
  await page.evaluate(() => __SU.game.nav({ type: 'pause' }));
  await page.waitForFunction(() => __SU.game.match(), null, { timeout: 30000, polling: 50 });
  const st0 = await page.evaluate(() => { const s = __SU.game.match().state; return { tac0: { ...s.tac?.[0] }, tac1: { ...s.tac?.[1] }, duty1: s.duty ? Array.from(s.duty[1]) : null, offRule: s.aux.offRule, form: s.form.slice() }; });
  console.log('match', JSON.stringify(st0));
  report.push({ match: st0 });
  if (!st0.tac0 || st0.tac0.block !== chosen.block || st0.tac0.preset !== chosen.preset) fail(`state.tac[0] != chosen ${JSON.stringify(chosen)}`);
  if (st0.offRule !== 1) fail('offside rule not on by default');
  // ---- 4. pause → TACTICS → change → APPLY ----
  await page.evaluate(() => __SU.loop.stepN(300));
  await snap('pause', nav('pause'), 2);
  const pt = await snap('pause_tactic', nav('down', 'fire', 'down', 'down', 'down', 'left', 'left'), 2);
  if (pt.flow !== 'match:pause' || pt.tab !== 'tactic') fail(`pause tactic: ${JSON.stringify(pt)}`);
  await snap('pause_squad_energy', nav('tabNext'), 2);
  const want = await page.evaluate(() => __SU.game.menus.squad.cfg.rec.block);
  await snap('pause_applied_notice', nav('tabNext', 'pause'), 20);
  const got = await page.evaluate(() => __SU.game.match().state.tac[0].block);
  if (got !== want) fail(`pause change not applied: block ${got} != ${want}`);
  // ---- 4b. U5-fix-front: pause → TACTICAL VIEW (Q/E) → back → resume ----
  await page.evaluate(() => __SU.loop.stepN(600));
  await snap('pause_view_hint', nav('pause'), 2);
  await snap('tactical_view', nav('tabNext'), 2);
  const tv = await page.evaluate(() => __SU.game.menus.screen);
  if (tv !== 'board') fail(`tactical view not open: ${tv}`);
  const tvBack = await page.evaluate(() => { __SU.game.nav({ type: 'back' }); const a = __SU.game.menus.screen; __SU.game.nav({ type: 'pause' }); return [a, __SU.game.flow()]; });
  if (tvBack[0] !== 'pause' || tvBack[1] !== 'match:play') fail(`tactical view back/resume: ${tvBack}`);
  // ---- 5. a real offside call: run until the sim emits one ----
  let off = null;
  for (let n = 0; n < Number(args.matches || 2) && !off; n++) {
    off = await page.evaluate(() => {
      let seen = null;
      const off = __SU.scene.onEvents((ev, st, kind) => { if (kind !== 'match' || seen) return; for (const e of ev) if (e.kind === 'offside') seen = { tick: st.tick, team: e.team, by: e.by }; });
      for (let k = 0; k < 60 * 60 * 6 && !seen && __SU.game.match().state.phase !== 'end'; k++) {
        __SU.loop.stepN(1);
        const f = __SU.game.flow();
        if (f === 'match:half') __SU.game.nav({ type: 'fire' });
      }
      off();
      return seen;
    });
    if (!off) {
      console.log(`match ${n}: no offside, next match`);
      await page.evaluate(async () => { await __SU.game.startMatch({ home: 'ITA', away: 'NED' }); __SU.game.match().state.aux.halfLen = 60; });
    }
  }
  if (!off) {
    // no natural call (the CPU avoids them): stage one with a REAL human pass through the sim —
    // P1's player on the ball 8 m into the rival half, a mate 22 m ahead beyond every outfield
    // defender, a tap of FIRE (keyboard) passes to him; the sim's offside law calls it.
    await page.evaluate(() => { for (let k = 0; k < 900 && !(__SU.game.match().state.phase === 'play' && __SU.game.flow() === 'match:play'); k++) __SU.loop.stepN(1); __SU.loop.stepN(30); });
    await page.evaluate(async () => {
      const P = await import('/src/game/pitch.js');
      const m = __SU.game.match(), s = m.state, L = P.LENGTH, CX = P.CX;
      const sgn = P.attackedEnd(0, s.half) === 1 ? 1 : -1, og = sgn > 0 ? 0 : L, Y = (d) => og + sgn * d;
      const c = s.ctrlOf[0] >= 0 ? s.ctrlOf[0] : 9, f = c === 9 ? 10 : 9;
      const put = (i, x, d) => { const p = s.players[i]; p.x = x; p.y = Y(d); p.vx = 0; p.vy = 0; };
      for (let j = 1; j < 11; j++) if (j !== c && j !== f) put(j, 8 + 6 * j, L / 2 - 22);
      put(c, CX, L / 2 + 8); put(f, CX + 1, L / 2 + 30);
      put(11, CX, L - 3);
      for (let j = 12; j < 22; j++) put(j, 6 + 6 * (j - 12), L / 2 + 4);
      s.players[c].face = sgn > 0 ? Math.PI / 2 : -Math.PI / 2;
      const b = s.ball; b.x = CX; b.y = Y(L / 2 + 8.6); b.z = 0; b.vx = b.vy = b.vz = 0; b.owner = c; b.lastTouch = c; b.lastTeam = 0;
    });
    await page.keyboard.down('Space');
    await page.evaluate(() => __SU.loop.stepN(3));
    await page.keyboard.up('Space');
    off = await page.evaluate(() => {
      let seen = null;
      const off = __SU.scene.onEvents((ev, st, kind) => { if (kind !== 'match' || seen) return; for (const e of ev) if (e.kind === 'offside') seen = { tick: st.tick, team: e.team, by: e.by, staged: true }; });
      for (let k = 0; k < 240 && !seen; k++) __SU.loop.stepN(1);
      off();
      return seen;
    });
  }
  console.log('offside', JSON.stringify(off));
  if (!off) fail('no offside call in 6 min of play');
  else {
    const cap = await page.evaluate(() => __SU.game.match().hud._s.caption?.text || null);
    await snap('offside_call', null, 10);
    if (cap !== 'OFFSIDE') fail(`caption ${cap}`);
    report.push({ offside: off, caption: cap });
  }
  await snap('offside_radar', null, 120);
  // ---- 6. a CPU band notice (CPU 2 down at 83'): the sim's adjustTick emits 'tactic' ----
  const band = await page.evaluate(() => {
    const m = __SU.game.match(), s = m.state;
    s.score[0] = 2; s.score[1] = 0; s.half = 2; s.clock = s.aux.halfLen * 0.86;
    if (s.tac?.[1]) s.tac[1].auto = 1;                  // the CPU side adjusts by the score (a restarted QA match may not)
    let seen = null;
    const off = __SU.scene.onEvents((ev, st, kind) => { if (kind !== 'match' || seen) return; for (const e of ev) if (e.kind === 'tactic' && e.team === 1) seen = { band: e.band, why: e.why }; });
    for (let k = 0; k < 600 && !seen; k++) __SU.loop.stepN(1);
    off();
    return { seen, notice: m.hud._s.notice?.text || null };
  });
  console.log('band', JSON.stringify(band));
  report.push({ band });
  if (band.seen) {
    await snap('cpu_band_notice', null, 2);
    // ---- 6b. U5b-front: pause → TACTICAL VIEW shows the CPU's levels IN EFFECT (applyBand, '*') ----
    await snap('band_tactical_view', nav('pause', 'tabNext'), 1);
    const bl = await page.evaluate(() => { const g = __SU.game, s = g.match().state; return { screen: g.menus.screen, lines: g.menus.boardLines(s, 1), adj1: s.aux.adj1 }; });
    console.log('band view', JSON.stringify(bl));
    report.push({ bandView: bl });
    if (bl.screen !== 'board') fail(`band tactical view not open: ${bl.screen}`);
    if (!bl.lines.some((l) => l.startsWith('* = '))) fail(`band view without the band line: ${bl.lines}`);
    await page.evaluate(() => { __SU.game.nav({ type: 'back' }); __SU.game.nav({ type: 'pause' }); });
  } else console.log('note: no CPU band event (GAME adjustTick not active?)');
  if (errs.length) { fail('errors'); console.log(errs.slice(0, 10)); }
  await ctxB.close();
} finally { await browser.close(); await srv.close(); }
fs.writeFileSync(path.join(out, `u5-front-shots_${tag}.json`), JSON.stringify({ fails, report }, null, 1));
console.log(`fails ${fails}`);
process.exit(fails ? 1 : 0);
