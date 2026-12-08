// u3-verify-frames.mjs — U3 verify captures (reviewer tool, no src changes).
//
// Real game (index.html?go=match, hold mode, 1920x1080, default zoom), the human slot released
// to the CPU at tick 0 (common.setControl(state, 0, -1)) so the match plays itself. Every capture
// is the low-res framebuffer (HUD included) as <name>.png and nearest ×2 as <name>_x2.png, plus a
// ×6 close-up crop where it helps (<name>_crop_x6.png).
//
//   A. natural match (seed --seed, then seed+1.. until everything is found or --matches):
//      referee_follow_a/b, slide_start/slide_end (+ distance in m and px), keeper_hold (attackers
//      in the box at the hold start / now), keeper_save (dive that did not concede), yellow_card
//      (+ HUD banner), red_card, red_walkoff.
//   B. ball (separate page: the ball is placed by hand): ball_roll_1..3 (consecutive ticks,
//      9 m/s on the ground) + ball_roll_strip_x6, ball_shadow_rest / ball_shadow_roll close-ups.
//   C. --video <mp4>: 20 s real time around the first card of the seed found in A (the page is
//      stepped in hold mode to card − lead s, then released to rAF and recorded).
//
//   node tools/qa/u3-verify-frames.mjs [--out docs/tracking/rounds/U3/frames] [--seed 7] [--matches 12]
//                                      [--video docs/tracking/rounds/U3/play.mp4] [--lead 12] [--only keeper_hold,red_card] [--skipcards N]
// (HELD is BALL_FLAGS bit 2.)

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U3/frames'));
let SKIPC = Number(args.skipcards || 0);
const SEED0 = Number(args.seed || 7), MATCHES = Number(args.matches || 12), LEAD = Number(args.lead || 12);
const report = { date: new Date().toISOString(), captures: {}, slide: null, keeperHold: null, cards: [], video: null, errors: [], seedsUsed: [] };
const HOLD = () => { const QA = (window.__QA = { hold: true, held: [] }); const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (cb) => { if (QA.hold) { QA.held.push(cb); return -1; } return raf(cb); }; };

const srv = await startServer();
const browser = await launchBrowser();

async function newPage({ hold = true, video = null } = {}) {
  const ctxB = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1,
    ...(video ? { recordVideo: { dir: video, size: { width: 1920, height: 1080 } } } : {}) });
  if (hold) await ctxB.addInitScript(HOLD);
  const page = await ctxB.newPage();
  page.on('pageerror', (e) => report.errors.push(e.message));
  return { ctxB, page };
}
async function openMatch(page, seed) {
  await page.goto(`${srv.url}/index.html?go=match&home=BRA&away=ARG&seed=${seed}`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000, polling: 50 });
  await page.waitForFunction(() => window.__SU.game?.match(), null, { timeout: 30000, polling: 50 });
  // CPU vs CPU: release the human slot (the AI drives every player from now on)
  await page.evaluate(async () => { const C = await import('/src/game/common.js'); C.setControl(__SU.game.match().state, 0, -1); });
}

/** Render, read the low-res frame (HUD included), write <name>.png + _x2 (+ optional crop ×6 around frame px c). */
async function grab(page, name, { crop = null, cw = 40, ch = 40, up = 6 } = {}) {
  const d = await page.evaluate(() => {
    __SU.scene.render(1, 0);
    const r = __SU.renderer, px = r.readLowRes(), [fw, fh] = r.frameSize;
    return { fw, fh, img: Array.from(px), zoom: __SU.zoomInfo?.() ?? null };
  });
  const rgba = Uint8Array.from(d.img);
  fs.writeFileSync(path.join(out, `${name}.png`), encodePNG(rgba, d.fw, d.fh));
  fs.writeFileSync(path.join(out, `${name}_x2.png`), encodePNG(upscale(rgba, d.fw, d.fh, 2), d.fw * 2, d.fh * 2));
  if (crop) {
    const c = new Uint8Array(cw * ch * 4);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const sx = Math.round(crop[0]) - (cw >> 1) + x, sy = Math.round(crop[1]) - (ch >> 1) + y;
      if (sx < 0 || sy < 0 || sx >= d.fw || sy >= d.fh) continue;
      for (let k = 0; k < 4; k++) c[(y * cw + x) * 4 + k] = rgba[(sy * d.fw + sx) * 4 + k];
    }
    fs.writeFileSync(path.join(out, `${name}_crop_x${up}.png`), encodePNG(upscale(c, cw, ch, up), cw * up, ch * up));
  }
  report.captures[name] = { frame: [d.fw, d.fh], zoom: d.zoom ? { scale: d.zoom.scale, offset: d.zoom.offset } : null, file: rel(path.join(out, `${name}_x2.png`)) };
  return { fw: d.fw, fh: d.fh, rgba };
}

