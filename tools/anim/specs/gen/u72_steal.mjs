#!/usr/bin/env node
// u72_steal.mjs — U72: the standing steal ('robo' without a slide), keyed by hand (6 keys at 12 fps, fitted to gameplay.steal.dur_s).
//   node tools/anim/specs/gen/u72_steal.mjs
//   k0 low step at the man, arms opening · k1 the right leg comes through · k2-k3 the leg long and low at the ball, sole edge first,
//   then the foot hooks it in; weight on the bent left leg, arms wide · k4 the ball is dragged back · k5 up again
// steal_R = mirror (left leg). Feet in body coordinates [right, forward, up], rp; solver as u71_roulette.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRig, createPose, fk, J, JOINTS } from '../../../../src/engine/anim/skeleton.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const rig = createRig(rd('data/tuning/anim.json')), pose = createPose(), D = Math.PI / 180;
const KEYS = [
  { root: [0, 0, -0.9], pelvis: [-14, 0, 0], spine: [-14, 0, 0], head: [12, 0, 0], shR: [30, -30], elR: 50, shL: [-25, 35], elL: 50, R: { a: [0.9, -2.0, 2.0], yaw: 0, tip: -50 }, L: { a: [-0.9, 1.0, 1], yaw: 0, tip: 0 } },
  { root: [0, 0, -1.4], pelvis: [-12, 0, 6], spine: [-16, 0, 6], head: [12, 0, -6], shR: [5, -55], elR: 35, shL: [15, 55], elL: 35, R: { a: [0.9, 1.4, 1.6], yaw: 0, tip: 5 }, L: { a: [-1.0, -0.1, 1], yaw: 10, tip: 0 } },
  { root: [0, 0, -2.1], pelvis: [-8, 0, 14], spine: [-14, 0, 6], head: [10, 0, -12], shR: [-30, -65], elR: 20, shL: [45, 65], elL: 20, R: { a: [0.7, 4.0, 1.1], yaw: -20, tip: 10 }, L: { a: [-1.2, -1.2, 1], yaw: 20, tip: -10 } },
  { root: [0, 0, -2.2], pelvis: [-10, 0, 18], spine: [-16, 0, 8], head: [12, 0, -14], shR: [-35, -70], elR: 15, shL: [50, 60], elL: 25, R: { a: [-0.3, 3.9, 1.1], yaw: 35, tip: 5 }, L: { a: [-1.2, -1.6, 1], yaw: 20, tip: -20 } },
  { root: [0, 0, -1.6], pelvis: [-16, 0, 8], spine: [-16, 0, 4], head: [14, 0, -4], shR: [-10, -45], elR: 35, shL: [25, 45], elL: 40, R: { a: [0.3, 1.9, 1.1], yaw: 15, tip: 0 }, L: { a: [-1.0, -1.8, 1.2], yaw: 10, tip: -35 } },
  { root: [0, 0, -0.8], pelvis: [-14, 0, 0], spine: [-10, 0, 0], head: [10, 0, 0], shR: [-25, -20], elR: 70, shL: [30, 20], elL: 70, R: { a: [0.8, 0.4, 1], yaw: 0, tip: 0 }, L: { a: [-0.8, -1.0, 2.0], yaw: 0, tip: -40 } },
];
function solve(K) {
  const rot = new Float32Array(48), set = (n, v) => { for (let k = 0; k < 3; k++) rot[J[n] * 3 + k] = v[k] || 0; };
  for (const n of ['pelvis', 'spine', 'head']) set(n, K[n]);
  set('shR', K.shR); set('shL', K.shL); set('elR', [K.elR]); set('elL', [K.elL]);
  for (const s of ['R', 'L']) {
    const F = K[s], hip = J[`hip${s}`], kn = J[`kn${s}`], an = J[`an${s}`], toe = J[`toe${s}`], P = pose.P;
    const cp = Math.cos(F.tip * D), dir = [-Math.sin(F.yaw * D) * cp, Math.cos(F.yaw * D) * cp, Math.sin(F.tip * D)];
    const v = [30, s === 'R' ? -10 : 10, 0, -40, 0, 0, 0], idx = [hip * 3, hip * 3 + 1, hip * 3 + 2, kn * 3, an * 3, an * 3 + 1, an * 3 + 2];
    const lim = [[-60, 110], [-60, 60], [-45, 45], [-130, -6], [-45, 35], [-30, 30], [-40, 40]];
    const cost = () => {
      idx.forEach((i, k) => { rot[i] = v[k]; }); fk(rig, rot, K.root, pose, 1);
      let e = 0; for (let k = 0; k < 3; k++) { e += 40 * (P[an * 3 + k] - F.a[k]) ** 2; e += 4 * (P[toe * 3 + k] - P[an * 3 + k] - dir[k] * rig.toeForward) ** 2; }
      const side = pose.G[an * 9 + 6];
      return e + 1.5 * side * side + 4e-4 * (v[2] ** 2 + v[5] ** 2) + 1e-4 * v[6] ** 2;
    };
    let c = cost();
    for (let step = 16; step > 0.05; step *= 0.7) for (let it = 0; it < 60; it++) {
      let better = false;
      for (let k = 0; k < v.length; k++) for (const d of [step, -step]) { const o = v[k]; v[k] = Math.max(lim[k][0], Math.min(lim[k][1], o + d)); const n = cost(); if (n < c - 1e-9) { c = n; better = true; } else v[k] = o; }
      if (!better) break;
    }
    cost(); F.miss = Math.hypot(P[an * 3] - F.a[0], P[an * 3 + 1] - F.a[1], P[an * 3 + 2] - F.a[2]);
  }
  return { root: K.root, rot: JOINTS.map((_, j) => [0, 1, 2].map((k) => Math.round(rot[j * 3 + k] * 10) / 10)) };
}
const frames = KEYS.map(solve);
KEYS.forEach((K, k) => console.log(`k${k} miss R ${K.R.miss.toFixed(2)} L ${K.L.miss.toFixed(2)} rp`));
fs.writeFileSync(path.join(ROOT, 'data/anim/steal.json'), JSON.stringify({
  name: 'steal', version: 1, fps: 12, loop: false, mode: 'time', joints: JOINTS.slice(), frames,
  events: { contact: { frame: 2, foot: 'R' }, footDownL: [[0, 3]], footDownR: [[4, 5]] },
  source: { video: 'none (keyed by hand)', frameRange: [0, 5], method: 'manual', reviewer: 'U72 self-review', spec: 'tools/anim/specs/gen/u72_steal.mjs', note: 'Standing steal, right leg at the ball; steal_R = mirror.' },
  fadeIn_s: 0.05, fadeOut_s: 0.12,
}) + '\n');
