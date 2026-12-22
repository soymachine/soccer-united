#!/usr/bin/env node
// u70_arms.mjs — U70 (owner: "the arms are sticks that only rotate; the throw-in ball is at the face; the keeper's
// arms shrink and his feet are wrong"). Arms are authored by where the HAND goes: two-bone solve in the trunk frame,
// then the shoulder / elbow angles that give it (the elbow only flexes). Rewrites throwin, dive, gk_catch, gk_shuffle
// (arms; dive: whole body) and bends the ruler-straight elbows of the other clips a little.
//   node tools/anim/specs/gen/u70_arms.mjs   (then u15_dive_low.mjs, which copies the dive)
// Trunk frame of a target, rp from the middle of the shoulders: x his right, y forward, z up. Head centre z 2.9, top 5.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tuning/anim.json'), 'utf8')).rig.rest_rp;
const read = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, `data/anim/${n}.json`), 'utf8'));
const write = (n, c) => fs.writeFileSync(path.join(ROOT, `data/anim/${n}.json`), JSON.stringify(c) + '\n');
const J = { pelvis: 0, spine: 1, neck: 2, head: 3, shL: 4, elL: 5, shR: 7, elR: 8, hipL: 10, knL: 11, anL: 12, hipR: 13, knR: 14, anR: 15 };
const D = Math.PI / 180, SHX = 2.67;   // half shoulder span as drawn (stature 0.9 / 1.08), so both hands meet on the ball
const sub = (a, b) => a.map((v, i) => v - b[i]), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), len = (a) => Math.sqrt(dot(a, a)), mul = (a, k) => a.map((v) => v * k), add = (a, b) => a.map((v, i) => v + b[i]);
function euler([rx, ry, rz], v) {   // Rx·Ry·Rz·v
  let [x, y, z] = v; const c = Math.cos, s = Math.sin;
  [x, y] = [c(rz * D) * x - s(rz * D) * y, s(rz * D) * x + c(rz * D) * y];
  [x, z] = [c(ry * D) * x + s(ry * D) * z, -s(ry * D) * x + c(ry * D) * z];
  return [x, c(rx * D) * y - s(rx * D) * z, s(rx * D) * y + c(rx * D) * z];
}
/** side 'L'|'R', hand target, elbow pole direction, previous [rx, ry, rz, e] → [rx, ry, rz, e]. */
function solve(side, hand, pole, prev) {
  const sg = side === 'R' ? 1 : -1, P = (n) => [R[n + side][0], 0, R[n + side][1]];
  const a = sub(P('el'), P('sh')), b = sub(P('ha'), P('el')), l1 = len(a), l2 = len(b);
  let t = sub(hand, [sg * SHX, 0, 0]), d = Math.min(len(t), (l1 + l2) * 0.995); const n = mul(t, 1 / len(t));
  let q = sub(pole, mul(n, dot(pole, n))); q = mul(q, 1 / len(q));
  const ca = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), E = mul(add(mul(n, ca), mul(q, Math.sqrt(Math.max(0, 1 - ca * ca)))), l1), H = mul(n, d);
  const cost = (v) => { const e = euler(v, a), h = add(e, euler(v, euler([v[3], 0, 0], b))); const p = sub(e, E), r = sub(h, H);
    return dot(p, p) + 2 * dot(r, r) + 1e-6 * v.reduce((s, x, i) => s + (x - prev[i]) ** 2, 0) + (v[3] < 0 ? v[3] * v[3] : 0); };
  let best = null;
  for (const st of [prev, [60, 0, 0, 40], [120, sg * 30, 0, 40], [170, sg * 20, 0, 60], [100, -sg * 30, sg * 40, 40], [40, sg * 30, sg * 40, 90], [150, sg * 30, -sg * 60, 40]]) {
    let v = [...st], c = cost(v);
    for (let step = 32; step > 0.05;) { let ok = false; for (let i = 0; i < 4; i++) for (const s of [step, -step]) { const w = [...v]; w[i] += s; const k = cost(w); if (k < c) { v = w; c = k; ok = true; } } if (!ok) step /= 2; }
    if (!best || c < best.c - 1e-4) best = { v, c };
  }
  if (best.c > 0.15) console.log('  residual', side, hand, best.c.toFixed(2));
  return best.v.map((x) => Math.round(x * 10) / 10);
}
const mirror = ([x, y, z]) => [-x, y, z];
function arms(c, keys) {   // keys[i] = { R: [hand, pole], L?: [hand, pole] } (L omitted = mirrored R)
  let pL = null, pR = null;
  c.frames.forEach((f, i) => {
    const k = keys[i] || keys[keys.length - 1]; if (!k) return;
    const L = k.L || k.R.map(mirror);
    pR = solve('R', k.R[0], k.R[1], pR || [60, 0, 0, 40]); pL = solve('L', L[0], L[1], pL || [60, 0, 0, 40]);
    f.rot[J.shR] = pR.slice(0, 3); f.rot[J.elR] = [pR[3], 0, 0]; f.rot[J.shL] = pL.slice(0, 3); f.rot[J.elL] = [pL[3], 0, 0];
  });
}
const set = (f, o) => { for (const [n, v] of Object.entries(o)) if (n === 'root') f.root = v; else f.rot[J[n]] = v; };

