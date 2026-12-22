#!/usr/bin/env node
// u69-match.mjs — U69: the same CPU match drawn with a character model: raw low-res frames (RGBA) of tick windows + the cost
// of a frame (median ms of render + a GPU sync) and a hash of every 60th frame.
//   node tools/qa/u69-match.mjs --model v3 --out dir [--seed 5] [--win "600:120,1500:120"] [--who 7,…] | --find slide,down,dive,skill5 (kind 5 = roulette)
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';
const a = parseArgs(), out = ensureDir(path.resolve(ROOT, a.out)), wins = String(a.win || '600:120').split(',').map((s) => s.split(':').map(Number));
const srv = await startServer(), br = await launchBrowser();
async function run() {
  const { page, ok, error } = await openScene(br, srv.url, { scene: 'match', cpu: '1', seed: String(a.seed || 5), diff: 'hard', model: a.model || 'v2' }, { hold: true });
  if (!ok) throw new Error(error);
  if (a.find) {   // list the ticks where a player starts an act (--find slide,down,dive)
    console.log(JSON.stringify(await page.evaluate(([acts, N]) => {
      const S = window.__SU, st = () => S.match.state, last = [], o = [];
      for (let t = 0; t < N; t++) { S.loop.stepN(1); st().players.forEach((p, i) => { const c = p.act === 'skill' ? 'skill' + (p.skill & 7) : p.act; if (c !== last[i] && acts.includes(c)) o.push([st().tick, i, c, st().players[i].actDir.toFixed(2)]); last[i] = c; }); }
      return o;
    }, [String(a.find).split(','), +(a.ticks || 9000)])));
    return;
  }
  const who = String(a.who || '').split(',').filter(Boolean).map(Number), xy = [];   // --who: the player followed in each window
  let n = 0, wi = -1;
  for (const [t0, len] of wins) {
    wi++;
    await page.evaluate((t) => { const S = window.__SU; while (S.loop.tick < t) S.loop.stepN(1); }, t0);
    for (let k = 0; k < len; k++) {
      await page.evaluate(() => { const S = window.__SU; S.loop.stepN(1); S.scene.render(1, 0); });
      fs.writeFileSync(path.join(out, `${String(n++).padStart(4, '0')}.rgba`), await readLowRes(page));
      if (who.length) xy.push([wi, ...await page.evaluate((i) => { const S = window.__SU, d = S.match.view.draws[i], c = S.scene.view.camPx; return [d.rootPx[0] - c[0], d.rootPx[1] - c[1]]; }, who[wi])]);
    }
  }
  if (xy.length) fs.writeFileSync(path.join(out, 'xy.json'), JSON.stringify(xy));
  const r = await page.evaluate(() => {
    const S = window.__SU, R = S.renderer || S.scene.renderer || S.match?.renderer, gl = S.gl, px = new Uint8Array(4), ms = [];
    for (let i = 0; i < 80; i++) { const t = performance.now(); S.scene.render(1, 0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ms.push(performance.now() - t); }
    ms.sort((x, y) => x - y); return { model: R?.charModel, ms: ms[40] };
  });
  console.log(a.model, JSON.stringify(r), n);
}
try { await run(); } finally { await br.close(); srv.close?.(); }
