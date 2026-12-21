#!/usr/bin/env node
// validate.mjs — clip JSON schema (SYNTHESIS §4.3) + rig/bone checks.
//   node tools/anim/validate.mjs data/anim/run.json [...]   |   node tools/anim/validate.mjs --all
// Exit 1 if any clip has errors. Warnings do not fail. FK = the convention in tools/anim/rig.py
// (local XYZ Euler, R = Rx·Ry·Rz, G_j = G_parent·R_j, character frame x right / y forward / z up).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const TUN = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'tuning', 'anim.json'), 'utf8'));
const GP = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'tuning', 'gameplay.json'), 'utf8'));
// §4.7 "clip lengths are authored to match the tuning action durations" (D/clips-outfield). [frames-or-range, seconds, what]
const DUR = {
  slide: [c => c.events.getup ?? c.frames.length, GP.tackle.slideDuration_s + GP.tackle.downTime_s, 'tackle.slideDuration_s + downTime_s (keys before events.getup; U58)'],
  fall: [c => c.frames.length, GP.player.fallAfterFoul_s, 'player.fallAfterFoul_s'],
  dive: [c => c.frames.length, GP.keeper.diveTime_s + GP.keeper.diveGround_s, 'keeper.diveTime_s + diveGround_s'],   // D/clips-keeper-setpiece
  celeb_kneeslide: [c => c.frames.length, GP.match.goalFreeze_s, 'match.goalFreeze_s'],
  header: [c => c.events.airborne ? c.events.airborne[1] - c.events.airborne[0] : NaN, GP.header.jumpTime_s, 'header.jumpTime_s (events.airborne span)'],
  divehead: [c => c.frames.length, GP.header.dive.flight_s + GP.header.dive.down_s, 'header.dive.flight_s + down_s'],   // U13
  roll: [c => c.events.ground ? c.events.ground[0] : NaN, GP.foulRoll.time_s, 'foulRoll.time_s (keys before events.ground)'],   // U13
};
const JOINTS = ['pelvis', 'spine', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR'];
const PARENT = [-1, 0, 1, 2, 1, 4, 5, 1, 7, 8, 0, 10, 11, 0, 13, 14];
const J = Object.fromEntries(JOINTS.map((n, i) => [n, i]));
// The clips' rig: data/anim/_rig.json (D-CD3 rest + armReach, D/design-fixer) overrides data/tuning/anim.json until
// the tuning file adopts it (see that file's _doc). rig.py load_rest() does the same.
const RIGOV = path.join(ROOT, 'data', 'anim', '_rig.json');
const RIG = fs.existsSync(RIGOV) ? JSON.parse(fs.readFileSync(RIGOV, 'utf8')) : { rest_rp: TUN.rig.rest_rp, armReach: { extra_rp: 0 } };
const REST = JOINTS.map(n => { const [x, z] = RIG.rest_rp[n]; return [x, 0, z]; });
const ARM_EXTRA = RIG.armReach?.extra_rp ?? 0;
const BOOT = TUN.rig.bootRadius_rp, TOE = 1.2;
const D2R = Math.PI / 180;
const mul = (A, B) => A.map((r, i) => [0, 1, 2].map(j => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
const mv = (A, v) => A.map(r => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
function euler([x, y, z]) {
  const [a, b, c] = [x * D2R, y * D2R, z * D2R];
  const Rx = [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]];
  const Ry = [[Math.cos(b), 0, Math.sin(b)], [0, 1, 0], [-Math.sin(b), 0, Math.cos(b)]];
  const Rz = [[Math.cos(c), -Math.sin(c), 0], [Math.sin(c), Math.cos(c), 0], [0, 0, 1]];
  return mul(mul(Rx, Ry), Rz);
}
export function fk(rot, root) {
  const G = [], P = [];
  for (let j = 0; j < 16; j++) {
    const R = euler(rot[j]), p = PARENT[j];
    if (p < 0) { G[j] = R; P[j] = REST[j].map((v, i) => v + root[i]); }
    else { G[j] = mul(G[p], R); const o = mv(G[p], REST[j].map((v, i) => v - REST[p][i])); P[j] = P[p].map((v, i) => v + o[i]); }
    if ((j === 6 || j === 9) && ARM_EXTRA) {   // armReach (D-DF4): forearm pointing up grows by ARM_EXTRA * max(0, dir.z)
      const v = P[j].map((x, i) => x - P[PARENT[j]][i]), L = Math.hypot(...v), k = (L + ARM_EXTRA * Math.max(0, v[2] / L)) / L;
      P[j] = P[PARENT[j]].map((x, i) => x + v[i] * k);
    }
  }
  const toe = s => { const a = J['an' + s]; const o = mv(G[a], [0, TOE, 0]); return P[a].map((v, i) => v + o[i]); };
  return { P, G, toeL: toe('L'), toeR: toe('R') };
}
// ---- 13-px row budget (D/design-fixer, critic: sheet showed 14-row run keys). Screen-up u (px) of a clip point
// in the §2.2 oblique projection, facing S (toward camera), N, E (profile): u = z·SZ − k·wy·SY with SZ 1.008 and
// SY 0.739 px per rp (rpMetres 0.14), wy = the point's depth offset from the root, and k = figureDepthScale from
// data/anim/_rig.json (D-DF3 proposal 0.5; 1 = the §4.5 full shear). Rows = round(extent) of [min(u − r), max(u + r)]
// over the primitives (head r 2.4 drawn as a screen circle, boots r 0.6 at ankle and toe, limb/torso radii).
// Pixel-centre sampling gives floor or ceil of the extent depending on the sub-pixel ground phase, so round() is
// the phase-free estimate. The D-CD3 rest pose measures 12.6 (N), 13.0 (S, E) at k 0.5 -> 13 rows.
const SZp = 7.2 * TUN.rpMetres, SYp = 554 / 105 * TUN.rpMetres;
export const DEPTH_K = RIG.figureDepthScale ?? 1;
const PRIM_R = { 0: 1.0, 1: 1.3, 2: 0.5, 3: 2.4, 4: 0.5, 5: 0.5, 6: 0.5, 7: 0.5, 8: 0.5, 9: 0.5, 10: 0.95, 11: 0.9, 12: 0.6, 13: 0.95, 14: 0.9, 15: 0.6 };
export function rowsOf(P, toeL, toeR, facing, k = DEPTH_K, root = [0, 0, 0]) {
  const wy = p => facing === 'S' ? p[1] - root[1] : facing === 'N' ? root[1] - p[1] : p[0] - root[0];
  let lo = Infinity, hi = -Infinity;
  const add = (p, r) => { const u = p[2] * SZp - k * wy(p) * SYp; lo = Math.min(lo, u - r * SZp); hi = Math.max(hi, u + r * SZp); };
  P.forEach((p, j) => add(p, PRIM_R[j])); add(toeL, 0.6); add(toeR, 0.6);
  return Math.round(hi - lo - 1e-9);
}
// the radii above approximate the fitted SDF primitives (coverage bias ±0.4), so extents within 0.1 px of a
// rounding boundary are not judged: an error needs extent > 13.6 px (14 rows) or < 11.4 px (11 rows).
export function extentOf(P, toeL, toeR, facing, k = DEPTH_K, root = [0, 0, 0]) {
  const wy = p => facing === 'S' ? p[1] - root[1] : facing === 'N' ? root[1] - p[1] : p[0] - root[0];
  let lo = Infinity, hi = -Infinity;
  const add = (p, r) => { const u = p[2] * SZp - k * wy(p) * SYp; lo = Math.min(lo, u - r * SZp); hi = Math.max(hi, u + r * SZp); };
  P.forEach((p, j) => add(p, PRIM_R[j])); add(toeL, 0.6); add(toeR, 0.6);
  return hi - lo;
}
const UPRIGHT = new Set(['run', 'jog', 'sprint', 'idle', 'celeb_run', 'shot', 'pass', 'throwin', 'gk_catch', 'gk_throw']);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const fin = v => typeof v === 'number' && Number.isFinite(v);

export function validate(c) {
  const E = [], W = [];
  const req = (k, ok, msg) => { if (!ok) E.push(`${k}: ${msg}`); };
  req('name', typeof c.name === 'string' && c.name.length > 0, 'string');
  req('version', c.version === 1, 'must be 1');
  req('fps', c.fps === 12, 'must be 12 (animFps)');
  req('loop', typeof c.loop === 'boolean', 'boolean');
  req('mode', ['time', 'phase'].includes(c.mode), "'time'|'phase'");
  if (c.mode === 'phase' && !c.loop) E.push('mode phase requires loop true');
  if (c.mode === 'phase' && !fin(c.cycleLength_m) && !fin(c.cycle_s)) E.push('phase clips need cycleLength_m (locomotion) or cycle_s (time-driven phase, e.g. idle)');
  if ('cycleLength_m' in c && !(fin(c.cycleLength_m) && c.cycleLength_m > 0)) E.push('cycleLength_m must be > 0');
  req('joints', Array.isArray(c.joints) && c.joints.join() === JOINTS.join(), 'exact 16-joint order ' + JOINTS.join(','));
  req('frames', Array.isArray(c.frames) && c.frames.length > 0, 'non-empty array');
  const n = Array.isArray(c.frames) ? c.frames.length : 0;
  (c.frames || []).forEach((f, i) => {
    if (!Array.isArray(f.root) || f.root.length !== 3 || !f.root.every(fin)) E.push(`frames[${i}].root: 3 numbers`);
    if (!Array.isArray(f.rot) || f.rot.length !== 16 || !f.rot.every(r => Array.isArray(r) && r.length === 3 && r.every(fin))) E.push(`frames[${i}].rot: 16 x [rx,ry,rz]`);
  });
  const ev = c.events || {};
  req('events', typeof c.events === 'object', 'object');
  for (const k of ['footDownL', 'footDownR']) {
    if (!Array.isArray(ev[k])) { E.push(`events.${k}: array of [f0,f1]`); continue; }
    ev[k].forEach(r => { if (!(Array.isArray(r) && r.length === 2 && Number.isInteger(r[0]) && Number.isInteger(r[1]) && r[0] >= 0 && r[1] < n && r[0] <= r[1])) E.push(`events.${k}: bad range ${JSON.stringify(r)}`); });
  }
  if (ev.contact && !(Number.isInteger(ev.contact.frame) && ev.contact.frame < n && ['L', 'R'].includes(ev.contact.foot))) E.push('events.contact: {frame<n, foot L|R}');
  if ('release' in ev && !(Number.isInteger(ev.release) && ev.release < n)) E.push('events.release: frame index');
  for (const k of ['apex', 'headContact', 'windup', 'getup']) if (k in ev && !(Number.isInteger(ev[k]) && ev[k] >= 0 && ev[k] < n)) E.push(`events.${k}: frame index`);
  for (const k of ['ground', 'airborne']) if (k in ev && !(Array.isArray(ev[k]) && ev[k].length === 2 && ev[k].every(Number.isInteger) && ev[k][0] >= 0 && ev[k][1] < n && ev[k][0] <= ev[k][1])) E.push(`events.${k}: [f0,f1]`);
  const dd = DUR[c.name];
  if (dd && Array.isArray(c.frames)) { const got = dd[0](c), want = dd[1] * c.fps; if (!(Math.abs(got - want) <= 1)) E.push(`length ${got} frames vs ${dd[2]} = ${want.toFixed(1)} frames at ${c.fps} fps (§4.7: clip lengths follow tuning)`); }
  const s = c.source || {};
  req('source', s && typeof s.video === 'string' && Array.isArray(s.frameRange) && ['dwpose+lift', 'manual', 'sam3d+lift'].includes(s.method) && typeof s.reviewer === 'string', '{video, frameRange, method dwpose+lift|sam3d+lift|manual, reviewer}');
  if (s.video && !fs.existsSync(path.join(ROOT, s.video))) W.push(`source.video ${s.video} not found (raw outputs may be pruned)`);
  if (c.mirrorOf && typeof c.mirrorOf !== 'string') E.push('mirrorOf: clip name');
  if (E.length) return { E, W };

  // ---- rig / bone checks
  const restLen = PARENT.map((p, j) => p < 0 ? 0 : dist(REST[j], REST[p]));
  const restLow = Math.min(REST[J.anL][2], REST[J.anR][2]) - BOOT;
  const lim = { knL: [-165, 8], knR: [-165, 8], elL: [-8, 165], elR: [-8, 165] };
  const planted = { L: new Set(), R: new Set() };
  for (const side of ['L', 'R']) for (const [a, b] of ev['footDown' + side]) for (let k = a; k <= b; k++) planted[side].add(k);
  let maxStep = 0, maxStepAt = ''; const rowsSeen = [];
  c.frames.forEach((f, i) => {
    const { P, toeL, toeR } = fk(f.rot, f.root);
    PARENT.forEach((p, j) => {
      if (p < 0) return;
      const d = dist(P[j], P[p]) - restLen[j], extra = (j === 6 || j === 9) ? ARM_EXTRA : 0;   // forearms may grow (armReach)
      if (p >= 0 && (d < -1e-6 || d > extra + 1e-6)) E.push(`frame ${i}: bone ${JOINTS[p]}-${JOINTS[j]} length changed (FK bug)`);
    });
    // 13-px height budget: >13 rows is an error for every clip; <12 rows is an error for the upright clips
    for (const fc of ['S', 'N', 'E']) {
      const r = rowsOf(P, toeL, toeR, fc, DEPTH_K, f.root), ext = extentOf(P, toeL, toeR, fc, DEPTH_K, f.root);
      rowsSeen.push(r);
      if (ext > 13.6) E.push(`frame ${i}: ${r} rows facing ${fc} (extent ${ext.toFixed(2)} px > 13-px sprite height; lean/bounce/rest pose?)`);
      else if (ext < 11.4 && UPRIGHT.has(c.name) && c.mode === 'phase') E.push(`frame ${i}: ${r} rows facing ${fc} (< 12 for a locomotion clip)`);
      else if (r < 12 && UPRIGHT.has(c.name)) W.push(`frame ${i}: ${r} rows facing ${fc} (< 12, crouched?)`);
    }
    const low = { L: Math.min(P[J.anL][2], toeL[2]) - BOOT, R: Math.min(P[J.anR][2], toeR[2]) - BOOT };
    for (const sd of ['L', 'R']) {
      if (low[sd] < restLow - 0.35) E.push(`frame ${i}: foot ${sd} ${(restLow - low[sd]).toFixed(2)} rp below ground`);
      if (planted[sd].has(i) && low[sd] > restLow + 0.8) W.push(`frame ${i}: foot ${sd} flagged down but ${(low[sd] - restLow).toFixed(2)} rp above ground`);
    }
    if (Math.min(low.L, low.R) > restLow + 0.5 && !planted.L.has(i) && !planted.R.has(i)) { /* flight: fine */ }
    for (const [jn, [lo, hi]] of Object.entries(lim)) {
      const v = f.rot[J[jn]][0];
      if (v < lo || v > hi) E.push(`frame ${i}: ${jn} rx ${v} outside hinge range [${lo},${hi}]`);
      if (Math.abs(f.rot[J[jn]][1]) > 1 || Math.abs(f.rot[J[jn]][2]) > 1) W.push(`frame ${i}: ${jn} has ry/rz (hinges are 1-DOF)`);
    }
    for (const jn of ['hipL', 'hipR']) if (Math.abs(f.rot[J[jn]][1]) > 45 || Math.abs(f.rot[J[jn]][2]) > 45) W.push(`frame ${i}: ${jn} ab/twist > 45 deg ${f.rot[J[jn]]}`);
    if (P[J.head][2] < P[J.pelvis][2]) W.push(`frame ${i}: head below pelvis`);
    const nx = c.frames[(i + 1) % n];
    if (i + 1 < n || c.loop) for (let j = 0; j < 16; j++) for (let a = 0; a < 3; a++) {
      let d = Math.abs(nx.rot[j][a] - f.rot[j][a]) % 360; d = Math.min(d, 360 - d);
      if (d > maxStep) { maxStep = d; maxStepAt = `${i}->${(i + 1) % n} ${JOINTS[j]}[${'xyz'[a]}]`; }
    }
  });
  const md = TUN.blend.maxJointDeltaPerFrame_deg;
  if (maxStep > 150) E.push(`joint jump ${maxStep.toFixed(1)} deg at ${maxStepAt} (Euler flip or L/R swap?)`);
  // maxJointDeltaPerFrame limits blends; authored motion may exceed it (8-key run hips, a kick's leg whip at 12 fps)
  else if (maxStep > md) W.push(`max joint step ${maxStep.toFixed(1)} deg at ${maxStepAt} > ${md} (${c.mode === 'phase' ? `ok for ${c.frames.length}-key phase cycles` : 'check it is real motion (kick whip, fall), not a fit jump'})`);
  if (c.loop && ev.footDownL.length + ev.footDownR.length === 0) W.push('loop clip without foot contacts');
  W.push(`rows (S/N/E, all keys) ${Math.min(...rowsSeen)}..${Math.max(...rowsSeen)}`);
  const qa = s.qa || {};
  if (fin(qa.boneRangeMax) && qa.boneRangeMax > 0.4) E.push(`source bone-length range ${qa.boneRangeMax} > 0.4 (±20 %, SYNTHESIS §7.3.2): re-pose or annotate`);
  if (s.reviewer === 'unreviewed') W.push('source.reviewer unreviewed');
  return { E, W };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let files = process.argv.slice(2);
  if (files.includes('--all') || !files.length) files = fs.readdirSync(path.join(ROOT, 'data', 'anim')).filter(f => f.endsWith('.json') && !f.startsWith('_')).map(f => path.join(ROOT, 'data', 'anim', f));
  let bad = 0;
  for (const f of files) {
    let c; try { c = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { console.log(`FAIL ${f}: ${e.message}`); bad++; continue; }
    const { E, W } = validate(c);
    const uw = [...new Set(W)];
    console.log(`${E.length ? 'FAIL' : 'ok  '} ${path.relative(ROOT, f)}  (${c.frames?.length} frames, ${E.length} errors, ${uw.length} warnings)`);
    E.forEach(e => console.log('  E ' + e)); uw.slice(0, 12).forEach(w => console.log('  w ' + w));
    if (E.length) bad++;
  }
  process.exit(bad ? 1 : 0);
}
