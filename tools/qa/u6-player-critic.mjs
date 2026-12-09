// u6-player-critic.mjs — U6/player-critic: owner items from the player's seat.
//   --part pass   REAL keyboard play (real rAF loop): whenever P1's player has the ball he passes,
//                 cycling TAP / STRONG (hold) / LOB-GESTURE (hold + opposite) / B (Z lob) toward a
//                 team-mate. Per human kick: intended receiver (kick ev.to), ctrl after the kick
//                 tick, who gains the ball next, and any AI (ctrl<0) team-0 kick within 1.5 s that
//                 goes back toward the passer ("return pass").
//   node tools/qa/u6-player-critic.mjs --part pass [--secs 150] [--out docs/tracking/rounds/U6/player-critic]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U6/player-critic'));
const part = String(args.part || 'pass');
const srv = await startServer(); const browser = await launchBrowser();
const R = { part, date: new Date().toISOString(), errors: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  if (part === 'pass') {
    const SECS = Number(args.secs || 150);
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    page.on('pageerror', (e) => R.errors.push(e.message));
    await page.goto(`${srv.url}/index.html?seed=${args.seed || 7}&go=match&home=BRA&away=ARG${args.q ? '&' + args.q : ''}`);
    await page.waitForFunction(() => window.__SU?.game?.match?.()?.state?.phase === 'play', null, { timeout: 60000, polling: 100 });
    await page.evaluate(() => {
      const m = __SU.game.match(), st = m.state, orig = m.step.bind(m);
      window.__K = []; window.__G = []; window.__T = 0;
      let lastOwner = -1;
      m.step = (...a) => {
        const c0 = st.ctrlOf[0];
        const ctrlBefore = st.players.map((p) => p.ctrl);
        const ev = orig(...a);
        window.__T = st.tick;
        for (const e of ev) if (e.kind === 'kick') window.__K.push({ tick: st.tick, by: e.by, team: e.team, type: e.type, to: e.to, power: e.power, humanKick: ctrlBefore[e.by] >= 0, c0, c1: st.ctrlOf[0], bx: st.ball.x, by_: st.ball.y, px: st.players[e.by].x, py: st.players[e.by].y, vx: st.ball.vx, vy: st.ball.vy, vz: st.ball.vz });
        const o = st.ball.owner;
        if (o !== lastOwner && o >= 0) window.__G.push({ tick: st.tick, who: o, team: st.players[o].team, ctrl: st.players[o].ctrl, c0: st.ctrlOf[0] });
        lastOwner = o;
        return ev;
      };
    });
    const snap = () => page.evaluate(() => {
      const st = __SU.game.match().state, b = st.ball, c = st.ctrlOf[0], p = c >= 0 ? st.players[c] : null;
      const mates = [];
      for (let j = 1; j < 11; j++) { const q = st.players[j]; if (j === c || q.sentOff) continue; mates.push([j, q.x, q.y]); }
      return { tick: st.tick, phase: st.phase, half: st.half, ctrl: c, px: p?.x, py: p?.y, owner: b.owner, bx: b.x, by: b.y, mates };
    });
    const down = new Set();
    const setKeys = async (want) => { for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) { if (want.has(k) && !down.has(k)) { await page.keyboard.down(k); down.add(k); } else if (!want.has(k) && down.has(k)) { await page.keyboard.up(k); down.delete(k); } } };
    const dirKeys = (dx, dy) => { const w = new Set(), a = Math.hypot(dx, dy) || 1; if (dx / a > 0.38) w.add('ArrowRight'); if (dx / a < -0.38) w.add('ArrowLeft'); if (dy / a > 0.38) w.add('ArrowDown'); if (dy / a < -0.38) w.add('ArrowUp'); return w; };
    const opp = (w) => { const o = new Set(); for (const k of w) o.add({ ArrowUp: 'ArrowDown', ArrowDown: 'ArrowUp', ArrowLeft: 'ArrowRight', ArrowRight: 'ArrowLeft' }[k]); return o; };
    const TYPES = String(args.types || 'tap,strong,lobg,b').split(',');
    const tries = []; let k = 0; const t0 = Date.now(); let shotN = 0;
    while (Date.now() - t0 < SECS * 1000) {
      const s = await snap();
      if (s.phase === 'halftime') { await page.evaluate(() => __SU.game.actions('continue')); continue; }
      if (s.phase === 'end') break;
      if (s.ctrl < 0) { await setKeys(new Set()); await sleep(50); continue; }
      if (s.owner === s.ctrl && s.phase === 'play') {
        const type = TYPES[k % TYPES.length]; k++;
        // pick a mate: tap → nearest 8..25 m; strong/lob → 14..35 m
        const [lo, hi] = type === 'tap' ? [6, 25] : [12, 35];
        const cand = s.mates.map(([j, x, y]) => [j, x - s.px, y - s.py, Math.hypot(x - s.px, y - s.py)]).filter((m) => m[3] >= lo && m[3] <= hi);
        if (!cand.length) { await setKeys(dirKeys(0, s.half ? 1 : -1)); await sleep(80); k--; continue; }
        const m = cand[(k * 7) % cand.length];
        const w = dirKeys(m[1], m[2]);
        await setKeys(w); await sleep(70);
        const tk0 = await page.evaluate(() => window.__T);
        if (type === 'tap') { await page.keyboard.down('Space'); await sleep(55); await page.keyboard.up('Space'); }
        else if (type === 'strong') { await page.keyboard.down('Space'); await sleep(260); await page.keyboard.up('Space'); }
        else if (type === 'lobg') { await page.keyboard.down('Space'); await sleep(240); await page.keyboard.up('Space'); await setKeys(opp(w)); await sleep(120); }
        else if (type === 'b') { await page.keyboard.down('KeyZ'); await sleep(60); await page.keyboard.up('KeyZ'); }
        await setKeys(new Set());
        tries.push({ type, aimed: m[0], dist: +m[3].toFixed(1), tk0 });
        // let the ball travel: steer the (new) controlled player toward the ball
        const tEnd = Date.now() + 1600;
        while (Date.now() < tEnd) { const q = await snap(); if (q.ctrl >= 0 && q.owner !== q.ctrl) await setKeys(dirKeys(q.bx - q.px, q.by - q.py)); else await setKeys(new Set()); await sleep(60); }
        await setKeys(new Set());
        if (shotN < 6) { await page.screenshot({ path: path.join(out, `pass${args.tag || ""}_${String(shotN++).padStart(2, '0')}.png`) }); }
        continue;
      }
      // no ball: chase it; tap fire if far to switch, hold to tackle when close and opponent has it
      await setKeys(dirKeys(s.bx - s.px, s.by - s.py));
      const d = Math.hypot(s.bx - s.px, s.by - s.py);
      const oppHas = s.owner >= 11;
      if (oppHas && d < 2.5 && Math.random() < 0.3) { await page.keyboard.down('Space'); await sleep(260); await page.keyboard.up('Space'); }
      else if (oppHas && d > 15 && Math.random() < 0.1) { await page.keyboard.down('Space'); await sleep(50); await page.keyboard.up('Space'); }
      await sleep(60);
    }
    await setKeys(new Set());
    const K = await page.evaluate(() => window.__K), G = await page.evaluate(() => window.__G);
    // per human team-0 kick: analysis
    const hk = K.filter((e) => e.team === 0 && e.humanKick);
    const rows = hk.map((e) => {
      const nextG = G.find((g) => g.tick > e.tick);
      const aiKick = K.find((x) => x.tick > e.tick && x.tick <= e.tick + 90 && x.team === 0 && !x.humanKick);
      let returnPass = false;
      if (aiKick) { const dx = e.px - aiKick.bx, dy = e.py - aiKick.by_; returnPass = (aiKick.vx * dx + aiKick.vy * dy) > 0; }
      return { tick: e.tick, type: e.type, power: e.power, to: e.to, ctrlAfter: e.c1, switched: e.to >= 0 && e.c1 === e.to, gain: nextG ? { who: nextG.who, team: nextG.team, ctrl: nextG.ctrl, dt: nextG.tick - e.tick } : null, aiKick: aiKick ? { by: aiKick.by, type: aiKick.type, dt: aiKick.tick - e.tick, towardPasser: returnPass } : null };
    });
    const withTo = rows.filter((r) => r.to >= 0);
    const ownGain = rows.filter((r) => r.gain && r.gain.team === 0 && r.gain.dt < 180);
    R.tries = tries; R.rows = rows;
    const byType = {}; for (const r of rows) { const t = (byType[r.type] ||= { n: 0, withTo: 0, switched: 0, aiKickAfter: 0, aiReturn: 0, ownGainUnctrl: 0 }); t.n++; if (r.to >= 0) t.withTo++; if (r.switched) t.switched++; if (r.aiKick) t.aiKickAfter++; if (r.aiKick?.towardPasser) t.aiReturn++; if (r.gain && r.gain.team === 0 && r.gain.dt < 180 && r.gain.ctrl < 0) t.ownGainUnctrl++; }
    R.sum = {
      attempts: tries.length, attemptsByType: Object.fromEntries(TYPES.map((t) => [t, tries.filter((x) => x.type === t).length])),
      humanKicks: rows.length, withReceiver: withTo.length, switchedAtKick: withTo.filter((r) => r.switched).length,
      ownTeamGains: ownGain.length, ownGainByUncontrolled: ownGain.filter((r) => r.gain.ctrl < 0).length,
      ownGainByIntended: ownGain.filter((r) => r.gain.who === r.to).length,
      aiKickWithin1_5s: rows.filter((r) => r.aiKick).length, aiReturnTowardPasser: rows.filter((r) => r.aiKick?.towardPasser).length,
      byType,
    };
    console.log(JSON.stringify({ errors: R.errors.length, sum: R.sum }, null, 1));
  }
  // --part strips: CPU v CPU in the real page (hold mode, farthest zoom), home 4-2-3-1 with an
  // instruction on its FBs (slots 1,4) or AM (slot 8); per variant: mean in-possession depth of the
  // instructed slots, share ≥ 8 m ahead of the ball, and frames when home attacks (ball in opp half).
  if (part === 'strips') {
    const HOLD = () => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; };
    const VARS = { base: [null, []], 'FB.overlap': [1, [1, 4]], 'FB.stayback': [2, [1, 4]], 'AM.behind': [1, [8]], 'AM.between': [2, [8]] };
    const seeds = String(args.seeds || '5').split(',').map(Number);
    R.vars = {};
    for (const [name, [mv, slots0]] of Object.entries(VARS)) {
      for (const seed of seeds) {
        const ctxB = await browser.newContext({ viewport: { width: 1280, height: 720 } });
        await ctxB.addInitScript(HOLD);
        const page = await ctxB.newPage(); page.on('pageerror', (e) => R.errors.push(e.message));
        await page.goto(`${srv.url}/index.html?seed=${seed}&go=play&zoom=-9`);
        await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
        const inst = Array(11).fill(0); for (const k of slots0) inst[k] = mv;
        await page.evaluate(async ({ inst, mv }) => { await __SU.game.startMatch({ formations: ['4-2-3-1', '4-4-2'], ...(mv ? { insts: [inst, null] } : {}) }); }, { inst, mv });
        const slots = name === 'base' ? (args.baseSlots ? String(args.baseSlots).split(',').map(Number) : [1, 4, 8]) : slots0;
        const frames = [];
        const res = await page.evaluate(async ({ slots, TICKS }) => {
          const C = await import('/src/game/common.js'); const P = await import('/src/game/pitch.js');
          const m = __SU.game.match(), st = m.state;
          C.setControl(st, 0, -1);
          const acc = {}; for (const k of slots) acc[k] = { n: 0, depth: 0, ahead: 0, rb: 0, rcb: 0 };
          let poss = -1, n = 0;
          const out = { instState: Array.from(st.inst[0]), form: st.form?.[0] };
          for (let t = 0; t < TICKS; t++) {
            if (st.phase === 'halftime') __SU.game.actions('continue');
            if (st.ctrlOf[0] >= 0) C.setControl(st, 0, -1);
            __SU.loop.stepN(1);
            if (st.phase !== 'play') continue;
            const b = st.ball; if (b.owner >= 0) poss = st.players[b.owner].team;
            if (poss !== 0) continue;
            const own = C.ownGoalY(0, st.half) === 0, L = P.LENGTH, dep = (y) => (own ? y : L - y);
            for (const k of slots) { const p = st.players[k]; if (p.sentOff) continue; const a = acc[k]; a.n++; a.depth += dep(p.y); a.rb += dep(p.y) - dep(b.y); a.rcb += dep(p.y) - (dep(st.players[2].y) + dep(st.players[3].y)) / 2; if (dep(p.y) >= dep(b.y) + 8) a.ahead++; }
            n++;
          }
          out.slots = Object.fromEntries(Object.entries(acc).map(([k, a]) => [k, { depthIn: +(a.depth / Math.max(1, a.n)).toFixed(1), aheadPct: +(100 * a.ahead / Math.max(1, a.n)).toFixed(1), vsBall: +(a.rb / Math.max(1, a.n)).toFixed(1), vsCB: +(a.rcb / Math.max(1, a.n)).toFixed(1) }]));
          out.possTicks = n;
          return out;
        }, { slots, TICKS: Number(args.ticks || 5400) });
        R.vars[`${name}@${seed}`] = res;
        // frames: continue the match and grab 4 frames when home has the ball in the opp half
        if (seed === seeds[0]) {
          for (let tries = 0; tries < 200 && frames.length < 4; tries++) {
            const ok = await page.evaluate(async () => {
              const C = await import('/src/game/common.js'); const P = await import('/src/game/pitch.js');
              const st = __SU.game.match().state;
              for (let t = 0; t < 120; t++) { if (st.phase === 'halftime') __SU.game.actions('continue'); if (st.ctrlOf[0] >= 0) C.setControl(st, 0, -1); __SU.loop.stepN(1); }
              const b = st.ball; if (st.phase !== 'play' || b.owner < 0 || st.players[b.owner].team !== 0) return false;
              const own = C.ownGoalY(0, st.half) === 0, dep = own ? b.y : P.LENGTH - b.y;
              if (dep < P.LENGTH * 0.55) return false;
              __SU.scene.render(1, 0); return true;
            });
            if (ok) { const f = path.join(out, `strip_${name.replace('.', '_')}_${frames.length}.png`); fs.writeFileSync(f, await page.screenshot()); frames.push(f); }
          }
        }
        R.vars[`${name}@${seed}`].frames = frames.map((f) => path.relative(ROOT, f));
        console.log(name, seed, JSON.stringify(res.slots), res.possTicks, frames.length);
        await ctxB.close();
      }
    }
  }
  // --part editor: TEAM EDITOR with the REAL keyboard (Enter / arrows / typing), the MediaWiki API
  // answered from tests/fixtures/wiki (1986 squads), pick a squad, save, then a friendly vs CPU;
  // then --online: two pages on the local broker, the host picks the custom team, both play.
  if (part === 'editor') {
    const { spawn } = await import('node:child_process');
    const { freePort } = await import('./lib/harness.mjs');
    const FIX = path.join(ROOT, 'tests/fixtures/wiki', String(args.fixture || 'en-1986-fifa-world-cup-squads.json'));
    const route = async (page, log) => page.route(/wikipedia\.org\/w\/api\.php/, async (r) => {
      log.push(r.request().url());
      const body = fs.readFileSync(FIX, 'utf8');
      return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body });
    });
    const flow = (p) => p.evaluate(() => __SU.game.flow());
    const key = async (p, k, n = 1) => { for (let i = 0; i < n; i++) { await p.keyboard.press(k); await sleep(90); } };
    const shot = async (p, n) => { const f = path.join(out, `ed_${n}.png`); await p.screenshot({ path: f }); return f; };
    const ctxH = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const H = await ctxH.newPage(); H.on('pageerror', (e) => R.errors.push('H ' + e.message));
    H.on('console', (m) => { if (m.type() === 'error') R.errors.push('H console ' + m.text().slice(0, 160)); });
    const apiLog = []; await route(H, apiLog);
    const bport = await freePort();
    const broker = spawn(process.execPath, [path.join(ROOT, 'server/broker.mjs'), '--port', String(bport)], { cwd: ROOT, stdio: 'ignore' });
    await sleep(600);
    const bq = `broker=${encodeURIComponent(`ws://127.0.0.1:${bport}/peerjs?key=peerjs`)}`;
    try {
      await H.goto(`${srv.url}/index.html?seed=3&${bq}`);
      await H.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
      await H.evaluate(() => localStorage.clear());
      await key(H, 'Enter'); await sleep(300);
      const items = await H.evaluate(() => __SU.game.menus.items().map((i) => i.label));
      R.playMenu = items;
      const ei = items.findIndex((l) => /EDITOR/.test(l));
      await key(H, 'ArrowDown', ei); await key(H, 'Enter'); await sleep(300);
      R.editorFlow = await flow(H); await shot(H, '01_list');
      // list row 0 should be IMPORT (Wikipedia): Enter, type the URL with the real keyboard, Enter
      await key(H, 'Enter'); await sleep(200); await shot(H, '02_import');
      await H.keyboard.type('https://en.wikipedia.org/wiki/1986_FIFA_World_Cup_squads', { delay: 15 });
      await shot(H, '03_typed');
      await key(H, 'Enter');
      await H.waitForFunction(() => { const e = __SU.game.menus.editor; return e && !e.imp.busy && (e.mode === 'edit' || e.mode === 'pick' || /FAIL|NO |NOT /.test(e.status)); }, null, { timeout: 20000, polling: 100 }).catch(() => {});
      R.afterFetch = await H.evaluate(() => { const e = __SU.game.menus.editor; return { mode: e.mode, status: e.status, squads: e.imp.squads.map((s) => s.heading).slice(0, 40), n: e.imp.squads.length }; });
      await shot(H, '04_pick');
      if (R.afterFetch.mode === 'pick') {
        // choose Argentina: first squad heading is Argentina in the 1986 page
        const ai = R.afterFetch.squads.findIndex((h) => /Argentina/i.test(h));
        await key(H, 'ArrowDown', Math.max(0, ai)); await key(H, 'Enter'); await sleep(400);
      }
      R.edit = await H.evaluate(() => { const e = __SU.game.menus.editor, t = e.team; return t ? { mode: e.mode, name: t.name, code: t.code, form: t.formation, kit: t.kit, n: t.players.length, players: t.players.slice(0, 23).map((p) => [p.num, p.name, p.short, p.pos, p.attr ? Object.values(p.attr).join('') : '']) } : { mode: e.mode, status: e.status }; });
      await shot(H, '05_edit');
      // save: Esc → action row? try P (pause key) as the front QA did, then confirm
      await key(H, 'KeyP'); await sleep(300); await shot(H, '06_after_save');
      R.saved = await H.evaluate(() => { const a = JSON.parse(localStorage.getItem('su.customTeams') || '[]'); return a.map((t) => ({ code: t.code, name: t.name, n: t.players.length })); });
      R.afterEscFlow = await flow(H); R.afterEscStatus = await H.evaluate(() => __SU.game.menus.editor?.status);
      R.apiCalls = apiLog;
      if (args.online) {
        if (!R.saved.length) { await H.evaluate(() => { __SU.game.menus.editor.handle({ type: 'pause' }); }); await sleep(300); R.saved = await H.evaluate(() => JSON.parse(localStorage.getItem('su.customTeams') || '[]').map((t) => ({ code: t.code, name: t.name, n: t.players.length }))); }
        // back to title, then PLAY → CREATE ROOM with the keyboard
        await H.goto(`${srv.url}/index.html?seed=3&${bq}`);
        await H.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
        await key(H, 'Enter'); await sleep(300);
        const it2 = await H.evaluate(() => __SU.game.menus.items().map((i) => i.label));
        const ci = it2.findIndex((l) => /CREATE/.test(l)), ji = it2.findIndex((l) => /JOIN/.test(l));
        await key(H, 'ArrowDown', ci); await key(H, 'Enter');
        let code = ''; for (let i = 0; i < 100 && !code; i++) { code = await H.evaluate(() => __SU.game.menus.room?.code || ''); await sleep(100); }
        R.roomCode = code;
        const ctxG = await browser.newContext({ viewport: { width: 1280, height: 720 } });
        const G = await ctxG.newPage(); G.on('pageerror', (e) => R.errors.push('G ' + e.message));
        await G.goto(`${srv.url}/index.html?seed=4&${bq}`);
        await G.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
        await G.evaluate(() => localStorage.clear());
        await key(G, 'Enter'); await sleep(300); await key(G, 'ArrowDown', ji); await key(G, 'Enter'); await sleep(300);
        await G.keyboard.type(code.toLowerCase(), { delay: 60 }); await key(G, 'Enter');
        await G.waitForFunction(() => /menu:teams/.test(__SU.game.flow()), null, { timeout: 20000 }).catch(() => {});
        await H.waitForFunction(() => /menu:teams/.test(__SU.game.flow()), null, { timeout: 5000 }).catch(() => {});
        R.teamsFlow = [await flow(H), await flow(G)];
        // host: Left until the custom team is the home pick
        let pick = null;
        for (let i = 0; i < (args.shipped ? 0 : 80); i++) { pick = await H.evaluate(() => __SU.game.figReq?.map((f) => ({ code: f.team.code, custom: !!f.team.custom }))); if (pick?.[0]?.custom) break; await key(H, 'ArrowLeft'); }
        R.hostPick = pick; await shot(H, '10_online_teams'); await shot(G, '11_guest_teams');
        const nets = [];
        await key(H, 'Enter'); await sleep(300); await key(H, 'Enter');
        // squad / tactic screens may follow: press P (play) until the match runs
        await sleep(Number(args.waitStart ?? 3000));
        R.flowAfterEnter = [await flow(H), await flow(G)];
        if (!args.noP) for (let i = 0; i < 10; i++) { const f = await flow(H); if (/match/.test(f)) break; await key(H, 'KeyP'); await sleep(400); }
        await H.waitForFunction(() => /match:play/.test(__SU.game.flow()), null, { timeout: 20000 }).catch(() => {});
        await G.waitForFunction(() => /match:play/.test(__SU.game.flow()), null, { timeout: 20000 }).catch(() => {});
        R.matchFlow = [await flow(H), await flow(G)];
        await sleep(4000);
        const tm = (p) => p.evaluate(() => { const m = __SU.game.match(); const s = m?.state; return { t0: m?.setup?.teams?.[0]?.code, name0: m?.setup?.teams?.[0]?.name, names: s?.players.slice(0, 11).map((p) => p.name || p.num), tick: s?.tick, score: s?.score?.slice(), desync: m?.net?.desyncs ?? m?.desyncs ?? null }; });
        R.online = { host: await tm(H), guest: await tm(G) };
        await shot(H, '12_online_host'); await shot(G, '13_online_guest');
        // guest plays 8 s with the keyboard
        for (let i = 0; i < 40; i++) { await G.keyboard.down(['ArrowUp', 'ArrowLeft', 'ArrowRight', 'ArrowDown'][i % 4]); await sleep(150); await G.keyboard.up(['ArrowUp', 'ArrowLeft', 'ArrowRight', 'ArrowDown'][i % 4]); if (i % 5 === 0) await key(G, 'Space'); }
        R.online2 = { host: await tm(H), guest: await tm(G) };
        // compare positions at a common tick: read both states' hash if exposed
        R.hash = await Promise.all([H, G].map((p) => p.evaluate(async () => { const S = await import('/src/game/state.js'); const m = __SU.game.match(); return { tick: m.state.tick, hash: S.hashState ? S.hashState(m.state) : null }; }).catch((e) => String(e))));
        await ctxG.close();
      }
    } finally { broker.kill(); }
    console.log(JSON.stringify(R, null, 1).slice(0, 6000));
  }
  // --part squad: SQUAD screen with REAL touch drags (CDP touch → pointer events, hasTouch) and the
  // keyboard pick/move/drop; then the pause: keyboard subs until the limit, and the sim lineup.
  if (part === 'squad') {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, hasTouch: true });
    const page = await ctx.newPage(); page.on('pageerror', (e) => R.errors.push(e.message));
    const flow = () => page.evaluate(() => __SU.game.flow());
    const key = async (k, n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press(k); await sleep(110); } };
    const shot = async (n) => { const f = path.join(out, `sq_${n}.png`); await page.screenshot({ path: f }); return f; };
    await page.goto(`${srv.url}/index.html?seed=9`);
    await page.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
    await page.evaluate(() => localStorage.clear());
    await key('Enter'); await sleep(200); await key('Enter'); await sleep(400);   // PLAY → VS CPU → teams
    R.f1 = await flow();
    for (let i = 0; i < 4 && !/squad/.test(await flow()); i++) { await key('Enter'); await sleep(500); }
    R.f2 = await flow();
    const client = (lx, ly) => page.evaluate(([lx, ly]) => {
      const L = __SU.layout, d = window.devicePixelRatio || 1, fw = L.fw || 320, fh = L.fh || 256;
      const ox = Math.max(0, (fw - 320) >> 1), oy = Math.max(0, (fh - 256) >> 1);
      return [L.x / d + (ox + lx + 0.5) * (L.w / d) / fw, L.y / d + (oy + ly + 0.5) * (L.h / d) / fh];
    }, [lx, ly]);
    const boardPos = () => page.evaluate(async () => { const B = await import('/src/game/view/board.js'); const s = __SU.game.menus.squad, T = __SU.T; return B.slotPos((T.formations[s.cfg.form] || T.formations['4-4-2']).slots); });
    const lineup = () => page.evaluate(() => __SU.game.menus.squad.cfg.lineup.slice());
    const cdp = await ctx.newCDPSession(page);
    const touch = async (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
    async function tdrag(a, b, name) {
      const [ax, ay] = await client(...a), [bx, by] = await client(...b);
      await touch('touchStart', ax, ay); await sleep(120);
      for (let i = 1; i <= 8; i++) { await touch('touchMove', ax + (bx - ax) * i / 8, ay + (by - ay) * i / 8); await sleep(40); }
      await sleep(150); if (name) await shot(name);
      await touch('touchEnd', bx, by); await sleep(300);
    }
    await shot('01_board');
    const pos = await boardPos();
    const l0 = await lineup();
    await tdrag(pos[10], pos[5], '02_touch_drag_swap');
    const l1 = await lineup();
    R.touchSwap = { before: [l0[5], l0[10]], after: [l1[5], l1[10]], ok: l1[5] === l0[10] && l1[10] === l0[5] };
    // bench: list rows — find bench row y from the layout: first bench row after "BENCH" header (front: y 139 + 9·k)
    await tdrag([40, 139 + 9 * 1 + 3], pos[2], '03_touch_drag_sub');
    const l2 = await lineup();
    R.touchSub = { before: l1[2], after: l2[2], ok: l2[2] !== l1[2] };
    await shot('04_after');
    // keyboard: Up to the top, Down 3 (row 3), Enter pick, Down 4 (row 7), Enter drop
    await key('ArrowUp', 25); await key('ArrowDown', 3); await key('Enter'); await key('ArrowDown', 4); await shot('05_kb_moving'); await key('Enter');
    const l3 = await lineup();
    R.kbSwap = { before: [l2[3], l2[7]], after: [l3[3], l3[7]], ok: l3[3] === l2[7] && l3[7] === l2[3] };
    // play with P, into the match
    await key('KeyP'); await sleep(500);
    for (let i = 0; i < 6 && !/match/.test(await flow()); i++) { await key('KeyP'); await sleep(500); }
    await page.waitForFunction(() => __SU.game.match()?.state?.phase === 'play', null, { timeout: 30000 }).catch(() => {});
    R.matchNums0 = await page.evaluate(() => __SU.game.match().state.players.slice(0, 11).map((p) => p.num));
    R.lineupPicked = l3;
    await sleep(4000);
    // pause → TACTICS row → SQUAD tab; keyboard subs: bench row k onto starter row k+1, repeat 6 times
    const subs = [];
    for (let n = 0; n < 6; n++) {
      await key('Escape'); await sleep(300);
      const items = await page.evaluate(() => __SU.game.menus.items?.().map((i) => i.label) || []);
      const ti = items.findIndex((l) => /TACTIC|SQUAD/.test(l));
      await key('ArrowDown', Math.max(0, ti)); await key('Enter'); await sleep(300);
      // to SQUAD tab
      for (let t = 0; t < 3; t++) { const tab = await page.evaluate(() => __SU.game.menus.squad?.tab); if (tab === 'squad' || tab === 0) break; await key('KeyQ'); }
      const info = await page.evaluate(() => { const s = __SU.game.menus.squad; return { tab: s.tab, sel: s.sel, left: s.cfg.subs?.left, max: s.cfg.subs?.max, lineup: s.cfg.lineup.slice(), bench: s.cfg.bench?.slice?.() }; });
      // select bench row 11 + n (bench rows follow 11 starters), pick, Up to starter row 1 + n, drop
      await key('ArrowUp', 30); await key('ArrowDown', 11 + (n % 5)); await key('Enter'); await key('ArrowUp', 11 + (n % 5) - (1 + n)); 
      if (n === 0 || n === 5) await shot(`06_pause_moving_${n}`);
      await key('Enter'); await sleep(200);
      const after = await page.evaluate(() => { const s = __SU.game.menus.squad; return { left: s.cfg.subs?.left, lineup: s.cfg.lineup.slice(), changes: s.cfg.changes?.length, status: s.flashText ?? s.msg ?? null }; });
      if (n === 5) await shot('07_pause_6th');
      // resume: Escape back to the pause menu, then resume
      if (args.commitP) { await key('KeyP'); await sleep(300); }
      for (let i = 0; i < 4 && !/match:play/.test(await flow()); i++) { await key('Escape'); await sleep(250); if (/pause/.test(await flow())) { await key('Enter'); await sleep(200); } }
      // resume needs the first row: ensure
      await sleep(1500);
      const nums = await page.evaluate(() => __SU.game.match().state.players.slice(0, 11).map((p) => p.num));
      subs.push({ n, info: { tab: info.tab, left: info.left, max: info.max }, after, flow: await flow(), simNums: nums });
    }
    R.subs = subs.map((x) => ({ n: x.n, leftBefore: x.info.left, leftAfter: x.after.left, status: x.after.status, picked: x.after.lineup.join(','), sim: x.simNums.join(','), flow: x.flow }));
    await shot('08_after_subs');
    console.log(JSON.stringify(R, null, 1).slice(0, 8000));
  }
  if (part === 'ball') {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); page.on('pageerror', (e) => R.errors.push(e.message));
    const key = async (k, n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.press(k); await sleep(110); } };
    await page.goto(`${srv.url}/index.html?seed=9`); await page.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
    await page.evaluate(() => localStorage.clear());
    await key('Enter'); await sleep(200);
    const items = await page.evaluate(() => __SU.game.menus.items().map((i) => i.label));
    await key('ArrowDown', items.findIndex((l) => /OPTIONS/.test(l))); await key('Enter'); await sleep(200);
    const o2 = await page.evaluate(() => __SU.game.menus.items().map((i) => i.label));
    R.optionsRows = o2;
    const bi = o2.findIndex((l) => /BALL/.test(l));
    await key('ArrowDown', bi); await key('Enter'); await sleep(200);
    await page.screenshot({ path: path.join(out, 'ball_00_default.png') });
    await key('ArrowRight', 6); await key('ArrowDown'); await key('ArrowRight', 5);
    await page.screenshot({ path: path.join(out, 'ball_01_changed.png') });
    R.ballOpts = await page.evaluate(() => ({ menu: { ...__SU.game.menus.ballOpts }, saved: localStorage.getItem('su.ballOpts') }));
    await key('Escape', 3); await sleep(300);
    // reload: persisted?
    await page.goto(`${srv.url}/index.html?seed=9`); await page.waitForFunction(() => window.__SU?.ready, null, { timeout: 30000 });
    R.afterReload = await page.evaluate(() => ({ ...__SU.game.menus.ballOpts }));
    await key('Enter'); await sleep(200); await key('Enter'); await sleep(400);
    for (let i = 0; i < 6 && !/match/.test(await page.evaluate(() => __SU.game.flow())); i++) { await key(i < 2 ? 'Enter' : 'KeyP'); await sleep(500); }
    await page.waitForFunction(() => __SU.game.match()?.state, null, { timeout: 30000 }).catch(() => {});
    R.matchAux = await page.evaluate(() => { const a = __SU.game.match().state.aux; return Object.fromEntries(Object.entries(a).filter(([k]) => /^bp/.test(k))); });
    console.log(JSON.stringify(R, null, 1));
  }
} finally {
  fs.writeFileSync(path.join(out, `u6-player-critic_${part}${args.tag ? "_" + args.tag : ""}.json`), JSON.stringify(R, null, 1));
  await browser.close(); srv.close();
}
