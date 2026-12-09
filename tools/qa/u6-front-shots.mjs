// u6-front-shots.mjs — U6 FRONT (owner round 6): screenshots + checks of the redesigned SQUAD
// board (drag & drop with the real mouse: a position swap and a substitution, mid-drag with
// the fit colour), the TACTIC per-player orders panel, the TEAM EDITOR importing a saved
// Wikipedia fixture and editing a player, and the BALL PHYSICS screen. Device px into --out.
//
//   node tools/qa/u6-front-shots.mjs [--out docs/tracking/rounds/U6/front] [--w 1920 --h 1080] [--part squad,tactic,editor,ball,pause]
//
// Checks (exit 1 on a failure): no page errors; the mouse drag swaps two starters and brings a
// bench player in; the orders reach the match state (state.inst); the imported team is saved
// and playable; the ball options reach the match (aux bp*).

import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U6/front'));
const W = Number(args.w || 1920), H = Number(args.h || 1080), DPR = Number(args.dpr || 1);
const PARTS = String(args.part || 'squad,tactic,pause,editor,ball').split(',');
const tag = `${W}x${H}${DPR !== 1 ? `@${DPR}` : ''}`;
const srv = await startServer();
const browser = await launchBrowser();
const report = { shots: [], checks: {} };
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };
try {
  const ctxB = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: DPR });
  await ctxB.addInitScript(() => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; });
  const page = await ctxB.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`.slice(0, 200)); });
  // fixture pages for the editor: the browser fetch to the MediaWiki API is answered from tests/fixtures/wiki
  await page.route(/wikipedia\.org\/w\/api\.php/, async (route) => {
    const u = new URL(route.request().url());
    const title = u.searchParams.get('page') || '';
    const lang = u.hostname.split('.')[0];
    // GAME's fixtures (tests/fixtures/wiki) when present, else the invented QA page (tools/qa/fixtures/wiki)
    const want = `${lang}_${title.replace(/[^A-Za-z0-9]+/g, '_')}`.toLowerCase();
    const dirs = ['tests/fixtures/wiki', 'tools/qa/fixtures/wiki'].map((d) => path.join(ROOT, d)).filter((d) => fs.existsSync(d));
    const files = dirs.flatMap((d) => fs.readdirSync(d).map((n) => Object.assign(new String(n), { dir: d }))).map((n) => ({ n: String(n), dir: n.dir }));
    const pick = files.find((x) => x.n.toLowerCase().startsWith(want)) || files.find((x) => x.n.endsWith('.wikitext') || x.n.endsWith('.txt'));
    const dir = pick?.dir, f0 = pick?.n;
    const f = f0;
    if (!f) return route.fulfill({ status: 404, body: '{}' });
    let text = fs.readFileSync(path.join(dir, f), 'utf8');
    if (f.endsWith('.json')) { const j = JSON.parse(text); text = j.parse?.wikitext ?? j.wikitext ?? text; }
    report.checks.fixture = f;
    return route.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ parse: { title, wikitext: text } }) });
  });
  await page.goto(`${srv.url}/index.html?seed=5`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } });
  const step = (n = 2) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); }, n);
  const snap = async (name, n = 2) => {
    await step(n);
    const f = path.join(out, `u6_${name}_${tag}.png`);
    fs.writeFileSync(f, await page.screenshot({ scale: 'device' }));
    report.shots.push(rel(f));
    console.log('shot', rel(f));
  };
  const nav = (...evs) => page.evaluate((evs) => { for (const e of evs) __SU.game.nav(typeof e === 'string' ? { type: e } : e); }, evs);
  /** Layout px (320×256 menu layout) → client px. */
  const client = (lx, ly) => page.evaluate(([lx, ly]) => {
    const L = __SU.layout, d = window.devicePixelRatio || 1, fw = L.fw || 320, fh = L.fh || 256;
    const ox = Math.max(0, (fw - 320) >> 1), oy = Math.max(0, (fh - 256) >> 1);
    return [L.x / d + (ox + lx + 0.5) * (L.w / d) / fw, L.y / d + (oy + ly + 0.5) * (L.h / d) / fh];
  }, [lx, ly]);
  const sqInfo = () => page.evaluate(() => { const s = __SU.game.menus.squad; return { lineup: s.cfg.lineup.slice(), sel: s.sel, tab: s.tab, inst: s.cfg.inst?.slice() }; });
  /** Real mouse drag from layout point a to b; `mid` = a callback while still held over b. */
  async function drag(a, b, mid) {
    const [ax, ay] = await client(...a), [bx, by] = await client(...b);
    await page.mouse.move(ax, ay); await page.mouse.down(); await step(1);
    for (let i = 1; i <= 6; i++) { await page.mouse.move(ax + (bx - ax) * i / 6, ay + (by - ay) * i / 6); await step(1); }
    if (mid) await mid();
    await page.mouse.up(); await step(2);
  }
  const boardPos = () => page.evaluate(async () => {
    const B = await import('/src/game/view/board.js');
    const s = __SU.game.menus.squad, T = __SU.T;
    return B.slotPos((T.formations[s.cfg.form] || T.formations['4-4-2']).slots);
  });

  // ---- SQUAD: board, a drag swap, a drag substitution ----
  if (PARTS.includes('squad') || PARTS.includes('tactic')) {
    await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.openTeams('cpu'); __SU.game.input.keyboard.lastUse = performance.now(); });
    await nav('fire'); await step(50); await nav('fire'); await step(4);
    const flow = await page.evaluate(() => __SU.game.flow());
    if (flow !== 'menu:squad') fail(`squad not open: ${flow}`);
  }
  if (PARTS.includes('squad')) {
    await snap('squad_board');
    const pos = await boardPos();
    const lu0 = (await sqInfo()).lineup;
    // starter 9 (a forward, on the board) dragged onto starter 6 (a midfielder): mid-drag + swap
    await drag([pos[9][0], pos[9][1]], [pos[6][0], pos[6][1]], () => snap('squad_drag_swap', 1));
    const lu1 = (await sqInfo()).lineup;
    if (!(lu1[9] === lu0[6] && lu1[6] === lu0[9])) fail(`mouse swap failed ${lu0} → ${lu1}`);
    report.checks.swap = { before: [lu0[6], lu0[9]], after: [lu1[6], lu1[9]] };
    await snap('squad_after_swap');
    // bench row 2 (list, y 139 + 9·2) dragged onto the board's right back (slot 1): substitution
    await drag([40, 139 + 18 + 3], [pos[1][0], pos[1][1]], () => snap('squad_drag_sub', 1));
    const lu2 = (await sqInfo()).lineup;
    if (lu2[1] === lu1[1]) fail('mouse substitution failed');
    report.checks.sub = { slot: 1, out: lu1[1], in: lu2[1] };
    await snap('squad_after_sub');
    // keyboard equivalent: FIRE picks row 10, ▲ targets row 9 (preview), FIRE drops
    await nav('down'); await nav(...Array(10).fill('down'));
    await page.evaluate(() => { __SU.game.menus.squad.sel = 10; });
    await nav('fire', 'up');
    await snap('squad_keyboard_pick');
    await nav('fire');
    const lu3 = (await sqInfo()).lineup;
    if (!(lu3[9] === lu2[10] && lu3[10] === lu2[9])) fail('keyboard swap failed');
  }
  // ---- TACTIC: a player's orders ----
  if (PARTS.includes('tactic')) {
    await nav('tabNext'); await step(2);
    await snap('tactic_team');
    const pos = await boardPos();
    // tap the right back's shirt → his orders; change MOVEMENT and PRESSING
    const [cx, cy] = await client(pos[1][0], pos[1][1]);
    await page.mouse.click(cx, cy); await step(2);
    await page.evaluate(() => { __SU.game.input.keyboard.lastUse = performance.now(); });
    await nav('down', 'right', 'right', 'down', 'right');
    await snap('tactic_orders');
    const inf = await sqInfo();
    report.checks.inst = inf.inst;
    if (!inf.inst || !inf.inst[1]) fail(`orders not set: ${JSON.stringify(inf.inst)}`);
  }
  // ---- PAUSE: start the match, then a substitution by drag & drop in the pause ----
  if (PARTS.includes('pause')) {
    if (!(await page.evaluate(() => __SU.game.flow())).startsWith('menu:squad')) {
      await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.openTeams('cpu'); });
      await nav('fire'); await step(50); await nav('fire'); await step(4);
    }
    const insts = await page.evaluate(() => __SU.game.menus.squad.cfg.inst.slice());
    await nav('pause');
    await page.waitForFunction(() => __SU.game.match(), null, { timeout: 30000, polling: 50 });
    const st0 = await page.evaluate(() => { const s = __SU.game.match().state; return { inst: s.inst ? Array.from(s.inst[0]) : null, nums: s.players.slice(0, 11).map((p) => p.num) }; });
    report.checks.matchInst = { picked: insts, state: st0.inst };
    if (st0.inst && JSON.stringify(st0.inst) !== JSON.stringify(insts)) fail(`state.inst ${st0.inst} != picked ${insts}`);
    await page.evaluate(() => __SU.loop.stepN(600));
    await nav('pause'); await step(2);
    await nav('down', 'fire', 'tabNext'); await step(2);
    await page.evaluate(() => { __SU.game.input.keyboard.lastUse = performance.now(); });
    await snap('pause_squad');
    const pos = await boardPos();
    await drag([40, 139 + 9 * 3 + 3], [pos[7][0], pos[7][1]], () => snap('pause_drag_sub', 1));
    await snap('pause_after_sub');
    const ch = await page.evaluate(() => __SU.game.menus.squad.cfg.changes.slice());
    await nav('pause'); await step(40);
    await snap('pause_sub_waiting', 1);
    // U6-fix: subs wait for the next dead ball (GAME D-U6-fix-game-3): step until it is made (≤ 3 min of play)
    const waited = await page.evaluate(() => { const s = __SU.game.match().state; let n = 0; while (!(s.aux.subs0 > 0) && n < 10800 && s.phase !== 'end') { __SU.loop.stepN(30); n += 30; } return n; });
    report.checks.pauseSubWaitTicks = waited;
    const st1 = await page.evaluate(() => { const s = __SU.game.match().state; return { nums: s.players.slice(0, 11).map((p) => p.num), subs0: s.aux.subs0 }; });
    report.checks.pauseSub = { changes: ch, before: st0.nums, after: st1.nums, subs0: st1.subs0 };
    if (!ch.length || ch[0].kind !== 'sub') fail(`no sub recorded ${JSON.stringify(ch)}`);
    else if (st1.nums[7] !== ch[0].in) fail(`sub not applied in the sim: slot 7 = ${st1.nums[7]}, want ${ch[0].in}`);
    await snap('pause_sub_notice', 1);
  }
  // ---- BALL PHYSICS (OPTIONS) ----
  if (PARTS.includes('ball')) {
    await page.evaluate(() => { const g = __SU.game; if (g.match()) g.actions('mainMenu'); });
    await page.waitForFunction(() => __SU.game.flow().startsWith('menu:'), null, { timeout: 30000, polling: 50 });
    await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.go('options'); __SU.game.input.keyboard.lastUse = performance.now(); });
    const idx = await page.evaluate(() => __SU.game.menus.items().findIndex((i) => i.label === 'BALL PHYSICS'));
    if (idx < 0) fail('no BALL PHYSICS row in OPTIONS');
    await page.evaluate((i) => { __SU.game.menus.sel = i; }, idx);
    await snap('options');
    await nav('fire', 'right', 'right', 'right', 'right', 'down', 'right', 'right', 'right', 'down', 'down', 'left', 'left');
    await snap('ball_physics');
    const bo = await page.evaluate(() => ({ menu: { ...__SU.game.menus.ballOpts }, saved: localStorage.getItem('su.ballOpts') }));
    report.checks.ballOpts = bo;
    if (!(bo.menu.speed > 1 && bo.menu.gravity > 1)) fail(`ball options not changed ${JSON.stringify(bo)}`);
    await page.evaluate(async () => { await __SU.game.startMatch({ home: 'BRA', away: 'ARG' }); });
    const aux = await page.evaluate(() => { const a = __SU.game.match().state.aux; return { bpSpeed: a.bpSpeed, bpGrav: a.bpGrav, bpRoll: a.bpRoll }; });
    report.checks.ballAux = aux;
    if (aux.bpSpeed !== bo.menu.speed || aux.bpGrav !== bo.menu.gravity) fail(`match aux ${JSON.stringify(aux)} != ${JSON.stringify(bo.menu)}`);
    await page.evaluate(() => { __SU.game.actions('mainMenu'); localStorage.removeItem('su.ballOpts'); });
    await page.waitForFunction(() => __SU.game.flow().startsWith('menu:'), null, { timeout: 30000, polling: 50 });
  }
  // ---- TEAM EDITOR: import a saved Wikipedia page (fixture), edit a player, save, play it ----
  if (PARTS.includes('editor')) {
    await page.evaluate(() => { if (__SU.game.match()) __SU.game.actions('mainMenu'); });
    await page.waitForFunction(() => __SU.game.flow().startsWith('menu:'), null, { timeout: 30000, polling: 50 });
    await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.go('editor'); __SU.game.input.keyboard.lastUse = performance.now(); });
    await snap('editor_list');
    const url = String(args.url || 'https://en.wikipedia.org/wiki/2026_Testland_Cup_squads');
    await nav('fire');
    await nav({ type: 'paste', text: url });
    await page.waitForFunction(() => { const e = __SU.game.menus.editor; return e && !e.imp.busy && (e.mode === 'edit' || e.mode === 'pick' || /FAIL|NO |NOT /.test(e.status)); }, null, { timeout: 20000, polling: 100 });
    let mode = await page.evaluate(() => ({ mode: __SU.game.menus.editor.mode, status: __SU.game.menus.editor.status, n: __SU.game.menus.editor.imp.squads.length }));
    report.checks.import = mode;
    if (mode.mode === 'pick') {
      await page.evaluate((want) => { const e = __SU.game.menus.editor; const i = e.imp.squads.findIndex((t) => new RegExp(want, 'i').test(t.heading)); e.imp.sel = Math.max(0, i); }, String(args.squad || 'Exampleland'));
      await snap('editor_pick');
      await nav('fire');
      mode = await page.evaluate(() => ({ mode: __SU.game.menus.editor.mode, status: __SU.game.menus.editor.status }));
    }
    if (mode.mode !== 'edit') fail(`import did not reach the editor: ${JSON.stringify(mode)}`);
    else {
      await snap('editor_imported');
      // edit player 2: name via typing, then +2 speed; team name
      await nav('down', 'fire', 'down', 'fire');
      await page.evaluate(() => { const e = __SU.game.menus.editor; e.handle({ type: 'char', ch: 'X' }); });
      await nav('fire', 'down', 'down', 'down', 'down', 'down', 'right', 'right');
      await snap('editor_edit_player');
      const before = await page.evaluate(() => { const e = __SU.game.menus.editor; return { p: { ...e.team.players[1] }, code: e.team.code }; });
      await nav('pause'); await step(4);
      await snap('editor_saved');
      const saved = await page.evaluate(() => { const a = JSON.parse(localStorage.getItem('su.customTeams') || '[]'); return { n: a.length, name: a[0]?.name, players: a[0]?.players?.length, p1: a[0]?.players?.[1], codes: __SU.game.menus.ts && __SU.teams ? null : null }; });
      report.checks.saved = { ...saved, edited: before.p };
      if (!saved.n) fail('custom team not saved');
      // the custom team in CHOOSE TEAMS, then a friendly vs CPU
      const code = await page.evaluate(() => { const g = __SU.game; g.menus.go('play'); g.menus.openTeams('cpu'); const L = g.menus.ts; const list = __SU.game.menus; return null; });
      const ok = await page.evaluate(async () => {
        const g = __SU.game, m = g.menus;
        m.go('play'); m.openTeams('cpu');
        // walk left until the custom team (last in the list) is shown
        m.handle({ type: 'left' });
        return m.figures.map((f) => ({ code: f.team?.code, custom: !!f.team?.custom, n: f.team?.players?.length }));
      });
      report.checks.teamSelect = ok;
      await snap('teams_custom', 4);
      if (!ok[0]?.custom) fail(`custom team not in CHOOSE TEAMS: ${JSON.stringify(ok)}`);
      const m0 = await page.evaluate(async (code) => { await __SU.game.startMatch({ home: code, away: 'ARG' }); __SU.loop.stepN(300); const s = __SU.game.match().state; return { home: __SU.game.match().setup.teams[0].code, phase: s.phase, score: [s.score?.[0], s.score?.[1]] }; }, ok[0].code);
      report.checks.customMatch = m0;
      if (m0.home !== ok[0].code) fail(`custom match not started ${JSON.stringify(m0)}`);
      await snap('custom_match', 2);
    }
  }
  report.errors = errs;
  if (errs.length) fail(`page errors: ${errs.slice(0, 3).join(' | ')}`);
} finally {
  fs.writeFileSync(path.join(out, `u6-front-shots_${tag}.json`), JSON.stringify(report, null, 2));
  await browser.close(); srv.close();
}
console.log(fails ? `FAILED (${fails})` : 'OK');
process.exit(fails ? 1 : 0);
