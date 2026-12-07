// u1-verify-frames.mjs — U1-verify: find representative AI-vs-AI events (long pass, lob, keeper save, open play) in ?scene=match&cpu=1 (hold mode),
// then capture them as exact 320x256 frames + x2 into docs/tracking/rounds/U1/frames/.  node tools/qa/u1-verify-frames.mjs [seed 7] [maxTicks 7200]
import fs from 'node:fs';
import path from 'node:path';
import { startServer, launchBrowser, openScene, stepTo, readLowRes, ROOT } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const OUT = path.join(ROOT, 'docs/tracking/rounds/U1/frames');
fs.mkdirSync(OUT, { recursive: true });
const SEED = process.argv[2] || '7';
const MAXT = +(process.argv[3] || 7200);
const params = { scene: 'match', seed: SEED, cpu: '1', home: 'BRA', away: 'ARG' };
const srv = await startServer();
const browser = await launchBrowser();
try {
  let r = await openScene(browser, srv.url, params, { hold: true });
  if (!r.ok) throw new Error(r.error);
  const log = await r.page.evaluate((MAXT) => {
    const S = window.__SU, M = S.match, out = [];
    let prevOwner = -1, kick = null, prevSave = 0;
    while (S.loop.tick < MAXT) {
      S.loop.stepN(1);
      const st = M.state, b = st.ball, t = S.loop.tick;
      const sp = Math.hypot(b.vx, b.vy);
      const save = M.events.save || 0;
      if (save > prevSave) out.push({ t, kind: 'save', x: b.x, y: b.y });
      prevSave = save;
      if (prevOwner >= 0 && b.owner < 0 && sp > 8) kick = { t0: t, x0: b.x, y0: b.y, zmax: 0, tz: t, v0: sp, from: prevOwner };
      if (kick && b.owner < 0) { if (b.z > kick.zmax) { kick.zmax = b.z; kick.tz = t; } }
      if (kick && b.owner >= 0) {
        const d = Math.hypot(b.x - kick.x0, b.y - kick.y0);
        out.push({ kind: 'kick', ...kick, t1: t, d, to: b.owner, sameTeam: (b.owner < 11) === (kick.from < 11), phase: st.phase });
        kick = null;
      }
      if (t % 30 === 0 && b.owner >= 0 && st.phase === 'play') out.push({ kind: 'own', t, x: b.x, y: b.y });
      prevOwner = b.owner;
    }
    return out;
  }, MAXT);
  await r.page.close();
  const saves = log.filter((e) => e.kind === 'save');
  const longs = log.filter((e) => e.kind === 'kick' && e.sameTeam && e.d >= 26 && e.zmax < 3 && e.phase === 'play');
  const lobs = log.filter((e) => e.kind === 'kick' && e.zmax >= 3 && e.phase === 'play');
  console.log(JSON.stringify({ saves: saves.length, longs: longs.length, lobs: lobs.length, kicks: log.filter((e) => e.kind === 'kick').length }));
  const pick = [];
  const owns = log.filter((e) => e.kind === 'own' && e.t > 1200 && e.y > 50 && e.y < 100); pick.push({ name: 'open_play', t: owns[0] ? owns[0].t : 1500 });
  console.log('kick d', log.filter((e) => e.kind === 'kick').map((e) => Math.round(e.d) + (e.sameTeam ? '' : 'x') + '/' + e.zmax.toFixed(1)).join(' '));
  if (longs[0]) { const L = longs.sort((a, b) => b.d - a.d)[Math.min(1, longs.length - 1)]; pick.push({ name: 'long_pass', t: Math.round((L.t0 + L.t1) / 2), info: L }); }
  if (lobs[0]) { const L = lobs.sort((a, b) => b.zmax - a.zmax)[Math.min(1, lobs.length - 1)]; pick.push({ name: 'lob_cpu', t: L.tz, info: L }); }
  if (saves[0]) { const s = saves[Math.min(1, saves.length - 1)]; pick.push({ name: 'keeper_save', t: s.t + 2, info: s }); }
  r = await openScene(browser, srv.url, params, { hold: true });
  const meta = [];
  for (const p of pick.sort((a, b) => a.t - b.t)) {
    await stepTo(r.page, p.t);
    const px = await readLowRes(r.page);
    const st = await r.page.evaluate(() => { const b = window.__SU.match.state.ball; return { x: b.x, y: b.y, z: b.z, v: Math.hypot(b.vx, b.vy), owner: b.owner }; });
    fs.writeFileSync(path.join(OUT, `${p.name}.png`), encodePNG(px, 320, 256));
    fs.writeFileSync(path.join(OUT, `${p.name}_x2.png`), encodePNG(upscale(px, 320, 256, 2), 640, 512));
    meta.push({ ...p, ball: st });
  }
  await r.page.close();
  fs.writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify({ params, meta, counts: { saves: saves.length, longs: longs.length, lobs: lobs.length } }, null, 1));
  console.log(JSON.stringify(meta, null, 1));
} finally { await browser.close(); srv.close?.(); process.exit(0); }
