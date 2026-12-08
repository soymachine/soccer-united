#!/usr/bin/env node
// ux-play.mjs — UX / playability critic run (B3/ux-play-critic). Plays the real
// front end IN REAL TIME (no hold mode) with Playwright keyboard / touch /
// gamepad emulation, records videos, and measures what a player feels:
//
//   flow      boot → title → menu → team select → match → goal → replay → half
//             time → full time → main menu, all by key presses; ms per hop, dead ends
//   latency   key → sim reaction (ticks) and key → first rendered frame showing it (ms)
//             for: tap pass, shot release, slide/switch press, pause
//   camera    per rendered frame: camera px step, direction reversals, ball distance from
//             the screen centre, frames with the ball off-screen, max ball lead
//   frames    rAF interval p50/p95/max, frames > 33 ms
//   audio     AudioContext state before / after the first gesture
//   2P        local 2 players on one keyboard (WASD+F), P2 marker / control check
//   touch     mobile viewport (hasTouch), stick + FIRE taps, portrait / landscape
//   gamepad   navigator.getGamepads() stub → menus + play with a pad
//   online    create/join with the local broker (server/broker.mjs) on two pages
//
//   node tools/qa/ux-play.mjs [--out dir] [--only flow,twoP,touch,pad,online] [--secs 40]
//
// QA shortcuts (documented, they change pacing not behaviour): after kick-off the
// half length is cut (state.aux.halfLen) so the half-time / full-time cards come in a
// few minutes of wall time; if the keyboard bot scores no goal in --secs seconds the
// ball is put at P1's feet 12 m from goal so the goal → replay path is still exercised.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, freePort } from './lib/harness.mjs';

const a = parseArgs();
const out = ensureDir(path.resolve(ROOT, a.out || 'docs/tracking/rounds/B3/ux-play-critic'));
const only = new Set(String(a.only || 'flow,twoP,touch,pad,online').split(','));
const SECS = Number(a.secs || 40);
// runs merge into an existing ux-play.json (one section can be re-run with --only)
const jsonPath = path.join(out, 'ux-play.json');
const report = { when: new Date().toISOString(), runs: {} };
try { Object.assign(report.runs, JSON.parse(fs.readFileSync(jsonPath, 'utf8')).runs || {}); } catch { /* first run */ }
const save = () => fs.writeFileSync(jsonPath, JSON.stringify(report, null, 1));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (arr, p) => { if (!arr.length) return null; const s = [...arr].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };

// ---------------------------------------------------------------------------
// In-page probe: installed once per page after boot. Records per rendered frame
// (rAF) and per sim tick; key events stamped with the tick they arrived in.
// ---------------------------------------------------------------------------
const PROBE = () => {
  const S = window.__SU, P = (window.__UX = { frames: [], keys: [], ev: [], rendersAfter: [], lastFrameT: 0, on: true });
  const now = () => performance.now();
  for (const t of ['keydown', 'keyup']) window.addEventListener(t, (e) => { if (!e.repeat) P.keys.push({ t, code: e.code, tick: S.loop.tick, ms: now() }); }, true);
  // sim events of the match (scene.onEvents: per tick)
  S.scene.onEvents((ev, st, kind) => {
    if (kind !== 'match') return;
    for (const e of ev) {
      if (e.kind === 'kick' || e.kind === 'goal' || e.kind === 'tackle' || e.kind === 'phase' || e.kind === 'save' || e.kind === 'whistle')
        P.ev.push({ kind: e.kind, tick: st.tick, loopTick: S.loop.tick, ms: now(), by: e.by ?? e.player ?? -1, human: e.by != null && st.ctrlOf.includes(e.by), phase: e.phase, team: e.team });
    }
  });
  // wrap render: one sample per drawn frame
  const r0 = S.scene.render.bind(S.scene);
  S.scene.render = (alpha, fdt) => {
    r0(alpha, fdt);
    if (!P.on) return;
    const g = S.game, m = g?.match?.();
    const t = now();
    const f = { ms: t, dt: P.lastFrameT ? t - P.lastFrameT : 0, tick: S.loop.tick, flow: g?.flow?.() };
    P.lastFrameT = t;
    if (m && m.view && m.state) {
      const cam = m.view.camPx, b = m.view.ball;
      f.cam = [cam[0], cam[1]];
      f.dir = m.director?.phase;
      if (b && window.__UXS) f.ball = [b.x * window.__UXS[0] - cam[0], (b.y * window.__UXS[1]) - b.z * window.__UXS[2] - cam[1]];
      const id = m.state.ctrlOf[0];
      if (id >= 0 && m.mv?.draws?.[id]) { const d = m.mv.draws[id]; f.p1 = [d.rootPx[0] - cam[0], d.rootPx[1] - cam[1]]; f.p1act = m.state.players[id].act; }
      f.bspd = Math.hypot(m.state.ball.vx, m.state.ball.vy);
    }
    if (P.frames.length < 40000) P.frames.push(f);
  };
};

async function installProbe(page) { await page.evaluate(PROBE); }
const flowOf = (page) => page.evaluate(() => window.__SU?.game?.flow?.());
// U5: the SQUAD / TACTIC screen sits between CHOOSE TEAMS and the kick-off; a wait for the
// match passes it with START (nav 'pause' = PLAY), as a player keeping the saved tactic would
let squadPasses = 0;
async function waitFlow(page, re, timeout = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const f = await flowOf(page);
    if (re.test(f || '')) return { ok: true, ms: Date.now() - t0, flow: f };
    if (f === 'menu:squad' && re.test('match:play')) { squadPasses++; await page.evaluate(() => window.__SU.game.nav({ type: 'pause' })); }
    await sleep(25);
  }
  return { ok: false, ms: timeout, flow: await flowOf(page) };
}
async function press(page, key, hold = 60) { await page.keyboard.down(key); await sleep(hold); await page.keyboard.up(key); }

