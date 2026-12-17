// u19-manager-shots.mjs — U19 M3 (MANAGER: contracts, finances, board, ageing): screenshots of the
// new manager screens in the real game (headless Chromium), device px into --out.
//
//   node tools/qa/u19-manager-shots.mjs [--out docs/tracking/rounds/U19/M3] [--w 960 --h 768]
//
// Flow: PLAY → MANAGER → NEW CAREER (Serie A, 2nd club) → hub (balance + board) → CONTRACTS →
// a player with an expiring deal: a low offer (refused), the asked wage (accepted) → another
// player: RELEASE (confirm) → CONTRACTS (note) → 5 matchdays → FINANCES → THE BOARD → the rest of
// the season → summary (finances + verdict) → NEXT SEASON → PRE-SEASON REPORT → hub of season 2 →
// the save reloads; then a forced sacking (a new career, the board's confidence pinned low) →
// results → SACKED screen.
// Checks (exit 1): no page errors; the renewal / release reach the career (overlay, ledger, squad);
// season 2 has the player pass (ages +1, report); the reloaded save equals the live one; sacked.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U19/M3'));
const W = Number(args.w || 960), H = Number(args.h || 768);
const srv = await startServer();
const browser = await launchBrowser();
const report = { shots: [], checks: {} };
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };
try {
  const ctxB = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await ctxB.addInitScript(() => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; });
  const page = await ctxB.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`.slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { try { localStorage.clear(); indexedDB.deleteDatabase('su-manager'); } catch { /* */ } });
  const step = (n = 2) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); }, n);
  const snap = async (name, n = 2) => {
    await step(n);
    const f = path.join(out, `u19_m3_${name}.png`);
    fs.writeFileSync(f, await page.screenshot({ scale: 'device' }));
    report.shots.push(rel(f));
    console.log('shot', rel(f));
  };
  const nav = async (...evs) => { await page.evaluate((evs) => { for (const e of evs) __SU.game.nav(typeof e === 'string' ? { type: e } : e); }, evs); await step(2); };
  const screen = () => page.evaluate(() => __SU.game.menus.screen);
  const selItem = (label) => page.evaluate((label) => {
    const its = __SU.game.menus.items(); const i = its.findIndex((it) => it.label.startsWith(label));
    if (i >= 0) __SU.game.menus.sel = i; return i;
  }, label);
  async function fireItem(label) { if ((await selItem(label)) < 0) fail(`no item ${label} on ${await screen()}`); await nav('fire'); await step(4); }
  const waitFor = async (fn, arg, tries = 200) => { for (let i = 0; i < tries; i++) { if (await page.evaluate(fn, arg)) return true; await step(2); await page.waitForTimeout(20); } return false; };
  const expect = async (sc) => { const s = await screen(); if (s !== sc) fail(`expected ${sc}, on ${s}`); };

  // ---- a new career ----
  await page.evaluate(() => { __SU.game.menus.go('play'); });
  await fireItem('MANAGER');
  if (!(await waitFor(() => !!__SU.game.menus.mgr.world))) fail('manager data did not load');
  await waitFor(() => __SU.game.menus.items().some((it) => it.label === 'NEW CAREER'));
  await fireItem('NEW CAREER');
  await page.evaluate(() => { const i = __SU.game.menus.mgr.world.leagues.findIndex((l) => l.id === 'ita1'); __SU.game.menus.sel = i; });
  await nav('fire'); await step(6);
  await nav('down'); await step(10);
  // a fixed career seed (the game seeds careers from the clock): the same season every run
  await page.evaluate(() => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.nav({ type: 'fire' }); } finally { Date.now = d; } });
  await step(6);
  await expect('mgrhub');
  report.checks.seed = await page.evaluate(() => __SU.game.menus.mgr.career.seed);
  await snap('hub', 4);

  // ---- CONTRACTS: renew (refused, then accepted), release ----
  await fireItem('CONTRACTS');
  await expect('mgrcontracts');
  await snap('contracts', 4);
  // the first player of the list with an expiring deal: move the cursor there with ▼
  const pick = await page.evaluate(async () => {
    const C = await import('/src/game/manager/contracts.js');
    const ms = __SU.game.menus.mgr, cr = ms.career, w = ms.world;
    const LINE = { GK: 0, DF: 1, MF: 2, FW: 3 };
    const list = w.squadOf(cr.user.club).slice().sort((a, b) => LINE[a.pos] - LINE[b.pos] || b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
    const i = list.findIndex((p) => C.contractStatus(cr, w, p.id).expiring && p.pos !== 'GK');
    const j = list.length - 1 - list.slice().reverse().findIndex((p) => p.pos !== 'GK' && !C.contractStatus(cr, w, p.id).expiring);
    return { i, id: list[i]?.id, j, rid: list[j]?.id, n: list.length };
  });
  report.checks.pick = pick;
  if (pick.i < 0) fail('no expiring contract in the squad');
  for (let k = 0; k < pick.i; k++) await nav('down');
  await snap('contracts_cursor', 2);
  await nav('fire'); await step(4);
  await expect('mgrplayer');
  await snap('player', 4);
  // a low offer: 5 steps down (−25 %) → refused with the asked wage
  for (let k = 0; k < 5; k++) await nav('left');
  await fireItem('MAKE THE OFFER');
  const low = await page.evaluate(() => __SU.game.menus.mgr.offer?.msg);
  report.checks.lowOffer = low;
  if (!/REFUSED|CLOSE/.test(low || '')) fail(`low offer: ${low}`);
  await snap('offer_refused', 2);
  // back up to the asked wage → accepted
  await selItem('WAGE OFFER');
  for (let k = 0; k < 5; k++) await nav('right');
  await fireItem('MAKE THE OFFER');
  const acc = await page.evaluate((id) => { const ms = __SU.game.menus.mgr; return { msg: ms.offer?.msg, k: ms.career.people.p[id]?.k, w: ms.world.playerById.get(id)?.contract }; }, pick.id);
  report.checks.accepted = acc;
  if (!/ACCEPTED/.test(acc.msg || '') || !acc.k || acc.w?.until !== acc.k.until) fail(`renewal not applied ${JSON.stringify(acc)}`);
  await snap('offer_accepted', 2);
  await nav('back'); await step(4);
  await expect('mgrcontracts');
  // release the last outfield player of the list
  const before = await page.evaluate(() => { const ms = __SU.game.menus.mgr; return { n: ms.world.squadOf(ms.career.user.club).length, bal: ms.career.fin.bal }; });
  await page.evaluate((j) => { __SU.game.menus.mgr.cSel = j; }, pick.j);
  await nav('fire'); await step(4);
  await fireItem('RELEASE PLAYER');
  await snap('release_confirm', 2);
  await fireItem('CONFIRM RELEASE');
  await expect('mgrcontracts');
  const after = await page.evaluate((id) => { const ms = __SU.game.menus.mgr, cr = ms.career; return { n: ms.world.squadOf(cr.user.club).length, bal: cr.fin.bal, free: !!ms.world.playerById.get(id)?.free, log: cr.fin.log[0] }; }, pick.rid);
  report.checks.release = { before, after };
  if (after.n !== before.n - 1 || !after.free || after.log?.k !== 'release' || after.bal !== before.bal + after.log.amt) fail(`release ${JSON.stringify({ before, after })}`);
  await snap('contracts_after_release', 2);
  await nav('back'); await step(4);
  await expect('mgrhub');

  // ---- five matchdays, then FINANCES and THE BOARD ----
  for (let i = 0; i < 5; i++) await page.evaluate(() => __SU.game.menus.mgr.simulate());
  await page.evaluate(() => __SU.game.menus.mgr.hub()); await step(4);
  await snap('hub_md5', 4);
  await fireItem('FINANCES');
  await expect('mgrfin');
  await snap('finances', 4);
  await nav('back'); await step(4);
  await fireItem('THE BOARD');
  await expect('mgrboard');
  await snap('board', 4);
  await nav('back'); await step(4);

  // ---- the rest of the season → summary → NEXT SEASON → report → hub of season 2 ----
  await page.evaluate(() => { const ms = __SU.game.menus.mgr; while (!ms.career.finished) ms.simulate(); ms.hub(); });
  await step(4);
  const sacked1 = await page.evaluate(() => !!__SU.game.menus.mgr.career.board.sacked);
  if (sacked1) fail('sacked in season 1 (the flow needs a second season)');
  await snap('hub_season_over', 4);
  await fireItem('SEASON SUMMARY');
  await expect('mgrend');
  await snap('season_summary', 4);
  const s1 = await page.evaluate(() => { const ms = __SU.game.menus.mgr, cr = ms.career; const id = ms.world.squadOf(cr.user.club)[0].id; return { id, birth: ms.world.playerById.get(id).birth, year: cr.year, fin: cr.summary.fin, verdict: cr.summary.user.verdict }; });
  report.checks.season1 = s1;
  if (!s1.fin || !s1.verdict) fail('summary without finances / verdict');
  await fireItem('NEXT SEASON');
  await expect('mgrreport');
  await snap('preseason_report', 4);
  const s2 = await page.evaluate(() => { const ms = __SU.game.menus.mgr, cr = ms.career; return { year: cr.year, season: cr.season, worldYear: ms.world.year, report: cr.report && { retired: cr.report.retired.length, left: cr.report.left.length, youth: cr.report.youth.length, risers: cr.report.risers.length, renewed: cr.report.renewed.length }, hist: cr.fin.hist, squad: ms.world.squadOf(cr.user.club).length }; });
  report.checks.season2 = s2;
  if (s2.year !== s1.year + 1 || s2.worldYear !== s2.year || !s2.report) fail(`season 2 ${JSON.stringify(s2)}`);
  await fireItem('CONTINUE');
  await expect('mgrhub');
  await snap('hub_season2', 4);
  await fireItem('CONTRACTS');
  await snap('contracts_season2', 4);
  await nav('back'); await step(4);

  // ---- the save reloads (IndexedDB) and rebuilds the same world ----
  await page.waitForTimeout(400);
  const live = await page.evaluate(async () => { const S = await import('/src/game/manager/season.js'); return S.serializeCareer(__SU.game.menus.mgr.career); });
  await page.evaluate(() => { __SU.game.menus.mgr.career = null; __SU.game.menus.go('play'); });
  await fireItem('MANAGER');
  await waitFor(() => __SU.game.menus.items().some((it) => it.label === 'CONTINUE CAREER'));
  await snap('entry_saved', 4);
  await fireItem('CONTINUE CAREER');
  const back = await page.evaluate(async () => { const S = await import('/src/game/manager/season.js'); const ms = __SU.game.menus.mgr; return { json: S.serializeCareer(ms.career), y: ms.world.year, n: ms.world.squadOf(ms.career.user.club).length }; });
  report.checks.reload = { same: back.json === live, size: live.length, worldYear: back.y, squad: back.n };
  if (back.json !== live) fail('the reloaded save differs');
  if (back.y !== s2.year || back.n !== s2.squad) fail(`reloaded world ${back.y}/${back.n} vs ${s2.year}/${s2.squad}`);

  // ---- a forced sacking: a new career, the board's confidence pinned low ----
  await page.evaluate(() => { __SU.game.menus.go('play'); });
  await fireItem('MANAGER');
  await waitFor(() => __SU.game.menus.items().some((it) => it.label === 'NEW CAREER'));
  await fireItem('NEW CAREER');
  await page.evaluate(() => { const i = __SU.game.menus.mgr.world.leagues.findIndex((l) => l.id === 'eng1'); __SU.game.menus.sel = i; });
  await nav('fire'); await step(6);
  await nav('fire'); await step(6);
  await expect('mgrhub');
  const sk = await page.evaluate(() => {
    const ms = __SU.game.menus.mgr, cr = ms.career;
    for (let i = 0; i < 60 && !cr.board.sacked && !cr.finished; i++) { cr.board.conf = 3; cr.board.goal = 'title'; cr.user.goal = 'title'; ms.simulate(); }
    return { sacked: cr.board.sacked, md: cr.md, finished: cr.finished, games: cr.board.games, next: ms.items('mgrresults').length };
  });
  report.checks.sacking = sk;
  if (!sk.sacked) fail(`not sacked ${JSON.stringify(sk)}`);
  await expect('mgrresults');
  await snap('results_sacked', 4);
  await fireItem('CONTINUE');
  await expect('mgrsacked');
  await snap('sacked', 4);
  const refuse = await page.evaluate(async () => { const S = await import('/src/game/manager/season.js'); const ms = __SU.game.menus.mgr; return { sim: S.simulateUserMatch(ms.career, ms.world), next: S.nextSeason(ms.career, ms.world, ms.data) }; });
  report.checks.sackedRefuses = refuse;
  if (refuse.sim !== null || refuse.next !== null) fail('a sacked career still plays');
  await page.evaluate(() => __SU.game.menus.mgr.hub()); await step(2);
  await expect('mgrsacked');
  await fireItem('NEW CAREER');
  await expect('mgrleague');
  report.checks.errors = errs;
  if (errs.length) fail(`page errors: ${errs.slice(0, 3).join(' | ')}`);
} catch (e) {
  fail(e.stack || String(e));
} finally {
  await browser.close();
  srv.close?.();
}
fs.writeFileSync(path.join(out, 'u19_m3_report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.checks, null, 2));
process.exit(fails ? 1 : 0);
