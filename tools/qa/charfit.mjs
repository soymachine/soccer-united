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
import { open as openFit, summary } from './lib/charfit-core.mjs';
// the in-page scorer (window.__fit) and the page handles live in lib/charfit-core.mjs
async function open() { return openFit(); }
const argOut = process.argv.indexOf('--out');
const OUT = argOut > 0 ? process.argv[argOut + 1] : 'charfit.json';
const ARGS = process.argv.slice(2).filter((a, i, all) => !['--out', '--png', '--fresh'].includes(a) && !['--out', '--png'].includes(all[i - 1]));
const h = await open();
const page = h.page;
const prev = fs.existsSync(OUT) && !process.argv.includes('--fresh') ? JSON.parse(fs.readFileSync(OUT)) : null;
let shape = prev?.shape || await page.evaluate(() => JSON.parse(JSON.stringify(window.__SU.renderer.getPass('characters').shape)));
let rigp = prev?.rig || { shX: 3.2, hipX: 1.3, headZ: 10.4 };
let shadowp = prev?.shadow || Object.fromEntries(Object.entries(h.T.shadow?.character || {}).filter(([k]) => !k.startsWith('_')));
shadowp.yDepthScale ??= 1;   // render.json shadow.character overrides (B3: shadow terms)
let poses = prev?.poses || await page.evaluate(() => JSON.parse(JSON.stringify(window.__SU.scene.poses)));
const figs = h.fx.figures.map((f) => f.refObj);
const W_IOU = +(process.env.CHARFIT_WIOU ?? 1), W_EX = 0.5, W_BODY = 0.8, W_SH = +(process.env.CHARFIT_WSH ?? 0.5);
let lastShadow = '';
// CHARFIT_FOCUS="5:4,2:2": per-figure multipliers of the IoU term (lift one sprite over a gate)
const FOCUS = Object.fromEntries((process.env.CHARFIT_FOCUS || '').split(',').filter(Boolean).map((t) => t.split(':').map(Number)));
async function applyAll() {
  await h.setShape(shape);
  const sj = JSON.stringify(shadowp);
  if (sj !== lastShadow) { lastShadow = sj; await h.setShadow(shadowp); }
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
  let s = 0; for (const x of r) if (x && (!sel || sel.includes(x.obj))) s += (FOCUS[x.obj] ?? 1) * W_IOU * x.iou + W_EX * x.exact + W_BODY * x.body + W_SH * x.shIoU - (x.obj === 5 ? 0 : 0.3 * Math.abs(x.h - x.hRef));
  if (!sel) s += W_SH * 2 * r.frameShadow;   // whole-frame shadow IoU (global params only)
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
      if (p.links) {   // compound move: every linked path moves by coef * step
        for (const dir of [1, -1]) {
          const o = p.obj(), keep = p.links.map(([q]) => getP(o, q) ?? 0);
          p.links.forEach(([q, k], i) => setP(o, q, Math.max(-75, Math.min(75, keep[i] + dir * k * p.step))));
          await applyAll();
          const s = (await objective(sel)).s;
          if (s > best + 1e-9) { best = s; improved = true; break; }
          p.links.forEach(([q], i) => setP(o, q, keep[i]));
        }
        continue;
      }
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
const save = () => fs.writeFileSync(OUT, JSON.stringify({ shape, rig: rigp, shadow: shadowp, poses }, null, 1));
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
  S('bootStart', 0.1, 0, 0.9), S('bootH', 0.1, 0.3, 4),
  ...shadowGlobals(),
];
const SH = (path, step, min, max) => ({ obj: () => shadowp, path, step, min, max });
const shadowGlobals = () => (process.env.CHARFIT_NOSHADOW ? [] : [
  SH('yDepthScale', 0.125, 0.25, 1), SH('radiusScale', 0.05, 0.7, 1.3), SH('yScale', 0.05, 1, 1.6),
  SH('origin_px.0', 0.125, -0.5, 1.25), SH('origin_px.1', 0.125, -0.75, 0.75),
  SH('offsetScale.0', 0.05, 0.7, 1.3), SH('offsetScale.1', 0.05, 0.7, 1.3),
  SH('thigh_rp', 0.1, 0.2, 1.2), SH('shin_rp', 0.1, 0.1, 1.0), SH('foot_rp', 0.1, 0, 0.8), SH('arm_rp', 0.1, 0.2, 1.2),
  SH('torso_rp', 0.1, 1.2, 2.8), SH('pelvis_rp', 0.1, 1.0, 2.6), SH('head_rp', 0.1, 1.2, 2.8),
]);
const P = (o, path, step, min, max) => ({ obj: () => poses[o], path, step, min, max });
const JNT = { pelvis: [8, 8, 8], spine: [0, 0, 8], head: [0, 0, 15], shL: [15, 15, 15], shR: [15, 15, 15], elL: [15, 0, 0], elR: [15, 0, 0],
  hipL: [10, 8, 8], hipR: [10, 8, 8], knL: [15, 0, 0], knR: [15, 0, 0], anL: [15, 0, 0], anR: [15, 0, 0] };
