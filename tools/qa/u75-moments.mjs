#!/usr/bin/env node
// u75-moments.mjs — U75 in the real game: finds the first advantage kept, recall, injury and added time of a CPU-side
// match and records the frames around them (raw low-res, 30 per second; second pass of the same seed).
//   node tools/qa/u75-moments.mjs --out dir [--seed 1] [--max 24000]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene, readLowRes } from './lib/harness.mjs';
const a = parseArgs(), out = ensureDir(path.resolve(ROOT, a.out)), srv = await startServer(), br = await launchBrowser();
const find = {}, max = +(a.max || 24000);
async function pass(rec) {
  const { page, ok, error } = await openScene(br, srv.url, { seed: String(a.seed || 1) }, { hold: true, viewport: { width: 960, height: 768 } });
  if (!ok) throw new Error(error);
  await page.evaluate((s) => { const S = window.__SU; Object.assign(S.options, { pitchSize: 'huge' }); S.game.startMatch({ mode: 'cpu', home: 'BRA', away: 'ARG', seed: s }); }, +(a.seed || 1));
  let q = null;
  const step = (n) => page.evaluate((n) => { const S = window.__SU, r = []; for (let i = 0; i < n; i++) { S.loop.stepN(1); const st = S.match?.state; if (st) r.push([st.tick, st.aux.advBy && st.aux.advT >= 0 ? 1 : 0, st.phase, st.aux.injMask ? 1 : 0, st.aux.addM]); } return r; }, n);
  for (let k = 0; k < 100 && !q?.length; k++) { q = await step(1); if (!q.length) await page.waitForTimeout(20); }
  const at = Object.entries(find).sort((x, y) => x[1] - y[1]);
  let prev = [0, 0, '', 0, 0], t = 0;
  while (t < max) {
    const next = rec ? at.find(([, v]) => v + 200 > t) : null;
    if (rec && !next) break;
    if (rec && t >= next[1] - 70 && t < next[1] + 200) {
      const r = await step(2); t = r.at(-1)[0];
      await page.evaluate(() => window.__SU.scene.render(1, 0));
      fs.writeFileSync(path.join(out, `${next[0]}_${String(t).padStart(6, '0')}.rgba`), await readLowRes(page)); continue;
    }
    for (const r of await step(rec ? Math.max(1, Math.min(200, next[1] - 70 - t)) : 200)) {
      if (!rec) {
        if (r[1] && !prev[1]) find.last = r[0];
        if (!r[1] && prev[1]) { const k = r[2] === 'foul' ? 'recall' : 'kept'; if (!(k in find)) find[k] = find.last; }
        if (r[3] && !prev[3] && !('injury' in find)) find.injury = r[0];
        if (r[4] && !prev[4] && !('added' in find)) find.added = r[0];
      }
      prev = r; t = r[0]; if (r[2] === 'end') { t = max; break; }
    }
    if (!rec && ['recall', 'kept', 'injury', 'added'].every((k) => k in find)) break;
  }
  await page.close(); delete find.last;
}
await pass(false); console.log(JSON.stringify(find)); if (!a.scan) await pass(true);
await br.close(); process.exit(0);
