#!/usr/bin/env node
// u56-skill-video.mjs — U56: a short video of the dribbling moves in real matches (CPU vs CPU, ?diff=hard,
// hold mode, deterministic). Pass 1 steps each seed headless and records the first start of every move kind
// (act 'skill', kind 1..5) by a carrier; pass 2 replays the same seed and renders every tick of a window around
// it (exact 320×256 low-res). Frames → <out>/frames/<kind>/NNNN.rgba; tools/qa/u56-skill-video.py makes the mp4.
//   node tools/qa/u56-skill-video.mjs [--seeds 1,2,3,4,5,6] [--ticks 10800] [--pre 45] [--post 75] [--out ...]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';

const args = parseArgs();
const seeds = String(args.seeds || '1,2,3,4,5,6,7,8').split(',').map(Number);
const ticks = Number(args.ticks || 10800), pre = Number(args.pre || 45), post = Number(args.post || 75);
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/scratch/u56-video'));
const NAMES = { 1: 'cut', 2: 'knockon', 3: 'dragback', 4: 'stepover', 5: 'roulette' };
const params = (seed) => ({ scene: 'match', cpu: '1', seed: String(seed), diff: 'hard' });
const server = await startServer(), browser = await launchBrowser();
const found = {};
try {
  for (const seed of seeds) {
    if (Object.keys(found).length === 5) break;
    const { page, ok, error } = await openScene(browser, server.url, params(seed), { hold: true });
    if (!ok) throw new Error(error);
    const hits = await page.evaluate((ticks) => {
      const S = window.__SU, M = S.match, res = [];
      const last = M.state.players.map((p) => p.act);
      for (let t = 0; t < ticks && M.state.phase !== 'end'; t++) {
        S.loop.stepN(1);
        const st = M.state;
        for (let i = 0; i < st.players.length; i++) {
          const p = st.players[i], k = p.skill & 7;
          if (p.act === 'skill' && last[i] !== 'skill' && k >= 1 && k <= 5) res.push({ tick: st.tick, i, k, mirror: !!(p.skill & 8) });
          last[i] = p.act;
        }
      }
      return res;
    }, ticks);
    await page.close();
    const counts = {};
    for (const h of hits) counts[h.k] = (counts[h.k] || 0) + 1;
    console.log(`seed ${seed}: ${hits.length} moves`, JSON.stringify(counts));
    for (const h of hits) if (!found[h.k] && h.tick > pre + 5) found[h.k] = { ...h, seed };
  }
  fs.writeFileSync(path.join(out, 'found.json'), JSON.stringify(found, null, 1));
  for (const [k, h] of Object.entries(found)) {
    const dir = ensureDir(path.join(out, 'frames', `${k}-${NAMES[k]}`));
    for (const f of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, f));
    const { page } = await openScene(browser, server.url, params(h.seed), { hold: true });
    await page.evaluate((t) => { const S = window.__SU; while (S.loop.tick < t) S.loop.stepN(1); }, h.tick - pre);
    for (let n = 0; n < pre + post; n++) {
      await page.evaluate(() => { const S = window.__SU; S.loop.stepN(1); S.scene.render(1, 0); });
      fs.writeFileSync(path.join(dir, `${String(n).padStart(4, '0')}.rgba`), await readLowRes(page));
      // the mover's screen point (low-res px) for the video marker
      const xy = await page.evaluate((i) => { const S = window.__SU, d = S.match.view.draws[i], c = S.scene.view.camPx; return [d.rootPx[0] - c[0], d.rootPx[1] - c[1]]; }, h.i);
      fs.writeFileSync(path.join(dir, `${String(n).padStart(4, '0')}.xy`), JSON.stringify(xy));
    }
    await page.close();
    console.log('frames', k, NAMES[k], 'seed', h.seed, 'tick', h.tick, 'player', h.i);
  }
} finally { await browser.close(); await server.close(); }
