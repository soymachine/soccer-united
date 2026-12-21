#!/usr/bin/env node
// u16-skill-shots.mjs — U16/R1 (D-U16-R1-5): browser frames of the dribbling moves.
//   node tools/qa/u16-skill-shots.mjs [--move cut|knockon|dragback|stepover|roulette|all] [--out docs/tracking/rounds/U16/shots]
// U17/R2: + stepover (no stick at the second tap; the CPU defender starts 13 m ahead, a dribbling-10 carrier
// v a tackling/positioning-1 defender so the bite shows) and roulette (back diagonal: back + ArrowRight).
// 1) MATCH: the real game (index.html, hold mode, __SU.game.startMatch). Once in play the P1 carrier is
//    put alone with the ball, a CPU defender 16 m ahead; then the real KEYBOARD drives him (forward held,
//    ShiftLeft tapped twice 6 ticks apart, the stick flicked for the move 2 ticks before the second tap:
//    ArrowRight = cut, ArrowUp = knock-on, ArrowDown = drag-back). Frames every 3 ticks from 3 ticks
//    before the second tap → <move>_strip.png (crops 128×112 around the carrier, ×2) + per-frame PNGs.
// 2) POSES: ?scene=poses&clip=skill_* contact sheets (the inspector's own sheet, 8 facings × keys).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, startServer, launchBrowser, openScene, readLowRes, ensureDir, parseArgs, rel, FRAME_W, FRAME_H } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const a = parseArgs();
const outDir = ensureDir(path.resolve(ROOT, a.out || 'docs/tracking/rounds/U16/shots'));
const moves = !a.move || a.move === 'all' ? ['cut', 'knockon', 'dragback', 'stepover', 'roulette'] : [a.move];
const FLICK = { cut: 'ArrowRight', knockon: 'ArrowUp', dragback: 'ArrowDown' };
const CW = 128, CH = 112, S = 2;

