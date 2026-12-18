// u21-squad-shots.mjs — U21 S: screenshots of the v2 SQUAD / TACTIC screen in the real game,
// driven with the real mouse / keyboard / touch (Playwright).
//
//   node tools/qa/u21-squad-shots.mjs [--out docs/tracking/rounds/U21/S] [--only full|compact] [--club eng-leeds]
//
// Two devices: full = 1280×720 dpr 2 (UI 640×360, saved at CSS size) and compact = 844×390 dpr 3
// (UI 633×292, the 480×270 layout, saved at device size).
// Flow A (friendly): PLAY → 1P vs CPU → SQUAD (v2) → a drag onto the board in progress → a bench
//   drag → context menu → TACTIC / ROLES / ORDERS pages → PLAY → the match → PAUSE → TACTICS.
// Flow B (manager, 1990–91 rules): new career → PLAY MATCH → SQUAD (COND / FORM) → PLAY → PAUSE →
//   TACTICS (SUBS LEFT 2/2) → two substitutions → a third refused (red drop target + toast).
// Checks (exit 1): no page errors; the v2 screen is active; the moves reach the legacy state.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U21/S'));
const CLUB = args.club || 'eng-leeds';
const DEVICES = [
  { tag: 'full', vp: { width: 1280, height: 720 }, dpr: 2, scale: 'css' },
  { tag: 'compact', vp: { width: 844, height: 390 }, dpr: 3, scale: 'device', hasTouch: true },
].filter((d) => !args.only || d.tag === args.only);
const srv = await startServer();
const browser = await launchBrowser();
const report = { shots: [], checks: {} };
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };

