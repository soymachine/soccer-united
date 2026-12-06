#!/usr/bin/env node
// charfit.mjs — S2 character fitter (dev tool, B2/S2-characters): fits the
// characters-pass shape (render.json characters.shape), the rig arm/leg spread
// and the per-figure ref test poses (src/scenes/ref-poses.js) to the 11 ref
// sprites by coordinate descent, rendering ?scene=ref in one Chromium page
// (~6.5 ms per evaluation). Objective per figure = IoU + 0.5·exact +
// 0.8·body-exact − 0.3·|height − ref height| (no height term for the slide).
//
//   node tools/qa/charfit.mjs <mode> [iters] [objs] [--out fit.json] [--fresh]
//     mode: all | keys (clip/key search) | global (shape + rig) | pose (joint offsets)
//           | gp (global then pose) | yaw (facing + key search, objs default 4,6,13)
// Resumes from --out when it exists (unless --fresh). The result is a JSON
// { shape, rig, poses }; copy shape into render.json and poses into
// ref-poses.js by hand (rig deltas are relative to anim.json's ±3.2/±1.3/10.4),
// then verify with tools/qa/refscene.mjs --score.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, launchBrowser, openScene } from './lib/harness.mjs';
import { decodePNG, encodePNG } from './lib/png.mjs';
const R = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..') + '/';
async function open() {
  const srv = await startServer(); const browser = await launchBrowser({});
  const o = await openScene(browser, srv.url, { scene: 'ref', seed: '1' }, { hold: true });
  if (!o.ok) throw new Error(o.error);
  const page = o.page;
  const ref = decodePNG(fs.readFileSync(R + 'ref/soccer_ref.png'));
  const fx = JSON.parse(fs.readFileSync(R + 'data/refscene.json'));
  const T = JSON.parse(fs.readFileSync(R + 'data/tuning/render.json'));
  await page.evaluate(({ refRGBA, fx, base }) => {
    const pal = base; const W = 320, H = 256;
    const toIdx = (px) => { const out = new Uint8Array(W * H); for (let i = 0; i < W * H; i++) { let k = 255; for (let p = 0; p < pal.length; p++) if (pal[p][0] === px[i * 4] && pal[p][1] === px[i * 4 + 1] && pal[p][2] === px[i * 4 + 2]) { k = p; break; } out[i] = k; } return out; };
    const ri = toIdx(Uint8Array.from(refRGBA));
    const lines = new Uint8Array(W * H);
    for (const [y, [x0, x1]] of Object.entries(fx.score.lineRows)) for (let x = x0; x <= x1; x++) lines[+y * W + x] = 1;
    for (const [x, [y0, y1]] of Object.entries(fx.score.lineCols)) for (let y = y0; y <= y1; y++) lines[y * W + +x] = 1;
    const isG = (v) => v === 0 || v === 1 || v === 2;
    function sil(idx, f, x, y) {
      const i = y * W + x; const v = idx[i];
      if (isG(v) || lines[i]) return 0;
      if (f.kind === 'keeper') { const b = f.refBodyBBox; const inb = x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; return (inb || v !== 7) ? 1 : 0; }
      return v !== 7 ? 1 : 0;
    }
    window.__fit = {
      score(figIdx) {
        const S = window.__SU; S.scene.render();
        const px = S.renderer.readLowRes();
        const ii = new Uint8Array(W * H).fill(254);
        for (const f of fx.figures) { const [x0, y0, x1, y1] = f.refBBox; for (let y = Math.max(0, y0 - 2); y <= Math.min(255, y1 + 2); y++) for (let x = x0; x <= x1; x++) { const i = y * W + x; let k = 255; for (let p = 0; p < pal.length; p++) if (pal[p][0] === px[i * 4] && pal[p][1] === px[i * 4 + 1] && pal[p][2] === px[i * 4 + 2]) { k = p; break; } ii[i] = k; } }
        const res = [];
        fx.figures.forEach((f, k) => {
          if (figIdx != null && !figIdx.includes(k)) { res.push(null); return; }
          const [x0, y0, x1, y1] = f.refBBox; let n = 0, m = 0, I = 0, U = 0, nb = 0, mb = 0;
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            n++; if (ri[y * W + x] === ii[y * W + x]) m++;
            const a = sil(ri, f, x, y), b = sil(ii, f, x, y); if (a && b) I++; if (a || b) U++;
            if (a) { nb++; if (ri[y * W + x] === ii[y * W + x]) mb++; }
          }
          // rendered body height: rows with figure pixels (G-buffer-free estimate) in the box ±2 rows
          let top = 1e9, bot = -1;
          for (let y = y0 - 2; y <= y1 + 2; y++) for (let x = x0; x <= x1; x++) { const v = ii[y * W + x]; if (v === 254) continue; if (sil(ii, f, x, y)) { if (y < top) top = y; if (y > bot) bot = y; } }
          const rb = f.refBodyBBox; const hRef = rb[3] - rb[1] + 1, hR = bot - top + 1;
          res.push({ obj: f.refObj, exact: m / n, iou: U ? I / U : 0, body: nb ? mb / nb : 0, h: hR, hRef });
        });
        return res;
      },
    };
  }, { refRGBA: Array.from(ref.rgba), fx, base: T.palette.base });
  return { page, browser, srv, fx,
    async setShape(s) { await page.evaluate((s) => window.__SU.renderer.getPass('characters').setShape(s), s); },
    async setPose(obj, spec) { await page.evaluate(({ obj, spec }) => { const sc = window.__SU.scene; sc.poses[obj] = spec; sc.poseAll(); }, { obj, spec }); },
    async score(figs = null) { return page.evaluate((f) => window.__fit.score(f), figs); },
    async png(path) { const px = await page.evaluate(() => { window.__SU.scene.render(); return Array.from(window.__SU.renderer.readLowRes()); }); fs.writeFileSync(path, encodePNG(Uint8Array.from(px), 320, 256)); },
    async rig(fn, arg) { await page.evaluate(({ fn, arg }) => { const sc = window.__SU.scene; (new Function('rig', 'arg', fn))(sc.cv.rig, arg); sc.poseAll(); }, { fn, arg }); },
    async close() { await browser.close(); await srv.close(); } };
}
const summary = (r) => r.filter(Boolean).map((x) => `${x.obj}:${(x.exact * 100).toFixed(0)}/${x.iou.toFixed(2)}/${(x.body*100).toFixed(0)}`).join(' ');

