// u21-ui-shots.mjs — U21 B-MKT: screenshots of the v2 manager UI (frame + hub + market +
// offers + transfers) in the real game, driven with the real mouse / keyboard (Playwright).
//
//   node tools/qa/u21-ui-shots.mjs [--out docs/tracking/rounds/U21/ui] [--only full|compact] [--club eng-leeds]
//
// Two devices: full = 1280×720 dpr 2 (UI 640×360, saved at CSS size: 2 px per UI px) and
// compact = 844×390 dpr 3 (UI 633×292 ≈ 480×270 layout, saved at device size).
// Flow per device: PLAY → MANAGER → a new career (Leeds, seed 7) → v2 hub (+ keyboard focus) →
// MARKET (default, flag tooltip, context menu, sorted column, drag onto the shortlist, bid
// modal, answer toast, card phase 2) → 3 simulated matchdays → OFFERS (+ accept modal) →
// TRANSFERS → FINANCES (legacy screen from the rail) → BACK → v2 hub.
// Also measures the market redraw time (__SU.game.ui.stats, gate ≤ 4 ms per redraw).
// Checks (exit 1): no page errors; the v2 screens are active; c.short persists through save/load.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U21/ui'));
const CLUB = args.club || 'eng-leeds';
const DEVICES = [
  { tag: 'full', vp: { width: 1280, height: 720 }, dpr: 2, scale: 'css' },
  { tag: 'compact', vp: { width: 844, height: 390 }, dpr: 3, scale: 'device', hasTouch: true },
].filter((d) => !args.only || d.tag === args.only);
const srv = await startServer();
const browser = await launchBrowser();
const report = { club: CLUB, shots: [], checks: {}, perf: {} };
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };

