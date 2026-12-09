// u6-verify-frames.mjs — U6-verify: the FB 'stay back' vs 'overlap' strip and the ~25 s video
// (drag & drop on the SQUAD board + a passing sequence where control follows the ball).
//
//   node tools/qa/u6-verify-frames.mjs [--part strip,video] [--out docs/tracking/rounds/U6/frames]
//        [--seed 5] [--video docs/tracking/rounds/U6/u6.mp4]
//
// strip  Same seed and teams twice: home plays 4-2-3-1 with both full backs (slots 1, 4) on STAY BACK,
//        then on OVERLAP (CPU v CPU). The first 3 moments where home has the ball in open play past
//        halfway (≥ 0.55 L from its goal, ≥ 4 s apart, after 20 s) → the low-res frame at the farthest
//        zoom saved x2 with a full-pitch schematic (orange = home, the two FBs yellow, dashed line =
//        home's two CBs) + the pause TACTICAL VIEW. Contact sheet strip_fb_stayback_vs_overlap.png
//        (rows: stay back, overlap). Report: FB depth above the CBs at each moment.
// video  Real time (rAF), 1920x1080 recordVideo: SQUAD board, a mouse drag swap and a bench → starter
//        drag, then KICK OFF and real keyboard passes (tap) — the controlled-player marker jumps to the
//        receiver at each kick. ffmpeg → mp4 with captions.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT, parseArgs, rel, ensureDir, startServer, launchBrowser } from './lib/harness.mjs';
import { encodePNG } from './lib/png.mjs';

const args = parseArgs();
const OUT = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U6/frames'));
const PARTS = String(args.part || 'strip,video').split(',');
const SEED = Number(args.seed || 5);
const VIDEO = path.resolve(ROOT, args.video || 'docs/tracking/rounds/U6/u6.mp4');
const HOLD = () => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; };
const report = { parts: {} };
let fails = 0;
const fail = (m) => { fails++; console.log('FAIL', m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dec = (b64) => new Uint8Array(Buffer.from(b64, 'base64'));
function scale(px, w, h, k) {
  const o = new Uint8Array(w * h * 4 * k * k), W = w * k;
  for (let y = 0; y < h * k; y++) for (let x = 0; x < W; x++) {
    const s = (((y / k) | 0) * w + ((x / k) | 0)) * 4, d = (y * W + x) * 4;
    o[d] = px[s]; o[d + 1] = px[s + 1]; o[d + 2] = px[s + 2]; o[d + 3] = 255;
  }
  return o;
}
/** Full-pitch schematic into the top-right of a low-res frame. ps.p rows: [x, y, team, slot]. */
function panel(px, w, h, ps) {
  const PW = ps.W, PL = ps.L, S = Math.min(1.55, (h - 70) / PL), pw = Math.round(PW * S), ph = Math.round(PL * S), ox = w - pw - 12, oy = 56;
  const set = (x, y, c) => { if (x < 0 || y < 0 || x >= w || y >= h) return; const o = (y * w + x) * 4; px[o] = c[0]; px[o + 1] = c[1]; px[o + 2] = c[2]; };
  for (let y = -2; y < ph + 2; y++) for (let x = -2; x < pw + 2; x++) set(ox + x, oy + y, (x < 0 || y < 0 || x >= pw || y >= ph) ? [240, 240, 240] : (((y / 18) | 0) % 2 ? [40, 80, 30] : [48, 92, 36]));
  for (let x = 0; x < pw; x++) set(ox + x, oy + (ph >> 1), [200, 200, 200]);
  const flip = ps.own !== 0;   // draw home's own goal at the bottom
  const X = (x) => ox + Math.round(x * S), Y = (y) => oy + ph - 1 - Math.round((flip ? PL - y : y) * S);
  const cb = ps.p.filter((q) => q[2] === 0 && (q[3] === 2 || q[3] === 3));
  const cy = cb.reduce((a, q) => a + Y(q[1]), 0) / cb.length | 0;
  for (let x = 0; x < pw; x++) if ((x >> 2) % 2 === 0) set(ox + x, cy, [255, 120, 40]);
  const dot = (cx, cy, r, c) => { for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 1) set(cx + dx, cy + dy, c); };
  for (const [x, y, t, k] of ps.p) dot(X(x), Y(y), t === 0 && (k === 1 || k === 4) ? 3 : 2, t === 0 ? (k === 1 || k === 4 ? [255, 240, 0] : [255, 130, 20]) : [70, 110, 255]);
  dot(X(ps.ball[0]), Y(ps.ball[1]), 1, [255, 255, 255]);
}

const srv = await startServer();
const browser = await launchBrowser();
const errs = [];

async function openHold(seed) {
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(HOLD);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`console: ${m.text()}`.slice(0, 200)); });
  await page.goto(`${srv.url}/index.html?seed=${seed}`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  return { ctx, page };
}

