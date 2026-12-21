#!/usr/bin/env node
// u57-offside-replay.mjs — U57 (owner: "an offside replay showing the pass and the advanced position, zoomed out
// so passer and receiver fit"). Browser check in hold mode: ?go=match (P1 idle, the CPU plays both sides' moves),
// stepped and rendered tick by tick (the replay buffer records the drawn view) until an offside is whistled; then
// it follows the director: screenshots at the frozen pass (hold), during the slow part, and after it, and reports
// the zoom level before / during / after (fill mode) and console errors.
//   node tools/qa/u57-offside-replay.mjs [--seed 3] [--out docs/tracking/rounds/U57/offside] [--max 12000]
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, startServer, launchBrowser, openScene } from './lib/harness.mjs';

const args = parseArgs();
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/U57/offside'));
const seed = String(args.seed || '3'), MAX = Number(args.max || 12000);
const server = await startServer(), browser = await launchBrowser();
let code = 0;
try {
  const { page, ok, error, console: con } = await openScene(browser, server.url, { go: 'match', seed, half: '600' }, { hold: true, viewport: { width: 1280, height: 800 }, timeoutMs: 40000 });
  if (!ok) throw new Error(error);
  const found = await page.evaluate((MAX) => {
    const S = window.__SU, pr = S.game.match(), st = pr.state;
    const n0 = st.aux.offs0 + st.aux.offs1;
    for (let t = 0; t < MAX; t++) {
      S.loop.stepN(1); S.scene.render(1, 0);
      if (st.aux.offs0 + st.aux.offs1 > n0) return { tick: st.tick, zoom: S.zoomInfo().offset };
    }
    return null;
  }, MAX);
  if (!found) throw new Error(`no offside in ${MAX} ticks (seed ${seed})`);
  console.log('offside at tick', found.tick, 'zoom offset', found.zoom);
  const log = [];
  let shotN = 0;
  for (let k = 0; k < 1500; k++) {
    const r = await page.evaluate(() => {
      const S = window.__SU, pr = S.game.match(), d = pr.director, ov = d.offView;
      S.loop.stepN(1); S.scene.render(1, 0);
      return { ph: d.phase, kind: d.kind, hold: !!(ov && ov.hold), v: d.vTick, zoom: S.zoomInfo().offset, need: d.zoomNeed ? [Math.round(d.zoomNeed.w), Math.round(d.zoomNeed.h)] : null, passer: ov?.passer ?? -1, by: ov?.by ?? -1, fw: S.zoomInfo().fw };
    });
    log.push(r);
    const prev = log[log.length - 2];
    const shoot = async (name) => { await page.screenshot({ path: path.join(out, `${String(++shotN).padStart(2, '0')}-${name}.png`) }); };
    if (r.hold && !(prev && prev.hold)) { for (let j = 0; j < 3; j++) await page.evaluate(() => { const S = window.__SU; S.loop.stepN(1); S.scene.render(1, 0); }); await shoot('pass-frozen'); }
    if (prev && prev.hold && !r.hold) { for (let j = 0; j < 30; j++) await page.evaluate(() => { const S = window.__SU; S.loop.stepN(1); S.scene.render(1, 0); }); await shoot('slow-run'); }
    if (prev && prev.ph !== 'live' && r.ph === 'live') { for (let j = 0; j < 20; j++) await page.evaluate(() => { const S = window.__SU; S.loop.stepN(1); S.scene.render(1, 0); }); await shoot('after'); log.push(await page.evaluate(() => ({ after: true, zoom: window.__SU.zoomInfo().offset }))); break; }
  }
  const phases = []; for (const r of log) { const k = `${r.ph}/${r.kind}${r.hold ? '/hold' : ''}`; if (phases.at(-1)?.k !== k) phases.push({ k, n: 1, zoom: r.zoom, need: r.need, passer: r.passer, by: r.by, fw: r.fw }); else phases.at(-1).n++; }
  console.log(JSON.stringify(phases, null, 1));
  console.log('final', JSON.stringify(log.at(-1)));
  const errs = con.filter((m) => !/favicon/.test(m));
  if (errs.length) { console.log('console:', errs.slice(0, 5)); code = 1; }
} catch (e) { console.error(e); code = 1; } finally { await browser.close(); await server.close(); }
process.exit(code);