async function run(D) {
  const ctx = await browser.newContext({ viewport: D.vp, deviceScaleFactor: D.dpr });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`.slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { try { localStorage.clear(); indexedDB.deleteDatabase('su-manager'); } catch { /* */ } });
  const wait = (ms = 160) => page.waitForTimeout(ms);
  const snap = async (name, ms = 220) => {
    await wait(ms);
    const f = path.join(out, `u21_${D.tag}_${name}.png`);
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
  /** UI px → CSS px (centre of the UI pixel). */
  const css = (ux, uy) => [(ux * lay.s + lay.x + lay.s / 2) / lay.dpr, (uy * lay.s + lay.y + lay.s / 2) / lay.dpr];
  const rect = (id) => page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 } : null; }, id);
  const centre = async (id, fx = 0.5, fy = 0.5) => {
    const r = await rect(id);
    if (!r) { fail(`${D.tag}: no region ${id} on ${await screen()}`); return null; }
    return css(Math.round(r.x0 + (r.x1 - r.x0) * fx), Math.round(r.y0 + (r.y1 - r.y0) * fy));
  };
  const move = async (id, fx, fy) => { const p = await centre(id, fx, fy); if (p) await page.mouse.move(p[0], p[1]); await wait(); return p; };
  const click = async (id, opts = {}) => { const p = await centre(id, opts.fx, opts.fy); if (p) { await page.mouse.click(p[0], p[1], opts.button ? { button: opts.button } : {}); } await wait(); return p; };
  /** Mouse out of the way: the first of a few spots with no region under it (no hover, no tooltip). */
  const park = async () => {
    const spots = [[lay.uw >> 1, 5], [4, lay.uh - 30], [lay.uw - 3, lay.uh >> 1], [lay.uw >> 1, lay.uh - 12], [3, 3]];
    for (const [x, y] of spots) {
      const p = css(x, y); await page.mouse.move(p[0], p[1]); await wait(60);
      if (!(await page.evaluate(() => __SU.game.ui.runtime?.hoverId ?? null))) return;
    }
  };
  const key = async (...ks) => { for (const k of ks) { await page.keyboard.press(k); await wait(60); } await wait(); };
  const focusId = () => page.evaluate(() => __SU.game.ui.runtime?.focusId ?? null);
  const MK = () => page.evaluate(() => { const m = __SU.game.menus.mgr.v2ui()?.screens.market; return m ? { ...m.state, short: [...(__SU.game.menus.mgr.career.short || [])] } : null; });

  // ---- a new career (fixed seed) ----
  await page.evaluate(() => { __SU.game.menus.go('play'); const its = __SU.game.menus.items(); __SU.game.menus.sel = its.findIndex((it) => it.label.startsWith('MANAGER')); });
  await page.evaluate(() => __SU.game.nav({ type: 'fire' }));
  await page.waitForFunction(() => !!__SU.game.menus.mgr.world && __SU.game.menus.items().some((it) => it.label === 'NEW CAREER'), null, { timeout: 30000 });
  await page.evaluate((club) => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.menus.mgr.startCareer(club); } finally { Date.now = d; } }, CLUB);
  await wait(400);
  await expect('mgrhub');
  report.checks[D.tag] = { layout: { mode: lay.mode, s: lay.s, uw: lay.uw, uh: lay.uh } };
  await park();
  await snap('hub');
  // keyboard: the focus ring (PLAY → SIMULATE), TAB to the next group
  await key('ArrowDown');
  const f0 = await focusId();
  await key('ArrowRight');
  const f1 = await focusId();
  await snap('hub_keys');
  await key('Tab');
  const f2 = await focusId();
  report.checks[D.tag].hubKeys = [f0, f1, f2];
  if (!f0 || !f1 || f0 === f1 || f1 === f2) fail(`${D.tag}: hub keyboard focus ${[f0, f1, f2]}`);

  // ---- MARKET ----
  await click('nav:market');
  await expect('mgrmarket');
  await park();
  await snap('market');
  const st0 = await MK();
  // the flag tooltip: the first visible row with a flag
  const flagRow = await page.evaluate(() => {
    const m = __SU.game.menus.mgr.v2ui().screens.market, rt = __SU.game.ui.runtime;
    for (const r of m.rows()) { const g = rt.rect(`mk:list:r:${r.id}`); if (g && (r.block != null || r.listed || r.free || r.loanable)) return { id: r.id, y: (g.y0 + g.y1) >> 1 }; }
    return null;
  });
  const fh = await rect('mk:list:h:price');
  if (flagRow && fh) { const p = css(fh.x1 + 14, flagRow.y); await page.mouse.move(p[0], p[1]); await wait(900); await snap('market_tip', 50); }
  else fail(`${D.tag}: no flag row/header for the tooltip`);
  // the context menu (right click on the third row)
  const rowIds = await page.evaluate(() => __SU.game.menus.mgr.v2ui().screens.market.rows().slice(0, 8).map((r) => r.id));
  await click(`mk:list:r:${rowIds[2]}`, { button: 'right', fx: 0.3 });
  await snap('market_ctx');
  await key('Escape');
  // sort by AGE (click the header): youngest first
  if (D.tag === 'full') {
    await click('mk:list:h:age');
    const s = await MK();
    report.checks[D.tag].sort = s.sort;
    if (s.sort?.key !== 'age') fail(`${D.tag}: sort ${JSON.stringify(s.sort)}`);
    await snap('market_sorted');
    await click('mk:list:h:ovr');
  }
  // the wheel scrolls the list
  const sc0 = await page.evaluate(() => __SU.game.ui.runtime.scrollState?.('mk:list:scroll')?.top ?? null);
  const pl = await centre(`mk:list:r:${rowIds[1]}`);
  if (pl) { await page.mouse.move(pl[0], pl[1]); await page.mouse.wheel(0, 240); await wait(); }
  const sc1 = await page.evaluate(() => __SU.game.ui.runtime.scrollState?.('mk:list:scroll')?.top ?? null);
  report.checks[D.tag].wheel = [sc0, sc1];
  if (D.tag === 'full' && !(sc1 > sc0)) fail(`${D.tag}: wheel did not scroll (${sc0} → ${sc1})`);
  if (pl) { await page.mouse.wheel(0, -2000); await wait(); }

  if (D.tag === 'full') {
    // drag a row onto the shortlist (screenshot while carrying), then drop
    const from = await centre(`mk:list:r:${rowIds[3]}`, 0.25);
    const to = await centre('mk:short', 0.3, 0.6);
    if (from && to) {
      await page.mouse.move(from[0], from[1]); await page.mouse.down();
      for (let i = 1; i <= 8; i++) { await page.mouse.move(from[0] + (to[0] - from[0]) * i / 8, from[1] + (to[1] - from[1]) * i / 8); await wait(30); }
      await snap('market_drag', 120);
      await page.mouse.up(); await wait();
    }
    const s = await MK();
    report.checks[D.tag].short = s.short;
    if (!s.short.includes(rowIds[3])) fail(`${D.tag}: drag to shortlist: ${JSON.stringify(s.short)}`);
  } else {
    // compact: SHORTLIST from the context menu (no room for a drag strip beside the list)
    await page.evaluate((id) => { const m = __SU.game.menus.mgr.v2ui().screens.market; m.toggleShort(__SU.game.ui.runtime, id, m.rows().find((r) => r.id === id)?.name || ''); }, rowIds[3]);
  }

  // a bid: pick a buyable player, MAKE BID via the keyboard (focus → FIRE → modal → FIRE)
  const pick = await page.evaluate(() => {
    const m = __SU.game.menus.mgr.v2ui().screens.market;
    const r = m.rows().find((x) => x.block == null && !x.free && x.pos !== 'GK' && x.asking > 100000 && x.asking < 1500000);
    if (r) m.select(r.id, { view: 'card' });
    return r ? { id: r.id, name: r.name, asking: r.asking } : null;
  });
  report.checks[D.tag].pick = pick;
  if (!pick) fail(`${D.tag}: no buyable player`);
  await wait();
  await park();
  if (D.tag === 'compact') await snap('card');
  await page.evaluate(() => __SU.game.ui.runtime.focus('card:bid'));
  await key('Enter');
  await snap('market_bidmodal');
  await key('Enter');
  await snap('market_answer', 300);
  report.checks[D.tag].answer = await page.evaluate(() => __SU.game.menus.mgr.card?.msg || '');
  // the counter: raise to it if needed and bid again → fee agreed → phase 2 (terms)
  for (let i = 0; i < 3; i++) {
    if (await rect('card:terms')) break;
    // step the fee up to the seller's counter / asking with the stepper (mouse clicks)
    for (let k = 0; k < 12; k++) { if (!(await rect('card:fee:inc'))) break; await click('card:fee:inc'); }
    if (await rect('card:bid')) { await click('card:bid'); await key('Enter'); }
  }
  await park();
  await snap('card_terms');
  report.checks[D.tag].terms = !!(await rect('card:terms'));
  if (!report.checks[D.tag].terms) fail(`${D.tag}: no phase 2 (terms) after the bids: ${report.checks[D.tag].answer}`);

  // perf: market redraws (forced), CPU ms per redraw
  await page.evaluate(() => { const s = __SU.game.ui.stats; s.redraws0 = s.redraws; s.drawMs0 = s.drawMs; s.maxDrawMs = 0; });
  for (let i = 0; i < 30; i++) { await page.evaluate(() => __SU.game.ui.redraw()); await wait(40); }
  const pf = await page.evaluate(() => { const s = __SU.game.ui.stats; const n = s.redraws - s.redraws0; return { n, avg: n ? (s.drawMs - s.drawMs0) / n : null, max: s.maxDrawMs }; });
  report.perf[D.tag] = pf;
  console.log(D.tag, 'market redraw', JSON.stringify(pf));
  if (!(pf.avg <= 4)) fail(`${D.tag}: market redraw ${pf.avg} ms > 4`);

  // ---- 3 simulated matchdays → OFFERS ----
  await page.evaluate(() => { const ms = __SU.game.menus.mgr; for (let i = 0; i < 3; i++) { ms.simulate(); ms.hub(); } });
  await wait(300);
  if (D.tag === 'full') await click('nav:offers'); else { await click('nav:market'); await click('mtab:offers'); }
  await expect('mgroffers');
  await park();
  await snap('offers_toasts');
  await wait(4300);
  await snap('offers');
  const nOffers = await page.evaluate(() => (__SU.game.menus.mgr.career.mkt?.inbox || []).length);
  report.checks[D.tag].offers = nOffers;
  if (await rect('of:accept')) { await click('of:accept'); await snap('offers_accept'); await key('Escape'); }
  else console.log(D.tag, 'no offers to accept');

  // ---- TRANSFERS ----
  await click(D.tag === 'full' ? 'nav:transfers' : 'mtab:trf');
  await expect('mgrtrf');
  await park();
  await snap('transfers');

  // ---- a legacy screen from the rail (FINANCES), then BACK → the v2 hub ----
  if (D.tag === 'full') await click('nav:finances');
  else { await click('nav:club'); await snap('club_menu'); await key('ArrowDown', 'ArrowDown', 'Enter'); }
  await wait(300);
  const legacy = await screen();
  report.checks[D.tag].legacy = legacy;
  if (await page.evaluate(() => __SU.game.ui.active)) fail(`${D.tag}: legacy ${legacy} shows the v2 UI`);
  await snap('legacy_finances');
  await key('Escape');
  await wait(300);
  await expect('mgrhub');
  await snap('hub_back');

  // ---- the shortlist survives save / load ----
  const persist = await page.evaluate(async () => {
    const ms = __SU.game.menus.mgr, S = await import('/src/game/manager/season.js');
    const before = [...(ms.career.short || [])];
    const back = S.loadCareer(S.serializeCareer(ms.career));
    return { before, after: back ? [...((back.career || back).short || [])] : null };
  });
  report.checks[D.tag].persist = persist;
  if (!persist.after || persist.after.join() !== persist.before.join() || !persist.before.length) fail(`${D.tag}: shortlist save/load ${JSON.stringify(persist)}`);

  if (errs.length) fail(`${D.tag}: page errors ${errs.slice(0, 4).join(' | ')}`);
  report.checks[D.tag].errors = errs;
  await ctx.close();
}

try {
  for (const D of DEVICES) await run(D);
} catch (e) { fail(e.stack || String(e)); }
finally {
  fs.writeFileSync(path.join(out, 'u21-ui-shots.json'), JSON.stringify(report, null, 1));
  await browser.close(); await srv.close();
}
console.log(fails ? `${fails} FAIL` : 'OK');
process.exit(fails ? 1 : 0);