const argOut = process.argv.indexOf('--out');
const OUT = argOut > 0 ? process.argv[argOut + 1] : 'charfit.json';
const ARGS = process.argv.slice(2).filter((a, i, all) => a !== '--out' && all[i - 1] !== '--out' && a !== '--fresh');
const h = await open();
const page = h.page;
const prev = fs.existsSync(OUT) && !process.argv.includes('--fresh') ? JSON.parse(fs.readFileSync(OUT)) : null;
let shape = prev?.shape || await page.evaluate(() => JSON.parse(JSON.stringify(window.__SU.renderer.getPass('characters').shape)));
let rigp = prev?.rig || { shX: 3.2, hipX: 1.3, headZ: 10.4 };
let poses = prev?.poses || await page.evaluate(() => JSON.parse(JSON.stringify(window.__SU.scene.poses)));
const figs = h.fx.figures.map((f) => f.refObj);
const W_IOU = 1, W_EX = 0.5, W_BODY = 0.8;
async function applyAll() {
  await h.setShape(shape);
  await page.evaluate(({ rigp, poses }) => {
    const sc = window.__SU.scene, r = sc.cv.rig.rest;
    const base = sc.__rest0 || (sc.__rest0 = Float32Array.from(r));
    r.set(base);
    const J = { shL: 4, elL: 5, haL: 6, shR: 7, elR: 8, haR: 9, hipL: 10, knL: 11, anL: 12, hipR: 13, knR: 14, anR: 15, neck: 2, head: 3 };
    const dS = rigp.shX - 3.2, dH = rigp.hipX - 1.3, dZ = rigp.headZ - 10.4;
    for (const j of ['shL', 'elL', 'haL']) r[J[j] * 3] -= dS; for (const j of ['shR', 'elR', 'haR']) r[J[j] * 3] += dS;
    for (const j of ['hipL', 'knL', 'anL']) r[J[j] * 3] -= dH; for (const j of ['hipR', 'knR', 'anR']) r[J[j] * 3] += dH;
    r[J.head * 3 + 2] += dZ;
    for (const k of Object.keys(sc.poses)) delete sc.poses[k];
    Object.assign(sc.poses, poses); sc.poseAll();
  }, { rigp, poses });
}
async function objective(sel = null) {
  const r = await h.score();
  let s = 0; for (const x of r) if (x && (!sel || sel.includes(x.obj))) s += W_IOU * x.iou + W_EX * x.exact + W_BODY * x.body - (x.obj === 5 ? 0 : 0.3 * Math.abs(x.h - x.hRef));
  return { s, r };
}
// generic param access by path on an object
const getP = (o, p) => p.split('.').reduce((a, k) => a?.[k], o);
function setP(o, p, v) { const ks = p.split('.'); let a = o; for (let i = 0; i < ks.length - 1; i++) { if (a[ks[i]] == null) a[ks[i]] = /^\d+$/.test(ks[i + 1]) ? [0, 0, 0] : {}; a = a[ks[i]]; } a[ks.at(-1)] = v; }
async function descend(params, sel, rounds = 3, label = '') {
  await applyAll(); let best = (await objective(sel)).s;
  for (let rd = 0; rd < rounds; rd++) {
    let improved = false;
    for (const p of params) {
      for (const dir of [1, -1]) {
        const cur = getP(p.obj(), p.path) ?? 0;
        let v = cur + dir * p.step; if (p.min != null) v = Math.max(p.min, v); if (p.max != null) v = Math.min(p.max, v);
        if (v === cur) continue;
        setP(p.obj(), p.path, v); await applyAll();
        const s = (await objective(sel)).s;
        if (s > best + 1e-9) { best = s; improved = true; break; } else setP(p.obj(), p.path, cur);
      }
    }
    if (!improved) { for (const p of params) p.step *= 0.5; }
  }
  await applyAll();
  return best;
}
const save = () => fs.writeFileSync(OUT, JSON.stringify({ shape, rig: rigp, poses }, null, 1));
const S = (path, step, min, max) => ({ obj: () => shape, path, step, min, max });
const G = (path, step, min, max) => ({ obj: () => rigp, path, step, min, max });
const globals = () => [
  S('rootAnchor_px.1', 0.25, -0.5, 1.5), S('rootAnchor_px.0', 0.25, 0, 1),
  S('headR', 0.2, 1.8, 3.2), S('headBias', 0.1, -0.5, 0.6), S('chinR', 0.2, 0.5, 2), S('chinBias', 0.1, -0.5, 0.6),
  S('upperArmR', 0.1, 0.2, 1.2), S('foreArmR', 0.1, 0.2, 1.2), S('armBias', 0.1, -0.5, 0.8), S('diamondBias', 0.1, 0, 1.2), S('handDiamond', 0.1, 0.3, 1.5),
  S('thighR', 0.1, 0.5, 1.0), S('shinR', 0.1, 0.5, 1.0), S('legBias', 0.1, -0.3, 0.3), S('bootR', 0.1, 0.3, 1.2), S('bootBias', 0.1, -0.3, 1.0),
  S('thighHemT', 0.1, 0, 1), S('sockT', 0.1, 0, 1), S('sockPrio', 0.5, 0, 4),
  S('torsoHalfW_rp', 0.2, 2, 4.5), S('torsoHalfD_rp', 0.2, 0.8, 3), S('torsoBot_rp', 0.2, 5, 7), S('torsoTop_rp', 0.2, 7.6, 9.6), S('torsoCorner', 0.2, 0, 1.5), S('torsoBias', 0.1, -0.5, 0.8), S('torsoTaper', 0.25, 0, 2),
  S('shortsHalfW_rp', 0.2, 1.8, 3.5), S('shortsHalfD_rp', 0.2, 0.8, 3), S('shortsBot_rp', 0.2, 3, 5), S('shortsTop_rp', 0.2, 5.4, 7), S('shortsCorner', 0.2, 0, 1.5), S('shortsBias', 0.1, -0.5, 0.8),
  S('hairUp', 0.1, -0.5, 0.8), S('hairBack', 0.1, -0.5, 0.95), S('frontFill', 0.2, 0, 2), S('skin.t0', 0.05, 0.2, 0.9), S('skin.t1', 0.05, 0.4, 1.2),
  S('eyeElev_deg', 5, -60, 10), S('noseElev_deg', 5, -60, 10), S('mouth_rp.2', 0.2, -3.5, -1), S('mouth_rp.1', 0.3, 0, 3), S('eyeYaw_deg', 5, 10, 45),
  S('chinVis', 0.1, -0.8, 0.8), S('featureVis', 0.1, -0.5, 0.8), S('eyeLit', 0.1, -0.6, 0.6), S('prioWeight', 0.5, 0, 6),
  G('shX', 0.2, 2.6, 4.2), G('hipX', 0.1, 1.3, 1.7), G('headZ', 0.1, 9.8, 11.0),
];
const P = (o, path, step, min, max) => ({ obj: () => poses[o], path, step, min, max });
const JNT = { pelvis: [8, 8, 8], spine: [0, 0, 8], head: [0, 0, 15], shL: [15, 15, 15], shR: [15, 15, 15], elL: [15, 0, 0], elR: [15, 0, 0],
  hipL: [10, 8, 8], hipR: [10, 8, 8], knL: [15, 0, 0], knR: [15, 0, 0], anL: [15, 0, 0], anR: [15, 0, 0] };
