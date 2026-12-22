#!/usr/bin/env node
// u72-video.mjs — U72: five staged moments of a human player (header pressed early, pass past a marker, slide at the ball, through bar, standing
// steal from the front / side), raw low-res frames for u69-video.py. Run in this tree and in the older one.   node tools/qa/u72-video.mjs --out dir
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';
const a = parseArgs(), out = ensureDir(path.resolve(ROOT, a.out)), srv = await startServer(), br = await launchBrowser(), xy = [];
let n = 0;
const only = a.only ? String(a.only).split(',').map(Number) : [0, 1, 2, 3, 4, 5], seeds = String(a.seeds || '1,1,1,1,1,1').split(',').map(Number);
try {
  for (const [w, kind] of only.entries()) {
    const { page, ok, error } = await openScene(br, srv.url, { scene: 'match', seed: String(seeds[kind] || 1), model: 'v3' }, { hold: true });
    if (!ok) throw new Error(error);
    await page.evaluate(async (kind) => {
      const { inputFromVector, createInput } = await import('/src/game/state.js');
      const S = window.__SU, M = S.match, st = M.state, b = st.ball;
      for (let t = 0; t < 2000 && st.phase !== 'play'; t++) S.loop.stepN(1);
      const put = (i, x, y, f, v = 0) => { const p = st.players[i]; p.x = x; p.y = y; p.face = f; p.vx = Math.cos(f) * v; p.vy = Math.sin(f) * v; p.act = 'idle'; p.actT = 0; };
      st.players.forEach((p, i) => { if (i % 11) put(i, 6 + (i % 11) * 7, i < 11 ? 20 + (i % 3) * 5 : 88 + (i % 3) * 4, 0); });
      if (st.ctrlOf[0] >= 0) st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = 9; st.players[9].ctrl = 0;
      const own = (i, dx, dy) => { const p = st.players[i]; p.act = 'dribble'; Object.assign(b, { x: p.x + dx, y: p.y + dy, z: 0, vx: p.vx, vy: p.vy, vz: 0, spin: 0, flags: 0, owner: i, lastTouch: i, lastTeam: i < 11 ? 0 : 1 }); };
      const UP = -Math.PI / 2, g = M.sim.BP.g; st.aux.passTo = -1; st.aux.noOwnT = 0;
      let f = () => createInput();
      const inp = (x, y, fire, f2, o = {}) => Object.assign(inputFromVector(x, y, fire, f2, createInput()), o);
      if (kind >= 4) { st.players[9].attr.tackling = 8; st.players[18].attr.dribbling = 5; }   // a defender against an average dribbler
      let hit = -1;   // run at the ball, SHOOT once within 2 m of it, then keep going up the pitch
      const near = (t) => { const p = st.players[9], dx = b.x - p.x, dy = b.y - p.y; if (hit < 0 && Math.hypot(dx, dy) < 2) hit = t; return hit < 0 || b.owner !== 9 ? inp(dx, dy, false, false, { shoot: hit >= 0 && t < hit + 4 }) : inp(0.5, -1, false, false); };
      if (kind === 0) { put(9, 41.5, 47, UP); put(18, 47, 44, 0); const F = 1.3, v = 11; Object.assign(b, { x: 40 + v * F, y: 45, z: 0.3, vx: -v, vy: 0, vz: (1.6 + 0.5 * g * F * F) / F, owner: -1, lastTouch: 5, lastTeam: 0, spin: 0 }); f = (t) => inp(0, t > 60 ? -1 : 0, false, false, { shoot: t >= 40 && t < 46 }); }
      if (kind === 1) { put(9, 40, 60, UP); put(6, 40, 44, -UP); put(18, 40.3, 58.2, -UP); put(17, 20, 34, 0); put(16, 60, 34, 0); own(9, 0, -0.6); f = (t) => inp(0, t < 6 ? -1 : 0, t < 4, false); }
      if (kind === 2) { put(18, 40, 50, Math.PI / 2, 3); put(9, 43.2, 52.6, Math.PI, 4); own(18, 0, 0.7); f = (t) => inp(b.x - st.players[9].x, b.y - st.players[9].y, false, t >= 4 && t < 8); }
      if (kind === 3) { put(9, 40, 62, UP); put(6, 44, 48, UP); put(17, 20, 30, 0); put(16, 60, 30, 0); own(9, 0, -0.6); f = (t) => inp(0, -1, false, false, { thru: t >= 8 && t < 30 }); }
      if (kind === 4) { put(18, 40, 46, Math.PI / 2, 2); put(9, 40, 48.6, UP, 2); own(18, 0, 0.7); f = near; }
      if (kind === 5) { put(18, 40, 46, Math.PI / 2, 2); put(9, 41.9, 47, Math.PI, 3); own(18, 0, 0.7); f = near; }
      const step = M.sim.step; let t = -70; const none = []; M.sim.step = (s) => (t++ < 0 ? none : step.call(M.sim, s, [f(t - 1), null]));   // (the camera settles first)
      S.loop.stepN(70);
      S.scene.render(1, 0);
    }, kind);
    for (let k = 0; k < 95; k++) {
      const p = await page.evaluate(() => { const S = window.__SU; S.loop.stepN(1); S.scene.render(1, 0); const d = S.match.view.draws[9], c = S.scene.view.camPx, b = S.match.state.ball; return [d.rootPx[0] - c[0], d.rootPx[1] - c[1], S.match.state.players[9].act, b.owner, b.lastTouch]; });
      fs.writeFileSync(path.join(out, `${String(n++).padStart(4, '0')}.rgba`), await readLowRes(page)); xy.push([w, p[0], p[1]]);
      if (k % 12 === 0) console.log(kind, k, p.join(' '));
    }
    await page.close();
  }
  fs.writeFileSync(path.join(out, 'xy.json'), JSON.stringify(xy));
} finally { await br.close(); srv.close?.(); }
