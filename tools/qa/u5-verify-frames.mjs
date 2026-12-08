// u5-verify-frames.mjs — U5-verify: frames and a video of the tactics in the real game.
//
//   node tools/qa/u5-verify-frames.mjs [--part squad,strip,offside,band,video] [--out docs/tracking/rounds/U5/frames]
//        [--a presion-alta] [--b bloque-bajo] [--home NED] [--away ITA] [--seed 3] [--video docs/tracking/rounds/U5/tactics.mp4]
//
// Real game (index.html, hold mode, 1920x1080 viewport). Gameplay frames are the low-res frame at the
// FARTHEST zoom (960x540) saved x2 (1920x1080); menu / tactical-view frames are page screenshots
// (1920x1080). CPU v CPU (setControl off) unless stated.
//   squad   SQUAD tab (stats grid), a forward's stats panel, TACTIC tab (preset, fit, mini-pitch).
//   strip   same moment type for two presets (--a vs --b, both v EQUILIBRADO, same seed and teams):
//           the rival (EQUILIBRADO) has the ball in its own third in open play → 4 frames 0.5 s apart
//           + the pause TACTICAL VIEW at that moment; contact sheet strip_<a>_vs_<b>.png.
//   offside a TRAP team (--a) v EQUILIBRADO: the first kick by the rival with a team-mate beyond the
//           line (aux.offMask) that ends in an 'offside' event → frames at the pass, mid-flight, the call.
//   band    both sides auto (autoTactic + score bands), natural play: the first CPU side trailing after
//           60' → its 'tactic' event (CHASE / ALL IN) → tactical view before, the HUD notice, view after.
//   video   ~25 s side by side (--a left, --b right), same moment type as strip, labels by ffmpeg.
// Exit 1 on page errors or a part that could not find its moment.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, parseArgs, rel, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';
import { encodePNG } from './lib/png.mjs';

const args = parseArgs();
const OUT = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U5/frames'));
const PARTS = String(args.part || 'squad,strip,offside,band,video').split(',');
const A = args.a || 'presion-alta', B = args.b || 'bloque-bajo';
const HOME = args.home || 'NED', AWAY = args.away || 'ITA', SEED = Number(args.seed || 3);
const VIDEO = path.resolve(ROOT, args.video || 'docs/tracking/rounds/U5/tactics.mp4');
const HOLD = () => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; };
const report = { parts: {} };
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };

function scale(px, w, h, k) {
  const o = new Uint8Array(w * h * 4 * k * k), W = w * k;
  for (let y = 0; y < h * k; y++) for (let x = 0; x < W; x++) {
    const s = (((y / k) | 0) * w + ((x / k) | 0)) * 4, d = (y * W + x) * 4;
    o[d] = px[s]; o[d + 1] = px[s + 1]; o[d + 2] = px[s + 2]; o[d + 3] = 255;
  }
  return o;
}
function sheet(frames, w, h, cols, gap = 8) {
  const rows = Math.ceil(frames.length / cols), W = cols * w + (cols - 1) * gap, H = rows * h + (rows - 1) * gap;
  const o = new Uint8Array(W * H * 4).fill(255);
  frames.forEach((f, n) => {
    const ox = (n % cols) * (w + gap), oy = ((n / cols) | 0) * (h + gap);
    for (let y = 0; y < h; y++) o.set(f.subarray(y * w * 4, (y + 1) * w * 4), ((oy + y) * W + ox) * 4);
  });
  return { px: o, W, H };
}
/** Full-pitch schematic (team 0 = orange, own goal at the bottom; team 1 = blue; dashed = team 0's back line) drawn
 *  into the top-right of a low-res RGBA frame (video part: the farthest zoom shows ~1/3 of the pitch). */
