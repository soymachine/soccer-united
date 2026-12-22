#!/usr/bin/env node
// u68_elastico.mjs — U68: skill_elastico keyed from the owner's video of a real elastico (three takes of it, 25 fps).
//   node tools/anim/specs/gen/u68_elastico.mjs            (replaces u60_elastico.py, which was keyed from a description)
//
// What the video shows (right foot), and the keys (8 at 12 fps, fitted to skill.stepover.dur_s; x = part of the move):
//   k0 0     low, weight on the left foot; right foot behind the ball, toes down and in, right arm opening
//   k1 .125  the OUTSIDE of the foot meets the ball; it is pushed, not hit: the foot stays on it all the way
//   k2 .25   the leg opens wide, the foot low over the grass; the left leg stays behind
//   k3 .375  full stretch, pelvis at its lowest, right arm level: the defender goes
//   k4 .5    the SNAP: only the ankle goes round the ball; the inside drags it back. The leg stays wide
//   k5 .625  the ball crosses in front of him; the right foot is PLANTED out there, the trunk folds over and turns left
//   k6 .75   push-off from that right foot, the left foot steps to the new side
//   k7 .875  the right leg comes through: running
// Feet are given as targets (rig px, character frame: x right, y forward, z up; ankle rests at z 1) and solved here with
// the game's own skeleton.fk, so the foot is where skills.js puts the ball (a rig px
// is 0.14 x playerScale 1.3 m on the pitch: ball x 0 .8 2.6 4.3 3.9 1.4 at k0..k5, y 3.2). Authored right-footed, saved mirrored
// (unmirrored = feint to HIS LEFT; skill_elastico_R = mirror at load), as U60.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRig, createPose, fk, J, JOINTS } from '../../../../src/engine/anim/skeleton.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const rig = createRig(rd('data/tuning/anim.json')), pose = createPose();
const TWIN = JOINTS.map((n) => JOINTS.indexOf(/[LR]$/.test(n) ? n.slice(0, -1) + (n.endsWith('L') ? 'R' : 'L') : n));

// pelvis / spine / head: [rx − = forward, ry + = to his right, rz + = turned to his left]; arms: sh [rx + forward, ry, 0], el rx
// foot: a = ankle, yaw (deg, + = toes to his left), pitch (deg, − = toes down)
const KEYS = [
  { root: [-0.3, 0, -0.9], pelvis: [-6, 3, 0], spine: [-8, 2, 0], head: [6, -4, 0], shR: [10, -50], elR: 25, shL: [-10, 25], elL: 45,
    R: { a: [0.1, 0.8, 1.5], yaw: 22, pitch: -40 }, L: { a: [-1.8, 0.6, 1], yaw: 5, pitch: 0 } },
  { root: [-0.1, 0, -1.1], pelvis: [-6, 5, -4], spine: [-8, 5, -4], head: [6, -6, 0], shR: [10, -68], elR: 15, shL: [-5, 25], elL: 55,
    R: { a: [0.1, 2.0, 1.1], yaw: 26, pitch: -22 }, L: { a: [-2.0, -0.8, 1], yaw: 5, pitch: 0 } },
  { root: [0.3, 0, -1.5], pelvis: [-8, 7, -8], spine: [-10, 6, -6], head: [8, -8, 2], shR: [10, -80], elR: 8, shL: [10, 22], elL: 65,
    R: { a: [1.8, 2.2, 1.0], yaw: 18, pitch: -12 }, L: { a: [-2.2, -1.9, 1.25], yaw: 5, pitch: -22 } },
  { root: [0.6, 0, -1.9], pelvis: [-10, 7, -10], spine: [-14, 5, -6], head: [12, -8, 4], shR: [12, -82], elR: 8, shL: [25, 18], elL: 75,
    R: { a: [3.5, 2.2, 1.0], yaw: 12, pitch: -8 }, L: { a: [-2.4, -2.7, 1.6], yaw: 0, pitch: -45 } },
  { root: [0.4, 0, -1.9], pelvis: [-12, 2, 2], spine: [-20, -2, 6], head: [18, 0, 4], shR: [25, -60], elR: 15, shL: [30, 30], elL: 80,
    R: { a: [4.75, 1.9, 1.1], yaw: 22, pitch: -4 }, L: { a: [-2.4, -2.4, 1.7], yaw: 5, pitch: -45 } },
  { root: [-0.1, 0, -1.7], pelvis: [-14, -6, 12], spine: [-22, -8, 12], head: [20, 6, 4], shR: [30, -38], elR: 25, shL: [5, 50], elL: 70,
    R: { a: [4.5, 1.0, 1.0], yaw: 25, pitch: 0 }, L: { a: [-2.3, -0.6, 1.7], yaw: 20, pitch: -25 } },
  { root: [-0.7, 0, -1.3], pelvis: [-12, -12, 14], spine: [-18, -8, 10], head: [16, 10, 2], shR: [35, -28], elR: 45, shL: [-25, 40], elL: 65,
    R: { a: [3.3, -1.1, 1.5], yaw: 15, pitch: -38 }, L: { a: [-2.9, 1.7, 1.05], yaw: 20, pitch: 4 } },
  { root: [-0.4, 0, -0.8], pelvis: [-10, -8, 8], spine: [-12, -4, 6], head: [12, 6, 0], shR: [40, -18], elR: 65, shL: [-35, 25], elL: 70,
    R: { a: [1.7, -1.6, 2.3], yaw: 8, pitch: -50 }, L: { a: [-1.9, 0.6, 1], yaw: 8, pitch: 0 } },
];