// ---- throw-in: ball at the chest → over the head → behind it with bent elbows (held) → over the top → straight-armed release
{
  const c = read('throwin'); delete c.armReach_rp; c.fadeIn_s = 0.45;
  const down = [0.8, -0.2, -1], out = [1, 0.8, 0];
  arms(c, [[[1.4, 2.2, 0.0], down], [[1.4, 2.0, 2.6], out], [[1.4, -0.75, 3.3], out], [[1.4, 0.2, 3.5], out], [[1.4, 1.9, 3.1], out],
    [[1.6, 3.2, 1.5], [1, 0, -0.6]], [[2, 3.3, 0], down], [[2.3, 2.9, -1.4], down], [[2.7, 2.2, -2.3], down], [[3, 1.5, -2.9], down]].map((R) => ({ R })));
  const T = [[2, 2, 0, 0], [4, 8, -8, -4], [6, 15, -20, -6], [0, 8, -10, -2], [-6, -4, 2, 0]];
  T.forEach(([p, s, n, h], i) => set(c.frames[i], { pelvis: [p, 0, 0], spine: [s, 0, 0], neck: [n, 0, 0], head: [h, 0, 0] }));
  c.source.note = 'U70: arms by hand target (tools/anim/specs/gen/u70_arms.mjs), one arm length; k2 (held) ball above and behind the head with bent elbows, k4 release with straight arms, k5-k9 follow-through down. Trunk and legs of V10 (k0-k4 trunk re-keyed).'; c.source.spec = 'tools/anim/specs/gen/u70_arms.mjs';
  write('throwin', c);
}
// ---- keeper dive to HIS LEFT: chest to the ball, body in line, both arms long, lower leg trailing, upper knee drawn up, feet pointed
{
  const c = read('dive'), F = c.frames;
  const pole = [0.3, -0.6, -0.6], reach = (l, r) => ({ L: [l, [-0.6, 0.6, -0.4]], R: [r, [0.8, 0.5, -0.3]] });
  const air = reach([-1.3, 1.3, 3.3], [0.9, 1.7, 3.0]), land = reach([-1.3, 1.9, 2.9], [1.0, 2.3, 2.5]);
  arms(c, [{ R: [[3.3, 2.2, -1.5], [0.8, -0.6, -0.6]] }, reach([-2.6, 2.4, 1.4], [1.6, 2.8, 1.0]), air, air, air, air, land, land, land]);
  const body = (p, s, n, h) => ({ pelvis: p, spine: s, neck: n, head: h }), legs = (hl, kl, al, hr, kr, ar) => ({ hipL: hl, knL: [kl, 0, 0], anL: [al, 0, 0], hipR: hr, knR: [kr, 0, 0], anR: [ar, 0, 0] });
  const K = [null,
    { ...body([-18, -34, 0], [0, -8, 0], [6, 16, 0], [0, 8, 0]), ...legs([14, 22, 0], -22, -12, [38, -6, 0], -58, -20) },
    { ...body([-16, -58, 0], [0, -8, 0], [6, 28, 0], [0, 12, 0]), ...legs([4, 8, 0], -14, -34, [40, -4, 0], -66, -30) },
    { ...body([-16, -72, 0], [0, -6, 0], [6, 30, 0], [0, 14, 0]), ...legs([0, 2, 0], -12, -40, [42, -6, 0], -72, -34) },
    { ...body([-20, -80, 0], [0, -4, 0], [6, 30, 0], [0, 14, 0]), ...legs([0, 0, 0], -14, -40, [40, -8, 0], -72, -34) },
    { ...body([-30, -85, 0], [0, 0, 0], [6, 30, 0], [0, 14, 0]), ...legs([4, -2, 0], -18, -38, [36, -8, 0], -68, -32) },
    { ...body([-42, -86, 0], [0, 6, 0], [6, 30, 0], [0, 14, 0]), ...legs([10, -2, 0], -26, -34, [34, -6, 0], -62, -30), root: [0, 0, -2.6] },
    { ...body([-46, -85, 0], [0, 8, 0], [8, 26, 0], [0, 14, 0]), ...legs([14, 0, 0], -32, -30, [32, -4, 0], -58, -28), root: [0, 0, -2.75] }];
  F.forEach((f, i) => { const k = K[Math.min(i, K.length - 1)]; if (k) set(f, k); });
  c.source.note = 'U70: whole body re-keyed (tools/anim/specs/gen/u70_arms.mjs): chest to the ball, body in line, both arms long, lower leg trailing, upper knee drawn up, feet pointed. Timing, events and flight heights of the V8 dive.'; c.source.spec = 'tools/anim/specs/gen/u70_arms.mjs';
  write('dive', c);
}
// ---- keeper catch / side steps: hands in front with bent elbows
{
  const c = read('gk_catch'), d = [0.9, -0.3, -1];
  arms(c, [[[2.4, 2.3, -0.8], d], [[1.7, 3.0, 0.4], d], [[1.4, 2.9, 0.6], d], [[1.4, 2.7, 0.4], d], [[1.4, 2.6, 0.2], d], [[1.4, 2.5, 0.1], d]].map((R) => ({ R })));
  write('gk_catch', c);
  const s = read('gk_shuffle'); arms(s, s.frames.map((_, i) => ({ R: [[3.2, 2.3, -1.0 + 0.2 * Math.cos(i / 8 * 2 * Math.PI)], d] }))); write('gk_shuffle', s);
}
// ---- the rest: no ruler-straight elbow (natural resting flex ~20°), the hand stays about where it was
for (const n of ['idle', 'pass', 'shot', 'header', 'fall', 'slide', 'ctrl_chest', 'ctrl_thigh', 'skill_knockon']) {
  const c = read(n); if (c.source.u70) continue;
  for (const f of c.frames) for (const s of ['L', 'R']) { const e = f.rot[J['el' + s]], h = f.rot[J['sh' + s]]; if (e[0] < 20) { h[0] = Math.round((h[0] - (20 - e[0]) * 0.45) * 10) / 10; e[0] = 20; } }
  c.source.u70 = 'elbows never straighter than 20 deg'; write(n, c);
}
