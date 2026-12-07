#!/usr/bin/env node
// match-view.mjs — QA for the match view (B3/match-view, src/game/view/match.js).
//
//   node tools/qa/match-view.mjs [--seed 3] [--ticks 3600] [--param k=v ...] [--per 4]
//        [--out docs/tracking/rounds/scratch/match-view]
//
// Opens ?scene=match&cpu=1 in hold mode, steps the sim one tick at a time and
// renders every tick (alpha 1, so animation time = sim time). It records:
//  - every sim act edge per player (act changed / restarted) and the animator
//    clip that is running right after it (act → clip coverage table);
//  - kick alignment: on each 'kick' event the kicker's animator clip and how
//    far its time is from the contact (or release) key, in ms (0 = the
//    contact key is drawn on the kick tick);
//  - crops of the first --per occurrences of each act, captured a few ticks
//    after the edge (32×32 low-res around the figure), saved as one contact
//    sheet per act at ×1 and ×4 (`sheet_<act>_x1.png`, `_x4.png`);
//  - view.characters count, allocation-free checks are in perf.mjs.
// Output: <out>/match-view.json (+ the sheets).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, parseArgs, ensureDir, rel, startServer, launchBrowser, openScene } from './lib/harness.mjs';
import { encodePNG, upscale } from './lib/png.mjs';

const args = parseArgs();
if (args.help) { console.log(fs.readFileSync(new URL(import.meta.url)).toString().split('\n').slice(1, 19).join('\n')); process.exit(0); }
const seed = Number(args.seed ?? 3), ticks = Number(args.ticks ?? 3600), per = Number(args.per ?? 4);
const out = ensureDir(path.resolve(ROOT, args.out || 'docs/tracking/rounds/scratch/match-view'));
const extra = {};
for (const kv of [].concat(args.param || [])) { const [k, v] = String(kv).split('='); extra[k] = v ?? '1'; }

// ticks after the act edge at which the crop is taken (mid-action)
const DELAY = { kick: 2, slide: 10, down: 8, header: 6, dive: 12, catch: 6, hold: 20, throwin: 20, celebrate: 40, windup: 4 };

