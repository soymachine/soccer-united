// u67-plan-shots.mjs — U67: the plan of a simulated match: the hub's tip and the report.
//   node tools/qa/u67-plan-shots.mjs [--out docs/tracking/rounds/U67] [--club esp-barcelona]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U67'));
const CLUB = args.club || 'esp-barcelona';
const DEVICES = [{ tag: 'full', vp: { width: 1280, height: 720 }, dpr: 2 }, { tag: 'compact', vp: { width: 844, height: 390 }, dpr: 3 }];
const srv = await startServer(), browser = await launchBrowser();
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };
async function run(D) {
  const ctx = await browser.newContext({ viewport: D.vp, deviceScaleFactor: D.dpr });
  const page = await ctx.newPage(), errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  const wait = (ms = 160) => page.waitForTimeout(ms);
  const snap = async (name) => { await wait(240); const f = path.join(out, `u67_plan_${D.tag}_${name}.png`); fs.writeFileSync(f, await page.screenshot({ scale: 'css' })); console.log('shot', rel(f)); };
  const lay = await page.evaluate(() => ({ ...__SU.game.ui.layout }));
  const css = (ux, uy) => [(ux * lay.s + lay.x + lay.s / 2) / lay.dpr, (uy * lay.s + lay.y + lay.s / 2) / lay.dpr];
  const click = async (id) => {
    const r = await page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? [r.x0, r.y0, r.x1, r.y1] : null; }, id);
    if (!r) return fail(`${D.tag}: no region ${id}`);
    await page.mouse.click(...css((r[0] + r[2]) >> 1, (r[1] + r[3]) >> 1)); await wait();
  };
  const go = async (s) => { await page.evaluate((s) => { __SU.game.menus.go(s); __SU.game.ui.redraw(); }, s); await wait(); };
  const biz = () => page.evaluate(() => JSON.parse(JSON.stringify({ ...__SU.game.menus.mgr.career.biz, bal: __SU.game.menus.mgr.career.fin.bal })));
  await page.evaluate(() => { __SU.game.menus.go('play'); const its = __SU.game.menus.items(); __SU.game.menus.sel = its.findIndex((it) => it.label.startsWith('MANAGER')); __SU.game.nav({ type: 'fire' }); });
  await page.waitForFunction(() => !!__SU.game.menus.mgr.world, null, { timeout: 30000 });
  await page.evaluate((club) => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.menus.mgr.startCareer(club); } finally { Date.now = d; } }, CLUB);
  await wait(300);
  const hover = async (id) => { const r = await page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? [r.x0, r.y0, r.x1, r.y1] : null; }, id); if (!r) return fail(id); await page.mouse.move(...css((r[0] + r[2]) >> 1, (r[1] + r[3]) >> 1)); await wait(900); };
  await go('mgrhub'); await click('hub:tactic'); await wait(500); await page.evaluate(() => { const g = __SU.game, r = g.ui.runtime; console.log(g.flow()); }); await snap('squad'); for (const id of ['sq:pg:board', 'tb:shape:inc', 'tb:ph:1', 'tb:shape:inc', 'tb:ph:2', 'tb:plan:inc']) await click(id); await snap('board'); await click('sq:play'); await wait(400); await go('mgrhub'); await hover('hub:sim'); await snap('hub_tip'); await click('hub:sim'); await wait(500); await snap('after_sim'); await go('mgrratings'); await snap('ratings');
  if (errs.length) fail(`${D.tag}: ${errs.slice(0, 3).join(' | ')}`);
  await ctx.close();
}
for (const D of DEVICES) await run(D);
await browser.close(); srv.close?.();
console.log(fails ? `${fails} FAILS` : 'ALL OK'); process.exit(fails ? 1 : 0);
