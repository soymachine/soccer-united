#!/usr/bin/env node
// u60-elastico-video.mjs — U60: frames of the ELASTICO (skill kind 4) in real CPU matches (?diff=hard, hold,
// deterministic), as u56-skill-video.mjs: pass 1 finds the first kind-4 start of each seed, pass 2 replays
// the seed and reads every tick of the window (320×256 low-res + the mover's screen point).
// Also renders the move in the animation editor (3D + pixel stage, 60 fps of the match motion).
//   node tools/qa/u60-elastico-video.mjs [--seeds 1,...] [--want 3] → python3 tools/qa/u60-elastico-video.py
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';

const args = parseArgs();
const seeds = String(args.seeds || '1,2,3,4,5,6,7,8,9,10,11,12').split(',').map(Number);
const ticks = Number(args.ticks || 10800), pre = Number(args.pre || 50), post = Number(args.post || 70), want = Number(args.want || 3);
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/scratch/u60-video'));
const params = (seed) => ({ scene: 'match', cpu: '1', seed: String(seed), diff: 'hard' });
const server = await startServer(), browser = await launchBrowser();
const found = [];
try {
  for (const seed of seeds) {
    if (found.length >= want) break;
    const { page, ok, error } = await openScene(browser, server.url, params(seed), { hold: true });
    if (!ok) throw new Error(error);
    const h = await page.evaluate(([ticks, pre]) => {
      const S = window.__SU, M = S.match;
      const last = M.state.players.map((p) => p.act);
      for (let t = 0; t < ticks && M.state.phase !== 'end'; t++) {
        S.loop.stepN(1);
        const st = M.state;
        for (let i = 0; i < st.players.length; i++) {
          const p = st.players[i];
          if (p.act === 'skill' && last[i] !== 'skill' && (p.skill & 7) === 4 && st.tick > pre + 5) return { tick: st.tick, i, mirror: !!(p.skill & 8) };
          last[i] = p.act;
        }
      }
      return null;
    }, [ticks, pre]);
    await page.close();
    console.log(`seed ${seed}:`, h ? `elastico at tick ${h.tick} by ${h.i}` : 'none');
    if (h) found.push({ ...h, seed });
  }
  fs.writeFileSync(path.join(out, 'found.json'), JSON.stringify(found, null, 1));
  for (const [n0, h] of found.entries()) {
    const dir = ensureDir(path.join(out, 'match', String(n0)));
    for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
    const { page } = await openScene(browser, server.url, params(h.seed), { hold: true });
    await page.evaluate((t) => { const S = window.__SU; while (S.loop.tick < t) S.loop.stepN(1); }, h.tick - pre);
    for (let n = 0; n < pre + post; n++) {
      await page.evaluate(() => { const S = window.__SU; S.loop.stepN(1); S.scene.render(1, 0); });
      fs.writeFileSync(path.join(dir, `${String(n).padStart(4, '0')}.rgba`), await readLowRes(page));
      const xy = await page.evaluate((i) => { const S = window.__SU, d = S.match.view.draws[i], c = S.scene.view.camPx; return [d.rootPx[0] - c[0], d.rootPx[1] - c[1]]; }, h.i);
      fs.writeFileSync(path.join(dir, `${String(n).padStart(4, '0')}.xy`), JSON.stringify(xy));
    }
    await page.close();
  }
  // the editor: the elastico with its match motion, anatomical 3D + the pixel inset, two views
  const ed = ensureDir(path.join(out, 'editor'));
  for (const f of fs.readdirSync(ed)) fs.unlinkSync(path.join(ed, f));
  const page = await browser.newPage({ viewport: { width: 1280, height: 760 } });
  await page.goto(`${server.url}/index.html?scene=poses&clip=skill_elastico_R`);
  await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
  const m = await page.evaluate(() => { const S = window.__SU.scene; S.setMotion(true); S.setBody3d('anat'); return S.motion(); });
  let k = 0;
  for (const [yaw, elev] of [[200, 18], [290, 22]]) {
    const N = Math.round(m.dur_s * 60) + 24;
    for (let n = 0; n < N; n++) {
      await page.evaluate(([t, yaw, elev]) => { const S = window.__SU.scene; S.seek(t); S.st.yaw = yaw; S.st.elev = elev; S.st.zoom3d = 1.15; S.setBody3d('anat'); }, [Math.min(m.dur_s, n / 60), yaw, elev]);
      const box = await page.locator('#poses-stagewrap').boundingBox();
      await page.screenshot({ path: path.join(ed, `${String(k++).padStart(4, '0')}.png`), clip: { x: box.x, y: box.y + 44, width: box.width, height: box.height - 50 } });
    }
  }
  await page.close();
  console.log('editor frames', k);
} finally { await browser.close(); await server.close(); }