const D = Math.PI / 180;
function solve(K) {
  const rot = new Float32Array(48), set = (n, v) => { for (let k = 0; k < 3; k++) rot[J[n] * 3 + k] = v[k] || 0; };
  for (const n of ['pelvis', 'spine', 'head']) set(n, K[n]);
  set('shR', K.shR); set('shL', K.shL); set('elR', [K.elR]); set('elL', [K.elL]);
  for (const s of ['R', 'L']) {
    const F = K[s], hip = J[`hip${s}`], kn = J[`kn${s}`], an = J[`an${s}`], toe = J[`toe${s}`], P = pose.P;
    const cp = Math.cos(F.pitch * D), dir = [-Math.sin(F.yaw * D) * cp, Math.cos(F.yaw * D) * cp, Math.sin(F.pitch * D)];
    const v = [30, s === 'R' ? -10 : 10, 0, -40, 0, 0, 0], idx = [hip * 3, hip * 3 + 1, hip * 3 + 2, kn * 3, an * 3, an * 3 + 1, an * 3 + 2];
    const lim = [[-60, 110], [-70, 70], [-45, 45], [-130, -4], [-45, 45], [-30, 30], [-45, 45]];
    const cost = () => {
      idx.forEach((i, k) => { rot[i] = v[k]; }); fk(rig, rot, K.root, pose, 1);
      let e = 0; for (let k = 0; k < 3; k++) { e += 40 * (P[an * 3 + k] - F.a[k]) ** 2; e += 4 * (P[toe * 3 + k] - P[an * 3 + k] - dir[k] * rig.toeForward) ** 2; }
      const side = pose.G[an * 9 + 6];                                     // the foot's own right axis stays level
      return e + 1.5 * side * side + 2e-4 * (v[2] ** 2 + v[5] ** 2) + 1e-4 * v[6] ** 2;
    };
    let c = cost();
    for (let step = 16; step > 0.05; step *= 0.7) for (let it = 0; it < 60; it++) {
      let better = false;
      for (let k = 0; k < v.length; k++) for (const d of [step, -step]) {
        const o = v[k]; v[k] = Math.max(lim[k][0], Math.min(lim[k][1], o + d)); const n = cost();
        if (n < c - 1e-9) { c = n; better = true; } else v[k] = o;
      }
      if (!better) break;
    }
    cost(); K[s].miss = Math.hypot(P[an * 3] - F.a[0], P[an * 3 + 1] - F.a[1], P[an * 3 + 2] - F.a[2]);
  }
  return { root: K.root, rot: JOINTS.map((_, j) => [0, 1, 2].map((k) => Math.round(rot[j * 3 + k] * 10) / 10)) };
}
const mirror = (f) => ({ root: [-f.root[0], f.root[1], f.root[2]], rot: f.rot.map((_, j) => { const r = f.rot[TWIN[j]]; return [r[0], -r[1] || 0, -r[2] || 0]; }) });
const right = KEYS.map(solve);
KEYS.forEach((K, k) => console.log(`k${k} miss R ${K.R.miss.toFixed(2)} L ${K.L.miss.toFixed(2)} rp`));
const out = {
  name: 'skill_elastico', version: 2, fps: 12, loop: false, mode: 'time', joints: JOINTS.slice(), frames: right.map(mirror),
  events: { footDownR: [[0, 5], [6, 7]], footDownL: [[5, 5]], contact: { frame: 1, foot: 'L' } },
  source: { video: 'owner reference video (real elastico, not in the repo)', frameRange: [0, 7], method: 'manual', reviewer: 'U68 self-review', spec: 'tools/anim/specs/gen/u68_elastico.mjs',
    note: 'Feint to HIS LEFT with the outside of the left foot, full stretch, ankle snap, push-off from the planted foot; skill_elastico_R = mirror.' },
  fadeOut_s: 0.12,
};
fs.writeFileSync(path.join(ROOT, 'data/anim/skill_elastico.json'), JSON.stringify(out));
