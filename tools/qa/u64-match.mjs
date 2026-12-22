// u64-match.mjs — U64: a cup tie PLAYED on the pitch in the manager: it goes to extra time and penalties, the result
// reaches the cup and the CUPS screen follows.   node tools/qa/u64-match.mjs [--out docs/tracking/rounds/U62]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';
const args = parseArgs(), out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U65'));
const srv = await startServer(), browser = await launchBrowser();
let fails = 0; const fail = (m) => { fails++; console.log('FAIL', m); };
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  const step = (n = 2) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); }, n);
  const nav = (e) => page.evaluate((e) => __SU.game.nav({ type: e }), e);
  const waitFor = async (fn, tries = 200, n = 4) => { for (let i = 0; i < tries; i++) { if (await page.evaluate(fn)) return true; await step(n); await page.waitForTimeout(5); } return false; };
  const snap = async (name) => { await step(4); fs.writeFileSync(path.join(out, `u64_${name}.png`), await page.screenshot({ scale: 'device' })); };
  await page.evaluate(() => { __SU.game.menus.go('play'); const its = __SU.game.menus.items(); __SU.game.menus.sel = its.findIndex((it) => it.label.startsWith('MANAGER')); __SU.game.nav({ type: 'fire' }); });
  if (!(await waitFor(() => !!__SU.game.menus.mgr.world))) fail('no manager data');
  const fx = await page.evaluate(async () => {
    const S = await import('/src/game/manager/season.js'), ms = __SU.game.menus.mgr; ms.startCareer('esp-barcelona');
    let n = 0; while (!S.nextUserFixture(ms.career).firstLeg && n++ < 30) ms.simulate();
    ms.hub(); const f = S.nextUserFixture(ms.career); return { id: f.id, title: f.title, cup: f.cup, cr: f.cr, k: f.k, leg: f.firstLeg, md: ms.career.md };
  });
  console.log('tie', fx.title, 'after md', fx.md);
  await page.evaluate(() => { __SU.game.menus.items().find((it) => it.label === 'PLAY MATCH').fire(); });
  await step(6); await nav('pause'); await step(4);
  if (!(await waitFor(() => __SU.game.flow().startsWith('match')))) fail(`the match did not start: ${await page.evaluate(() => `${__SU.game.flow()} ${__SU.game.menus.items().map((i) => i.label).join(',')}`)} ${errs.join('|')}`);
  if (!(await page.evaluate(() => !!__SU.game.match().state.aux.ko))) fail('not a knockout match');
  // level after 90 minutes and after extra time: jump the clock of every half
  const halves = new Set();
  for (let i = 0; i < 1200; i++) {
    const s = await page.evaluate((leg) => { const st = __SU.game.match().state; if (st.half < 5 && st.phase === 'play') { st.score[0] = leg ? leg[1] : 1; st.score[1] = leg ? leg[0] : 1; st.clock = 1e4; } return { h: st.half, f: __SU.game.flow() }; }, fx.leg);   // U65: the second leg, level on aggregate and on away goals
    halves.add(s.h); if (s.f === 'match:full') break; await step(s.h >= 5 ? 60 : 20);
  }
  if (!halves.has(3) || !halves.has(5)) fail(`halves seen ${[...halves]}`);
  if ((await page.evaluate(() => __SU.game.flow())) !== 'match:full') fail('no full time');
  await snap('tie_full');
  await page.evaluate(() => { __SU.game.menus.items().find((it) => it.label === 'RATINGS').fire(); }); await snap('tie_ratings');
  await page.evaluate(() => { __SU.game.menus.items().find((it) => it.label === 'SUMMARY').fire(); });
  const rec = await page.evaluate((fx) => { const c = __SU.game.menus.mgr.career; return { r: c.cups.list.find((x) => x.k === fx.cup).rounds[fx.cr][fx.k].r, md: c.md, news: c.news.slice(0, 2).map((n) => n.t), rat: c.last.r.length }; }, fx);
  console.log('recorded', JSON.stringify(rec));
  if (!rec.r?.u || !rec.r.p || rec.r.p[0] === rec.r.p[1] || rec.md !== fx.md || rec.rat < 22) fail('result not recorded');
  await page.evaluate(() => { const its = __SU.game.menus.items(); __SU.game.menus.sel = its.findIndex((it) => it.label.startsWith('CONTINUE')); __SU.game.nav({ type: 'fire' }); });
  if (!(await waitFor(() => __SU.game.menus.screen === 'mgrcups'))) fail(`after the match: ${await page.evaluate(() => __SU.game.menus.screen)}`);
  await snap('tie_cups');
  if (errs.length) fail(errs.slice(0, 3).join(' | '));
} catch (e) { fail(e.stack || String(e)); } finally { await browser.close(); srv.close?.(); }
console.log(fails ? `FAILED (${fails})` : 'OK'); process.exit(fails ? 1 : 0);