const poseParams = (o) => {
  const out = [P(o, 'root.0', 0.25), P(o, 'root.1', 0.5), P(o, 'root.2', 0.2)];
  for (const [j, st] of Object.entries(JNT)) st.forEach((s, k) => { if (s) out.push(P(o, `add.${j}.${k}`, s, -60, 60)); });
  // compound moves (B3 row-budget refit): straighten / bend a leg keeping the shin's
  // ground angle (hip −a, knee +2a, ankle −a), both legs' knee bend + root drop, trunk lean
  for (const sd of ['L', 'R']) out.push({ obj: () => poses[o], step: 7.5, links: [[`add.hip${sd}.0`, -1], [`add.kn${sd}.0`, 2], [`add.an${sd}.0`, -1]] });
  out.push({ obj: () => poses[o], step: 7.5, links: [['add.hipL.0', -1], ['add.knL.0', 2], ['add.anL.0', -1], ['add.hipR.0', -1], ['add.knR.0', 2], ['add.anR.0', -1], ['root.2', -0.1]] });
  out.push({ obj: () => poses[o], step: 7.5, links: [['add.shL.0', 1], ['add.shR.0', 1]] });
  out.push({ obj: () => poses[o], step: 7.5, links: [['add.shL.1', 1], ['add.shR.1', -1]] });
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
if (mode === 'all' || mode === 'keys') { for (const o of (mode === 'keys' && ARGS[2] ? ARGS[2].split(',').map(Number) : figs)) { await keySearch(o); } await applyAll(); console.log('keys', summary((await objective()).r), JSON.stringify(Object.fromEntries(figs.map((o) => [o, poses[o].clip + poses[o].key + (poses[o].yawStep != null ? '@' + poses[o].yawStep : '')])))); save(); }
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
// anneal (B3): per figure, random 1–3-parameter moves of ±1–3 steps (joint offsets,
// compound leg/arm moves, root), accepted when the figure's objective improves;
// escapes the coordinate-descent minima where a single joint step changes no pixel.
// Seeded PRNG (mulberry32) so a run is reproducible.
if (mode === 'anneal') {
  let seed = +(process.env.CHARFIT_SEED ?? 1) >>> 0;
  const rnd = () => { seed = (seed + 0x6D2B79F5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const list = ARGS[2] ? ARGS[2].split(',').map(Number) : figs;
  for (const o of list) {
    const ps = poseParams(o).filter((p) => !p.links || true);
    await applyAll(); let best = (await objective([o])).s; const s0 = best;
    for (let it = 0; it < iters; it++) {
      const keep = JSON.stringify(poses[o]);
      const n = 1 + Math.floor(rnd() * 3);
      for (let k = 0; k < n; k++) {
        const p = ps[Math.floor(rnd() * ps.length)], m = (1 + Math.floor(rnd() * 3)) * (rnd() < 0.5 ? -1 : 1);
        const ob = p.obj();
        if (p.links) p.links.forEach(([q, c]) => setP(ob, q, Math.max(-75, Math.min(75, (getP(ob, q) ?? 0) + m * c * p.step))));
        else { let v = (getP(ob, p.path) ?? 0) + m * p.step; if (p.min != null) v = Math.max(p.min, v); if (p.max != null) v = Math.min(p.max, v); setP(ob, p.path, v); }
      }
      await applyAll();
      const sc = (await objective([o])).s;
      if (sc > best + 1e-9) best = sc; else poses[o] = JSON.parse(keep);
    }
    await applyAll();
    console.log('anneal', o, s0.toFixed(3), '->', best.toFixed(3)); save();
  }
}
for (let it = 0; it < (mode === 'anneal' ? 0 : iters); it++) {
  if (mode === 'all' || mode === 'global' || mode === 'gp') { const b = await descend(globals(), null, 4); { const o = await objective(); console.log('global', b.toFixed(3), summary(o.r)); } save(); }
  if (mode === 'all' || mode === 'pose' || mode === 'gp') { for (const o of (ARGS[2] ? ARGS[2].split(',').map(Number) : figs)) await descend(poseParams(o), [o], 3); console.log('pose', summary((await objective()).r)); save(); }
}
const { r } = await objective();
console.log('final', summary(r), 'meanIoU', (r.reduce((a, x) => a + x.iou, 0) / r.length).toFixed(3), 'meanEx', (r.reduce((a, x) => a + x.exact, 0) / r.length).toFixed(3));
save();
const argPng = process.argv.indexOf('--png');
if (argPng > 0) await h.png(process.argv[argPng + 1]);
await h.close();