const PW = 90.67, PL = 146.57;   // LARGE pitch (m), from pitch.js at runtime would need the page; checked in the report
function panel(px, w, h, ps) {
  if (!ps) return;
  const S = 1.55, pw = Math.round(PW * S), ph = Math.round(PL * S), ox = w - pw - 12, oy = 56;
  const set = (x, y, c) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const o = (y * w + x) * 4; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; };
  for (let y = -2; y < ph + 2; y++) for (let x = -2; x < pw + 2; x++) set(ox + x, oy + y, (x < 0 || y < 0 || x >= pw || y >= ph) ? [240, 240, 240] : (((y / 18) | 0) % 2 ? [40, 80, 30] : [48, 92, 36]));
  for (let x = 0; x < pw; x++) set(ox + x, oy + (ph >> 1), [200, 200, 200]);
  const flip = ps.half === 1;   // team 0 attacks end 0 (y = 0) in half 1: its own goal is y = L then (drawn at the bottom)
  const X = (x) => ox + Math.round(x * S), Y = (y) => oy + ph - 1 - Math.round((flip ? PL - y : y) * S);
  let dsum = 0, dn = 0;
  for (const [x, y, t, r, off] of ps.p) if (!off && t === 0 && r === 1) { dsum += flip ? PL - y : y; dn++; }
  if (dn) { const yy = oy + ph - 1 - Math.round((dsum / dn) * S); for (let x = 0; x < pw; x++) if ((x >> 2) % 2 === 0) set(ox + x, yy, [255, 120, 40]); }
  const dot = (cx, cy, r, c) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 1) set(cx + dx, cy + dy, c); };
  for (const [x, y, t, r, off] of ps.p) if (!off) dot(X(x), Y(y), 2, t === 0 ? (r === 2 ? [60, 60, 60] : [255, 130, 20]) : (r === 2 ? [20, 20, 20] : [70, 110, 255]));
  dot(X(ps.ball[0]), Y(ps.ball[1]), 1, [255, 255, 255]);
}
const dec = (b64) => new Uint8Array(Buffer.from(b64, 'base64'));

const srv = await startServer();
const browser = await launchBrowser();
const errs = [];
async function open(seed = SEED) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(HOLD);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`.slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=${seed}`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  // page helpers
  await page.evaluate(() => {
    window.__V = {
      grab(withPs = false) {
        __SU.scene.render(1, 0);
        const st = __SU.game.match()?.state;
        const ps = withPs && st ? { half: st.half, ball: [st.ball.x, st.ball.y], p: st.players.map((q) => [q.x, q.y, q.team, q.role === 'DF' ? 1 : q.role === 'GK' ? 2 : 0, q.sentOff ? 1 : 0]) } : null;
        const px = __SU.renderer.readLowRes(), [w, h] = __SU.renderer.frameSize;
        let s = ''; for (let q = 0; q < px.length; q += 0x8000) s += String.fromCharCode.apply(null, px.subarray(q, q + 0x8000));
        return { w, h, b64: btoa(s), ps };
      },
      async start(sel) {
        const TAC = await import('/src/game/tactics.js'), C = await import('/src/game/common.js');
        const T = __SU.T, cfg = { home: sel.home, away: sel.away, auto: sel.auto ?? [false, false] };
        if (sel.presets) {
          const P = sel.presets.map((id) => TAC.getPreset(T, id));
          cfg.tactics = P.map((p) => p.rec); cfg.duties = P.map((p) => p.duty);
          cfg.formations = P.map((p, k) => p.formation ?? T.teams?.teams?.find?.((q) => q.code === [sel.home, sel.away][k])?.formation ?? null);
        }
        await __SU.game.startMatch(cfg);
        const st = __SU.game.match().state;
        C.setControl(st, 0, -1);
        __SU.game.setZoom(-20);
        __SU.scene.render(1, 0);
        return { tac: st.tac.map((t) => ({ ...t })), form: st.form.slice(), seed: st.aux.firstKick };
      },
      /** depth (m from team t's own goal) helpers + the team's shape now (open play, outfield) */
      async shape(t) {
        const P = await import('/src/game/pitch.js'), C = await import('/src/game/common.js'), R = await import('/src/game/rules.js');
        const st = __SU.game.match().state, og = C.ownGoalY(t, st.half), sg = C.attackSign(t, st.half);
        const ds = [], dfs = [];
        for (let j = t * 11 + 1; j < t * 11 + 11; j++) { const p = st.players[j]; if (p.sentOff) continue; const d = (p.y - og) * sg; ds.push(d); if (p.role === 'DF') dfs.push(d); }
        const r = (v) => Math.round(v * 10) / 10, k = 105 / P.LENGTH;   // m on a 105 m pitch (as the tactical view)
        return { line: r(dfs.reduce((a, b) => a + b, 0) / dfs.length * k), deepest: r(Math.min(...ds) * k), highest: r(Math.max(...ds) * k), length: r((Math.max(...ds) - Math.min(...ds)) * k),
          ball: r((st.ball.y - og) * sg * k), minute: Math.floor(R.gameMinute(st, __SU.T)) };
      },
    };
  });
  return { ctx, page };
}
async function savePage(page, name) {
  const f = path.join(OUT, `${name}.png`);
  fs.writeFileSync(f, await page.screenshot({ scale: 'device' }));
  return rel(f);
}
function saveLow(fr, name, k = 2) {
  const f = path.join(OUT, `${name}.png`);
  fs.writeFileSync(f, encodePNG(scale(dec(fr.b64), fr.w, fr.h, k), fr.w * k, fr.h * k));
  return rel(f);
}
async function board(page, name) {
  await page.evaluate(() => { __SU.game.nav({ type: 'pause' }); __SU.game.nav({ type: 'tabNext' }); __SU.scene.render(1, 0); });
  const scr = await page.evaluate(() => __SU.game.menus.screen);
  const f = await savePage(page, name);
  await page.evaluate(() => { __SU.game.nav({ type: 'back' }); __SU.game.nav({ type: 'pause' }); __SU.game.setZoom(-20); __SU.scene.render(1, 0); });
  if (scr !== 'board') fail(`tactical view not open for ${name}: ${scr}`);
  return f;
}
/** Step until the rival (team 1) owns the ball in its own third in open play (after tick `after`). */
async function untilRivalBuildUp(page, after = 900, max = 60 * 60 * 6) {
  return page.evaluate(async ([after, max]) => {
    const P = await import('/src/game/pitch.js'), C = await import('/src/game/common.js');
    const st = __SU.game.match().state;
    let stable = 0;
    for (let k = 0; k < max; k++) {
      __SU.loop.stepN(1);
      if (__SU.game.flow() === 'match:half') __SU.game.nav({ type: 'fire' });
      if (st.tick < after || st.phase !== 'play' || st.ball.owner < 0) { stable = 0; continue; }
      const o = st.players[st.ball.owner];
      if (o.team !== 1 || o.role === 'GK') { stable = 0; continue; }
      const d = (st.ball.y - C.ownGoalY(1, st.half)) * C.attackSign(1, st.half);
      if (d < P.LENGTH / 3) { if (++stable >= 20) return { tick: st.tick, half: st.half, carrier: o.id, depth: d }; } else stable = 0;
    }
    return null;
  }, [after, max]);
}