const srv = await startServer();
const browser = await launchBrowser();
try {
  for (const mv of moves) {
    const r = await openScene(browser, srv.url, { seed: '3' }, { hold: true });
    if (!r.ok) throw new Error(`game scene: ${r.error}`);
    const page = r.page;
    const step = (n) => page.evaluate((n) => { __SU.loop.stepN(n); __SU.scene.render(1, 0); return __SU.game.flow(); }, n);
    await step(5);
    await page.evaluate(() => __SU.game.startMatch({}));
    await page.waitForFunction(() => __SU.game.flow().startsWith('match'), null, { timeout: 15000, polling: 50 });
    for (let k = 0; k < 60 && !(await page.evaluate(() => __SU.game.match().state.phase === 'play')); k++) await step(30);
    // the scene: P1's carrier alone with the ball, attacking up or down; one CPU defender 16 m ahead
    const { sgn } = await page.evaluate(async (mv) => {
      const P = await import('/src/game/pitch.js');
      const st = __SU.game.match().state, i = st.ctrlOf[0], p = st.players[i], b = st.ball;
      const gy = P.defendedEnd(0, st.half) === 0 ? P.LENGTH : 0, sgn = gy > P.LENGTH / 2 ? 1 : -1;   // sgn: +1 = attacking −y
      const put = (q, x, y, f) => { q.x = x; q.y = y; q.vx = 0; q.vy = 0; q.face = f; q.act = 'idle'; q.actT = 0; };
      const face = sgn > 0 ? -Math.PI / 2 : Math.PI / 2;
      for (let k = 1; k < 22; k++) if (k !== i && k !== 11) put(st.players[k], 3 + (k % 11) * 0.9, k < 11 ? gy - sgn * 2 : gy - sgn * (P.LENGTH - 6), 0);
      put(p, P.CX, gy - sgn * 40, face); p.spr = 1;
      put(st.players[15], P.CX + 0.5, p.y - sgn * (mv === 'stepover' ? 13 : 16), -face);
      if (mv === 'stepover') { p.attr.dribbling = 10; st.players[15].attr.tackling = 1; st.players[15].attr.positioning = 1; }
      b.owner = i; b.flags = 0; b.x = p.x; b.y = p.y - sgn * 0.5; b.z = 0; b.vx = b.vy = b.vz = 0; b.lastTouch = i; b.lastTeam = 0;
      st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1; st.aux.offRule = 0;
      window.__u16 = { i, sgn };
      return { sgn };
    }, mv);
    const fwd = sgn > 0 ? 'ArrowUp' : 'ArrowDown', back = sgn > 0 ? 'ArrowDown' : 'ArrowUp';
    const flick = mv === 'knockon' ? fwd : mv === 'dragback' ? back : mv === 'stepover' ? null : mv === 'roulette' ? back : 'ArrowRight';
    // ticks: fwd held from 0; ShiftLeft taps 20–21 and T2..T2+3; the flick from T2 − 2
    const T2 = 26, frames = [];
    await page.keyboard.down(fwd);
    for (let t = 0; t <= T2 + 36; t++) {
      if (t === 20 || t === T2) await page.keyboard.down('ShiftLeft');
      if (t === 22 || t === T2 + 4) await page.keyboard.up('ShiftLeft');
      if (t === T2 - 2 && flick !== fwd) {
        await page.keyboard.up(fwd);
        if (flick) await page.keyboard.down(flick);
        if (mv === 'roulette') await page.keyboard.down('ArrowRight');   // back + right = the back diagonal
      }
      await step(1);
      if (t >= T2 - 3 && (t - (T2 - 3)) % 3 === 0) {
        const info = await page.evaluate(() => {
          const st = __SU.game.match().state, p = st.players[window.__u16.i];
          const d = __SU.match?.view?.draws?.[window.__u16.i];
          return { act: p.act, skill: p.skill, root: d?.rootPx ? [d.rootPx[0], d.rootPx[1]] : null, own: st.ball.owner, def: st.players[15].act + (st.players[15].act === 'skill' ? '/' + st.players[15].skill : '') };
        });
        frames.push({ t, info, px: await readLowRes(page) });
      }
    }
    await page.close();
    // crop around the carrier: the frame centre if the draw's root pixel is unknown
    const strip = new Uint8Array(CW * frames.length * CH * 4);
    frames.forEach((f, k) => {
      fs.writeFileSync(path.join(outDir, `${mv}_t${f.t}.png`), encodePNG(f.px, FRAME_W, FRAME_H));
      // the camera leads the play: the carrier is drawn near the frame's upper middle (root pixel if known)
      const cx = FRAME_W / 2 + 16, cy = 96;   // (draw rootPx is in world px, not frame px)
      const x0 = Math.max(0, Math.min(FRAME_W - CW, cx - CW / 2)), y0 = Math.max(0, Math.min(FRAME_H - CH, Math.round(cy - CH * 0.6)));
      for (let y = 0; y < CH; y++) for (let x = 0; x < CW; x++) {
        const si = ((y0 + y) * FRAME_W + x0 + x) * 4, di = (y * CW * frames.length + k * CW + x) * 4;
        strip[di] = f.px[si]; strip[di + 1] = f.px[si + 1]; strip[di + 2] = f.px[si + 2]; strip[di + 3] = 255;
      }
    });
    const W = CW * frames.length;
    const file = path.join(outDir, `${mv}_strip.png`);
    fs.writeFileSync(file, encodePNG(upscale(strip, W, CH, S), W * S, CH * S));
    console.log(mv, rel(file), frames.map((f) => `${f.t}:${f.info.act}${f.info.act === 'skill' ? '/' + f.info.skill : ''}${f.info.own === -1 ? '(loose)' : ''}${f.info.def.startsWith('skill') ? '[def ' + f.info.def + ']' : ''}`).join(' '));
  }
  // pose inspector sheets
  for (const clip of ['skill_cut', 'skill_knockon', 'skill_dragback', 'skill_stepover', 'skill_roulette']) {
    const r = await openScene(browser, srv.url, { scene: 'poses', clip, frames: '1' }, { viewport: { width: 1100, height: 1400 } });
    if (!r.ok) { console.log('poses', clip, r.error); await r.page.close(); continue; }
    await r.page.waitForTimeout(800);
    const file = path.join(outDir, `poses_${clip}.png`);
    await r.page.screenshot({ path: file, fullPage: true });
    console.log('poses', clip, rel(file), r.console.length ? r.console.join(' | ') : '');
    await r.page.close();
  }
} finally {
  await browser.close();
  await srv.close();
}
