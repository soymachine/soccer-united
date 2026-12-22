#!/usr/bin/env node
// u73-video.mjs — U73: a human free kick near the goal, in the real game with its HUD, raw low-res frames (30 per second).
// node tools/qa/u73-video.mjs --out dir [--bar 0.72] [--dx -8] [--dy 22] [--turn 20 (ticks of stick, even)] [--seed 1] [--n 330]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';
const a = parseArgs(), out = ensureDir(path.resolve(ROOT, a.out)), srv = await startServer(), br = await launchBrowser();
try {
  const { page, ok, error } = await openScene(br, srv.url, { seed: String(a.seed || 1) }, { hold: true, viewport: { width: 960, height: 768 } });
  if (!ok) throw new Error(error);
  await page.evaluate(() => { Object.assign(window.__SU.options, { pitchSize: 'huge' }); window.__SU.game.startMatch({ mode: 'cpu', home: 'BRA', away: 'ARG' }); });
  const step = (n) => page.evaluate((n) => { const S = window.__SU; S.loop.stepN(n); const st = S.match?.state; return st ? [st.phase, st.aux.spWait, st.tick, String(st.score)] : null; }, n);
  let q = null;
  for (let k = 0; k < 400 && !(q && q[2] > 5 && q[0] === 'play'); k++) { q = await step(q ? 20 : 1); if (!q) await page.waitForTimeout(20); }
  const bar = await page.evaluate(async ([dx, dy]) => {
    const R = await import('/src/game/rules.js'), M = await import('/src/game/sim.js'), C = await import('/src/game/common.js'), P = await import('/src/game/pitch.js');
    const st = window.__SU.match.state, T = window.__SU.match.T, gy = C.attackGoalY(0, st.half);
    R.award(M.createSim(T), st, 'freekick', 0, P.CX + dx, gy + (gy > 1 ? -dy : dy)); return T.gameplay.kicks.fkShot.barTime_s;
  }, [+(a.dx || -8), +(a.dy || 22)]);
  do q = await step(1); while (!(q[0] === 'freekick' && q[1] === 0));
  const turn = +(a.turn || 0), t0 = 40, t1 = t0 + Math.abs(turn), t2 = t1 + 24, t3 = t2 + 2 * Math.round(+(a.bar || 0.72) * bar * 30), key = turn < 0 ? 'ArrowLeft' : 'ArrowRight';
  let dim = null;
  for (let t = 0; t < +(a.n || 340); t += 2) {
    if (turn && t === t0) await page.keyboard.down(key); if (turn && t === t1) await page.keyboard.up(key);
    if (t === t2) await page.keyboard.down('KeyX'); if (t === t3) await page.keyboard.up('KeyX');
    q = await step(2); dim = await page.evaluate(() => { const S = window.__SU; S.scene.render(1, 0); return [S.renderer.w ?? S.renderer.width, S.renderer.h ?? S.renderer.height]; });
    if (!a.dry) fs.writeFileSync(path.join(out, `${String(t / 2).padStart(4, '0')}.rgba`), await readLowRes(page));
  }
  console.log('bar', a.bar, 'turn', turn, 'seed', a.seed || 1, q.join(' '), dim);
  await page.close();
} finally { await br.close(); srv.close?.(); }
