// u65-shots.mjs — U65: ratings, career curves and the European cup in the real game.
//   node tools/qa/u65-shots.mjs [--out docs/tracking/rounds/U65] [--club ita-milano] [--only full|compact]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';
const args = parseArgs(), out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U65')), CLUB = args.club || 'ita-milano';
const srv = await startServer(), browser = await launchBrowser(); let fails = 0; const fail = (m) => { fails++; console.log('FAIL', m); };
async function run(D) {
  const ctx = await browser.newContext({ viewport: D.vp, deviceScaleFactor: D.dpr }), page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  const wait = (ms = 160) => page.waitForTimeout(ms), snap = async (n) => { await wait(260); fs.writeFileSync(path.join(out, `u65_${D.tag}_${n}.png`), await page.screenshot({ scale: 'css' })); };
  const lay = await page.evaluate(() => ({ ...__SU.game.ui.layout })), css = (x, y) => [(x * lay.s + lay.x + lay.s / 2) / lay.dpr, (y * lay.s + lay.y + lay.s / 2) / lay.dpr];
  const click = async (id) => { const r = await page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? [r.x0, r.y0, r.x1, r.y1] : null; }, id); if (!r) return fail(`${D.tag}: no region ${id}`); await page.mouse.click(...css((r[0] + r[2]) >> 1, (r[1] + r[3]) >> 1)); await wait(); };
  const go = async (s) => { await page.evaluate((s) => { __SU.game.menus.go(s); __SU.game.ui.redraw(); }, s); await wait(); }, scr = () => page.evaluate(() => __SU.game.menus.screen);
  const mg = (fn, a) => page.evaluate(fn, a);
  await mg(() => { __SU.game.menus.go('play'); const its = __SU.game.menus.items(); __SU.game.menus.sel = its.findIndex((it) => it.label.startsWith('MANAGER')); __SU.game.nav({ type: 'fire' }); });
  await page.waitForFunction(() => !!__SU.game.menus.mgr.world, null, { timeout: 30000 });
  await mg((club) => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.menus.mgr.startCareer(club); } finally { Date.now = d; } }, CLUB); await wait(300);
  await mg(() => { for (let i = 0; i < 12; i++) __SU.game.menus.mgr.simulate(); }); await wait(200);
  await go('mgrresults'); await snap('results'); await click('rt:open'); if ((await scr()) !== 'mgrratings') fail(`${D.tag}: ratings did not open`); await snap('ratings'); await click('rt:back'); if ((await scr()) !== 'mgrresults') fail(`${D.tag}: back from ratings`);
  await go('mgrsquad'); await snap('squad');
  const id = await mg(() => { const m = __SU.game.menus.mgr, sq = m.world.squadOf(m.career.user.club), y = sq.filter((p) => p.potential - p.ovr > 0.6 && p.pos !== 'GK').sort((a, b) => b.potential - a.potential)[0] || sq[0]; const s = m.v2Screen(); s.state.sel = y.id; __SU.game.ui.redraw(); return y.id; }); await wait();
  await click('sq:cv'); if ((await scr()) !== 'mgrcareer') fail(`${D.tag}: curve did not open`); await snap('curve_own'); await click('cv:back'); if ((await scr()) !== 'mgrsquad') fail(`${D.tag}: back from the curve`);
  await go('mgrmarket'); await mg(() => { const s = __SU.game.menus.mgr.v2Screen(), r = s.rows().find((x) => !x.free) || s.rows()[0]; s.select(r.id, { view: 'card' }); __SU.game.ui.redraw(); }); await wait(); await snap('card');
  await mg(async () => { const m = __SU.game.menus.mgr, { knowOf } = await import('/src/game/manager/scouts.js'); const all = [...m.world.playerById.values()].filter((p) => p.club && !p.res && p.potential > 8 && p.potential - p.ovr > 1); window.__cv = [0, 1].map((k) => all.find((p) => knowOf(m.career, m.world, p) === k)?.id); const b = all.find((p) => p.club !== m.career.user.club && knowOf(m.career, m.world, p) < 2); m.career.scout.known[b.id] = 2; window.__cv.push(b.id); });
  for (const [i, n] of [[1, 'none'], [2, 'band']]) { await mg((i) => { const m = __SU.game.menus.mgr; m.cvId = window.__cv[i]; m.from65 = 'mgrmarket'; __SU.game.menus.go('mgrcareer'); __SU.game.ui.redraw(); }, i); await snap(`curve_${n}`); }
  await mg(() => { const m = __SU.game.menus.mgr; m.cupTab = 'one'; }); await go('mgrcups'); await snap('cups_legs');
  // two seasons on: the group stage and the real points on the curve
  await mg(async () => { const S = await import('/src/game/manager/season.js'); const m = __SU.game.menus.mgr; const D = m.world.data; let c = m.career, w = m.world; for (let y = 0; y < 2; y++) { while (!c.finished) { S.simulateUserMatch(c, w); c.board.conf = 80; } const r = S.advanceSeason(c, w, D); c = r.career; w = r.world; } let n = 0; while (c.md < 22 && n++ < 60) { S.simulateUserMatch(c, w); c.board.conf = 80; } m.setCareer(c); });
  await wait(300); await mg(() => { __SU.game.menus.mgr.cupTab = 'one'; }); await go('mgrcups'); await snap('cups_groups');
  await mg((id) => { const m = __SU.game.menus.mgr; m.cvId = m.world.squadOf(m.career.user.club).some((p) => p.id === id) ? id : Object.keys(m.career.log).find((k) => m.career.log[k].length > 1 && m.world.playerById.get(k)?.club === m.career.user.club); m.from65 = 'mgrsquad'; }, id); await go('mgrcareer'); await snap('curve_later');
  if (errs.length) fail(`${D.tag}: ${errs.slice(0, 3).join(' | ')}`);
  await ctx.close();
}
try { await Promise.all([{ tag: 'full', vp: { width: 1280, height: 720 }, dpr: 2 }, { tag: 'compact', vp: { width: 844, height: 390 }, dpr: 3 }].filter((d) => !args.only || args.only === d.tag).map(run)); } catch (e) { fail(e.stack || String(e)); } finally { await browser.close(); srv.close?.(); }
console.log(fails ? `FAILED (${fails})` : 'OK'); process.exit(fails ? 1 : 0);
