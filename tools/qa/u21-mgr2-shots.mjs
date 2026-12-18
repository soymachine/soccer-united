// u21-mgr2-shots.mjs — U21 C: screenshots of the second block of v2 manager screens in the real
// game (Playwright), driven with the real mouse / keyboard.
//
//   node tools/qa/u21-mgr2-shots.mjs [--out docs/tracking/rounds/U21/C] [--only full|compact] [--club eng-leeds]
//
// Two devices (as u21-ui-shots.mjs): full = 1280×720 dpr 2 (saved at CSS size: 2 px per UI px)
// and compact = 844×390 dpr 3 (saved at device size).
// Flow per device: PLAY → MANAGER (v2 entry) → NEW CAREER → league pick → club pick → a career
// (Leeds, seed 7) → 26 simulated matchdays → CONTRACTS (row menu, player panel, release modal)
// → FINANCES (+ a tooltip) → BOARD → LEAGUE → RESULTS → SCORERS → SQUAD STATUS → NEWS → season
// over → SEASON SUMMARY → NEXT SEASON → CONTRACTS ENDING (+ LET THEM GO modal) → PRE-SEASON
// REPORT (new rules) → SACKED (QA: the board's patience set to zero).
// Checks (exit 1): no page errors; each screen is the expected v2 screen.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U21/C'));
const CLUB = args.club || 'eng-leeds';
const DEVICES = [
  { tag: 'full', vp: { width: 1280, height: 720 }, dpr: 2, scale: 'css' },
  { tag: 'compact', vp: { width: 844, height: 390 }, dpr: 3, scale: 'device', hasTouch: true },
].filter((d) => !args.only || d.tag === args.only);
const srv = await startServer();
const browser = await launchBrowser();
const report = { club: CLUB, shots: [] };
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };

async function run(D) {
  const full = D.tag === 'full';
  const ctx = await browser.newContext({ viewport: D.vp, deviceScaleFactor: D.dpr });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`.slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { try { localStorage.clear(); indexedDB.deleteDatabase('su-manager'); } catch { /* */ } });
  const wait = (ms = 160) => page.waitForTimeout(ms);
  const snap = async (name, ms = 240) => {
    await wait(ms);
    const f = path.join(out, `c_${D.tag}_${name}.png`);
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
  const focus = async (id) => { await page.evaluate((id) => { __SU.game.ui.runtime.focus(id); __SU.game.ui.redraw(); }, id); await wait(); };
  /** Open a screen from the rail (full) or by the menus (compact: the tabs group several). */
  const nav = async (id, scr) => {
    if (full) await click(`nav:${id}`);
    else await page.evaluate((s) => { __SU.game.menus.go(s); __SU.game.ui.redraw(); }, scr);
    await park();
    await expect(scr);
  };

  // ---- entry → league pick → club pick ----
  await page.evaluate(() => { __SU.game.menus.go('play'); const its = __SU.game.menus.items(); __SU.game.menus.sel = its.findIndex((it) => it.label.startsWith('MANAGER')); });
  await page.evaluate(() => __SU.game.nav({ type: 'fire' }));
  await page.waitForFunction(() => !!__SU.game.menus.mgr.world, null, { timeout: 30000 });
  await park();
  await expect('mgr');
  await snap('entry');
  await click('en:new');
  await expect('mgrleague');
  await park();
  await snap('league_pick');
  await key('Enter');
  await expect('mgrclub');
  await key('ArrowDown', 'ArrowDown', 'ArrowDown');
  await snap('club_pick');
  await page.evaluate((club) => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.menus.mgr.startCareer(club); } finally { Date.now = d; } }, CLUB);
  await wait(300);
  await expect('mgrhub');
  await page.evaluate(() => { const mg = __SU.game.menus.mgr; for (let i = 0; i < 26; i++) mg.simulate(); mg.hub(); });
  await wait(300);

  // ---- CONTRACTS: list, row menu (right click), panel, release modal ----
  await nav('contracts', 'mgrcontracts');
  await snap('contracts');
  const ids = await page.evaluate(() => {
    const mg = __SU.game.menus.mgr, cr = mg.career, uc = cr.user.club;
    const sq = [...mg.world.playerById.values()].filter((p) => p.club === uc);
    const exp = sq.find((p) => (p.contract?.until ?? p.until) === cr.year + 1) || sq[2];
    return { exp: exp.id, other: sq.filter((p) => p.pos === 'MF' && p.id !== exp.id).pop().id };
  });
  if (full) {
    await click(`ct:list:r:${ids.exp}`, { button: 'right', fx: 0.3 });
    await snap('contracts_menu');
    await key('Escape');
  } else {
    await focus(`ct:list:r:${ids.exp}`);
    await page.evaluate(() => __SU.game.nav({ type: 'ctx', kind: 'key' }));
    await snap('contracts_menu');
    await key('Escape');
  }
  await focus(`ct:list:r:${ids.exp}`); await key('Enter');   // FIRE: select (if needed), then talk
  if ((await page.evaluate(() => __SU.game.ui.runtime.focusId)) !== 'ct:offer') await key('Enter');
  await focus('ct:wage:inc'); await key('Enter');
  if (!full) await snap('contracts_panel');
  await focus('ct:offer'); await key('Enter');
  await park();
  await snap('contracts_renewed', 400);
  if (!full) { await click('ct:list'); await park(); }   // compact: ◀ LIST back from the panel
  await focus(`ct:list:r:${ids.other}`); await key('Enter');
  if ((await page.evaluate(() => __SU.game.ui.runtime.focusId)) !== 'ct:offer') await key('Enter');
  await focus('ct:release'); await key('Enter');
  await snap('contracts_release_modal');
  await key('Escape');

  // ---- club / league / info screens ----
  await nav('finances', 'mgrfin');
  if (full) { await move('fin:row:wages', 0.2); await snap('finances_tip', 1400); await park(); } else await snap('finances');
  if (!full) { await click('fin:t1'); await park(); await snap('finances_ledger'); }
  await nav('board', 'mgrboard');
  await snap('board');
  await nav('league', 'mgrtable');
  await snap('table');
  await nav('results', 'mgrresults');
  await snap('results');
  await page.evaluate(() => { __SU.game.menus.go('mgrscorers'); __SU.game.ui.redraw(); }); await park();
  await expect('mgrscorers');
  await snap('scorers');
  await page.evaluate(() => { __SU.game.menus.mgr.openSquadStatus?.(); __SU.game.ui.redraw(); }); await wait();
  if ((await screen()) !== 'mgrsquad') await page.evaluate(() => { __SU.game.menus.go('mgrsquad'); __SU.game.ui.redraw(); });
  await park();
  await expect('mgrsquad');
  await snap('squad_status');
  await nav('news', 'mgrnews');
  await snap('news');

  // ---- season over → summary → NEXT SEASON → CONTRACTS ENDING → report ----
  await page.evaluate(() => { const mg = __SU.game.menus.mgr; for (let i = 0; i < 60 && !mg.career.finished; i++) mg.simulate(); mg.hub(); __SU.game.menus.go('mgrend'); __SU.game.ui.redraw(); });
  await park();
  await expect('mgrend');
  await snap('season_end');
  await click('en:next');
  await expect('mgrleave');
  await park();
  await snap('contracts_ending');
  await click('lv:go');
  await snap('let_them_go_modal');
  await key('ArrowLeft', 'Enter');
  await expect('mgrreport');
  await park();
  await snap('preseason_report');

  // ---- sacked (QA) ----
  await page.evaluate(() => { const mg = __SU.game.menus.mgr; mg.career.board.sacked = { season: mg.career.season, md: 12, reason: 'results' }; __SU.game.menus.go('mgrsacked'); __SU.game.ui.redraw(); });
  await park();
  await expect('mgrsacked');
  await snap('sacked');

  if (errs.length) fail(`${D.tag}: page errors ${JSON.stringify(errs.slice(0, 5))}`);
  await ctx.close();
}

try {
  for (const D of DEVICES) await run(D);
} finally {
  await browser.close();
  await srv.close();
}
fs.writeFileSync(path.join(out, 'c-shots.json'), JSON.stringify(report, null, 2));
console.log(fails ? `${fails} FAIL` : 'OK', report.shots.length, 'shots');
process.exit(fails ? 1 : 0);
