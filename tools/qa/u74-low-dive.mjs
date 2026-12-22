#!/usr/bin/env node
// u74-low-dive.mjs — U74: a low shot at the CPU keeper in the real game, raw low-res frames (30 per second).
// node tools/qa/u74-low-dive.mjs --out dir [--dx -4] [--dy 18] [--tx 4.5 (m from the goal centre)] [--v 26] [--z 0.2] [--seed 1] [--n 90]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';
const a = parseArgs(), num = (k, d) => +(a[k] ?? d), out = ensureDir(path.resolve(ROOT, a.out)), srv = await startServer(), br = await launchBrowser();
try {
  const { page, ok, error } = await openScene(br, srv.url, { seed: String(a.seed || 1) }, { hold: true, viewport: { width: 960, height: 768 } });
  if (!ok) throw new Error(error);
  await page.evaluate(() => { Object.assign(window.__SU.options, { pitchSize: 'huge' }); window.__SU.game.startMatch({ mode: 'cpu', home: 'BRA', away: 'ARG' }); });
  const step = (n) => page.evaluate((n) => { const S = window.__SU; S.loop.stepN(n); const st = S.match?.state; return st ? [st.phase, st.tick, String(st.score), st.players[11].act, st.ball.z.toFixed(1)] : null; }, n);
  let q = null;
  for (let k = 0; k < 400 && !(q && q[1] > 5 && q[0] === 'play'); k++) { q = await step(q ? 20 : 1); if (!q) await page.waitForTimeout(20); }
  const place = ([dx, dy, tx, v, z, shoot]) => page.evaluate(async ([dx, dy, tx, v, z, shoot]) => {
    const A = await import('/src/game/actions.js'), M = await import('/src/game/sim.js'), C = await import('/src/game/common.js'), P = await import('/src/game/pitch.js');
    const st = window.__SU.match.state, T = window.__SU.match.T, gy = C.attackGoalY(0, st.half), s = gy > 1 ? -1 : 1, b = st.ball, p = st.players[9], g = st.players[11];
    st.players.forEach((q, i) => { if (i !== 9 && i !== 11 && Math.abs(q.y - gy) < dy + 14) { q.x = P.CX + (i % 2 ? 1 : -1) * (13 + i % 7); q.y = gy + s * (dy + (i % 5) * 2 - 2); q.vx = q.vy = 0; } });
    p.x = P.CX + dx; p.y = gy + s * dy; p.vx = p.vy = 0; b.x = p.x; b.y = p.y + s * -0.5; b.z = 0.11; b.vx = b.vy = b.vz = b.spin = 0; b.owner = 9;
    if (!shoot) { g.x = P.CX + dx * 0.15; g.y = gy + s * 1.5; g.vx = g.vy = 0; return; }
    const ex = P.CX + tx - b.x, ey = gy - b.y, d = Math.hypot(ex, ey);
    A.kick(M.createSim(T), st, 9, ex / d * v, ey / d * v, z, 'shot', 1); b.at.t = 1e9;
  }, [dx, dy, tx, v, z, shoot]);
  const c = [num('dx', -4), num('dy', 18), num('tx', 4.5), num('v', 26), num('z', 0.2)], log = [];
  for (let t = 0; t < 50; t++) { await place([...c, false]); await step(1); }   // hold the scene while the camera arrives
  for (let k = 0; k < num('n', 90); k++) {
    if (k < 15) await place([...c, false]); else if (k === 15) await place([...c, true]);
    q = await step(2); log.push(q[3][0] + q[4]); await page.evaluate(() => window.__SU.scene.render(1, 0));
    fs.writeFileSync(path.join(out, `${String(k).padStart(4, '0')}.rgba`), await readLowRes(page));
  }
  console.log(out.split('/').pop(), q.join(' '), log.slice(15, 45).join(' '));
  await page.close();
} finally { await br.close(); srv.close?.(); }
