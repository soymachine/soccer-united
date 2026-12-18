// u21-cup-shots.mjs — U21 G2: screenshots of the v2 INTERNATIONAL CUP screens and the v2 TEAM
// EDITOR in the real game, driven with the real mouse / keyboard (Playwright).
//
//   node tools/qa/u21-cup-shots.mjs [--out docs/tracking/rounds/U21/G2] [--only full|compact]
//
// Devices: full = 1280×720 dpr 2 (UI 640×360, saved at CSS size) and compact = 844×390 dpr 3
// (saved at device size). Flow per device: PLAY → INTERNATIONAL CUP → PLAYERS (1 PLAYER) →
// nation pick (region tab, sort, tooltip) → ESP twice → the draw → hub (+ keyboard focus) →
// SIMULATE → results → groups → simulate to the knockouts → bracket → scorers → squad status →
// SAVE + QUIT modal; TEAM EDITOR → list → import page → paste a CSV → player table → save →
// delete modal. Checks (exit 1): no page errors, v2 active on each screen, ?ui=legacy = legacy.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U21/G2'));
const DEVICES = [
  { tag: 'full', vp: { width: 1280, height: 720 }, dpr: 2, scale: 'css' },
  { tag: 'compact', vp: { width: 844, height: 390 }, dpr: 3, scale: 'device', hasTouch: true },
].filter((d) => !args.only || d.tag === args.only);
const srv = await startServer();
const browser = await launchBrowser();
const report = { shots: [], checks: {}, perf: {} };
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };

async function run(D) {
  const ctx = await browser.newContext({ viewport: D.vp, deviceScaleFactor: D.dpr, hasTouch: !!D.hasTouch });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`.slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=5`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } });
  const chk = report.checks[D.tag] = {};
  const wait = (ms = 160) => page.waitForTimeout(ms);
  const snap = async (name, ms = 220) => {
    await wait(ms);
    const f = path.join(out, `g2_${D.tag}_${name}.png`);
    fs.writeFileSync(f, await page.screenshot({ scale: D.scale }));
    report.shots.push(rel(f));
    console.log('shot', rel(f));
  };
  const screen = () => page.evaluate(() => __SU.game.menus.screen);
  const expect = async (sc, v2 = true) => {
    const s = await screen(), a = await page.evaluate(() => __SU.game.ui.active);
    if (s !== sc || a !== v2) fail(`${D.tag}: expected ${sc} (v2 ${v2}), on ${s} (v2 ${a})`);
  };
  const lay = await page.evaluate(() => ({ ...__SU.game.ui.layout }));
  chk.layout = { mode: lay.mode, s: lay.s, uw: lay.uw, uh: lay.uh };
  const css = (ux, uy) => [(ux * lay.s + lay.x + lay.s / 2) / lay.dpr, (uy * lay.s + lay.y + lay.s / 2) / lay.dpr];
  const rect = (id) => page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 } : null; }, id);
  const centre = async (id, fx = 0.5, fy = 0.5) => {
    const r = await rect(id);
    if (!r) { fail(`${D.tag}: no region ${id} on ${await screen()}`); return null; }
    return css(Math.round(r.x0 + (r.x1 - r.x0) * fx), Math.round(r.y0 + (r.y1 - r.y0) * fy));
  };
  const move = async (id, fx, fy) => { const p = await centre(id, fx, fy); if (p) await page.mouse.move(p[0], p[1]); await wait(); return p; };
  const click = async (id, opts = {}) => { const p = await centre(id, opts.fx, opts.fy); if (p) await page.mouse.click(p[0], p[1], opts.button ? { button: opts.button } : {}); await wait(); return p; };
  const park = async () => {
    const spots = [[lay.uw >> 1, 5], [4, lay.uh - 30], [lay.uw - 3, lay.uh >> 1], [lay.uw >> 1, lay.uh - 12], [3, 3]];
    for (const [x, y] of spots) {
      const p = css(x, y); await page.mouse.move(p[0], p[1]); await wait(60);
      if (!(await page.evaluate(() => __SU.game.ui.runtime?.hoverId ?? null))) return;
    }
  };
  const key = async (...ks) => { for (const k of ks) { await page.keyboard.press(k); await wait(60); } await wait(); };
  const focusId = () => page.evaluate(() => __SU.game.ui.runtime?.focusId ?? null);
  const legacy = (label) => page.evaluate((l) => __SU.game.menus.cup.v2.fire(__SU.game.menus.screen, l), label);

  // ---- INTERNATIONAL CUP: PLAYERS → nation → draw → hub ----
  await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.cup.open(); });
  await wait(300);
  await expect('cupmode');
  await park();
  await snap('mode');
  await click('mode:1');
  await expect('cupteam');
  await park();
  await snap('pick');
  // EUROPE tab, sort by ATT, hover a row (tooltip), select GER
  await click('pick:region:1');
  if (D.tag === 'full') await click('pick:list:h:att');
  await click('pick:list:r:GER');
  await move('pick:list:r:GER', 0.3);
  await wait(800);
  await snap('pick_europe_tip', 50);
  chk.pick = await page.evaluate(() => __SU.game.menus.cup.v2.pickCode(__SU.game.menus.cup.pick));
  if (chk.pick !== 'GER') fail(`${D.tag}: pick ${chk.pick}`);
  await click('pick:region:0');
  await click('pick:list:r:ESP');
  await click('pick:list:r:ESP');
  await expect('cupdraw');
  await park();
  await snap('draw');
  await click('draw:continue');
  await expect('cuphub');
  await park();
  await snap('hub');
  // keys: focus ring on the hub
  await key('ArrowDown');
  const f0 = await focusId();
  await key('ArrowRight');
  const f1 = await focusId();
  await snap('hub_keys');
  chk.hubKeys = [f0, f1];
  if (!f0 || f0 === f1) fail(`${D.tag}: hub keyboard focus ${[f0, f1]}`);
  await key('Escape');   // nothing open → legacy BACK → PLAY (the cup is saved)
  const afterEsc = await screen();
  chk.escHub = afterEsc;
  if (afterEsc !== 'play') fail(`${D.tag}: ESC on the hub → ${afterEsc}`);
  await page.evaluate(() => { __SU.game.menus.cup.open(); });
  await wait(200);
  await expect('cup');
  await park();
  await snap('entry');
  await click('cup:continue');
  await expect('cuphub');
  // SIMULATE → results
  await click('cup:sim');
  await expect('cupresults');
  await park();
  await snap('results');
  await click('res:continue');
  // GROUPS
  await click('nav:cupgroups');
  await expect('cupgroups');
  await park();
  await snap('groups');
  // to the knockouts: simulate the 2 other group matchdays + R16
  await page.evaluate(() => { const c = __SU.game.menus.cup; c.v2.hub(); for (let i = 0; i < 3 && c.cup.status === 'playing'; i++) c.v2.fire('cuphub', 'SIMULATE MATCH'); c.v2.hub(); });
  await wait(200);
  if (D.tag === 'full') { await click('nav:cupbracket'); } else { await click('nav:cupbracket'); }
  await expect('cupbracket');
  await park();
  await snap('bracket');
  // hover a played box → tooltip
  const r16 = await page.evaluate(() => __SU.game.menus.cup.cup.rounds.find((r) => r.key === 'R16')?.fixtures[0]?.id);
  if (r16) { await move(`br:${r16}`); await wait(800); await snap('bracket_tip', 50); }
  await page.evaluate(() => __SU.game.menus.cup.v2.hub());
  await wait(150);
  await park();
  await snap('hub_ko');
  // SCORERS (compact: MORE menu)
  if (D.tag === 'full') await click('nav:cupscorers');
  else { await click('nav:more'); await snap('more_menu'); await key('Escape'); await page.evaluate(() => __SU.game.menus.cup.v2.to('cupscorers')); await wait(150); }
  await expect('cupscorers');
  await park();
  await snap('scorers');
  // SQUAD STATUS (if still playing) / RESULTS
  const playing = await page.evaluate(() => __SU.game.menus.cup.cup.status === 'playing');
  if (playing) {
    await page.evaluate(() => __SU.game.menus.cup.v2.to('cupsquad'));
    await wait(150);
    await expect('cupsquad');
    await park();
    await snap('squad');
  }
  // a modal: SAVE + QUIT (or NEW CUP when out)
  await page.evaluate(() => __SU.game.menus.cup.v2.hub());
  await wait(150);
  if (D.tag === 'full') await click(playing ? 'nav:save' : 'nav:newcup');
  else {
    // MORE popup by keys: walk down to the 4th entry (SAVE AND QUIT / NEW CUP), then ENTER
    await click('nav:more');
    for (let k = 0; k < 8 && (await page.evaluate(() => __SU.game.ui.runtime.menuHover)) !== 3; k++) {
      await key('ArrowDown');
    }
    await key('Enter');
  }
  chk.modal = await page.evaluate(() => __SU.game.ui.runtime.modalOpen);
  if (!chk.modal) fail(`${D.tag}: no modal`);
  await snap('modal');
  await key('Escape');

  // ---- perf: forced redraws of the hub / bracket ----
  for (const sc of ['cuphub', 'cupbracket', 'cupteam']) {
    const pf = await page.evaluate(async (sc) => {
      const g = __SU.game, c = g.menus.cup;
      if (sc === 'cupteam') { c.v2.openPick(); } else if (sc === 'cuphub') c.v2.hub(); else c.v2.to(sc);
      const st = g.ui.stats; const n0 = st.redraws, ms0 = st.drawMs;
      for (let i = 0; i < 30; i++) { g.ui.redraw(); await new Promise((r) => requestAnimationFrame(r)); }
      return { n: st.redraws - n0, avg: (st.drawMs - ms0) / Math.max(1, st.redraws - n0), max: st.maxDrawMs };
    }, sc);
    report.perf[`${D.tag}:${sc}`] = pf;
    if (pf.avg > 4) fail(`${D.tag}: ${sc} redraw ${pf.avg.toFixed(2)} ms`);
  }
  await page.evaluate(() => { __SU.game.menus.go('play', { replace: true }); });

  // ---- TEAM EDITOR ----
  await page.evaluate(() => { __SU.game.menus.go('play', { replace: true }); __SU.game.menus.go('editor'); });
  await wait(400);
  await expect('editor');
  await park();
  await snap('editor_list');
  await click('ed:import');
  await click('ed:url');
  await page.keyboard.type('Brazil national football team', { delay: 15 });
  await wait(200);
  await park();
  await snap('editor_import');
  chk.url = await page.evaluate(() => __SU.game.menus.editor.imp.url);
  if (!/brazil national/i.test(chk.url || '')) fail(`${D.tag}: URL box typed "${chk.url}"`);
  // paste a CSV (the paste box): what Ctrl+V delivers
  await click('ed:pastebox');
  await page.evaluate(async () => {
    const TI = await import('/src/game/teamimport/index.js');
    const t = __SU.game.menus.list.find((x) => x.code === 'SWE');
    __SU.game.nav({ type: 'paste', text: TI.teamToCsv(t) });
  });
  await wait(500);
  chk.editMode = await page.evaluate(() => __SU.game.menus.editor.mode);
  if (chk.editMode !== 'edit') fail(`${D.tag}: paste → ${chk.editMode} (${await page.evaluate(() => __SU.game.menus.editor.status)})`);
  await click('ed:pl:r:3');
  await park();
  await snap('editor_edit');
  await click('ed:sw:shirt');
  await snap('editor_kitmenu');
  await key('Escape');
  await click('ed:save');
  await wait(300);
  chk.saved = await page.evaluate(() => JSON.parse(localStorage.getItem('su.customTeams') || '[]').length);
  if (chk.saved !== 1) fail(`${D.tag}: saved ${chk.saved}`);
  await click('ed:eback');
  await wait(150);
  await click('ed:del');
  chk.delModal = await page.evaluate(() => __SU.game.ui.runtime.modalOpen);
  await snap('editor_delete');
  await key('Escape');
  if (!chk.delModal) fail(`${D.tag}: no delete modal`);

  if (errs.length) fail(`${D.tag}: page errors ${errs.slice(0, 4).join(' | ')}`);
  chk.errors = errs;
  await ctx.close();
}

async function legacyCheck() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  await page.goto(`${srv.url}/index.html?seed=5&ui=legacy`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  const r = await page.evaluate(async () => {
    const g = __SU.game; g.menus.go('play'); g.menus.cup.open();
    await new Promise((res) => setTimeout(res, 100));
    const a = { screen: g.menus.screen, v2: g.ui.active };
    g.menus.go('editor');
    await new Promise((res) => setTimeout(res, 100));
    return [a, { screen: g.menus.screen, v2: g.ui.active }];
  });
  report.checks.legacy = r;
  if (r[0].v2 || r[1].v2) fail(`?ui=legacy still shows v2 ${JSON.stringify(r)}`);
  await ctx.close();
}

try {
  for (const D of DEVICES) await run(D);
  await legacyCheck();
} catch (e) { fail(e.stack || String(e)); }
finally {
  fs.writeFileSync(path.join(out, 'u21-cup-shots.json'), JSON.stringify(report, null, 1));
  await browser.close(); await srv.close();
}
console.log(fails ? `${fails} FAIL` : 'OK');
process.exit(fails ? 1 : 0);
