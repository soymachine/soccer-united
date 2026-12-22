// arms_lib.mjs — the arm solver of u70_arms.mjs as a module (hand targets in the trunk frame, rp: x his right, y forward, z up).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const R = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tuning/anim.json'), 'utf8')).rig.rest_rp;
export const read = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, `data/anim/${n}.json`), 'utf8'));
export const write = (n, c) => fs.writeFileSync(path.join(ROOT, `data/anim/${n}.json`), JSON.stringify(c) + '\n');
export const J = { pelvis: 0, spine: 1, neck: 2, head: 3, shL: 4, elL: 5, shR: 7, elR: 8, hipL: 10, knL: 11, anL: 12, hipR: 13, knR: 14, anR: 15 };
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
export function arms(c, keys) {   // keys[i] = { R: [hand, pole], L?: [hand, pole] } (L omitted = mirrored R)
  let pL = null, pR = null;
  c.frames.forEach((f, i) => {
    const k = keys[i] || keys[keys.length - 1]; if (!k) return;
    const L = k.L || k.R.map(mirror);
    pR = solve('R', k.R[0], k.R[1], pR || [60, 0, 0, 40]); pL = solve('L', L[0], L[1], pL || [60, 0, 0, 40]);
    f.rot[J.shR] = pR.slice(0, 3); f.rot[J.elR] = [pR[3], 0, 0]; f.rot[J.shL] = pL.slice(0, 3); f.rot[J.elL] = [pL[3], 0, 0];
  });
}