const server = await startServer();
const browser = await launchBrowser();
try {
  const { page, ok, error, console: cons } = await openScene(browser, server.url, { scene: 'match', cpu: '1', seed: String(seed), ...extra }, { hold: true });
  if (!ok) throw new Error(`scene failed: ${error} ${cons.join(' | ')}`);
  const res = await page.evaluate(({ ticks, per, DELAY }) => {
    const S = window.__SU, M = S.match, mv = M.view, sc = S.scene;
    if (!mv) return { error: 'no match view (scene.matchView)' };
    const kicks = [], edges = {}, pending = [], crops = [];
    const taken = {};
    let evs = null;
    const step0 = M.sim.step;
    M.sim.step = function (...a) { evs = step0.apply(this, a); return evs; };
    const last = M.state.players.map((p) => p.act), lastT = M.state.players.map((p) => p.actT);
    const r = S.renderer;
    let maxChars = 0;
    for (let t = 0; t < ticks && M.state.phase !== 'end'; t++) {
      evs = null;
      S.loop.stepN(1);
      sc.render(1, 0);
      maxChars = Math.max(maxChars, sc.view.characters.length);
      const st = M.state;
      for (let i = 0; i < 22; i++) {
        const p = st.players[i];
        if (p.act !== last[i] || p.actT + 1e-9 < lastT[i]) {
          const an = mv.animators[i];
          const e = (edges[p.act] ||= { n: 0, clips: {} });
          e.n++; const c = an.action || 'loco'; e.clips[c] = (e.clips[c] || 0) + 1;
          if (DELAY[p.act] !== undefined && (taken[p.act] || 0) < per) {
            taken[p.act] = (taken[p.act] || 0) + 1;
            pending.push({ act: p.act, i, at: st.tick + DELAY[p.act], clip: c });
          }
        }
        last[i] = p.act; lastT[i] = p.actT;
      }
      if (evs) for (const e of evs) if (e.kind === 'kick') {
        const an = mv.animators[e.by], name = an.action;
        let errMs = null;
        if (name) {
          const clip = an.state.action.clip, ev = clip.events;
          const k = ev.contact ? ev.contact.frame : ev.release >= 0 ? ev.release : ev.headContact >= 0 ? ev.headContact : -1;
          if (k >= 0) errMs = Math.round((an.actionTime - k / clip.fps) * 1000);
        }
        kicks.push({ tick: e.t, by: e.by, type: e.type, clip: name, errMs, fromAct: M.prev.players[e.by].act });
      }
      for (let k = pending.length - 1; k >= 0; k--) {
        const pd = pending[k];
        if (st.tick < pd.at) continue;
        pending.splice(k, 1);
        const d = mv.draws[pd.i], cam = sc.view.camPx;
        const cx = d.rootPx[0] - cam[0], cy = d.rootPx[1] - cam[1];
        const px = r.readLowRes(), W = 32, H = 32, x0 = cx - 16, y0 = cy - 24;
        const buf = new Uint8Array(W * H * 4);
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const sx = x0 + x, sy = y0 + y, o = (y * W + x) * 4;
          if (sx < 0 || sy < 0 || sx >= 320 || sy >= 256) { buf[o + 3] = 255; continue; }
          const s = (sy * 320 + sx) * 4;
          buf[o] = px[s]; buf[o + 1] = px[s + 1]; buf[o + 2] = px[s + 2]; buf[o + 3] = 255;
        }
        let bin = ''; for (let q = 0; q < buf.length; q++) bin += String.fromCharCode(buf[q]);
        crops.push({ act: pd.act, i: pd.i, tick: st.tick, clipAtEdge: pd.clip, clipNow: mv.animators[pd.i].action || 'loco', b64: btoa(bin) });
      }
    }
    M.sim.step = step0;
    return { tick: M.state.tick, score: M.state.score, kicks, edges, crops, maxChars, kits: mv.kits, kitDeltaE: mv.kitDeltaE, stats: mv.stats };
  }, { ticks, per, DELAY });
  if (res.error) throw new Error(res.error);

  // contact sheets per act
  const byAct = {};
  for (const c of res.crops) (byAct[c.act] ||= []).push(c);
  const sheets = {};
  for (const [act, list] of Object.entries(byAct)) {
    const W = 32, H = 32, n = list.length, SW = n * (W + 2);
    const img = new Uint8Array(SW * H * 4);
    list.forEach((c, k) => {
      const b = Buffer.from(c.b64, 'base64');
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const s = (y * W + x) * 4, o = (y * SW + k * (W + 2) + x) * 4;
        img[o] = b[s]; img[o + 1] = b[s + 1]; img[o + 2] = b[s + 2]; img[o + 3] = 255;
      }
    });
    fs.writeFileSync(path.join(out, `sheet_${act}_x1.png`), encodePNG(img, SW, H));
    fs.writeFileSync(path.join(out, `sheet_${act}_x4.png`), encodePNG(upscale(img, SW, H, 4), SW * 4, H * 4));
    sheets[act] = list.map((c) => ({ i: c.i, tick: c.tick, clipAtEdge: c.clipAtEdge, clipNow: c.clipNow }));
  }
  const errs = res.kicks.filter((k) => k.errMs !== null).map((k) => Math.abs(k.errMs)).sort((a, b) => a - b);
  const summary = {
    seed, ticks: res.tick, score: res.score, maxCharacters: res.maxChars, kits: res.kits, kitDeltaE: res.kitDeltaE,
    kicks: res.kicks.length, kicksWithClip: errs.length,
    kickAlignMs: errs.length ? { p50: errs[errs.length >> 1], p95: errs[Math.floor(errs.length * 0.95)], max: errs[errs.length - 1] } : null,
    kickClips: res.kicks.reduce((m, k) => { const key = `${k.type}:${k.clip}`; m[key] = (m[key] || 0) + 1; return m; }, {}),
    actEdges: res.edges, clipStarts: res.stats.actions, resets: res.stats.resets,
  };
  fs.writeFileSync(path.join(out, 'match-view.json'), JSON.stringify({ summary, kicks: res.kicks, sheets }, null, 2));
  console.log(JSON.stringify(summary, null, 1));
  console.log(`→ ${rel(out)}`);
} finally {
  await browser.close();
  server.close();
}
