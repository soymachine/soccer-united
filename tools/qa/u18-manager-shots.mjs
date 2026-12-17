// u18-manager-shots.mjs — U18 M2 (MANAGER mode): screenshots of the manager screens and of a
// played match with manager clubs, in the real game (headless Chromium), device px into --out.
//
//   node tools/qa/u18-manager-shots.mjs [--out docs/tracking/rounds/U18/M2] [--w 960 --h 768]
//
// Flow: PLAY → MANAGER (lazy data load) → NEW CAREER → league → club pick (kit figures) → hub →
// SIMULATE (results) → table (page 1 / 2) → top scorers → squad status → news → PLAY MATCH (squad
// screen → kick-off with the two clubs) → a short spell of play → the match is ended → CONTINUE →
// results → hub; then a save is reloaded (CONTINUE CAREER) and a whole season simulated (summary).
// Checks (exit 1): no page errors; data loaded only after MANAGER; the match is between the two
// club codes; the played result is recorded in the season; the save in IndexedDB reloads.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U18/M2'));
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
  const errs = [], fetched = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`.slice(0, 200)); });
  page.on('request', (r) => { if (/data\/manager\//.test(r.url())) fetched.push(r.url().replace(/^.*data\//, 'data/')); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { try { localStorage.clear(); indexedDB.deleteDatabase('su-manager'); } catch { /* */ } });
  const step = (n = 2) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); }, n);
  const snap = async (name, n = 2) => {
    await step(n);
    const f = path.join(out, `u18_m2_${name}.png`);
    fs.writeFileSync(f, await page.screenshot({ scale: 'device' }));
    report.shots.push(rel(f));
    console.log('shot', rel(f));
  };
  const nav = (...evs) => page.evaluate((evs) => { for (const e of evs) __SU.game.nav(typeof e === 'string' ? { type: e } : e); }, evs);
  const screen = () => page.evaluate(() => __SU.game.menus.screen);
  const selItem = (label) => page.evaluate((label) => {
    const its = __SU.game.menus.items(); const i = its.findIndex((it) => it.label.startsWith(label));
    if (i >= 0) __SU.game.menus.sel = i; return i;
  }, label);
  async function fireItem(label) { if ((await selItem(label)) < 0) fail(`no item ${label} on ${await screen()}`); await nav('fire'); await step(4); }
  const waitFor = async (fn, arg, tries = 200) => { for (let i = 0; i < tries; i++) { if (await page.evaluate(fn, arg)) return true; await step(2); await page.waitForTimeout(20); } return false; };

  // ---- PLAY menu, then MANAGER (the data loads now, not before) ----
  await page.evaluate(() => { __SU.game.menus.go('play'); });
  report.checks.fetchedBefore = fetched.slice();
  if (fetched.length) fail(`manager data fetched before MANAGER: ${fetched}`);
  await snap('play_menu', 4);
  await fireItem('MANAGER');
  if (!(await waitFor(() => !!__SU.game.menus.mgr.world))) fail('manager data did not load');
  report.checks.fetchedAfter = fetched.slice();
  await waitFor(() => __SU.game.menus.items().some((it) => it.label === 'NEW CAREER'));
  await snap('entry', 4);
  await fireItem('NEW CAREER');
  await snap('leagues', 4);
  // Serie A (index 4 = ita1 in data order) → club pick
  await page.evaluate(() => { const i = __SU.game.menus.mgr.world.leagues.findIndex((l) => l.id === 'ita1'); __SU.game.menus.sel = i; });
  await nav('fire'); await step(6);
  if ((await screen()) !== 'mgrclub') fail(`club pick: ${await screen()}`);
  await nav('down'); await step(30);
  await snap('club_pick', 30);
  await nav('fire'); await step(6);
  if ((await screen()) !== 'mgrhub') fail(`hub: ${await screen()}`);
  await snap('hub', 4);

  // ---- SIMULATE one matchday → results → hub ----
  await fireItem('SIMULATE MATCH');
  if ((await screen()) !== 'mgrresults') fail(`after simulate: ${await screen()}`);
  await snap('results_md1', 4);
  await nav('fire'); await step(4);
  for (let i = 0; i < 6; i++) await page.evaluate(() => { const ms = __SU.game.menus.mgr; ms.simulate(); });
  await page.evaluate(() => __SU.game.menus.mgr.hub()); await step(4);
  await snap('hub_md7', 4);
  await fireItem('LEAGUE TABLE');
  await page.evaluate(() => { __SU.game.menus.mgr.tPage = 0; }); await snap('table_p1', 4);
  await nav('right'); await snap('table_p2', 4);
  await nav('down'); await snap('table_other_league', 4);
  await nav('back'); await step(4);
  await fireItem('TOP SCORERS'); await snap('scorers', 4); await nav('back'); await step(4);
  await fireItem('SQUAD STATUS'); await snap('squad_status', 4); await nav('back'); await step(4);
  await fireItem('NEWS'); await snap('news', 4); await nav('back'); await step(4);

  // ---- SQUAD + TACTIC from the hub (no match): the squad screen, START saves and returns to the hub ----
  await fireItem('SQUAD + TACTIC');
  if ((await screen()) !== 'squad') fail(`squad + tactic: ${await screen()}`);
  await nav('pause'); await step(4);
  if ((await screen()) !== 'mgrhub') fail(`after squad + tactic: ${await screen()}`);

  // ---- PLAY MATCH: squad screen → kick-off with the two clubs ----
  const fx = await page.evaluate(async () => { const S = await import('/src/game/manager/season.js'); const ms = __SU.game.menus.mgr; const f = S.nextUserFixture(ms.career); return { id: f.id, home: f.homeCode, away: f.awayCode, userSide: f.userSide, round: f.round }; });
  await fireItem('PLAY MATCH');
  if ((await screen()) !== 'squad') fail(`pre-match: ${await screen()}`);
  await snap('prematch_squad', 6);
  // the squad screen: START (pause key) = done → the match starts
  await nav('pause'); await step(4);
  if (!(await waitFor(() => __SU.game.flow().startsWith('match')))) fail('the manager match did not start');
  const kick = await page.evaluate(() => { const m = __SU.game.match(); return { codes: m.setup.teams.map((t) => t.code), mgr: !!__SU.game.match && true, phase: m.state.phase, n: m.setup.teams.map((t) => t.players.length) }; });
  report.checks.kickoff = { ...kick, fixture: fx };
  if (kick.codes[0] !== fx.home || kick.codes[1] !== fx.away) fail(`match teams ${kick.codes} vs fixture ${fx.home}-${fx.away}`);
  // kick-off taken: the first moments of open play (both clubs' kits around the centre circle)
  for (let i = 0; i < 300 && (await page.evaluate(() => __SU.game.match().state.phase)) !== 'play'; i++) await step(4);
  await snap('match_kickoff', 12);
  await step(600);
  await snap('match_play', 2);
  // end the match: jump the clock to the end of the second half (rules end it), result recorded at 'end'
  await page.evaluate(() => { const m = __SU.game.match(), st = m.state; st.half = 2; st.clock = 1e4; });
  if (!(await waitFor(() => __SU.game.flow() === 'match:full', null, 600))) fail(`no full time: ${await page.evaluate(() => __SU.game.flow())}`);
  await snap('match_full', 4);
  const rec = await page.evaluate(async (id) => {
    const S = await import('/src/game/manager/season.js'); const c = __SU.game.menus.mgr.career;
    const [lid, r, k] = id.split(':'); const res = S.leagueOf(c, lid).res[+r][+k]; return { res, score: __SU.game.match().state.score.slice() };
  }, fx.id);
  report.checks.recorded = rec;
  if (!rec.res || rec.res.u !== 1 || rec.res.s[0] !== rec.score[0] || rec.res.s[1] !== rec.score[1]) fail(`result not recorded ${JSON.stringify(rec)}`);
  await fireItem('CONTINUE');
  await waitFor(() => __SU.game.menus.screen === 'mgrresults');
  await snap('results_after_match', 6);
  await nav('fire'); await step(4);
  if ((await screen()) !== 'mgrhub') fail(`after match: ${await screen()}`);

  // ---- the save reloads (IndexedDB), then a whole season → summary ----
  await page.waitForTimeout(300);
  await page.evaluate(() => { __SU.game.menus.mgr.career = null; __SU.game.menus.go('play'); });
  await fireItem('MANAGER');
  await waitFor(() => __SU.game.menus.items().some((it) => it.label === 'CONTINUE CAREER'));
  await snap('entry_saved', 4);
  await fireItem('CONTINUE CAREER');
  const back = await page.evaluate((id) => { const c = __SU.game.menus.mgr.career; const [lid, r, k] = id.split(':'); return !!c?.leagues.find((l) => l.id === lid).res[+r][+k]; }, fx.id);
  report.checks.reloaded = back;
  if (!back) fail('the reloaded save lacks the played match');
  const t0 = Date.now();
  await page.evaluate(() => { const ms = __SU.game.menus.mgr; while (!ms.career.finished) ms.simulate(); ms.hub(); });
  report.checks.restOfSeasonMs = Date.now() - t0;
  await snap('hub_season_over', 4);
  await fireItem('SEASON SUMMARY');
  await snap('season_summary', 4);
  report.checks.errors = errs;
  if (errs.length) fail(`page errors: ${errs.slice(0, 3).join(' | ')}`);
} catch (e) {
  fail(e.stack || String(e));
} finally {
  await browser.close();
  srv.close?.();
}
fs.writeFileSync(path.join(out, 'u18_m2_report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report.checks, null, 2));
process.exit(fails ? 1 : 0);
