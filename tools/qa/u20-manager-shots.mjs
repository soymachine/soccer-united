// u20-manager-shots.mjs — U20 M4 (MANAGER: the transfer market): screenshots of the market screens in
// the real game (headless Chromium, fixed seed), device px into --out, plus a report json.
//
//   node tools/qa/u20-manager-shots.mjs [--out docs/tracking/rounds/U20/M4] [--w 960 --h 768] [--club eng-leeds]
//
// Flow: PLAY → MANAGER → NEW CAREER (an English first-division club) → hub (summer window open) →
// TRANSFER MARKET (list, filters) → PLAYER CARD → a low bid (counter) → the counter (fee agreed) →
// TERMS (a low offer refused, then agreed: deal done) → a loan in → CONTRACTS: TRANSFER LIST /
// LOAN LIST toggles → matchdays until a CPU bid → OFFERS (ask for more, accept) → TRANSFERS →
// FINANCES → hub with the window closed → free agents → 2/3 of the season: the red expiry warning →
// season end → NEXT SEASON: the CONTRACTS ENDING confirmation → LET THEM GO → report → season-2
// hub and TRANSFERS (the CPU summer opening) → the save reloads identically.
// Checks (exit 1): no page errors; each deal reaches the career (squad, ledger, news); the saved
// career is v3 packed and reloads into the same JSON.

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U20/M4'));
const W = Number(args.w || 960), H = Number(args.h || 768);
const CLUB = args.club || 'eng-leeds';
const srv = await startServer();
const browser = await launchBrowser();
const report = { club: CLUB, shots: [], checks: {} };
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
    const f = path.join(out, `u20_m4_${name}.png`);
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
  const msg = () => page.evaluate(() => __SU.game.menus.mgr.card?.msg || '');
  const toHub = async () => { await page.evaluate(() => __SU.game.menus.mgr.hub()); await step(4); };

  // ---- a new career (fixed seed) ----
  await page.evaluate(() => { __SU.game.menus.go('play'); });
  await fireItem('MANAGER');
  if (!(await waitFor(() => !!__SU.game.menus.mgr.world))) fail('manager data did not load');
  await waitFor(() => __SU.game.menus.items().some((it) => it.label === 'NEW CAREER'));
  await page.evaluate((club) => { const d = Date.now; Date.now = () => 1700000000000; try { __SU.game.menus.mgr.startCareer(club); } finally { Date.now = d; } }, CLUB);
  await step(6);
  await expect('mgrhub');
  report.checks.career = await page.evaluate(() => { const cr = __SU.game.menus.mgr.career; return { seed: cr.seed, club: cr.user.club, v: cr.v, mkt: !!cr.mkt, data: !!__SU.game.menus.mgr.world.data }; });
  if (!report.checks.career.data) fail('the career world has no data: no market');
  await snap('hub_window_open', 4);

  // ---- TRANSFER MARKET: list, filters ----
  await fireItem('TRANSFER MARKET');
  await expect('mgrmarket');
  await snap('market', 4);
  // POS MF, AGE U24, SORT POT (▲▼ to the cell, ◀▶ to change it)
  await page.evaluate(() => { __SU.game.menus.mgr.mk.sel = 0; });
  await nav('right', 'right', 'right');              // POS: MF
  await nav('down', 'right', 'right');               // AGE: U24
  await nav('down', 'down', 'down', 'down', 'right');   // SORT: POT
  await snap('market_filters', 4);
  report.checks.filters = await page.evaluate(() => { const ms = __SU.game.menus.mgr; const r = ms.mkSearch(); return { mk: { ...ms.mk }, total: r.total, first: r.rows[0] }; });
  if (report.checks.filters.first?.pos !== 'MF' || report.checks.filters.first?.age > 23) fail(`filters ${JSON.stringify(report.checks.filters)}`);

  // ---- a loan in (first: the purchase uses most of the budget) ----
  const lp = await page.evaluate(async () => {
    const MK = await import('/src/game/manager/market.js');
    const ms = __SU.game.menus.mgr; Object.assign(ms.mk, { pos: 0, age: 2, league: 0, ovr: 0, price: 0, sort: 1, page: 0 }); ms.mkMemo = null;
    for (let pg = 0; pg < 30; pg++) {
      ms.mk.page = pg; const r = ms.mkSearch();
      const x = r.rows.find((y) => y.loanable && !y.free && !y.foreign && MK.talkState(ms.career, ms.world, y.id).block.loan == null);
      if (x) return x;
    }
    return null;
  });
  report.checks.loanPick = lp;
  if (!lp) fail('no loanable player');
  else {
    await page.evaluate((id) => __SU.game.menus.mgr.openCard(id), lp.id); await step(4);
    await selItem('ASK FOR A LOAN');
    await snap('card_loan', 4);
    await nav('fire'); await step(4);
    const lm = await msg();
    report.checks.loan = lm;
    if (!/LOAN AGREED/.test(lm)) fail(`loan: ${lm}`);
    await snap('loan_done', 2);
  }
  // ---- a purchase: the first buyable outfield player of the default list (best first) ----
  await page.evaluate(() => __SU.game.menus.mgr.openMarket()); await step(4);
  await page.evaluate(() => { Object.assign(__SU.game.menus.mgr.mk, { pos: 0, age: 0, league: 0, ovr: 0, price: 6, sort: 0, page: 0, sel: 6 }); });
  const pick = await page.evaluate(() => {
    const ms = __SU.game.menus.mgr;
    for (let pg = 0; pg < 40; pg++) {
      ms.mk.page = pg; const r = ms.mkSearch();
      const i = r.rows.findIndex((x) => x.block == null && !x.free && x.pos !== 'GK' && !x.foreign && x.asking > 100000);
      if (i >= 0) { ms.mk.sel = 6 + i; return { i, page: pg, row: r.rows[i], total: r.total }; }
    }
    return { i: -1 };
  });
  report.checks.pick = pick;
  if (pick.i < 0) fail('no buyable player in the BUDGET list');
  await snap('market_budget', 4);
  await nav('fire'); await step(4);
  await expect('mgrcard');
  await snap('card', 4);
  // a bid between min and asking → the club's counter
  const st = await page.evaluate(async (id) => { const T = await import('/src/game/manager/transfer.js'); const ms = __SU.game.menus.mgr; return T.sellerStance(ms.career, ms.world, id); }, pick.row.id);
  await page.evaluate((fee) => { __SU.game.menus.mgr.card.fee = fee; }, Math.round((st.min + 5000) / 5000) * 5000);
  await fireItem('MAKE THE BID');
  const m1 = await msg();
  report.checks.counter = m1;
  if (!/THEY WANT/.test(m1)) fail(`counter: ${m1}`);
  await selItem('MAKE THE BID');
  await snap('card_counter', 2);
  await nav('fire'); await step(4);            // the counter, accepted
  const m2 = await msg();
  report.checks.agreed = m2;
  if (!/FEE AGREED/.test(m2)) fail(`fee: ${m2}`);
  await snap('card_terms', 4);
  // a low wage → refused / counter
  await page.evaluate(() => { const o = __SU.game.menus.mgr.card; o.wage = Math.round(o.wage * 0.6 / 10) * 10; o.bonus = 0; });
  await fireItem('OFFER TERMS');
  const m3 = await msg();
  report.checks.termsLow = m3;
  if (!/REFUSED|CLOSE/.test(m3)) fail(`low terms: ${m3}`);
  await snap('terms_refused', 2);
  // his asking terms → done
  const before = await page.evaluate(() => { const ms = __SU.game.menus.mgr; return { n: ms.world.squadOf(ms.career.user.club).length, bal: ms.career.fin.bal }; });
  await page.evaluate(async () => {
    const T = await import('/src/game/manager/transfer.js'); const ms = __SU.game.menus.mgr, o = ms.card, cr = ms.career;
    o.wage = T.termsNeed(cr, ms.world, o.id, cr.user.club, o.years); o.bonus = T.signOnAsk(cr, ms.world, o.id, cr.user.club, o.years);
  });
  await fireItem('OFFER TERMS');
  const done = await page.evaluate((id) => { const ms = __SU.game.menus.mgr, cr = ms.career; return { msg: ms.card?.msg, club: ms.world.playerById.get(id)?.club, n: ms.world.squadOf(cr.user.club).length, bal: cr.fin.bal, trf: cr.fin.season.trf, news: cr.news[0].t }; }, pick.row.id);
  report.checks.deal = { before, done };
  if (!/DEAL DONE/.test(done.msg || '') || done.club !== CLUB || done.n !== before.n + 1 || !(done.trf < 0)) fail(`deal ${JSON.stringify(done)}`);
  await snap('deal_done', 2);

  await toHub();

  // ---- CONTRACTS: TRANSFER LIST / LOAN LIST ----
  await fireItem('CONTRACTS');
  await expect('mgrcontracts');
  const sq = await page.evaluate(async () => {
    const T = await import('/src/game/manager/transfer.js'); const ms = __SU.game.menus.mgr, cr = ms.career, w = ms.world;
    const LINE = { GK: 0, DF: 1, MF: 2, FW: 3 };
    const list = w.squadOf(cr.user.club).slice().sort((a, b) => LINE[a.pos] - LINE[b.pos] || b.ovr - a.ovr || (a.id < b.id ? -1 : 1));
    const cand = list.map((p, i) => ({ id: p.id, i, role: T.roleOf(w, cr.user.club, p.id), loan: !!p.loan, pos: p.pos })).filter((x) => x.role !== 'key' && !x.loan && x.pos !== 'GK');
    return cand.slice(0, 5);
  });
  // list four players, loan-list one
  for (const [k, x] of sq.entries()) {
    await page.evaluate((i) => { __SU.game.menus.mgr.cSel = i; }, x.i);
    await nav('fire'); await step(2);
    await fireItem(k < 4 ? 'TRANSFER LIST' : 'LOAN LIST');
    if (k === 0) await snap('contracts_player_listed', 2);
    await nav('back'); await step(2);
  }
  await snap('contracts_tags', 4);
  report.checks.listed = await page.evaluate(() => ({ ...__SU.game.menus.mgr.career.mkt.listed }));
  await toHub();

  // ---- matchdays in the summer window until a CPU bid comes ----
  for (let i = 0; i < 4; i++) {
    const n = await page.evaluate(() => __SU.game.menus.mgr.career.mkt.inbox.length);
    if (n >= 2) break;
    await page.evaluate(() => __SU.game.menus.mgr.simulate()); await step(2);
  }
  await toHub();
  await snap('hub_offers', 4);
  await fireItem('OFFERS');
  await expect('mgroffers');
  const inbox = await page.evaluate(() => __SU.game.menus.mgr.career.mkt.inbox.map((b) => ({ ...b })));
  report.checks.inbox = inbox;
  if (!inbox.length) fail('no CPU bid for the listed players');
  await snap('offers', 4);
  const fi = inbox.findIndex((b) => !b.loan);
  if (fi >= 0) {
    await page.evaluate((i) => { __SU.game.menus.mgr.oSel = i; }, fi);
    await step(2);
    if (await selItem('ASK FOR MORE') >= 0) { await nav('fire'); await step(2); await snap('offers_counter', 2); }
    const ib = await page.evaluate(() => { const ms = __SU.game.menus.mgr; return { n: ms.career.mkt.inbox.length, sel: ms.oSel, b: ms.career.mkt.inbox[ms.oSel] }; });
    report.checks.afterCounter = ib;
    if (ib.b && !ib.b.loan) {
      const b0 = await page.evaluate(() => { const ms = __SU.game.menus.mgr, cr = ms.career; return { n: ms.world.squadOf(cr.user.club).length, trf: cr.fin.season.trf }; });
      await fireItem('ACCEPT');
      const b1 = await page.evaluate((id) => { const ms = __SU.game.menus.mgr, cr = ms.career; return { n: ms.world.squadOf(cr.user.club).length, trf: cr.fin.season.trf, club: ms.world.playerById.get(id)?.club, msg: ms.oMsg?.[0] }; }, ib.b.id);
      report.checks.sale = { b0, b1, bid: ib.b };
      if (b1.n !== b0.n - 1 || b1.trf !== b0.trf + ib.b.fee || b1.club !== ib.b.from) fail(`sale ${JSON.stringify({ b0, b1 })}`);
      await snap('offers_sold', 2);
    }
  }
  await toHub();

  // ---- TRANSFERS, FINANCES ----
  await fireItem('TRANSFERS');
  await expect('mgrtrf');
  await snap('transfers', 4);
  await nav('down'); await snap('transfers_your_league', 2);
  await toHub();
  await fireItem('FINANCES');
  await expect('mgrfin');
  const fin = await page.evaluate(() => { const S = __SU.game.menus.mgr.career.fin.season; return { ...S, ok: S.in - S.out === S.gate + S.tv + S.prize + S.comm + S.wages + (S.trf || 0) + S.other }; });
  report.checks.finance = fin;
  if (!fin.ok) fail('finance rows do not add up');
  await snap('finances', 4);
  await toHub();

  // ---- the window closes; free agents ----
  await page.evaluate(async () => { const T = await import('/src/game/manager/transfer.js'); const ms = __SU.game.menus.mgr; for (let i = 0; i < 8 && T.windowAt(ms.career).open; i++) ms.simulate(); ms.hub(); });
  await step(4);
  report.checks.closed = await page.evaluate(async () => { const T = await import('/src/game/manager/transfer.js'); const cr = __SU.game.menus.mgr.career; return { week: cr.week, win: T.windowAt(cr), news: cr.news.slice(0, 12).map((n) => n.t).filter((t) => /WINDOW/.test(t)) }; });
  if (report.checks.closed.win.open) fail('the window is still open');
  await snap('hub_window_closed', 4);
  await fireItem('TRANSFER MARKET');
  await page.evaluate(() => { Object.assign(__SU.game.menus.mgr.mk, { pos: 0, age: 0, league: 1, ovr: 0, price: 0, sort: 0, page: 0, sel: 2 }); });
  await snap('market_free_agents', 4);
  report.checks.free = await page.evaluate(() => { const r = __SU.game.menus.mgr.mkSearch(); return { total: r.total, first: r.rows[0] }; });
  if (report.checks.free.total) {
    await page.evaluate((id) => __SU.game.menus.mgr.openCard(id), report.checks.free.first.id); await step(4);
    await snap('card_free_agent', 4);
  }
  await page.evaluate(() => { const ms = __SU.game.menus.mgr; Object.assign(ms.mk, { league: 0 }); });
  // a closed-window card: buying is blocked
  const shutId = await page.evaluate(() => { const ms = __SU.game.menus.mgr; ms.mkMemo = null; const r = ms.mkSearch(); return r.rows.find((x) => !x.free)?.id; });
  if (shutId) await page.evaluate((id) => __SU.game.menus.mgr.openCard(id), shutId);
  await step(4);
  if (await screen() === 'mgrcard') await snap('card_window_closed', 4);
  await toHub();

  // ---- 2/3 of the season: the expiry warning ----
  await page.evaluate(() => { const ms = __SU.game.menus.mgr; for (let i = 0; i < 60 && !ms.career.finished && !ms.expiryWarning(); i++) { ms.simulate(); if (ms.career.board.conf < 50) ms.career.board.conf = 50; } ms.hub(); });
  await step(4);
  const warn = await page.evaluate(() => { const ms = __SU.game.menus.mgr; return { n: ms.expiryWarning(), md: ms.career.md, item: __SU.game.menus.items().find((it) => it.warn)?.label }; });
  report.checks.warning = warn;
  if (!warn.n || !warn.item) fail(`no expiry warning ${JSON.stringify(warn)}`);
  await snap('hub_expiry_warning', 4);
  await fireItem(warn.item || 'CONTRACTS');
  await expect('mgrcontracts');
  await snap('contracts_expiring', 4);
  await toHub();

  // ---- season end → NEXT SEASON → the confirmation ----
  await page.evaluate(() => { const ms = __SU.game.menus.mgr; while (!ms.career.finished) { ms.simulate(); if (ms.career.board.conf < 50) ms.career.board.conf = 50; } ms.hub(); });
  await step(4);
  if (await page.evaluate(() => !!__SU.game.menus.mgr.career.board.sacked)) fail('sacked in season 1');
  await snap('hub_season_over', 4);
  await fireItem('NEXT SEASON');
  await expect('mgrleave');
  const leaving = await page.evaluate(async () => { const S = await import('/src/game/manager/season.js'); const ms = __SU.game.menus.mgr; return S.expiringPlayers(ms.career, ms.world).map((p) => p.id); });
  report.checks.leaving = leaving;
  await snap('next_season_confirm', 4);
  await fireItem('LET THEM GO');
  await expect('mgrreport');
  const s2 = await page.evaluate(() => { const ms = __SU.game.menus.mgr, cr = ms.career; return { year: cr.year, left: cr.report.left, retired: cr.report.retired, opening: cr.mkt.tx.length, last: cr.mkt.last, inbox: cr.mkt.inbox.length }; });
  report.checks.season2 = s2;
  for (const id of leaving) if (!s2.left.includes(id) && !s2.retired.includes(id)) fail(`${id} did not leave`);
  if (!(s2.opening > 100) || s2.last !== 0) fail(`summer opening ${JSON.stringify(s2)}`);
  await snap('preseason_report', 4);
  await fireItem('CONTINUE');
  await expect('mgrhub');
  await snap('hub_season2', 4);
  await fireItem('TRANSFERS');
  await snap('transfers_season2', 4);
  await toHub();

  // ---- U20 M4-R: pre-Bosman retention — out-of-contract players cost their last club's fee ----
  await fireItem('TRANSFER MARKET');
  await page.evaluate(() => { const ms = __SU.game.menus.mgr; ms.mkMemo = null; Object.assign(ms.mk, { pos: 0, age: 0, league: 1, ovr: 0, price: 0, sort: 0, page: 0 }); });
  const ret = await page.evaluate(() => {
    const ms = __SU.game.menus.mgr, r = ms.mkSearch(), i = r.rows.findIndex((x) => x.retained);
    if (i >= 0) ms.mk.sel = 6 + i;   // the selected row's line names the fee and the club
    return { total: r.total, retained: r.rows.filter((x) => x.retained).length, row: r.rows[i] || null };
  });
  report.checks.retained = ret;
  if (!ret.row) fail(`no retained free agent on the first page ${JSON.stringify(ret)}`);
  await snap('market_retained', 4);
  if (ret.row) {
    await page.evaluate((id) => __SU.game.menus.mgr.openCard(id), ret.row.id); await step(4);
    await snap('card_retained', 4);
  }
  await toHub();

  // ---- the save reloads (IndexedDB, v3 packed) ----
  await page.waitForTimeout(400);
  const live = await page.evaluate(async () => { const S = await import('/src/game/manager/season.js'); const s = S.serializeCareer(__SU.game.menus.mgr.career); return { s, raw: JSON.stringify(__SU.game.menus.mgr.career).length }; });
  await page.evaluate(() => { __SU.game.menus.mgr.career = null; __SU.game.menus.go('play'); });
  await fireItem('MANAGER');
  await waitFor(() => __SU.game.menus.items().some((it) => it.label === 'CONTINUE CAREER'));
  await fireItem('CONTINUE CAREER');
  const back = await page.evaluate(async () => { const S = await import('/src/game/manager/season.js'); const ms = __SU.game.menus.mgr; return { json: S.serializeCareer(ms.career), y: ms.world.year, data: !!ms.world.data }; });
  const o = JSON.parse(live.s);
  report.checks.reload = { same: back.json === live.s, v: o.v, packed: o.pk === 1, size: live.s.length, raw: live.raw, data: back.data };
  if (back.json !== live.s || o.v !== 3 || o.pk !== 1 || !back.data) fail(`reload ${JSON.stringify(report.checks.reload)}`);
  report.checks.errors = errs;
  if (errs.length) fail(`page errors: ${errs.slice(0, 3).join(' | ')}`);
} catch (e) {
  fail(e.stack || String(e));
} finally {
  await browser.close();
  srv.close?.();
}
fs.writeFileSync(path.join(out, 'u20_m4_report.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ fails, checks: Object.keys(report.checks) }, null, 2));
process.exit(fails ? 1 : 0);