async function session(D, flow) {
  const ctx = await browser.newContext({ viewport: D.vp, deviceScaleFactor: D.dpr, hasTouch: !!D.hasTouch });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(`console: ${m.text()}`.slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=7`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { try { localStorage.clear(); indexedDB.deleteDatabase('su-manager'); } catch { /* */ } });
  const wait = (ms = 160) => page.waitForTimeout(ms);
  const snap = async (name, ms = 220) => {
    await wait(ms);
    const f = path.join(out, `s_${D.tag}_${name}.png`);
    fs.writeFileSync(f, await page.screenshot({ scale: D.scale }));
    report.shots.push(rel(f));
    console.log('shot', rel(f));
  };
  const flowId = () => page.evaluate(() => __SU.game.flow());
  const lay = await page.evaluate(() => ({ ...__SU.game.ui.layout }));
  const css = (ux, uy) => [(ux * lay.s + lay.x + lay.s / 2) / lay.dpr, (uy * lay.s + lay.y + lay.s / 2) / lay.dpr];
  const rect = (id) => page.evaluate((id) => { const r = __SU.game.ui.runtime?.rect(id); return r ? { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1 } : null; }, id);
  const centre = async (id, fx = 0.5, fy = 0.5) => {
    const r = await rect(id);
    if (!r) { fail(`${D.tag}/${flow}: no region ${id}`); return null; }
    return css(Math.round(r.x0 + (r.x1 - r.x0) * fx), Math.round(r.y0 + (r.y1 - r.y0) * fy));
  };
  const click = async (id, opts = {}) => { const p = await centre(id, opts.fx, opts.fy); if (p) await page.mouse.click(p[0], p[1], opts.button ? { button: opts.button } : {}); await wait(); return p; };
  const tap = async (id) => { const p = await centre(id); if (p) await page.touchscreen.tap(p[0], p[1]); await wait(); return p; };
  const park = async () => {
    for (const [x, y] of [[lay.uw >> 1, lay.uh - 4], [3, 3], [lay.uw - 3, lay.uh >> 1]]) {
      const p = css(x, y); await page.mouse.move(p[0], p[1]); await wait(60);
      if (!(await page.evaluate(() => __SU.game.ui.runtime?.hoverId ?? null))) return;
    }
  };
  const key = async (...ks) => { for (const k of ks) { await page.keyboard.press(k); await wait(60); } await wait(); };
  /** Start a mouse drag from region a, end over region b (button still down: in progress). */
  const dragTo = async (a, b, fa = [0.5, 0.5], fb = [0.5, 0.5]) => {
    const p = await centre(a, ...fa), q = await centre(b, ...fb);
    if (!p || !q) return false;
    await page.mouse.move(p[0], p[1]); await page.mouse.down(); await wait(60);
    for (let i = 1; i <= 6; i++) { await page.mouse.move(p[0] + ((q[0] - p[0]) * i) / 6, p[1] + ((q[1] - p[1]) * i) / 6); await wait(40); }
    return true;
  };
  const S = () => page.evaluate(() => {
    const sq = __SU.game.menus.squad, v = __SU.game.menus.squadV2;
    const rows = []; for (let r = 0; r < sq.ops.squadRows(); r++) rows.push(sq.ops.playerAtRow(r)?.num);
    const gk = rows.map((n, r) => sq.ops.playerAtRow(r)?.pos === 'GK');
    const lock = rows.map((n, r) => sq.ops.lockOf(sq.ops.playerAtRow(r)) || null);
    return { rows, gk, lock, page: v?.page, subsLeft: sq.ops.subsLeft(), active: __SU.game.ui.active, screen: __SU.game.menus.screen, toasts: (__SU.game.ui.runtime?.toasts || []).map((t) => JSON.stringify(t.lines)) };
  });
  const isV2 = async (where) => {
    const s = await S();
    if (s.screen !== 'squad' || !s.active) fail(`${D.tag}/${flow}: ${where}: not the v2 squad (${s.screen}, v2 ${s.active})`);
    return s;
  };
  const pauseTactics = async () => {
    await page.waitForFunction(() => { const s = __SU.game.match()?.state; return s && s.phase === 'play' && s.phaseT > 1; }, null, { timeout: 30000 });
    await page.evaluate(() => __SU.game.nav({ type: 'pause' }));
    await page.waitForFunction(() => __SU.game.flow() === 'match:pause', null, { timeout: 10000 });
    await page.evaluate(() => { const m = __SU.game.menus, i = m.items().findIndex((it) => it.label.startsWith('TACTICS')); m.sel = i; __SU.game.nav({ type: 'fire' }); });
    await page.waitForFunction(() => __SU.game.menus.screen === 'squad', null, { timeout: 10000 });
    await wait(300);
  };
  return { page, ctx, errs, wait, snap, flowId, css, rect, centre, click, tap, park, key, dragTo, S, isV2, pauseTactics };
}

async function friendly(D) {
  const T = await session(D, 'friendly');
  const { page, wait, snap, click, tap, park, key, dragTo, S, isV2 } = T;
  // title → PLAY → teams (1P vs CPU): P1 picks, the CPU picks, kick-off → SQUAD
  await page.evaluate(() => __SU.game.menus.go('play'));
  await wait(200);
  await page.keyboard.press('Enter'); await wait(400);
  await click('tm:ready:0'); await wait(1200);
  await click('tm:ready:1');
  await page.waitForFunction(() => __SU.game.flow() === 'menu:squad', null, { timeout: 15000 });
  await wait(300);
  const s0 = await isV2('pre-match');
  await park();
  await snap('pre');
  // keyboard focus ring: down twice in the list
  if (D.tag === 'full') { await key('Tab', 'ArrowDown', 'ArrowDown'); await snap('pre_keys'); }
  // a drag onto the board in progress: list row 3 → token of row 5
  const r3 = s0.rows[3], r5 = s0.rows[5], b0 = s0.rows[s0.rows.findIndex((n, r) => r >= 11 && !s0.gk[r])];   // an outfield sub
  if (D.tag === 'full') {
    if (await dragTo(`sq:r:${r3}`, `sq:t:${r5}`, [0.3, 0.5])) await snap('drag_board', 120);
    await page.mouse.up(); await wait();
    const s1 = await S();
    if (s1.rows[3] !== r5 || s1.rows[5] !== r3) fail(`full/friendly: swap did not land (${s1.rows.slice(0, 11)})`);
    await snap('after_swap', 100);
    // a bench drag: bench card → the token of row 9
    if (await dragTo(`sq:b:${b0}`, `sq:t:${s1.rows[9]}`)) await snap('drag_bench', 120);
    await page.mouse.up(); await wait();
    const s2 = await S();
    if (s2.rows[9] !== b0) fail(`full/friendly: bench drag did not land (${s2.rows[9]} vs ${b0})`);
    await park();
    // the context menu on a token
    await click(`sq:t:${s2.rows[6]}`, { button: 'right' });
    await snap('ctx');
    await key('Escape');
  } else {
    // touch: tap a bench card twice (armed), then tap a token → the sub; then a touch drag shot
    await tap('sq:sub:card').catch(() => {});
    await tap(`sq:b:${b0}`); await tap(`sq:b:${b0}`);
    await snap('armed');
    await tap(`sq:t:${s0.rows[9]}`);
    const s2 = await S();
    if (s2.rows[9] !== b0) fail(`compact/friendly: tap-tap sub did not land (${s2.rows[9]} vs ${b0})`);
    await snap('after_sub');
    if (await dragTo(`sq:t:${s2.rows[3]}`, `sq:t:${s2.rows[5]}`)) await snap('drag_board', 120);
    await page.mouse.up(); await wait();
    await click(`sq:t:${s2.rows[6]}`, { button: 'right' });
    await snap('ctx');
    await key('Escape');
  }
  // pages
  for (const pg of ['tactic', 'roles', 'orders']) {
    await click(`sq:pg:${pg}`); await park();
    const s = await S();
    if (s.page !== pg) fail(`${D.tag}/friendly: page ${pg} → ${s.page}`);
    await snap(pg);
  }
  if (D.tag === 'full') { await key('PageDown'); await snap('orders_pagekeys'); }
  await click('sq:pg:squad');
  // PLAY → the match → PAUSE → TACTICS
  await click('sq:play');
  await page.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
  await T.pauseTactics();
  await isV2('pause');
  await click('sq:pg:squad');   // the pause opens on TACTIC (legacy rule)
  await park();
  await snap('pause');
  report.checks[`${D.tag}/friendly`] = { errors: T.errs };
  if (T.errs.length) fail(`${D.tag}/friendly: page errors ${T.errs.join(' | ')}`);
  await T.ctx.close();
}

async function manager(D) {
  const T = await session(D, 'manager');
  const { page, wait, snap, click, park, dragTo, S, isV2 } = T;
  await page.evaluate(() => { __SU.game.menus.go('play'); const its = __SU.game.menus.items(); __SU.game.menus.sel = its.findIndex((it) => it.label.startsWith('MANAGER')); });
  await page.evaluate(() => __SU.game.nav({ type: 'fire' }));
  await page.waitForFunction(() => !!__SU.game.menus.mgr.world && __SU.game.menus.items().some((it) => it.label === 'NEW CAREER'), null, { timeout: 30000 });
  await page.evaluate((club) => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.menus.mgr.startCareer(club); } finally { Date.now = d; } }, CLUB);
  await wait(400);
  await click('hub:play');
  await page.waitForFunction(() => __SU.game.menus.screen === 'squad', null, { timeout: 10000 });
  await wait(300);
  await isV2('manager pre-match');
  await park();
  await snap('mgr_pre');
  await click('sq:play');
  await page.waitForFunction(() => __SU.game.flow() === 'match:play', null, { timeout: 20000 });
  const rs = await page.evaluate(() => __SU.game.match().state.aux.rSubs);
  report.checks[`${D.tag}/manager`] = { rSubs: rs };
  if (rs !== 2) fail(`${D.tag}/manager: 1990–91 match rules: rSubs ${rs} (want 2)`);
  await T.pauseTactics();
  let s = await isV2('manager pause');
  if (s.subsLeft !== 2) fail(`${D.tag}/manager: SUBS LEFT ${s.subsLeft} in the pause (want 2)`);
  await park();
  await snap('mgr_pause_tactic');
  await click('sq:pg:squad');
  await park();
  await snap('mgr_pause');
  // two substitutions (bench → rows 10, 9), then a third refused
  /** The list row of a player when it is on screen (full), else his bench card (compact). */
  const from = async (n) => ((await T.rect(`sq:r:${n}`)) ? `sq:r:${n}` : `sq:b:${n}`);
  const outf = s.rows.map((n, r) => r).filter((r) => r >= 11 && !s.gk[r]);   // outfield bench rows
  for (const [b, r] of [[outf[0], 10], [outf[1], 9]]) {
    const n = s.rows[b];
    s = await S();
    if (await dragTo(await from(n), `sq:t:${s.rows[r]}`, [0.3, 0.5])) { await page.mouse.up(); await wait(); }
  }
  s = await S();
  if (s.subsLeft !== 0) fail(`${D.tag}/manager: subs left after two subs ${s.subsLeft}`);
  await park();
  await snap('mgr_pause_nosubs');
  const third = s.rows[s.rows.map((n, r) => r).filter((r) => r >= 11 && !s.gk[r] && !s.lock[r])[0]], target = s.rows[8];
  if (await dragTo(await from(third), `sq:t:${target}`, [0.3, 0.5])) await snap('mgr_refused_drag', 120);
  await page.mouse.up(); await wait(80);
  const s2 = await S();
  if (s2.rows[8] !== target) fail(`${D.tag}/manager: the refused sub went through`);
  if (!s2.toasts.some((t) => /NO SUBSTITUTIONS LEFT/.test(t))) fail(`${D.tag}/manager: no refusal toast (${s2.toasts})`);
  await park();
  await snap('mgr_refused_toast', 60);
  report.checks[`${D.tag}/manager`].errors = T.errs;
  if (T.errs.length) fail(`${D.tag}/manager: page errors ${T.errs.join(' | ')}`);
  await T.ctx.close();
}

try {
  for (const D of DEVICES) { await friendly(D); await manager(D); }
} catch (e) { fail(`exception: ${e.stack || e}`); }
await browser.close(); await srv.close();
fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify(report, null, 2));
console.log(fails ? `${fails} FAIL` : 'OK', `${report.shots.length} shots`);
process.exit(fails ? 1 : 0);