try {
  // ------------------------------------------------------------------ squad
  if (PARTS.includes('squad')) {
    const { ctx, page } = await open();
    const nav = (...evs) => page.evaluate((evs) => { for (const e of evs) __SU.game.nav({ type: e }); __SU.loop.stepN(4); __SU.scene.render(1, 0); }, evs);
    await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.openTeams('cpu'); __SU.game.input.keyboard.lastUse = performance.now(); });
    await nav('fire'); await page.evaluate(() => { __SU.loop.stepN(50); });
    await nav('fire');
    const files = [];
    files.push(await savePage(page, 'u5v_squad_stats_1920x1080'));
    await nav(...Array(9).fill('down'));
    files.push(await savePage(page, 'u5v_squad_player_1920x1080'));
    await nav('tabNext');
    files.push(await savePage(page, 'u5v_tactic_tab_1920x1080'));
    await nav(...Array(4).fill('right'));
    files.push(await savePage(page, 'u5v_tactic_preset_1920x1080'));
    const info = await page.evaluate(() => ({ flow: __SU.game.flow(), tab: __SU.game.menus.squad?.tab, preset: __SU.tactics.presetName(__SU.game.menus.squad.cfg.rec.preset) }));
    report.parts.squad = { files, info };
    console.log('squad', JSON.stringify(info));
    await ctx.close();
  }
  // ------------------------------------------------------------------ strip
  if (PARTS.includes('strip')) {
    const rows = [], out = {};
    for (const id of [A, B]) {
      const { ctx, page } = await open();
      const m = await page.evaluate((s) => __V.start(s), { home: HOME, away: AWAY, presets: [id, 'equilibrado'] });
      const at = await untilRivalBuildUp(page);
      if (!at) { fail(`strip ${id}: no rival build-up`); await ctx.close(); continue; }
      const frames = [], shapes = [];
      for (let k = 0; k < 4; k++) {
        if (k) await page.evaluate(() => __SU.loop.stepN(30));
        const fr = await page.evaluate(() => __V.grab());
        frames.push(fr); shapes.push(await page.evaluate(() => __V.shape(0)));
        saveLow(fr, `u5v_strip_${id}_${k}_1920x1080`);
      }
      const bd = await board(page, `u5v_strip_${id}_board_1920x1080`);
      out[id] = { tac0: m.tac[0], form: m.form, at, shapes, board: bd };
      rows.push(...frames.map((f) => dec(f.b64)));
      console.log('strip', id, JSON.stringify({ at, shapes }));
      await ctx.close();
      out.fw = frames[0].w; out.fh = frames[0].h;
    }
    if (rows.length === 8) {
      const s = sheet(rows, out.fw, out.fh, 4);
      fs.writeFileSync(path.join(OUT, `u5v_strip_${A}_vs_${B}.png`), encodePNG(s.px, s.W, s.H));
    }
    report.parts.strip = out;
  }
  // ------------------------------------------------------------------ offside
  if (PARTS.includes('offside')) {
    let found = null;
    for (let s = 0; s < 6 && !found; s++) {
      const { ctx, page } = await open(SEED + 10 + s);
      await page.evaluate((s) => __V.start(s), { home: HOME, away: AWAY, presets: [A, 'equilibrado'] });
      found = await page.evaluate(async () => {
        const st = __SU.game.match().state;
        const shots = [];
        let watching = null, call = null;
        const off = __SU.scene.onEvents((ev, s2, kind) => { if (kind !== 'match') return; for (const e of ev) if (e.kind === 'offside' && e.team === 1) call = { tick: s2.tick, by: e.by }; });
        for (let k = 0; k < 60 * 60 * 6 && st.phase !== 'end'; k++) {
          const had = st.aux.offTeam === 1 && st.aux.offMask !== 0;
          __SU.loop.stepN(1);
          if (__SU.game.flow() === 'match:half') __SU.game.nav({ type: 'fire' });
          const has = st.aux.offTeam === 1 && st.aux.offMask !== 0;
          if (has && !had) { watching = { from: st.tick, frames: [{ tick: st.tick, ...__V.grab(), line: await __V.shape(0) }] }; }
          if (watching && st.tick - watching.from <= 120 && (st.tick - watching.from) % 12 === 0 && !call) watching.frames.push({ tick: st.tick, ...__V.grab(), line: await __V.shape(0) });
          if (call && watching) {
            for (let q = 0; q < 20; q++) __SU.loop.stepN(1);
            watching.frames.push({ tick: st.tick, ...__V.grab(), line: await __V.shape(0), call: true, caption: __SU.game.match().hud._s.caption?.text || null });
            off();
            return { ...watching, call };
          }
          if (watching && !has && !call) watching = null;
        }
        off();
        return null;
      });
      if (found) {
        const fr = found.frames, pick = [fr[0], fr[Math.max(1, Math.floor((fr.length - 1) / 2))], fr[fr.length - 1]];
        const files = pick.map((f, k) => saveLow(f, `u5v_offside_trap_${k}_1920x1080`));
        const sh = sheet(pick.map((f) => dec(f.b64)), fr[0].w, fr[0].h, 3);
        fs.writeFileSync(path.join(OUT, 'u5v_offside_trap_strip.png'), encodePNG(sh.px, sh.W, sh.H));
        report.parts.offside = { tries: s + 1, call: found.call, from: found.from, frames: pick.map((f) => ({ tick: f.tick, line: f.line, caption: f.caption ?? null })), files };
        console.log('offside', JSON.stringify(report.parts.offside));
        if (pick[2].caption !== 'OFFSIDE') fail(`offside caption ${pick[2].caption}`);
      }
      await ctx.close();
    }
    if (!found) fail('offside: no trap call in 6 matches');
  }
  // ------------------------------------------------------------------ band
  if (PARTS.includes('band')) {
    let res = null;
    for (let s = 0; s < 8 && !res; s++) {
      const { ctx, page } = await open(SEED + 20 + s);
      const pairs = [['BRA', 'ARG'], ['ENG', 'FRA'], ['ESP', 'GER'], ['NED', 'ITA'], ['POR', 'BEL'], ['URU', 'MEX'], ['DEN', 'CRO'], ['SCO', 'USA']];
      const [h, a] = pairs[s % pairs.length];
      const m = await page.evaluate((x) => __V.start(x), { home: h, away: a, auto: [true, true] });
      // play to 59' and check the score
      const r = await page.evaluate(async () => {
        const R = await import('/src/game/rules.js');
        const st = __SU.game.match().state, T = __SU.T, gm = (s2) => R.gameMinute(s2, T);
        for (let k = 0; k < 60 * 60 * 10 && st.phase !== 'end'; k++) {
          __SU.loop.stepN(1);
          if (__SU.game.flow() === 'match:half') __SU.game.nav({ type: 'fire' });
          if (st.half === 2 && st.phase === 'play' && gm(st) >= 58.5) break;
        }
        return { score: st.score.slice(), minute: gm(st), tick: st.tick };
      }).catch((e) => ({ err: String(e) }));
      if (r.err) { console.log('band minute error', r.err); await ctx.close(); continue; }
      console.log('band try', h, a, JSON.stringify(r));
      if (r.score[0] === r.score[1]) { await ctx.close(); continue; }
      const trail = r.score[0] < r.score[1] ? 0 : 1;
      const before = await board(page, 'u5v_band_before_board_1920x1080');
      const sh0 = await page.evaluate((t) => __V.shape(t), trail);
      const ev = await page.evaluate(async (trail) => {
        const st = __SU.game.match().state;
        let seen = null;
        const off = __SU.scene.onEvents((e2, s2, kind) => { if (kind !== 'match' || seen) return; for (const e of e2) if (e.kind === 'tactic' && e.team === trail) seen = { tick: s2.tick, band: e.band, why: e.why }; });
        for (let k = 0; k < 60 * 60 * 3 && !seen && st.phase !== 'end'; k++) { __SU.loop.stepN(1); }
        off();
        __SU.loop.stepN(20);
        return { seen, notice: __SU.game.match().hud._s.notice?.text || null, adj: [st.aux.adj0, st.aux.adj1], score: st.score.slice() };
      }, trail);
      if (!ev.seen) { console.log('band: no event', JSON.stringify(ev)); await ctx.close(); continue; }
      const note = await page.evaluate(() => __V.grab());
      const fNote = saveLow(note, 'u5v_band_notice_1920x1080');
      // ~20 s later, the next time the trailing side defends (rival in its own half) → the view after
      await page.evaluate(() => __SU.loop.stepN(60 * 20));
      const after = await board(page, 'u5v_band_after_board_1920x1080');
      const sh1 = await page.evaluate((t) => __V.shape(t), trail);
      res = { teams: [h, a], trail, tac: m.tac, at: r, event: ev, shapeBefore: sh0, shapeAfter: sh1, files: [before, fNote, after] };
      console.log('band', JSON.stringify(res));
      await ctx.close();
    }
    report.parts.band = res;
    if (!res) fail('band: no trailing CPU side with a tactic event');
  }
  // ------------------------------------------------------------------ video
  if (PARTS.includes('video')) {
    const N = Number(args.ticks || 1500), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'u5vid-')), info = {};
    for (const [side, id] of [['a', A], ['b', B]]) {
      const { ctx, page } = await open();
      await page.evaluate((s) => __V.start(s), { home: HOME, away: AWAY, presets: [id, 'equilibrado'] });
      const at = await untilRivalBuildUp(page);
      info[id] = at;
      let n = 0;
      for (let t = 0; t < N; t += 60) {
        const chunk = await page.evaluate((k) => { const o = []; for (let q = 0; q < k; q++) { __SU.loop.stepN(1); if (__SU.game.flow() === 'match:half') __SU.game.nav({ type: 'fire' }); o.push(__V.grab(true)); } return o; }, Math.min(60, N - t));
        for (const f of chunk) { const px = dec(f.b64); panel(px, f.w, f.h, f.ps); fs.writeFileSync(path.join(tmp, `${side}${String(n++).padStart(5, '0')}.png`), encodePNG(scale(px, f.w, f.h, 1), f.w, f.h)); }
      }
      await ctx.close();
    }
    const font = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';
    const lab = (t) => `drawtext=fontfile=${font}:text='${t}':x=16:y=12:fontsize=28:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=8`;
    const NAME = { 'presion-alta': 'HIGH PRESS', 'bloque-bajo': 'LOW BLOCK', 'bloque-medio': 'MID BLOCK', asfixia: 'SMOTHER' };
    const fc = `[0:v]${lab(`${HOME} ${NAME[A] ?? A} v ${AWAY} BALANCED`)}[l];[1:v]${lab(`${HOME} ${NAME[B] ?? B} v ${AWAY} BALANCED`)}[r];[l][r]hstack=inputs=2[v]`;
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '60', '-i', path.join(tmp, 'a%05d.png'), '-framerate', '60', '-i', path.join(tmp, 'b%05d.png'),
      '-filter_complex', fc, '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', VIDEO]);
    if (r.status !== 0) fail('ffmpeg: ' + r.stderr);
    for (const [k, s] of [[0, 2], [1, 10], [2, 20]]) spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(s), '-i', VIDEO, '-frames:v', '1', path.join(OUT, `u5v_video_t${s}s.png`)]);
    fs.rmSync(tmp, { recursive: true, force: true });
    report.parts.video = { file: rel(VIDEO), seconds: N / 60, start: info };
    console.log('video', JSON.stringify(report.parts.video));
  }
} finally {
  await browser.close(); await srv.close();
}
if (errs.length) { fail('page errors'); console.log(errs.slice(0, 10)); }
report.errors = errs.slice(0, 20); report.fails = fails;
fs.writeFileSync(path.join(OUT, `u5-verify-frames_${PARTS.join('-')}.json`), JSON.stringify(report, null, 1));
console.log(`fails ${fails}`);
process.exit(fails ? 1 : 0);