try {
  if (PARTS.includes('strip')) {
    const VARS = [['stayback', 2], ['overlap', 1]];
    const rows = {};
    for (const [name, mv] of VARS) {
      const { ctx, page } = await openHold(SEED);
      const inst = Array(11).fill(0); inst[1] = mv; inst[4] = mv;
      await page.evaluate(async (inst) => {
        await __SU.game.startMatch({ home: 'BRA', away: 'ARG', formations: ['4-2-3-1', '4-4-2'], insts: [inst, null] });
        const C = await import('/src/game/common.js');
        C.setControl(__SU.game.match().state, 0, -1);
        __SU.game.setZoom(-20);
      }, inst);
      const shots = [];
      let lastT = -1e9;
      for (let tries = 0; tries < 400 && shots.length < 3; tries++) {
        const fr = await page.evaluate(async (lastT) => {
          const C = await import('/src/game/common.js'); const P = await import('/src/game/pitch.js');
          const st = __SU.game.match().state;
          for (let t = 0; t < 30; t++) { if (__SU.game.flow() === 'match:half') __SU.game.nav({ type: 'fire' }); if (st.ctrlOf[0] >= 0) C.setControl(st, 0, -1); __SU.loop.stepN(1); }
          const b = st.ball;
          if (st.tick < 1200 || st.tick - lastT < 240 || st.phase !== 'play' || b.owner < 0 || st.players[b.owner].team !== 0) return null;
          const og = C.ownGoalY(0, st.half), sg = C.attackSign(0, st.half), dep = (y) => (y - og) * sg;
          if (dep(b.y) < P.LENGTH * 0.55) return null;
          __SU.scene.render(1, 0);
          const k = 105 / P.LENGTH, cb = (dep(st.players[2].y) + dep(st.players[3].y)) / 2;
          const px = __SU.renderer.readLowRes(), [w, h] = __SU.renderer.frameSize;
          let s = ''; for (let q = 0; q < px.length; q += 0x8000) s += String.fromCharCode.apply(null, px.subarray(q, q + 0x8000));
          return { tick: st.tick, w, h, b64: btoa(s), ps: { W: P.WIDTH, L: P.LENGTH, own: og, ball: [b.x, b.y], p: st.players.map((q, j) => [q.x, q.y, q.team, j % 11]) },
            fb: [1, 4].map((j) => +((dep(st.players[j].y) - cb) * k).toFixed(1)), ballDepth: +(dep(b.y) * k).toFixed(1) };
        }, lastT);
        if (!fr) continue;
        lastT = fr.tick;
        const px = dec(fr.b64); panel(px, fr.w, fr.h, fr.ps);
        const f = path.join(OUT, `u6v_fb_${name}_${shots.length}.png`);
        fs.writeFileSync(f, encodePNG(scale(px, fr.w, fr.h, 2), fr.w * 2, fr.h * 2));
        // tactical view of the same moment
        await page.evaluate(() => { __SU.game.nav({ type: 'pause' }); __SU.game.nav({ type: 'tabNext' }); __SU.scene.render(1, 0); });
        const scr = await page.evaluate(() => __SU.game.menus.screen);
        const fv = path.join(OUT, `u6v_fb_${name}_${shots.length}_view.png`);
        fs.writeFileSync(fv, await page.screenshot({ scale: 'device' }));
        if (scr !== 'board') fail(`tactical view not open (${scr})`);
        await page.evaluate(() => { __SU.game.nav({ type: 'back' }); __SU.game.nav({ type: 'pause' }); __SU.game.setZoom(-20); __SU.scene.render(1, 0); });
        shots.push({ tick: fr.tick, frame: rel(f), view: rel(fv), fbAboveCB_m105: fr.fb, ballDepth_m105: fr.ballDepth });
        console.log(name, fr.tick, 'FB above CBs (m, 105 scale)', fr.fb, 'ball', fr.ballDepth);
      }
      if (shots.length < 3) fail(`${name}: only ${shots.length} moments`);
      rows[name] = shots;
      await ctx.close();
    }
    report.parts.strip = rows;
    // contact sheet with PIL (labels)
    const py = `
import sys, json
from PIL import Image, ImageDraw
rows = json.loads(sys.argv[1]); out = sys.argv[2]
W, H = 960, 540
sheet = Image.new('RGB', (W * 3 + 16, (H + 34) * 2 + 8), (16, 16, 16))
d = ImageDraw.Draw(sheet)
for r, (name, shots) in enumerate(rows):
    y0 = r * (H + 42)
    for c, s in enumerate(shots[:3]):
        im = Image.open(s['frame']).convert('RGB').resize((W, H), Image.NEAREST)
        sheet.paste(im, (c * (W + 8), y0 + 34))
        d.text((c * (W + 8) + 6, y0 + 8), f"FB {name.upper()}  t={s['tick']}  FB above CBs: {s['fbAboveCB_m105'][0]} / {s['fbAboveCB_m105'][1]} m (105 m pitch)", fill=(255, 240, 0))
sheet.save(out)
`;
    const sheetF = path.join(OUT, 'strip_fb_stayback_vs_overlap.png');
    const r = spawnSync('python3', ['-c', py, JSON.stringify([['stayback', rows.stayback.map((s) => ({ ...s, frame: path.join(ROOT, s.frame) }))], ['overlap', rows.overlap.map((s) => ({ ...s, frame: path.join(ROOT, s.frame) }))]]), sheetF], { encoding: 'utf8' });
    if (r.status !== 0) fail(`sheet: ${r.stderr}`); else console.log('sheet', rel(sheetF));
  }

  if (PARTS.includes('video')) {
    const vdir = fs.mkdtempSync(path.join(os.tmpdir(), 'u6v-'));
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, recordVideo: { dir: vdir, size: { width: 1920, height: 1080 } } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    const T0 = Date.now(), marks = [];
    const mark = (label) => { marks.push({ t: (Date.now() - T0) / 1000, label }); console.log('mark', marks.at(-1)); };
    await page.goto(`${srv.url}/index.html?seed=${SEED}`);
    await page.waitForFunction(() => window.__SU && window.__SU.ready, null, { timeout: 30000, polling: 50 });
    await page.evaluate(() => { try { localStorage.clear(); } catch { /* */ } });
    const nav = (...evs) => page.evaluate((evs) => { for (const e of evs) __SU.game.nav({ type: e }); }, evs);
    const client = (lx, ly) => page.evaluate(([lx, ly]) => {
      const L = __SU.layout, d = window.devicePixelRatio || 1, fw = L.fw || 320, fh = L.fh || 256;
      const ox = Math.max(0, (fw - 320) >> 1), oy = Math.max(0, (fh - 256) >> 1);
      return [L.x / d + (ox + lx + 0.5) * (L.w / d) / fw, L.y / d + (oy + ly + 0.5) * (L.h / d) / fh];
    }, [lx, ly]);
    await page.evaluate(() => { __SU.game.menus.go('play'); __SU.game.menus.openTeams('cpu'); });
    await sleep(400); await nav('fire'); await sleep(900); await nav('fire'); await sleep(600);
    if (await page.evaluate(() => __SU.game.flow()) !== 'menu:squad') fail('squad not open (video)');
    mark('SQUAD BOARD: DRAG A STARTER ONTO ANOTHER = SWAP');
    const pos = await page.evaluate(async () => { const B = await import('/src/game/view/board.js'); const s = __SU.game.menus.squad, T = __SU.T; return B.slotPos((T.formations[s.cfg.form] || T.formations['4-4-2']).slots); });
    const lu0 = await page.evaluate(() => __SU.game.menus.squad.cfg.lineup.slice());
    async function drag(a, b) {
      const [ax, ay] = await client(...a), [bx, by] = await client(...b);
      await page.mouse.move(ax, ay); await sleep(300); await page.mouse.down(); await sleep(200);
      for (let i = 1; i <= 25; i++) { await page.mouse.move(ax + (bx - ax) * i / 25, ay + (by - ay) * i / 25); await sleep(25); }
      await sleep(700); await page.mouse.up(); await sleep(700);
    }
    await sleep(300);
    await drag(pos[9], pos[6]);
    const lu1 = await page.evaluate(() => __SU.game.menus.squad.cfg.lineup.slice());
    report.parts.videoSwap = { before: [lu0[6], lu0[9]], after: [lu1[6], lu1[9]] };
    mark('BENCH PLAYER ONTO A STARTER = SUBSTITUTION');
    await drag([40, 139 + 18 + 3], pos[1]);
    const lu2 = await page.evaluate(() => __SU.game.menus.squad.cfg.lineup.slice());
    report.parts.videoSub = { slot: 1, out: lu1[1], in: lu2[1] };
    if (lu2[1] === lu1[1]) fail('video sub failed');
    await sleep(700);
    mark('MATCH: EACH PASS HANDS CONTROL TO THE RECEIVER');
    await nav('pause');   // P = play
    await page.waitForFunction(() => __SU.game.match()?.state?.phase === 'play', null, { timeout: 30000, polling: 100 });
    await page.evaluate(() => {
      const m = __SU.game.match(), st = m.state, orig = m.step.bind(m);
      window.__K = [];
      m.step = (...a) => {
        const human = st.players.map((p) => p.ctrl >= 0);
        const ev = orig(...a);
        for (const e of ev) if (e.kind === 'kick' && e.team === 0) window.__K.push({ tick: st.tick, by: e.by, type: e.type, to: e.to, humanKick: human[e.by], ctrl: st.ctrlOf[0] });
        return ev;
      };
    });
    const tEnd = Date.now() + 19000;
    const down = new Set();
    const setKeys = async (want) => { for (const k of ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']) { if (want.has(k) && !down.has(k)) { await page.keyboard.down(k); down.add(k); } else if (!want.has(k) && down.has(k)) { await page.keyboard.up(k); down.delete(k); } } };
    let passes = 0, lastPass = 0;
    while (Date.now() < tEnd) {
      const s = await page.evaluate(() => { const st = __SU.game.match().state, c = st.ctrlOf[0], p = c >= 0 ? st.players[c] : null, b = st.ball;
        let best = null, bd = 1e9; if (p) for (let j = 1; j < 11; j++) { if (j === c) continue; const q = st.players[j], d = Math.hypot(q.x - p.x, q.y - p.y), ahead = (q.y - p.y) * (st.half === 0 ? 1 : -1); if (d > 7 && d < 22 && d < bd) { bd = d; best = [q.x - p.x, q.y - p.y]; } }
        return { phase: st.phase, c, owner: b.owner, best, bx: b.x - (p?.x ?? 0), by: b.y - (p?.y ?? 0) }; });
      if (s.phase !== 'play' && s.phase !== 'kickoff' && s.phase !== 'throw' && s.phase !== 'goalkick') { await setKeys(new Set()); await sleep(80); continue; }
      if (s.c >= 0 && s.owner === s.c && s.best && Date.now() - lastPass > 600) {
        const [dx, dy] = s.best, a = Math.hypot(dx, dy), w = new Set();
        if (dx / a > 0.38) w.add('ArrowRight'); if (dx / a < -0.38) w.add('ArrowLeft'); if (dy / a > 0.38) w.add('ArrowDown'); if (dy / a < -0.38) w.add('ArrowUp');
        await setKeys(w); await sleep(120);
        await page.keyboard.down('Space'); await sleep(70); await page.keyboard.up('Space');
        passes++; lastPass = Date.now(); await sleep(350); await setKeys(new Set()); continue;
      }
      if (s.c >= 0 && s.owner !== s.c) { const a = Math.hypot(s.bx, s.by) || 1, w = new Set(); if (a > 1.2) { if (s.bx / a > 0.38) w.add('ArrowRight'); if (s.bx / a < -0.38) w.add('ArrowLeft'); if (s.by / a > 0.38) w.add('ArrowDown'); if (s.by / a < -0.38) w.add('ArrowUp'); } await setKeys(w); }
      await sleep(60);
    }
    await setKeys(new Set());
    const kicks = await page.evaluate(() => window.__K);
    const human = kicks.filter((k) => k.humanKick && k.to >= 0 && k.to < 11);
    report.parts.video = { passesTried: passes, kicksWithReceiver: human.length, controlOnReceiver: human.filter((k) => k.ctrl === k.to).length, kicks: kicks.slice(0, 40), marks };
    console.log('video kicks', JSON.stringify(report.parts.video).slice(0, 400));
    const vpath = await page.video().path();
    await ctx.close();
    const total = (Date.now() - T0) / 1000;
    const txt = (s) => s.replace(/:/g, '\\:').replace(/'/g, '');
    const draw = marks.map((m, i) => `drawtext=text='${txt(m.label)}':x=40:y=40:fontsize=40:fontcolor=yellow:box=1:boxcolor=black@0.7:boxborderw=12:enable='between(t,${m.t.toFixed(2)},${(marks[i + 1]?.t ?? total).toFixed(2)})'`).join(',');
    const start = Math.max(0, marks[0].t - 1);
    const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', vpath, '-ss', String(start), '-vf', `${draw},scale=1920:1080`, '-r', '30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '28', VIDEO], { encoding: 'utf8' });
    if (r.status !== 0) fail(`ffmpeg: ${r.stderr}`); else console.log('video', rel(VIDEO));
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', VIDEO], { encoding: 'utf8' });
    report.parts.videoDuration_s = Number(probe.stdout.trim());
  }
} finally {
  report.errors = errs;
  fs.writeFileSync(path.join(OUT, 'u6-verify-frames.json'), JSON.stringify(report, null, 1));
  await browser.close(); srv.close?.();
}
if (errs.length) fail(`page errors: ${errs.slice(0, 3).join(' | ')}`);
console.log(fails ? `FAILED ${fails}` : 'OK');
process.exit(fails ? 1 : 0);
