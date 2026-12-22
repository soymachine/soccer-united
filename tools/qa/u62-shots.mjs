// u62-shots.mjs — U62: the BUSINESS screen in the real game, by clicks.
//   node tools/qa/u62-shots.mjs [--out docs/tracking/rounds/U62] [--club esp-barcelona]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U62'));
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
  const snap = async (name) => { await wait(240); const f = path.join(out, `u62_${D.tag}_${name}.png`); fs.writeFileSync(f, await page.screenshot({ scale: 'css' })); console.log('shot', rel(f)); };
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
  await wait(300); await snap('hub');
  await go('mgrbiz'); await snap('sponsors');
  await click('bz:shirt:1'); await click('bz:kit:0'); await click('bz:tab:1'); await click('bz:board:0');
  let b = await biz();
  if (b.shirt?.kind !== 'goal' || b.kit?.kind !== 'short' || !b.boards[0]) fail(`${D.tag}: deals not signed`);
  await wait(2500); await snap('signed');
  await click('bz:tab:3'); await click('bz:tv:match'); await click('bz:tk:2'); b = await biz();
  if (b.tv !== 'match' || b.ticket !== 2) fail(`${D.tag}: TV / tickets`);
  await snap('tv');
  await click('bz:tab:5'); await snap('bank'); const bal = b.bal;
  await click('bz:loan'); b = await biz();
  if (b.loans.length !== 1 || !(b.bal > bal)) fail(`${D.tag}: loan`);
  await click('bz:tab:4'); await snap('stadium');
  await click('bz:build:0'); await wait(200); await page.keyboard.press('ArrowLeft'); await page.keyboard.press('Enter'); await wait(300);
  b = await biz(); if (!b.work) fail(`${D.tag}: no works`);
  await snap('works');
  await page.evaluate(() => { const mg = __SU.game.menus.mgr; for (let i = 0; i < 6; i++) mg.simulate(); });
  await go('mgrbiz'); await click('bz:tab:5'); await snap('bank_md6');
  await go('mgrfin'); await snap('finances');
  await go('mgrscouts'); await snap('scouts');
  await click('sc:hire:0'); await click('sc:1:at:dec'); await click('sc:0:at:inc');
  const sc = await page.evaluate(() => __SU.game.menus.mgr.career.scout.staff.map((s) => s.job));
  if (sc.length !== 2 || sc[1]?.t !== 'youth') fail(`${D.tag}: scouts ${JSON.stringify(sc)}`);
  await go('mgrmarket'); await snap('market');
  await page.evaluate(() => { const mg = __SU.game.menus.mgr, s = mg.v2Screen(); s.state.league = 'ita1'; s.state.page = 0; s.select(s.rows()[150].id, { view: 'card' }); __SU.game.ui.redraw(); }); await snap('card');
  await click('card:scout');
  await page.evaluate(() => { const mg = __SU.game.menus.mgr; for (let i = 0; i < 12; i++) mg.simulate(); });
  await go('mgrscouts'); await snap('scouts_md18');
  await go('mgrstaff'); await snap('staff');   // U63
  await click('st:hire:coach:1'); await click('st:hire:doctor:0'); await snap('staff_hired');
  await page.evaluate(() => { const c = __SU.game.menus.mgr.career; const ids = Object.keys(c.club.mor); c.club.talks = ids.slice(0, 2).map((id) => ({ id, md: c.md })); c.club.mor[ids[0]] = 12; c.club.mor[ids[1]] = 18; });
  await click('st:tab:1'); await click('st:add'); await click('st:add'); await click('st:key:0:inc'); await snap('training');
  await click('st:tab:2'); await snap('morale'); await click('st:promise:0');
  const sf = await page.evaluate(() => { const k = __SU.game.menus.mgr.career.club; return [!!k.men.coach, !!k.men.doctor, k.focus.length, Object.keys(k.vows).length]; });
  if (JSON.stringify(sf) !== '[true,true,2,1]') fail(`${D.tag}: staff ${JSON.stringify(sf)}`);
  // U64: the cups, a cup tie in the hub, the job offers
  await page.evaluate(() => { const mg = __SU.game.menus.mgr; let n = 0; while (!mg.career.cups.list.some((x) => !x.win && mg.career.md >= x.at[x.rounds.length - 1]) && n++ < 40) { mg.simulate(); mg.career.board.conf = 80; } });
  await go('mgrhub'); await snap('cup_hub'); await click('hub:sim'); await snap('cups');
  const scr = await page.evaluate(() => __SU.game.menus.m?.screen ?? __SU.game.menus.screen); void scr;
  await page.evaluate(() => { const mg = __SU.game.menus.mgr; mg.career.press.q = { t: 'down', md: mg.career.md }; });
  await go('mgrhub'); await click('hub:press'); await snap('press');
  await page.evaluate(() => __SU.game.ui.runtime.closeModal?.());
  await page.evaluate(() => { const mg = __SU.game.menus.mgr; let n = 0; while (!mg.career.finished && n++ < 60) { mg.simulate(); mg.career.board.conf = 80; } });
  await go('mgrcups'); await snap('cups_end'); await go('mgrend'); await snap('end'); await go('mgrjobs'); await snap('jobs');
  if (errs.length) fail(`${D.tag}: ${errs.join(' | ')}`);
  await ctx.close();
}
await Promise.all(DEVICES.map((d) => run(d).catch((e) => fail(`${d.tag}: ${e.stack}`))));
await browser.close(); await srv.close?.();
console.log(fails ? `FAILED (${fails})` : 'OK');
process.exit(fails ? 1 : 0);