// Keyboard bot: steer P1 (arrows) to the ball (tackle by fire when 1.6 m from an opponent
// carrier); with the ball run at the goal, tap-pass when pressed (< 4 m), shoot inside SHOOT_M.
// U1: positions come from the live pitch profile (window.__UXCX = pitch.js CX); the shot
// distance is 28 m (inside controls.shotRange_m 34 m on the U1 pitch; was 22 m).
const SHOOT_M = 28;
// Returns when cond() holds or the time is up. All input goes through real key events.
async function botPlay(page, ms, { shoot = true, until = null, slot = 0, keys = null } = {}) {
  const K = keys || { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', fire: 'Space' };
  const held = new Set();
  const setKey = async (k, on) => { if (on && !held.has(k)) { held.add(k); await page.keyboard.down(k); } else if (!on && held.has(k)) { held.delete(k); await page.keyboard.up(k); } };
  const t0 = Date.now(); let shots = 0, passes = 0;
  while (Date.now() - t0 < ms) {
    const s = await page.evaluate((slot) => {
      const m = window.__SU.game.match(); if (!m) return null;
      const st = m.state, id = st.ctrlOf[slot];
      if (id < 0) return { flow: window.__SU.game.flow(), id };
      const p = st.players[id], b = st.ball, team = p.team;
      const end = (team === 0) === (st.half === 1) ? 0 : 1;   // fallback guess, refined below
      let oppNear = 1e9;
      for (const q of st.players) if (q.team !== team && !q.sentOff) oppNear = Math.min(oppNear, Math.hypot(q.x - p.x, q.y - p.y));
      const oppOwns = b.owner >= 0 && st.players[b.owner].team !== team;
      return { flow: window.__SU.game.flow(), id, px: p.x, py: p.y, bx: b.x, by: b.y, owner: b.owner, team, half: st.half, oppNear, oppOwns,
        phase: st.phase, score: st.score.slice(), dir: m.director?.phase, gy: window.__UXgoal ? window.__UXgoal(team, st.half) : null, cx: window.__UXCX, end };
    }, slot);
    if (until && (await until(s))) break;
    if (!s || s.id < 0 || !/match:play/.test(s.flow) || s.dir !== 'live') { for (const k of [...held]) await setKey(k, false); await sleep(50); continue; }
    let tx = s.bx, ty = s.by;
    const mine = s.owner === s.id;
    if (mine && s.gy != null) { tx = s.cx; ty = s.gy; }
    const dx = tx - s.px, dy = ty - s.py;
    await setKey(K.right, dx > 0.6); await setKey(K.left, dx < -0.6);
    await setKey(K.down, dy > 0.6); await setKey(K.up, dy < -0.6);
    if (mine && shoot && s.gy != null && Math.abs(s.gy - s.py) < SHOOT_M) { await setKey(K.fire, true); await sleep(300); await setKey(K.fire, false); shots++; await sleep(150); }
    else if (mine && (!shoot || s.oppNear < 4)) { await press(page, K.fire, 40); passes++; await sleep(200); }   // U1: pressed → tap pass (nearest mate)
    else if (!mine && s.oppOwns && Math.hypot(s.bx - s.px, s.by - s.py) < 1.6) { await press(page, K.fire, 40); await sleep(300); }   // tackle / slide
    await sleep(40);
  }
  for (const k of [...held]) await setKey(k, false);
  return { shots, passes };
}

// Analyse the probe samples of one window.
function analyse(frames, keys, ev) {
  const live = frames.filter((f) => f.cam && /match:play/.test(f.flow || '') && f.dir === 'live');
  const dts = frames.filter((f) => f.dt > 0).map((f) => f.dt);
  let reversals = 0, steps = 0, bigSteps = 0, lastSx = 0, lastSy = 0, off = 0, maxOff = 0, edge = 0;
  const dist = [], fastDist = [];
  for (let i = 1; i < live.length; i++) {
    const a = live[i - 1], b = live[i];
    const sx = Math.sign(b.cam[0] - a.cam[0]), sy = Math.sign(b.cam[1] - a.cam[1]);
    if (sx || sy) steps++;
    if (Math.abs(b.cam[0] - a.cam[0]) > 6 || Math.abs(b.cam[1] - a.cam[1]) > 6) bigSteps++;
    if ((sx && lastSx && sx !== lastSx) || (sy && lastSy && sy !== lastSy)) reversals++;
    if (sx) lastSx = sx; if (sy) lastSy = sy;
    if (b.ball) {
      const [x, y] = b.ball;
      const d = Math.hypot(x - 160, y - 128); dist.push(d); if (b.bspd > 15) fastDist.push(d);
      if (x < 0 || x > 319 || y < 0 || y > 255) { off++; maxOff = Math.max(maxOff, Math.max(-x, x - 319, -y, y - 255)); }
      else if (x < 16 || x > 303 || y < 20 || y > 240) edge++;
    }
  }
  // latency: human kick events matched to the preceding Space/X key event
  const lat = { pressToKick: [], releaseToKick: [], kickToFrameMs: [], keyToFrameMs: [] };
  for (const e of ev.filter((e) => e.kind === 'kick' && e.human)) {
    const ups = keys.filter((k) => k.t === 'keyup' && /Space|KeyX|KeyF/.test(k.code) && k.tick <= e.loopTick && e.loopTick - k.tick < 90);
    const dn = keys.filter((k) => k.t === 'keydown' && /Space|KeyX|KeyF/.test(k.code) && k.tick <= e.loopTick && e.loopTick - k.tick < 90);
    const fr = frames.find((f) => f.ms >= e.ms);
    if (fr) lat.kickToFrameMs.push(fr.ms - e.ms);
    if (ups.length) { const u = ups[ups.length - 1]; lat.releaseToKick.push(e.loopTick - u.tick); if (fr) lat.keyToFrameMs.push(fr.ms - u.ms); }
    if (dn.length) lat.pressToKick.push(e.loopTick - dn[dn.length - 1].tick);
  }
  return {
    frames: frames.length, liveFrames: live.length,
    frameMs: { p50: q(dts, 0.5), p95: q(dts, 0.95), max: dts.length ? +Math.max(...dts).toFixed(1) : null, over33: dts.filter((d) => d > 33.4).length, over50: dts.filter((d) => d > 50).length },
    camera: { moveFrames: steps, reversals, reversalPer100Moves: steps ? +(100 * reversals / steps).toFixed(1) : 0, jumpsOver6px: bigSteps,
      ballFromCentre: { p50: q(dist, 0.5), p95: q(dist, 0.95), max: dist.length ? +Math.max(...dist).toFixed(0) : null },
      fastBallFromCentre: { n: fastDist.length, p95: q(fastDist, 0.95), max: fastDist.length ? +Math.max(...fastDist).toFixed(0) : null },
      ballOffscreenFrames: off, ballOffscreenMaxPx: +maxOff.toFixed(0), ballNearEdgeFrames: edge },
    latency: { n: lat.releaseToKick.length, releaseToKickTicks: { p50: q(lat.releaseToKick, 0.5), max: lat.releaseToKick.length ? Math.max(...lat.releaseToKick) : null },
      pressToKickTicks: { p50: q(lat.pressToKick, 0.5), max: lat.pressToKick.length ? Math.max(...lat.pressToKick) : null },
      keyupToFrameMs: { p50: q(lat.keyToFrameMs, 0.5), p95: q(lat.keyToFrameMs, 0.95) }, kickToFrameMs: { p50: q(lat.kickToFrameMs, 0.5) } },
    humanKicks: ev.filter((e) => e.kind === 'kick' && e.human).length, allKicks: ev.filter((e) => e.kind === 'kick').length,
  };
}
async function drain(page) { return page.evaluate(() => { const P = window.__UX; const r = { frames: P.frames, keys: P.keys, ev: P.ev }; P.frames = []; P.keys = []; P.ev = []; return r; }); }
async function shot(page, name) { await page.screenshot({ path: path.join(out, `${name}.png`) }); }
async function newCtx(browser, opts = {}) {
  const vdir = ensureDir(path.join(out, 'video'));
  const ctx = await browser.newContext({ viewport: { width: 640, height: 512 }, recordVideo: { dir: vdir, size: opts.viewport || { width: 640, height: 512 } }, ...opts });
  return ctx;
}
async function openPage(ctx, url, errors) {
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`.slice(0, 300)); });
  const t0 = Date.now();
  await page.goto(url);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  const bootMs = Date.now() - t0;
  // goal-line helper from the sim's own module (read-only)
  await page.evaluate(async () => { const c = await import('/src/game/common.js'); window.__UXgoal = c.attackGoalY; const pm = await import('/src/game/pitch.js'); window.__UXS = [pm.SX, pm.SY, pm.SZ]; window.__UXCX = pm.CX; });
  return { page, bootMs };
}
async function finishVideo(page, ctx, name) {
  const v = page.video(); await ctx.close();
  if (v) { const p = await v.path(); const dst = path.join(out, 'video', `${name}.webm`); fs.renameSync(p, dst); return rel(dst); }
  return null;
}

const srv = await startServer();
const browser = await launchBrowser();
try {
  // =========================================================================
  // 1. Single player, full flow by keyboard
  // =========================================================================
  if (only.has('flow')) {
    const R = (report.runs.flow = { hops: [], errors: [], notes: [] });
    const ctx = await newCtx(browser);
    const { page, bootMs } = await openPage(ctx, `${srv.url}/index.html`, R.errors);
    R.bootMs = bootMs;
    R.audioBeforeGesture = await page.evaluate(() => window.__SU.audio?.state);
    await installProbe(page);
    const hop = async (label, key, re, timeout) => {
      const t0 = Date.now(); if (key) await press(page, key, 50);
      const w = await waitFlow(page, re, timeout); R.hops.push({ label, key, ok: w.ok, ms: Date.now() - t0, flow: w.flow }); return w.ok;
    };
    R.titleFlow = await flowOf(page);
    await sleep(1500); await shot(page, 'flow_01_title');
    await hop('title→play menu', 'Enter', /menu:play/, 3000);
    R.audioAfterGesture = await page.evaluate(() => window.__SU.audio?.state);
    await shot(page, 'flow_02_play');
    // options round trip
    await press(page, 'ArrowDown'); await press(page, 'ArrowDown'); await press(page, 'ArrowDown'); await press(page, 'ArrowDown');
    await hop('play→options', 'Enter', /menu:options/, 3000); await shot(page, 'flow_03_options');
    await press(page, 'ArrowDown'); await press(page, 'ArrowRight'); await sleep(100);
    R.difficultyAfterRight = await page.evaluate(() => window.__SU.options.difficulty);
    await press(page, 'ArrowLeft');
    await hop('options→back (Esc)', 'Escape', /menu:play/, 3000);
    R.selAfterOptionsBack = await page.evaluate(() => window.__SU.game.menus.sel);
    // VS CPU → teams
    for (let i = 0; i < 6 && (await page.evaluate(() => window.__SU.game.menus.sel)) !== 0; i++) await press(page, 'ArrowUp');
    await hop('play→teams (VS CPU)', 'Enter', /menu:teams/, 3000);
    await sleep(400); await shot(page, 'flow_04_teams');
    await press(page, 'ArrowRight'); await press(page, 'ArrowRight'); await press(page, 'ArrowDown'); await sleep(200);
    R.teamPick = await page.evaluate(() => window.__SU.game.figReq?.map((f) => `${f.team.code}:${f.kit}`));
    const tLock = Date.now();
    await press(page, 'Enter'); await sleep(300); await shot(page, 'flow_05_teams_cpu');
    await sleep(800);
    await press(page, 'Enter');
    const w = await waitFlow(page, /match:play/, 20000);
    R.hops.push({ label: 'teams lock P1 → CPU pick → confirm → match:play', ok: w.ok, ms: Date.now() - tLock });
    R.matchCfg = await page.evaluate(() => { const m = window.__SU.game.match(); return { home: m.setup.teams?.[0]?.code, away: m.setup.teams?.[1]?.code, kits: m.setup.kits, half: m.state.aux.halfLen }; });
    // kick-off: how long until P1 can act (phase play / dir live) and what the player sees
    const k0 = Date.now();
    await sleep(200); await shot(page, 'flow_06_kickoff');
    const ko = await page.evaluate(async () => {
      const m = window.__SU.game.match(); const t0 = performance.now();
      while (m.state.phase === 'kickoff' && performance.now() - t0 < 8000) await new Promise((r) => setTimeout(r, 20));
      return { phase: m.state.phase, ms: performance.now() - t0, tick: m.state.tick, ctrl: m.state.ctrlOf[0] };
    });
    R.kickoff = { ...ko, wallMs: Date.now() - k0, note: 'ticks in kickoff phase before play (human must tap to kick off, or auto-take)' };
    // shorten the halves (pacing shortcut, see header)
    await page.evaluate(() => { const m = window.__SU.game.match(); m.state.aux.halfLen = Math.max(m.state.clock + 70, 0); });
    await drain(page);
    // ---- play: keyboard bot tries to score ----
    const scored = await page.evaluate(() => window.__SU.game.match().state.score.slice());
    let goal = false;
    const bp = await botPlay(page, SECS * 1000, { until: async (s) => s && (s.score[0] + s.score[1] > scored[0] + scored[1] || s.dir === 'banner') });
    let d = await drain(page);
    R.play1 = { ...bp, ...analyse(d.frames, d.keys, d.ev) };
    goal = await page.evaluate(() => { const m = window.__SU.game.match(); return m.director.phase !== 'live' || m.state.phase === 'goal'; });
    R.goalByPlay = goal;
    if (!goal) {
      // fallback: ball at P1's feet 12 m out, shoot by key
      await page.evaluate(() => {
        const m = window.__SU.game.match(), st = m.state, id = st.ctrlOf[0], p = st.players[id];
        const gy = window.__UXgoal(p.team, st.half);
        p.x = window.__UXCX; p.y = gy + (gy > 50 ? -12 : 12); st.ball.x = p.x; st.ball.y = p.y + (gy > 50 ? 0.5 : -0.5); st.ball.vx = st.ball.vy = 0; st.ball.owner = id;
      });
      const bp2 = await botPlay(page, 8000, { until: async (s) => s && (s.dir === 'banner' || s.phase === 'goal') });
      d = await drain(page);
      R.play2 = { ...bp2, ...analyse(d.frames, d.keys, d.ev) };
      goal = await page.evaluate(() => { const m = window.__SU.game.match(); return m.director.phase !== 'live' || m.state.phase === 'goal'; });
    }
    R.goal = goal;
    if (goal) {
      // goal → banner → rewind → replay → live: record director phases with wall time
      const seq = await page.evaluate(async () => {
        const m = window.__SU.game.match(); const t0 = performance.now(); const out = []; let last = '';
        while (performance.now() - t0 < 16000) {
          const ph = `${m.director.phase}/${m.state.phase}`;
          if (ph !== last) { out.push({ ph, ms: Math.round(performance.now() - t0) }); last = ph; }
          if (m.director.phase === 'live' && m.state.phase === 'play' && out.length > 2) break;
          await new Promise((r) => setTimeout(r, 15));
        }
        return out;
      });
      R.goalSequence = seq;
      await shot(page, 'flow_07_after_goal');
      // skip test: second goal via fallback, then press fire during the replay
    }
    // ---- latency probe: deliberate taps with the ball (tap pass) ----
    await drain(page);
    const lat = [];
    for (let i = 0; i < 8; i++) {
      const ok = await page.evaluate(async () => {
        const m = window.__SU.game.match(), st = m.state; const t0 = performance.now();
        while (performance.now() - t0 < 4000) { if (st.phase === 'play' && m.director.phase === 'live' && st.ctrlOf[0] >= 0) break; await new Promise((r) => setTimeout(r, 20)); }
        const id = st.ctrlOf[0]; if (id < 0) return false; const p = st.players[id];
        st.ball.x = p.x + Math.cos(p.face) * 0.4; st.ball.y = p.y + Math.sin(p.face) * 0.4; st.ball.vx = p.vx; st.ball.vy = p.vy; st.ball.z = 0; st.ball.vz = 0; st.ball.owner = id;
        return true;
      });
      if (!ok) continue;
      await sleep(120);
      const t = await page.evaluate(() => ({ tick: window.__SU.loop.tick, ms: performance.now() }));
      await press(page, 'Space', 50);
      const r = await page.evaluate(async (t) => {
        const P = window.__UX, t0 = performance.now();
        while (performance.now() - t0 < 1500) {
          const e = P.ev.find((e) => e.kind === 'kick' && e.loopTick >= t.tick);
          if (e) { const up = P.keys.filter((k) => k.t === 'keyup' && k.code === 'Space' && k.tick >= t.tick).pop(); const dn = P.keys.filter((k) => k.t === 'keydown' && k.code === 'Space' && k.tick >= t.tick).pop();
            await new Promise((r) => requestAnimationFrame(() => r()));
            const fr = P.frames.find((f) => f.ms >= e.ms);
            return { human: e.human, downToKick: dn ? e.loopTick - dn.tick : null, upToKick: up ? e.loopTick - up.tick : null, upToFrameMs: up && fr ? +(fr.ms - up.ms).toFixed(1) : null, downToFrameMs: dn && fr ? +(fr.ms - dn.ms).toFixed(1) : null }; }
          await new Promise((r) => setTimeout(r, 5));
        }
        return { none: true };
      }, t);
      lat.push(r);
      await sleep(400);
    }
    R.tapLatency = lat;
    // slide / switch press latency without ball: act change of P1 after Space down
    const sl = [];
    for (let i = 0; i < 5; i++) {
      const r = await page.evaluate(async () => {
        const m = window.__SU.game.match(), st = m.state; const t0 = performance.now();
        while (performance.now() - t0 < 4000) { if (st.phase === 'play' && m.director.phase === 'live' && st.ctrlOf[0] >= 0 && st.ball.owner !== st.ctrlOf[0]) break; await new Promise((r) => setTimeout(r, 20)); }
        return { id: st.ctrlOf[0], act: st.players[st.ctrlOf[0]]?.act };
      });
      if (r.id < 0) continue;
      const t = await page.evaluate(() => ({ tick: window.__SU.loop.tick }));
      await page.keyboard.down('Space');
      const res = await page.evaluate(async ({ t, id }) => {
        const m = window.__SU.game.match(), st = m.state, P = window.__UX, t0 = performance.now(); const a0 = st.players[id].act; const c0 = st.ctrlOf[0];
        while (performance.now() - t0 < 600) {
          if (st.players[id].act !== a0 || st.ctrlOf[0] !== c0) {
            const dn = P.keys.filter((k) => k.t === 'keydown' && k.code === 'Space' && k.tick >= t.tick).pop();
            return { what: st.ctrlOf[0] !== c0 ? 'switch' : st.players[id].act, ticks: dn ? window.__SU.loop.tick - dn.tick : null };
          }
          await new Promise((r) => setTimeout(r, 2));
        }
        return { what: 'nothing in 600 ms' };
      }, { t, id: r.id });
      await page.keyboard.up('Space');
      sl.push(res); await sleep(500);
    }
    R.noBallPress = sl;
    // ---- pause ----
    const tp = Date.now(); await press(page, 'Escape', 40);
    const pw = await waitFlow(page, /match:pause/, 2000); R.hops.push({ label: 'Esc → pause', ok: pw.ok, ms: Date.now() - tp });
    const t1 = await page.evaluate(() => window.__SU.game.match().state.tick); await sleep(500);
    R.pauseFrozen = (await page.evaluate(() => window.__SU.game.match().state.tick)) === t1;
    await shot(page, 'flow_08_pause');
    // U5b-front: pause = RESUME, TACTICS, OPTIONS, QUIT MATCH → walk Down to the OPTIONS row by
    // its label (was one fixed Down, which landed on TACTICS since U5)
    const optDowns = await page.evaluate(() => { const m = window.__SU.game.menus; const i = m.items().findIndex((it) => it.label === 'OPTIONS'); return i < 0 ? 2 : i - (m.sel | 0); }).catch(() => 2);
    for (let k = 0; k < optDowns; k++) await press(page, 'ArrowDown');
    await hop('pause→options', 'Enter', /match:pause/, 1000);
    R.pauseOptionsScreen = await page.evaluate(() => window.__SU.game.menus.screen);
    await shot(page, 'flow_09_pause_options');
    await press(page, 'Escape'); await sleep(150);
    R.afterOptionsEsc = { flow: await flowOf(page), screen: await page.evaluate(() => window.__SU.game.menus.screen) };
    await press(page, 'Escape'); await sleep(150);
    R.afterSecondEsc = { flow: await flowOf(page), screen: await page.evaluate(() => window.__SU.game.menus.screen) };
    if (!/match:play/.test(R.afterSecondEsc.flow)) { await press(page, 'Escape'); await sleep(150); }
    R.resumedFlow = await flowOf(page);
    // ---- half time ----
    const hd = await page.evaluate(async () => {
      const m = window.__SU.game.match(); const t0 = performance.now();
      m.state.aux.halfLen = Math.min(m.state.aux.halfLen, m.state.clock + 3);
      while (performance.now() - t0 < 30000 && !/half/.test(window.__SU.game.flow())) await new Promise((r) => setTimeout(r, 30));
      return { flow: window.__SU.game.flow(), ms: Math.round(performance.now() - t0) };
    });
    R.halfTime = hd; await sleep(300); await shot(page, 'flow_10_halftime');
    await hop('half time → continue (Enter)', 'Enter', /match:play/, 3000);
    await sleep(1500); await shot(page, 'flow_11_second_half');
    R.secondHalf = await page.evaluate(() => { const st = window.__SU.game.match().state; return { half: st.half, phase: st.phase, clock: +st.clock.toFixed(1) }; });
    await drain(page);
    await botPlay(page, 12000, {});
    d = await drain(page); R.play3 = analyse(d.frames, d.keys, d.ev);
    const fd = await page.evaluate(async () => {
      const m = window.__SU.game.match(); const t0 = performance.now();
      m.state.aux.halfLen = Math.min(m.state.aux.halfLen, m.state.clock + 2);
      while (performance.now() - t0 < 40000 && !/full/.test(window.__SU.game.flow())) await new Promise((r) => setTimeout(r, 30));
      return { flow: window.__SU.game.flow(), ms: Math.round(performance.now() - t0), score: m.state.score.slice() };
    });
    R.fullTime = fd; await sleep(500); await shot(page, 'flow_12_fulltime');
    R.fullSel0 = await page.evaluate(() => window.__SU.game.menus.sel);
    // keys on full time: Esc must not leave; MAIN MENU via down
    await press(page, 'Escape'); await sleep(150); R.fullAfterEsc = await flowOf(page);
    await press(page, 'ArrowDown'); await press(page, 'ArrowDown'); await sleep(100);
    R.fullSelAfter2Down = await page.evaluate(() => window.__SU.game.menus.sel);
    await hop('full time → MAIN MENU', 'Enter', /menu:title/, 5000);
    await sleep(800); await shot(page, 'flow_13_back_to_title');
    await hop('title → play again', 'Enter', /menu:play/, 3000);
    R.errors.push(...(await page.evaluate(() => (window.__SU.error ? [String(window.__SU.error)] : []))));
    R.video = await finishVideo(page, ctx, 'flow');
    save();
  }

  // =========================================================================
  // 1b. Targeted checks: kick-off acceptance, replay skip, half-time dead time,
  //     double-confirm on team select
  // =========================================================================
  if (only.has('extra')) {
    const R = (report.runs.extra = { errors: [] });
    // kick-off: press Space at t ms after match:play; when is the kick-off taken?
    R.kickoff = [];
    for (const at of [300, 800, 1500, 2500]) {
      const ctx = await browser.newContext({ viewport: { width: 640, height: 512 } });
      const { page } = await openPage(ctx, `${srv.url}/index.html?go=match&seed=${at}`, R.errors);
      await installProbe(page);
      await waitFlow(page, /match:play/, 20000);
      const t0 = await page.evaluate(() => ({ ms: performance.now(), tick: window.__SU.game.match().state.tick, kickTeam: window.__SU.game.match().state.restart?.team }));
      await sleep(at); await press(page, 'Space', 50);
      const r = await page.evaluate(async (t0) => {
        const m = window.__SU.game.match(), st = m.state; const s0 = performance.now();
        while (st.phase === 'kickoff' && performance.now() - s0 < 8000) await new Promise((r) => setTimeout(r, 5));
        const k = window.__UX.keys.find((k) => k.t === 'keyup');
        const e = window.__UX.ev.find((e) => e.kind === 'kick');
        return { takenAfterMatchMs: Math.round(performance.now() - t0.ms), simTicksInKickoff: st.tick - t0.tick, keyToKickTicks: k && e ? e.loopTick - k.tick : null, kickBy: e ? (e.human ? 'human' : 'cpu') : null, humanTeamKicksOff: t0.kickTeam === 0, pan: m.director.stats.pans };
      }, t0);
      R.kickoff.push({ pressAtMs: at, ...r });
      await ctx.close();
    }
    // replay skip: force a goal at P1's feet, then press Space during the replay
    {
      const ctx = await browser.newContext({ viewport: { width: 640, height: 512 } });
      const { page } = await openPage(ctx, `${srv.url}/index.html?go=match&seed=9`, R.errors);
      await installProbe(page);
      await waitFlow(page, /match:play/, 20000);
      await page.evaluate(async () => { const st = window.__SU.game.match().state; while (st.phase !== 'play') await new Promise((r) => setTimeout(r, 20)); });
      await page.evaluate(() => {
        const st = window.__SU.game.match().state, id = st.ctrlOf[0], p = st.players[id], gy = window.__UXgoal(p.team, st.half);
        st.ball.owner = -1; st.ball.x = window.__UXCX; st.ball.y = gy + (gy > 50 ? -3 : 3); st.ball.vx = 0; st.ball.vy = gy > 50 ? 20 : -20; st.ball.z = 0.3; st.ball.vz = 0;
      });
      for (let k = 0; k < 4; k++) {
        const ok = await page.evaluate(async () => { const m = window.__SU.game.match(); const t = performance.now(); while (performance.now() - t < 1500) { if (m.director.phase !== 'live') return true; await new Promise((r) => setTimeout(r, 20)); } return false; });
        if (ok) break;
        await page.evaluate(async () => {
          const st = window.__SU.game.match().state; while (st.phase !== 'play') await new Promise((r) => setTimeout(r, 20));
          const p = st.players[st.ctrlOf[0]], gy = window.__UXgoal(p.team, st.half);
          st.ball.owner = -1; st.ball.x = window.__UXCX; st.ball.y = gy + (gy > 50 ? -3 : 3); st.ball.vx = 0; st.ball.vy = gy > 50 ? 20 : -20; st.ball.z = 0.3; st.ball.vz = 0;
        });
      }
      const seq = [];
      const t0 = Date.now(); let skipped = null;
      while (Date.now() - t0 < 16000) {
        const ph = await page.evaluate(() => `${window.__SU.game.match().director.phase}/${window.__SU.game.match().state.phase}`);
        if (!seq.length || seq[seq.length - 1].ph !== ph) seq.push({ ph, ms: Date.now() - t0 });
        if (ph.startsWith('replay') && skipped == null && seq.some((x) => x.ph.startsWith('replay') && Date.now() - t0 - x.ms > 1000)) { skipped = Date.now() - t0; await press(page, 'Space', 60); }
        if (ph === 'live/play' && seq.length > 3) break;
        await sleep(20);
      }
      R.replaySkip = { seq, skipPressedAtMs: skipped, stats: await page.evaluate(() => window.__SU.game.match().director.stats) };
      // banner skip? press Space during banner of a 2nd goal
      await page.evaluate(() => {
        const st = window.__SU.game.match().state, id = st.ctrlOf[0], p = st.players[id], gy = window.__UXgoal(p.team, st.half);
        st.ball.owner = -1; st.ball.x = window.__UXCX; st.ball.y = gy + (gy > 50 ? -3 : 3); st.ball.vx = 0; st.ball.vy = gy > 50 ? 20 : -20; st.ball.z = 0.3; st.ball.vz = 0;
      });
      const seq2 = []; const t1 = Date.now();
      while (Date.now() - t1 < 25000) {
        const ph = await page.evaluate(() => `${window.__SU.game.match().director.phase}/${window.__SU.game.match().state.phase}`);
        if (!seq2.length || seq2[seq2.length - 1].ph !== ph) seq2.push({ ph, ms: Date.now() - t1 });
        if (ph.startsWith('banner')) { await press(page, 'Space', 60); await sleep(100); }
        if (ph === 'live/play' && seq2.length > 3) break;
        await sleep(20);
      }
      R.goalToPlayWithFireMashing = seq2;
      await ctx.close();
    }
    // half time: after CONTINUE, how long until the 2nd-half kick-off is playable?
    {
      const ctx = await browser.newContext({ viewport: { width: 640, height: 512 } });
      const { page } = await openPage(ctx, `${srv.url}/index.html?go=match&half=3&seed=4`, R.errors);
      await waitFlow(page, /match:play/, 20000);
      const h = await waitFlow(page, /match:half/, 30000);
      await sleep(300); await press(page, 'Enter');
      const r = await page.evaluate(async () => {
        const m = window.__SU.game.match(), st = m.state, t0 = performance.now(); const tr = [];
        let last = '';
        while (performance.now() - t0 < 15000) { const ph = `${st.phase}/h${st.half}/${m.director.phase}`; if (ph !== last) { tr.push({ ph, ms: Math.round(performance.now() - t0) }); last = ph; } if (st.phase === 'play' && st.half === 2) break; await new Promise((r) => setTimeout(r, 10)); }
        return tr;
      });
      R.halfTimeAfterContinue = { cardShown: h.ok, trace: r };
      await ctx.close();
    }
    // team select: double confirm fast (Enter Enter within 100 ms) in VS CPU
    {
      const ctx = await browser.newContext({ viewport: { width: 640, height: 512 } });
      const { page } = await openPage(ctx, `${srv.url}/index.html?go=teams`, R.errors);
      await sleep(300);
      const before = await page.evaluate(() => window.__SU.game.figReq?.map((f) => f.team.code));
      await press(page, 'Enter', 30); await sleep(50); await press(page, 'Enter', 30);
      await waitFlow(page, /match:play/, 20000);
      const after = await page.evaluate(() => { const m = window.__SU.game.match(); return m ? [m.setup.teams[0].code, m.setup.teams[1].code] : null; });
      const shown = await page.evaluate(() => window.__SU.game.figReq?.map((f) => f.team.code));
      R.doubleConfirm = { shownBefore: before, matchTeams: after, figuresAfter: shown, flow: await flowOf(page) };
      await ctx.close();
    }
    save();
  }

  // =========================================================================
  // 2. Local 2 players on one keyboard
  // =========================================================================
  if (only.has('twoP')) {
    const R = (report.runs.twoP = { errors: [] });
    const ctx = await newCtx(browser);
    const { page } = await openPage(ctx, `${srv.url}/index.html`, R.errors);
    await installProbe(page);
    await press(page, 'Enter'); await waitFlow(page, /menu:play/);
    await press(page, 'ArrowDown');
    R.selOn2P = await page.evaluate(() => { const g = window.__SU.game; return g.menus.items()[g.menus.sel]; }).then((it) => ({ label: it?.label, disabled: it?.disabled, hint: it?.hint }));
    await press(page, 'Enter'); const wt = await waitFlow(page, /menu:teams/); R.teams = wt.ok;
    await sleep(300); await shot(page, 'twoP_01_teams');
    // P1 arrows, P2 WASD on the same keyboard; WASD in menus is ALSO nav for P1? (check which panel moves)
    const before = await page.evaluate(() => window.__SU.game.figReq?.map((f) => f.team.code));
    await press(page, 'KeyD'); await sleep(100);
    const afterD = await page.evaluate(() => window.__SU.game.figReq?.map((f) => f.team.code));
    await press(page, 'ArrowRight'); await sleep(100);
    const afterR = await page.evaluate(() => window.__SU.game.figReq?.map((f) => f.team.code));
    R.teamSelect = { before, afterD, afterRight: afterR, p2MovedRightPanelOnly: before[0] === afterD[0] && before[1] !== afterD[1], p1MovedLeftOnly: afterD[1] === afterR[1] && afterD[0] !== afterR[0] };
    await press(page, 'Enter'); await sleep(150); await press(page, 'KeyF');
    const wm = await waitFlow(page, /match:play/, 20000); R.matchStarted = wm.ok;
    await sleep(2500); await shot(page, 'twoP_02_kickoff');
    const ctrl = await page.evaluate(() => { const st = window.__SU.game.match().state; return { ctrlOf: st.ctrlOf.slice(), teams: st.ctrlOf.map((i) => (i >= 0 ? st.players[i].team : -1)) }; });
    R.ctrl = ctrl;
    // both bots at once: P1 arrows+Space, P2 WASD+F
    await drain(page);
    const [b1, b2] = await Promise.all([
      botPlay(page, 15000, {}),
      botPlay(page, 15000, { slot: 1, keys: { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', fire: 'KeyF' } }),
    ]);
    const d = await drain(page);
    R.play = { p1: b1, p2: b2, ...analyse(d.frames, d.keys, d.ev),
      p2Kicks: d.ev.filter((e) => e.kind === 'kick' && e.human).length };
    // do both players stay on screen? (shared camera)
    R.p2Offscreen = await page.evaluate(async () => {
      const m = window.__SU.game.match(); let n = 0, off1 = 0, off2 = 0; const t0 = performance.now();
      while (performance.now() - t0 < 6000) {
        const st = m.state, cam = m.view.camPx;
        for (const [s, k] of [[0, 'a'], [1, 'b']]) { const id = st.ctrlOf[s]; if (id < 0) continue; const d = m.mv.draws[id]; const x = d.rootPx[0] - cam[0], y = d.rootPx[1] - cam[1]; if (x < 0 || x > 319 || y < 0 || y > 255) { if (s) off2++; else off1++; } }
        n++; await new Promise((r) => requestAnimationFrame(r));
      }
      return { frames: n, p1Off: off1, p2Off: off2 };
    });
    await shot(page, 'twoP_03_play');
    // pause by P2? (P key / Esc are global)
    await press(page, 'KeyP'); R.pauseByP = (await waitFlow(page, /match:pause/, 1500)).ok; await press(page, 'KeyP'); await sleep(200);
    R.flowAfterP = await flowOf(page);
    R.video = await finishVideo(page, ctx, 'twoP');
    save();
  }

  // =========================================================================
  // 3. Touch emulation (phone viewport)
  // =========================================================================
  if (only.has('touch')) {
    const R = (report.runs.touch = { errors: [] });
    for (const [label, vp] of [['landscape', { width: 844, height: 390 }], ['portrait', { width: 390, height: 844 }]]) {
      const r = (R[label] = {});
      const ctx = await browser.newContext({ viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: 3, recordVideo: { dir: ensureDir(path.join(out, 'video')), size: vp } });
      const { page } = await openPage(ctx, `${srv.url}/index.html`, R.errors);
      await installProbe(page);
      r.layout = await page.evaluate(() => ({ ...window.__SU.layout }));
      const frame = await page.evaluate(() => { const L = window.__SU.layout, d = devicePixelRatio; return { x: L.x / d, y: L.y / d, w: L.w / d, h: L.h / d, fw: L.fw || 320, fh: L.fh || 256 }; });
      r.frameCss = frame;
      // U2: menu coordinates (320×256 layout) → the centred menu origin in the variable frame → CSS px
      const ox = Math.max(0, (frame.fw - 320) >> 1), oy = Math.max(0, (frame.fh - 256) >> 1);
      const toCss = (fx, fy) => [frame.x + ((fx + ox + 0.5) / frame.fw) * frame.w, frame.y + ((fy + oy + 0.5) / frame.fh) * frame.h];
      await sleep(500); await page.screenshot({ path: path.join(out, `touch_${label}_01_title.png`) });
      await page.touchscreen.tap(...toCss(160, 180)); r.titleTap = (await waitFlow(page, /menu:play/, 2000)).ok;
      r.audioAfterTap = await page.evaluate(() => window.__SU.audio?.state);
      r.touchOnly = await page.evaluate(() => window.__SU.game.input.touchOnly);
      r.local2 = await page.evaluate(() => { const it = window.__SU.game.menus.items()[1]; return { label: it.label, disabled: it.disabled, hint: it.hint }; });
      await page.screenshot({ path: path.join(out, `touch_${label}_02_play.png`) });
      // VS CPU item at y=72: tap twice (select, then confirm)
      const vs = toCss(120, 76);
      await page.touchscreen.tap(...vs); await sleep(150); await page.touchscreen.tap(...vs);
      r.vsCpuTwoTaps = (await waitFlow(page, /menu:teams/, 2000)).ok;
      r.vsCpuTapsNeeded = 2;
      await sleep(300); await page.screenshot({ path: path.join(out, `touch_${label}_03_teams.png`) });
      // tap the left figure to lock, then right figure to confirm the CPU team
      await page.touchscreen.tap(...toCss(60, 70)); await sleep(1000);
      await page.touchscreen.tap(...toCss(240, 70));
      r.matchFromTaps = (await waitFlow(page, /match:play/, 20000)).ok;
      if (!r.matchFromTaps) { r.teamsFlow = await flowOf(page); await page.evaluate(() => window.__SU.game.nav({ type: 'fire' })); await sleep(300); await page.evaluate(() => window.__SU.game.nav({ type: 'fire' })); await waitFlow(page, /match:play/, 20000); }
      await sleep(2000);
      r.touchLayout = await page.evaluate(() => { const t = window.__SU.game.input.touch; return { active: t.active, layout: t.layout }; });
      await page.screenshot({ path: path.join(out, `touch_${label}_04_match.png`) });
      // stick drag (CDP touch events, multi-touch: stick held + FIRE tap)
      const cdp = await ctx.newCDPSession(page);
      const L = r.touchLayout.layout || {};
      const stick = L.stick ? [L.stick.x ?? L.stick.cx, L.stick.y ?? L.stick.cy] : [vp.width * 0.15, vp.height * 0.75];
      const fire = L.fire ? [L.fire.x ?? L.fire.cx, L.fire.y ?? L.fire.cy] : [vp.width * 0.85, vp.height * 0.75];
      r.used = { stick, fire };
      const tp = (pts) => pts.map(([x, y], i) => ({ x, y, id: i }));
      const t0 = await page.evaluate(() => window.__SU.game.match().state.players[window.__SU.game.match().state.ctrlOf[0]]?.x);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp([stick]) });
      for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: tp([[stick[0] + 4 * i, stick[1]]]) }); await sleep(30); }
      await sleep(600);
      r.stickRead = await page.evaluate(() => { const t = window.__SU.game.input.touch; return { ...t.stick }; });
      const t1 = await page.evaluate(() => window.__SU.game.match().state.players[window.__SU.game.match().state.ctrlOf[0]]?.x);
      r.p1MovedX_m = t1 != null && t0 != null ? +(t1 - t0).toFixed(2) : null;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: tp([[stick[0] + 40, stick[1]], fire]) });
      await sleep(60);
      r.fireRead = await page.evaluate(() => window.__SU.game.input.touch.fire);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(1500);
      await page.screenshot({ path: path.join(out, `touch_${label}_05_after_input.png`) });
      r.errorsNow = R.errors.length;
      await finishVideo(page, ctx, `touch_${label}`);
    }
    save();
  }

  // =========================================================================
  // 4. Gamepad emulation (navigator.getGamepads stub)
  // =========================================================================
  if (only.has('pad')) {
    const R = (report.runs.pad = { errors: [] });
    const ctx = await newCtx(browser);
    await ctx.addInitScript(() => {
      const mk = (i) => ({ id: `UX pad ${i}`, index: i, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })) });
      const pads = [mk(0), null, null, null];
      window.__PAD = pads;
      navigator.getGamepads = () => pads;
      window.__padPress = (k, on) => { pads[0].buttons[k].pressed = on; pads[0].buttons[k].value = on ? 1 : 0; pads[0].timestamp++; };
      window.__padAxes = (x, y) => { pads[0].axes[0] = x; pads[0].axes[1] = y; pads[0].timestamp++; };
    });
    const { page } = await openPage(ctx, `${srv.url}/index.html`, R.errors);
    await installProbe(page);
    await page.evaluate(() => { const e = new Event('gamepadconnected'); e.gamepad = window.__PAD[0]; window.dispatchEvent(e); });
    const btn = async (k, ms = 150) => { await page.evaluate((k) => window.__padPress(k, true), k); await sleep(ms); await page.evaluate((k) => window.__padPress(k, false), k); await sleep(80); };
    await btn(0); R.titleA = (await waitFlow(page, /menu:play/, 2000)).ok;
    R.audioAfterPadOnly = await page.evaluate(() => window.__SU.audio?.state);
    await btn(13); await btn(13); await btn(12); await sleep(100);
    R.dpadSel = await page.evaluate(() => window.__SU.game.menus.sel);
    await btn(12);
    await btn(0); R.teams = (await waitFlow(page, /menu:teams/, 2000)).ok;
    await btn(15); await btn(0); await sleep(1000); await btn(0);
    R.match = (await waitFlow(page, /match:play/, 20000)).ok;
    await sleep(2500);
    const x0 = await page.evaluate(() => { const st = window.__SU.game.match().state; return st.players[st.ctrlOf[0]].x; });
    await page.evaluate(() => window.__padAxes(1, 0)); await sleep(800); await page.evaluate(() => window.__padAxes(0, 0));
    const x1 = await page.evaluate(() => { const st = window.__SU.game.match().state; return st.players[st.ctrlOf[0]].x; });
    R.stickMovedX_m = +(x1 - x0).toFixed(2);
    await btn(9); R.startPauses = (await waitFlow(page, /match:pause/, 1500)).ok;
    await btn(1); await sleep(200); R.bResumes = /match:play/.test(await flowOf(page));
    await shot(page, 'pad_01_match');
    R.video = await finishVideo(page, ctx, 'pad');
    save();
  }

  // =========================================================================
  // 5. Online: create + join on the local broker
  // =========================================================================
  if (only.has('online')) {
    const R = (report.runs.online = { errors: [] });
    const bport = await freePort();
    const broker = spawn(process.execPath, [path.join(ROOT, 'server/broker.mjs'), '--port', String(bport)], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
    await sleep(600);
    try {
      const bq = `broker=${encodeURIComponent(`ws://127.0.0.1:${bport}/peerjs?key=peerjs`)}`;
      const ctxH = await newCtx(browser), ctxG = await newCtx(browser);
      const H = await openPage(ctxH, `${srv.url}/index.html?${bq}`, R.errors);
      await installProbe(H.page);
      await press(H.page, 'Enter'); await waitFlow(H.page, /menu:play/);
      await press(H.page, 'ArrowDown'); await press(H.page, 'ArrowDown');
      const tc = Date.now(); await press(H.page, 'Enter');
      await waitFlow(H.page, /menu:create/, 3000);
      let code = '';
      for (let i = 0; i < 100 && !code; i++) { code = await H.page.evaluate(() => window.__SU.game.menus.room?.code || ''); await sleep(100); }
      // menus do not expose room state: read the code from the room hash-link the host would share
      if (!code) code = await H.page.evaluate(() => window.__UXroomCode || '');
      R.createMs = Date.now() - tc;
      await sleep(500); await shot(H.page, 'online_01_create');
      R.hostCode = code;
      if (!code) R.notes = ['room code not readable from the QA hook; joined via typed code is skipped'];
      const G = await openPage(ctxG, `${srv.url}/index.html?${bq}`, R.errors);
      await installProbe(G.page);
      await press(G.page, 'Enter'); await waitFlow(G.page, /menu:play/);
      for (let i = 0; i < 3; i++) await press(G.page, 'ArrowDown');
      await press(G.page, 'Enter'); R.joinScreen = (await waitFlow(G.page, /menu:join/, 2000)).ok;
      await shot(G.page, 'online_02_join_empty');
      if (code) {
        const tj = Date.now();
        await G.page.keyboard.type(code.toLowerCase(), { delay: 60 });
        await sleep(100); await shot(G.page, 'online_03_join_typed');
        await press(G.page, 'Enter');
        const gt = await waitFlow(G.page, /menu:teams/, 20000); R.guestToTeamsMs = Date.now() - tj; R.guestTeams = gt.ok;
        const ht = await waitFlow(H.page, /menu:teams/, 5000); R.hostTeams = ht.ok;
        await sleep(400); await shot(H.page, 'online_04_host_teams'); await shot(G.page, 'online_05_guest_teams');
        // guest presses keys on team select: anything happen?
        const gBefore = await G.page.evaluate(() => window.__SU.game.figReq?.map((f) => f.team.code));
        await press(G.page, 'ArrowRight'); await sleep(200);
        R.guestTeamKeyEffect = { before: gBefore, after: await G.page.evaluate(() => window.__SU.game.figReq?.map((f) => f.team.code)) };
        const hostPick = await H.page.evaluate(() => window.__SU.game.figReq?.map((f) => f.team.code));
        R.guestSeesHostPick = JSON.stringify(hostPick) === JSON.stringify(R.guestTeamKeyEffect.after);
        await press(H.page, 'Enter'); await sleep(300); await press(H.page, 'Enter');
        const hm = await waitFlow(H.page, /match:play/, 20000), gm = await waitFlow(G.page, /match:play/, 20000);
        R.bothPlaying = hm.ok && gm.ok;
        await sleep(3000);
        await shot(H.page, 'online_06_host_match'); await shot(G.page, 'online_07_guest_match');
        await drain(G.page);
        await botPlay(G.page, 10000, {});
        const dg = await drain(G.page);
        R.guestPlay = analyse(dg.frames, dg.keys, dg.ev);
        R.guestState = await G.page.evaluate(() => { const st = window.__SU.game.match().state; return { phase: st.phase, ctrl: st.ctrlOf.slice(), score: st.score.slice(), tick: st.tick }; });
        // guest pause
        await press(G.page, 'Escape'); await sleep(300);
        R.guestPause = { guestFlow: await flowOf(G.page), hostFlow: await flowOf(H.page) };
        await press(G.page, 'Escape'); await sleep(300);
        // host quits: what does the guest see?
        // U5/regression-critic: the pause menu gained TACTICS (RESUME, TACTICS, OPTIONS, QUIT MATCH):
        // QUIT is the LAST row, so press Down once per row after RESUME (was a fixed 2 → OPTIONS)
        await press(H.page, 'Escape'); await sleep(200);
        const quitDowns = await H.page.evaluate(() => (window.__SU.game.match()?.online ? 3 : 2)).catch(() => 3);
        for (let k = 0; k < quitDowns; k++) await press(H.page, 'ArrowDown');
        await press(H.page, 'Enter'); await sleep(100); await press(H.page, 'Enter');
        await sleep(4000);
        R.afterHostQuit = { host: await flowOf(H.page), guest: await flowOf(G.page) };
        await shot(G.page, 'online_08_guest_after_host_quit');
      }
      R.videoHost = await finishVideo(H.page, ctxH, 'online_host');
      R.videoGuest = await finishVideo(G.page, ctxG, 'online_guest');
    } finally { broker.kill(); }
    save();
  }
} catch (e) {
  report.fatal = String(e && e.stack || e);
  console.error(e);
} finally {
  report.squadPasses = squadPasses;
  save();
  await browser.close();
  srv.close();
}
console.log(JSON.stringify(report, null, 1).slice(0, 6000));
