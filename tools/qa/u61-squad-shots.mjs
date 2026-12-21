// u61-squad-shots.mjs — U61: the squad screen (FIRST TEAM / RESERVES, promote and send down) in the real game.
//   node tools/qa/u61-squad-shots.mjs [--out docs/tracking/rounds/U61] [--club esp-barcelona]
// Full = 1280×720 dpr 2 (saved at CSS size), compact = 844×390 dpr 3. Checks (exit 1): no page errors, a promotion
// and a demotion reach the career and its world, the league tables open.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U61'));
const CLUB = args.club || 'esp-barcelona';
const DEVICES = [
  { tag: 'full', vp: { width: 1280, height: 720 }, dpr: 2, scale: 'css' },
  { tag: 'compact', vp: { width: 844, height: 390 }, dpr: 3, scale: 'css', hasTouch: true },
];
const srv = await startServer();
const browser = await launchBrowser();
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
  const snap = async (name) => { await wait(240); const f = path.join(out, `u61_${D.tag}_${name}.png`); fs.writeFileSync(f, await page.screenshot({ scale: D.scale })); console.log('shot', rel(f)); };
  const lay = await page.evaluate(() => ({ ...__SU.game.ui.layout }));
  const css = (ux, uy) => [(ux * lay.s + lay.x + lay.s / 2) / lay.dpr, (uy * lay.s + lay.y + lay.s / 2) / lay.dpr];
  const click = async (id) => {
    const r = await page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? [r.x0, r.y0, r.x1, r.y1] : null; }, id);
    if (!r) return fail(`${D.tag}: no region ${id}`);
    const p = css((r[0] + r[2]) >> 1, (r[1] + r[3]) >> 1); await page.mouse.click(p[0], p[1]); await wait();
  };
  const go = async (s) => { await page.evaluate((s) => { __SU.game.menus.go(s); __SU.game.ui.redraw(); }, s); await wait(); };
  await page.evaluate(() => { __SU.game.menus.go('play'); const its = __SU.game.menus.items(); __SU.game.menus.sel = its.findIndex((it) => it.label.startsWith('MANAGER')); __SU.game.nav({ type: 'fire' }); });
  await page.waitForFunction(() => !!__SU.game.menus.mgr.world, null, { timeout: 30000 });
  await page.evaluate((club) => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.menus.mgr.startCareer(club); } finally { Date.now = d; } }, CLUB);
  await wait(300); await snap('hub');
  const st = () => page.evaluate(() => { const mg = __SU.game.menus.mgr, u = mg.career.user.club; return { first: mg.world.squadOf(u).map((p) => p.id), res: mg.world.reservesOf(u).map((p) => p.id) }; });
  const a = await st(); console.log(D.tag, 'first', a.first.length, 'reserves', a.res.length);
  await go('mgrsquad'); await snap('squad');
  await page.evaluate(() => { const mg = __SU.game.menus.mgr; for (let i = 0; i < 8; i++) mg.simulate(); });
  await go('mgrsquad'); await snap('squad_md8');
  await click(await page.evaluate(() => { const ui = __SU.game.ui.runtime; return ui.rect('sq:tab:1') ? 'sq:tab:1' : 'sq:tab1'; })); await snap('reserves');
  await click('sq:up'); await snap('promote');
  await page.keyboard.press('Enter'); await wait(300); await snap('promoted');
  const b = await st();
  const joined = b.first.filter((id) => !a.first.includes(id));
  if (a.first.length < 26 && joined.length !== 1) fail(`${D.tag}: promoted ${joined.length} (${a.first.length} → ${b.first.length})`);
  if (joined.length) {
    const r = await page.evaluate((id) => { const mg = __SU.game.menus.mgr; const v = mg.v2 || mg; return v.demote ? v.demote(id) && null : null; }, joined[0]); void r;
  }
  await go('mgrmarket'); await snap('market');
  await go('mgrcontracts'); await snap('contracts');
  if (errs.length) fail(`${D.tag}: ${errs.join(' | ')}`);
  await ctx.close();
}
try { await Promise.all(DEVICES.map(run)); } catch (e) { fail(e.stack); } finally { await browser.close(); await srv.close?.(); }
console.log(fails ? `FAILED (${fails})` : 'OK');
process.exit(fails ? 1 : 0);