const poseParams = (o) => {
  const out = [P(o, 'root.0', 0.25), P(o, 'root.1', 0.5), P(o, 'root.2', 0.2)];
  for (const [j, st] of Object.entries(JNT)) st.forEach((s, k) => { if (s) out.push(P(o, `add.${j}.${k}`, s, -60, 60)); });
  return out;
};
const YAWS = { 4: [0, 1, 2, 3, 4, 5, 6, 7], 6: [3, 4, 5, 6, 7] };
const CANDS = { 5: ['slide', 'fall'], 13: ['gk_catch', 'gk_shuffle', 'idle', 'gk_throw', 'run', 'jog'] };
async function keySearch(o) {
  const clips = CANDS[o] || ['run', 'jog', 'sprint', 'idle'];
  const nk = await page.evaluate((c) => Object.fromEntries(c.map((n) => [n, window.__SU.scene.clips[n]?.frames.length || 0])), clips);
  const keep = poses[o]; await applyAll(); let best = (await objective([o])).s, bk = keep;
  const fy = h.fx.figures.find((f) => f.refObj === o).yawStep;
  for (const y of (YAWS[o] || [fy])) for (const c of clips) for (let k = 0; k < nk[c]; k++) {
    poses[o] = y === fy ? { clip: c, key: k } : { clip: c, key: k, yawStep: y }; await applyAll();
    const s = (await objective([o])).s; if (s > best) { best = s; bk = poses[o]; }
  }
  poses[o] = bk;
  return best;
}
const mode = ARGS[0] || 'all';
await applyAll(); { const o = await objective(); console.log('start', summary(o.r)); }
if (mode === 'all' || mode === 'keys') { for (const o of figs) { await keySearch(o); } await applyAll(); console.log('keys', summary((await objective()).r), JSON.stringify(Object.fromEntries(figs.map((o) => [o, poses[o].clip + poses[o].key + (poses[o].yawStep != null ? '@' + poses[o].yawStep : '')])))); save(); }
if (mode === 'yaw') {
  for (const o of (ARGS[2] || '4,6,13').split(',').map(Number)) {
    const keep = poses[o]; await applyAll(); let bestS = (await objective([o])).s, bestP = keep;
    const fy = h.fx.figures.find((f) => f.refObj === o).yawStep;
    for (const y of (YAWS[o] || [fy])) {
      const clips = CANDS[o] || ['run', 'jog', 'sprint', 'idle'];
      const nk = await page.evaluate((c) => Object.fromEntries(c.map((n) => [n, window.__SU.scene.clips[n]?.frames.length || 0])), clips);
      let b = -1, bp = null;
      for (const c of clips) for (let k = 0; k < nk[c]; k++) { poses[o] = { clip: c, key: k, yawStep: y }; await applyAll(); const s = (await objective([o])).s; if (s > b) { b = s; bp = poses[o]; } }
      poses[o] = JSON.parse(JSON.stringify(bp)); const s = await descend(poseParams(o), [o], 3);
      console.log('yaw', o, y, bp.clip + bp.key, b.toFixed(3), '->', s.toFixed(3));
      if (s > bestS) { bestS = s; bestP = JSON.parse(JSON.stringify(poses[o])); }
    }
    poses[o] = bestP; save();
  }
}
const iters = +(ARGS[1] || 2);
for (let it = 0; it < iters; it++) {
  if (mode === 'all' || mode === 'global' || mode === 'gp') { const b = await descend(globals(), null, 4); { const o = await objective(); console.log('global', b.toFixed(3), summary(o.r)); } save(); }
  if (mode === 'all' || mode === 'pose' || mode === 'gp') { for (const o of (ARGS[2] ? ARGS[2].split(',').map(Number) : figs)) await descend(poseParams(o), [o], 3); console.log('pose', summary((await objective()).r)); save(); }
}
const { r } = await objective();
console.log('final', summary(r), 'meanIoU', (r.reduce((a, x) => a + x.iou, 0) / r.length).toFixed(3), 'meanEx', (r.reduce((a, x) => a + x.exact, 0) / r.length).toFixed(3));
save(); await h.close();