/** In-page: info about the state used by the scanner. */
const PAGE_HELPERS = `
  window.__V = {
    m: () => __SU.game.match(),
    st: () => __SU.game.match().state,
    wpx: (i) => { const m = __SU.game.match(), d = m.view.characters.find((c) => c.id === i); return d ? [d.rootPx[0], d.rootPx[1]] : null; },
    scr: (i) => { __SU.scene.render(1, 0); const m = __SU.game.match(), d = m.mv.characters?.find?.((c) => c.id === i) || m.view.characters.find((c) => c.id === i); const cam = m.view.camPx; return d ? [d.rootPx[0] - cam[0], d.rootPx[1] - cam[1]] : null; },
    refPx: () => { __SU.scene.render(1, 0); const g = __SU.renderer.readGBuffer(); let n = 0; for (let i = 0; i < g.id.length; i++) if (g.id[i] === 62) n++; return n; },
    inBox: (team) => { const st = __SU.game.match().state, P = window.__P; const end = P.defendedEnd(team, st.half); let n = 0; for (const p of st.players) if (p.team !== team && !p.sentOff && P.objInPenaltyBox(p, end)) n++; return n; },
  };`;

try {
  // ---------------- A. natural match ----------------
  const need = new Set(args.only ? String(args.only).split(',') : ['referee_follow_a', 'referee_follow_b', 'slide', 'keeper_hold', 'keeper_save', 'yellow_card', 'red_card']);
  let videoPlan = null;
  for (let mi = 0; mi < MATCHES && need.size; mi++) {
    const seed = SEED0 + mi;
    const { ctxB, page } = await newPage();
    await openMatch(page, seed);
    await page.evaluate(async (h) => { window.__P = await import('/src/game/pitch.js'); (0, eval)(h); }, PAGE_HELPERS);
    report.seedsUsed.push(seed);
    let lastYR = 0, stepCount = 0;
    for (let guard = 0; guard < 4000 && need.size; guard++) {
      // step tick by tick (in page) until something interesting happens; returns what
      const ev = await page.evaluate(({ need, lastYR }) => {
        const m = __SU.game.match(), st = m.state, b = st.ball;
        for (let n = 0; n < 1200; n++) {
          if (st.phase === 'end') return { kind: 'end', tick: st.tick };
          if (st.phase === 'halftime') __SU.game.actions('continue');
          __SU.loop.stepN(1);
          const a = st.aux, yr = (a.yel0 || 0) + (a.yel1 || 0) + (a.red0 || 0) + (a.red1 || 0);
          if (yr > lastYR) {
            const red = (a.red0 || 0) + (a.red1 || 0);
            return { kind: 'card', tick: st.tick, yr, red, target: st.referee?.target ?? -1, act: st.referee?.act };
          }
          if (st.phase !== 'play') continue;
          if (need.includes('slide')) {
            for (const p of st.players) if (p.act === 'slide' && p.actT < 0.02 && !p.sentOff) return { kind: 'slide', tick: st.tick, i: p.id, x: p.x, y: p.y };
          }
          const gk = b.owner >= 0 && (b.owner === 0 || b.owner === 11);
          if (need.includes('keeper_hold') && gk && (b.flags & 2) && a.holdT > 0 && a.holdT < 0.02) {
            return { kind: 'hold', tick: st.tick, gk: b.owner, team: st.players[b.owner].team };
          }
          if (need.includes('keeper_save')) for (const k of [0, 11]) { const p = st.players[k]; if (p.act === 'dive' && p.actT > 0.15 && p.actT < 0.17) return { kind: 'dive', tick: st.tick, gk: k }; }
          if ((need.includes('referee_follow_a') && st.tick > 1500) || (need.includes('referee_follow_b') && st.tick > 6000)) return { kind: 'follow', tick: st.tick };
        }
        return { kind: 'none', tick: st.tick };
      }, { need: [...need], lastYR });
      stepCount = ev.tick;
      if (ev.kind === 'end') break;
      if (ev.kind === 'follow') {
        const name = need.has('referee_follow_a') ? 'referee_follow_a' : 'referee_follow_b';
        const px = await page.evaluate(() => __V.refPx());
        if (px > 30) {
          const info = await page.evaluate(() => { const st = __V.st(), r = st.referee, b = st.ball; return { ref: [+r.x.toFixed(1), +r.y.toFixed(1)], act: r.act, ball: [+b.x.toFixed(1), +b.y.toFixed(1)], dBall: +Math.hypot(r.x - b.x, r.y - b.y).toFixed(1) }; });
          await grab(page, name);
          report.captures[name].info = { seed, tick: ev.tick, refPx: px, ...info };
          need.delete(name);
        } else await page.evaluate(() => __SU.loop.stepN(30));
        continue;
      }
      if (ev.kind === 'slide') {
        const s0 = await page.evaluate((i) => __V.scr(i), ev.i);
        // the slider must be on screen (≥ 24 px inside the low-res frame) at the start
        if (!s0 || s0[0] < 24 || s0[1] < 24 || s0[0] > 456 || s0[1] > 246) continue;
        const w0 = await page.evaluate((i) => __V.wpx(i), ev.i);
        await grab(page, 'slide_start', { crop: s0, cw: 96, ch: 64, up: 4 });
        // follow the slide to its end (slide 0.5 s, then down until he is still)
        const end = await page.evaluate((i) => {
          const st = __V.st(), p = st.players[i]; let n = 0;
          while (n < 120 && (p.act === 'slide' || (p.act === 'down' && Math.hypot(p.vx, p.vy) > 0.05))) { __SU.loop.stepN(1); n++; }
          return { n, x: p.x, y: p.y, act: p.act, ws: __SU.T?.render?.worldScale ?? null };
        }, ev.i);
        const s1 = await page.evaluate((i) => __V.scr(i), ev.i);
        const w1 = await page.evaluate((i) => __V.wpx(i), ev.i);
        const g = await grab(page, 'slide_end', { crop: s0 && s1 ? [(s0[0] + s1[0]) / 2, (s0[1] + s1[1]) / 2] : s1, cw: 96, ch: 64, up: 4 });
        void g;
        const dm = Math.hypot(end.x - ev.x, end.y - ev.y), dpx = w0 && w1 ? Math.hypot(w1[0] - w0[0], w1[1] - w0[1]) : null;   // world (camera-independent) frame px
        report.slide = { seed, tick: ev.tick, player: ev.i, ticks: end.n, dist_m: +dm.toFixed(2), dist_px: dpx && +dpx.toFixed(1), from_px: s0, to_px: s1 };
        console.log('slide', JSON.stringify(report.slide));
        need.delete('slide');
        continue;
      }
      if (ev.kind === 'hold') {
        const atStart = await page.evaluate((t) => __V.inBox(t), ev.team);
        // 1.0 s into the hold
        const r = await page.evaluate((t) => { const st = __V.st(), b = st.ball, k = b.owner; const xs = []; for (let n = 0; n < 60; n++) { __SU.loop.stepN(1); if (n % 15 === 14) xs.push(__V.inBox(t)); if (!(b.flags & 2)) return { released: n, xs }; } return { released: -1, xs, gk: k }; }, ev.team);
        const s = await page.evaluate((k) => __V.scr(k), ev.gk);
        if (r.released >= 0 && atStart === 0) continue;   // nothing to show: look for another hold
        await grab(page, 'keeper_hold', { crop: s, cw: 160, ch: 100, up: 3 });
        // follow it to the release
        const rel2 = await page.evaluate((t) => { const st = __V.st(), b = st.ball; let n = 0; while (n < 240 && (b.flags & 2)) { __SU.loop.stepN(1); n++; } return { more: n, inBoxAtRelease: __V.inBox(t), holdT: +st.aux.holdT.toFixed(2) }; }, ev.team);
        report.keeperHold = { seed, tick: ev.tick, keeper: ev.gk, attackersInBoxAtStart: atStart, inBoxEvery0_25s: r.xs, ...rel2 };
        console.log('hold', JSON.stringify(report.keeperHold));
        need.delete('keeper_hold');
        continue;
      }
      if (ev.kind === 'dive') {
        const s = await page.evaluate((k) => __V.scr(k), ev.gk);
        const g = await grab(page, 'keeper_save_try', { crop: s, cw: 120, ch: 80, up: 4 });
        void g;
        const res = await page.evaluate(() => { const st = __V.st(); const g0 = st.score ? st.score.slice() : null; for (let n = 0; n < 90; n++) { __SU.loop.stepN(1); if (st.phase === 'goal') return { goal: true, g0 }; } return { goal: false }; });
        if (!res.goal) {
          for (const suf of ['', '_x2', '_crop_x4']) fs.renameSync(path.join(out, `keeper_save_try${suf}.png`), path.join(out, `keeper_save${suf}.png`));
          report.captures.keeper_save = { ...report.captures.keeper_save_try, file: rel(path.join(out, 'keeper_save_x2.png')), info: { seed, tick: ev.tick, keeper: ev.gk } };
          delete report.captures.keeper_save_try;
          need.delete('keeper_save');
        }
        continue;
      }
      if (ev.kind === 'card') {
        lastYR = ev.yr;
        if (SKIPC > 0) { SKIPC--; continue; }   // --skipcards N: ignore the first N cards (pick a later one)
        const isRed = ev.red > (report.cards.filter((c) => c.red).length);
        const card = await page.evaluate(() => { const st = __V.st(), r = st.referee; const p = st.players[r.target] ?? null; return { act: r.act, next: r.next, target: r.target, player: p ? { id: p.id, team: p.team, card: p.card, sentOff: p.sentOff } : null, phase: st.phase }; });
        report.cards.push({ seed, tick: ev.tick, red: isRed, ...card });
        if (!videoPlan) videoPlan = { seed, cardTick: ev.tick };
        const want = isRed ? 'red_card' : 'yellow_card';
        if (!need.has(want)) continue;
        // whistle hold 0.6 s → card raised (cardShow 1.6 s); the banner slides in with the card
        await page.evaluate(() => __SU.loop.stepN(54));
        const ref = await page.evaluate(() => { const st = __V.st(), r = st.referee; return { act: r.act, actT: +r.actT.toFixed(2), target: r.target }; });
        const rs = await page.evaluate(() => { const r = __V.scr(22); return r ? [r[0], r[1] - 10] : null; });   // referee draw id 22
        await grab(page, want, { crop: rs, cw: 64, ch: 56, up: 6 });
        report.captures[want].info = { seed, tick: ev.tick, ref, recipient: card.player };
        need.delete(want);
        if (isRed && card.player) {
          // walking off: 3 s later
          await page.evaluate(() => __SU.loop.stepN(180));
          const w = await page.evaluate((i) => { const st = __V.st(), p = st.players[i]; return { x: +p.x.toFixed(2), y: +p.y.toFixed(2), act: p.act, drawn: __V.m().view.characters.some((d) => d.id === i), scr: __V.scr(i), phase: st.phase }; }, card.player.id);
          await grab(page, 'red_walkoff', w.scr ? { crop: w.scr, cw: 96, ch: 64, up: 4 } : {});
          report.captures.red_walkoff.info = { seed, player: card.player.id, ...w };
        }
        continue;
      }
    }
    console.log(`seed ${seed}: stepped to ${stepCount}, still need ${[...need].join(',') || '-'}`);
    await ctxB.close();
  }
  report.missing = [...need];

  // ---------------- B. ball roll + shadow ----------------
  if (!args.only) {
    const { ctxB, page } = await newPage();
    await openMatch(page, SEED0);
    await page.evaluate(() => __SU.loop.stepN(900));
    const place = (vx, vy) => page.evaluate(({ vx, vy }) => {
      const m = __SU.game.match(), st = m.state, b = st.ball;
      let best = null, bd = -1;
      for (let gx = 0.3; gx <= 0.7; gx += 0.05) for (let gy = 0.35; gy <= 0.65; gy += 0.05) {
        const x = gx * 90, y = gy * 146; let d = 1e9;
        for (const p of st.players) { if (p.sentOff) continue; const dd = (p.x - x) ** 2 + (p.y - y) ** 2; if (dd < d) d = dd; }
        if (d > bd) { bd = d; best = [x, y]; }
      }
      b.x = best[0]; b.y = best[1]; b.z = 0; b.vx = vx; b.vy = vy; b.vz = 0; b.spin = 0; b.owner = -1; b.flags = 0;
      m.cam.reset?.(st);
    }, { vx, vy });
    const centre = () => page.evaluate(() => { const p = __SU.renderer.getPass('ball'); return [p.centre[0], p.centre[1]]; });
    // rest: shadow close-up
    await place(0, 0);
    await page.evaluate(() => { __SU.loop.stepN(2); __SU.scene.render(1, 0); });
    await grab(page, 'ball_shadow_rest', { crop: await centre(), cw: 24, ch: 24, up: 10 });
    // rolling 9 m/s: 3 consecutive ticks
    await place(9, 0);
    const strip = [];
    for (let k = 1; k <= 3; k++) {
      await page.evaluate(() => __SU.loop.stepN(1));
      const g = await page.evaluate(() => { __SU.scene.render(1, 1 / 60); const b = __SU.game.match().state.ball, rot = __SU.game.match().mv.ballView.ball.rot; return { x: +b.x.toFixed(3), z: +b.z.toFixed(3), v: +Math.hypot(b.vx, b.vy).toFixed(2), rot: Array.from(rot).map((v) => +v.toFixed(4)) }; });
      const c = await centre();
      const f = await grab(page, `ball_roll_${k}`, { crop: c, cw: 24, ch: 24, up: 10 });
      const cw = 16, ch = 16, cr = new Uint8Array(cw * ch * 4);
      for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) { const sx = c[0] - 8 + x, sy = c[1] - 8 + y; for (let q = 0; q < 4; q++) cr[(y * cw + x) * 4 + q] = f.rgba[(sy * f.fw + sx) * 4 + q]; }
      strip.push({ cr, ...g, centre: c });
    }
    {
      const cw = 16, ch = 16, SW = cw * 3 + 2, s = new Uint8Array(SW * ch * 4);
      strip.forEach((f, i) => { for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) for (let q = 0; q < 4; q++) s[(y * SW + i * (cw + 1) + x) * 4 + q] = f.cr[(y * cw + x) * 4 + q]; });
      for (const xx of [cw, 2 * cw + 1]) for (let y = 0; y < ch; y++) { const o = (y * SW + xx) * 4; s[o] = s[o + 1] = s[o + 2] = 255; s[o + 3] = 255; }
      fs.writeFileSync(path.join(out, 'ball_roll_strip_x10.png'), encodePNG(upscale(s, SW, ch, 10), SW * 10, ch * 10));
      // ball pixels (r ≤ 3 px around the centre) that changed between consecutive frames
      const changed = [];
      for (let k = 1; k < 3; k++) { let n = 0; for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) { const o = (y * cw + x) * 4; if ([0, 1, 2].some((q) => strip[k].cr[o + q] !== strip[k - 1].cr[o + q])) n++; } changed.push(n); }
      report.ballRoll = { frames: strip.map(({ cr, ...r }) => r), changedPxBetweenFrames: changed };
      console.log('ball roll', JSON.stringify(report.ballRoll));
    }
    await page.evaluate(() => __SU.loop.stepN(3));
    await grab(page, 'ball_shadow_roll', { crop: await centre(), cw: 24, ch: 24, up: 10 });
    await ctxB.close();
  }

  // ---------------- C. video ----------------
  if (args.video && videoPlan) {
    const vdir = ensureDir(path.resolve(ROOT, 'docs/tracking/rounds/scratch/u3-video'));
    for (const f of fs.readdirSync(vdir)) fs.unlinkSync(path.join(vdir, f));
    const { ctxB, page } = await newPage({ hold: true, video: vdir });
    await openMatch(page, videoPlan.seed);
    const startTick = Math.max(60, videoPlan.cardTick - LEAD * 60);
    const at = await page.evaluate((T) => { const st = __SU.game.match().state; while (st.tick < T && st.phase !== 'end') { if (st.phase === 'halftime') __SU.game.actions('continue'); __SU.loop.stepN(1); } return st.tick; }, startTick);
    const t0 = Date.now();
    await page.evaluate(() => { const QA = window.__QA; QA.hold = false; const h = QA.held.splice(0); for (const cb of h) requestAnimationFrame(cb); });
    await page.waitForTimeout(21000);
    const fin = await page.evaluate(() => { const st = __SU.game.match().state, a = st.aux; return { tick: st.tick, fouls: a.fouls0 + a.fouls1, yel: a.yel0 + a.yel1, red: a.red0 + a.red1, fps: __SU.loop?.stats?.fps ?? null }; });
    const wall = Date.now() - t0;
    const vpath = await page.video().path();
    await ctxB.close();
    const mp4 = path.resolve(ROOT, args.video);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', '-20.5', '-i', vpath, '-t', '20', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '22', '-r', '30', mp4]);
    report.video = { file: rel(mp4), seed: videoPlan.seed, startTick: at, cardTick: videoPlan.cardTick, endTick: fin.tick, simSeconds: +((fin.tick - at) / 60).toFixed(1), wall_ms: wall, ...fin };
    console.log('video', JSON.stringify(report.video));
  }
} finally { await browser.close(); await srv.close(); }
fs.writeFileSync(path.join(out, args.only ? `u3-verify-frames-${String(args.only).replace(/,/g, '+')}.json` : 'u3-verify-frames.json'), JSON.stringify(report, null, 1));
console.log('missing', report.missing, 'errors', report.errors.length);
