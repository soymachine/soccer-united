#!/usr/bin/env node
// u71_roulette.mjs — U71: skill_roulette keyed from the owner's video of four real roulettes (25 fps; not in the repo).
//   node tools/anim/specs/gen/u71_roulette.mjs            (replaces the roulette of u16_skills.mjs + u58_clips.py)
//
// What the four takes share (spin to his left), and the keys (9 at 12 fps, fitted to skill.roulette.dur_s):
//   k0-k1  the RIGHT sole goes on top of the ball, leg long in front, trunk back, left arm out toward the man
//   k2     it drags the ball back; he hops off the left foot and turns
//   k3     the right foot lands beside the man, back to him; the trunk folds over the ball, arms low and wide
//   k4-k5  the LEFT sole takes the ball over and pulls it toward the exit, pivoting on the right foot
//   k6     the left foot lands; the right leg stays long behind, trunk forward
//   k7-k8  he comes out running, the ball ahead
// The 360 deg turn and the travel belong to the sim (skills.js moveR2), the drawn ball to game/view/skill-ball.js. Feet are given
// on the PITCH (rp along the exit line, rp to its left) and brought to his turning frame here, so a planted foot stays planted.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRig, createPose, fk, J, JOINTS } from '../../../../src/engine/anim/skeleton.js';
import { rouletteLead } from '../../../../src/game/view/skill-ball.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const rd = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, f), 'utf8'));
const rig = createRig(rd('data/tuning/anim.json')), pose = createPose(), S = rd('data/tuning/gameplay.json').skill.roulette;
const RP = 0.14 * 1.3, D = Math.PI / 180, N = 9;
const smooth = (x) => x * x * (3 - 2 * x), turn = (x) => 360 * smooth(x) - S.drift_deg;                  // his heading from the exit line, deg to the left
const trav = (x) => S.side_m / RP * ((1 - S.exit) * smooth(x) + S.exit * x * x);
const TOP = 2.2;   // ankle over the ball

// foot: ball = [dx, dy] sole on the ball (offset along his forward), pitch [u, left] planted, or body [x, y, z] free; yaw deg to his left, pitch − = toes down
const PL = [0.3, 0.9], PR = [3.4, -1.5], PL2 = [7.6, 0.9];
const KEYS = [
  { root: [0, 0, -0.5], pelvis: [2, 0, 6], spine: [2, 0, 0], head: [-6, 0, 0], shR: [-25, -30], elR: 40, shL: [55, 25], elL: 30, R: { ball: [0, 0], z: 2.0, yaw: 0, pitch: 12 }, L: { pitch: PL, yaw: 0, tip: 0 } },
  { root: [0, 0, -0.7], pelvis: [6, 0, 8], spine: [2, 0, 8], head: [-10, 0, 4], shR: [-30, -45], elR: 30, shL: [70, 35], elL: 15, R: { ball: [0, 0], z: TOP, yaw: 0, pitch: 8 }, L: { pitch: PL, yaw: 0, tip: 0 } },
  { root: [0, 0, -0.5], pelvis: [-8, 0, 10], spine: [-12, 0, 14], head: [4, 0, 10], shR: [10, -60], elR: 25, shL: [30, 60], elL: 25, R: { ball: [0, 0.2], z: TOP, yaw: 10, pitch: -8 }, L: { pitch: PL, z: 1.4, yaw: 20, tip: -35 } },
  { root: [0, 0, -1.0], pelvis: [-20, 0, 8], spine: [-24, 0, 12], head: [16, 0, 12], shR: [35, -62], elR: 20, shL: [30, 66], elL: 20, R: { pitch: PR, yaw: 0, tip: 0 }, L: { body: [-1.9, -0.4, 1.9], yaw: 10, tip: -20 } },
  { root: [0, 0, -1.2], pelvis: [-24, 4, 6], spine: [-26, 4, 10], head: [18, 0, 12], shR: [30, -66], elR: 15, shL: [45, 60], elL: 25, R: { pitch: PR, yaw: 0, tip: 0 }, L: { ball: [0, 0], z: TOP, yaw: 5, pitch: -8 } },
  { root: [0, 0, -1.2], pelvis: [-20, 4, 8], spine: [-24, 2, 10], head: [16, 0, 14], shR: [5, -62], elR: 20, shL: [50, 45], elL: 35, R: { pitch: PR, yaw: 0, tip: -12 }, L: { ball: [0, 0], z: TOP, yaw: 10, pitch: -12 } },
  { root: [0, 0, -1.4], pelvis: [-20, -4, 6], spine: [-20, -2, 8], head: [16, 0, 10], shR: [35, -45], elR: 40, shL: [-30, 45], elL: 40, R: { pitch: PR, z: 1.5, yaw: 0, tip: -45 }, L: { pitch: PL2, yaw: 0, tip: 0 } },
  { root: [0, 0, -1.1], pelvis: [-20, -2, 2], spine: [-14, 0, 4], head: [14, 0, 4], shR: [45, -25], elR: 70, shL: [-40, 25], elL: 70, R: { body: [1.1, -2.2, 2.2], yaw: 0, tip: -60 }, L: { pitch: PL2, yaw: 0, tip: 0 } },
  { root: [0, 0, -0.7], pelvis: [-14, 0, 4], spine: [-8, 0, 6], head: [10, 0, 0], shR: [10, -18], elR: 80, shL: [10, 20], elL: 80, R: { body: [0.9, 1.4, 2.0], yaw: 0, tip: 0 }, L: { pitch: PL2, z: 1.4, yaw: 0, tip: -35 } },
];
const toBody = (u, w, h) => { const c = Math.cos(h * D), s = Math.sin(h * D); return [u * s - w * c, u * c + w * s]; };   // → [x right, y forward]
KEYS.forEach((K, k) => {
  const x = (k + 0.5) / N, h = turn(x), at = trav(x);
  for (const s of ['R', 'L']) {
    const F = K[s];
    if (F.ball) { const b = toBody(rouletteLead(x) / RP, 0, h); F.a = [b[0] + F.ball[0], b[1] - 0.9 + F.ball[1], F.z]; F.tip = F.pitch; }   // the ball of the foot on it, not the ankle
    else if (F.pitch) F.a = [...toBody(F.pitch[0] - at, F.pitch[1], h), F.z || 1];
    else F.a = F.body;
    F.want = F.a.slice();
  }
  console.log(`k${k} x ${x.toFixed(2)} heading ${(h + S.drift_deg).toFixed(0)} travel ${at.toFixed(1)} rp`);
});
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
KEYS.forEach((K, k) => console.log(`k${k} R ${K.R.a.map((v) => v.toFixed(1))} miss ${K.R.miss.toFixed(2)}   L ${K.L.a.map((v) => v.toFixed(1))} miss ${K.L.miss.toFixed(2)} rp`));
fs.writeFileSync(path.join(ROOT, 'data/anim/skill_roulette.json'), JSON.stringify({
  name: 'skill_roulette', version: 2, fps: 12, loop: false, mode: 'time', joints: JOINTS.slice(), frames,
  events: { footDownL: [[0, 1], [6, 7]], footDownR: [[3, 5]] },
  source: { video: 'owner reference video (four real roulettes, not in the repo)', frameRange: [0, 8], method: 'manual', reviewer: 'U71 self-review', spec: 'tools/anim/specs/gen/u71_roulette.mjs',
    note: 'Spin to HIS LEFT (skill_roulette_R = mirror): right sole on the ball, drag back and turn, left sole takes it out, exit with the right leg long behind. The turn and the travel are the sim\'s, the drawn ball game/view/skill-ball.js.' },
  fadeIn_s: 0.06, fadeOut_s: 0.1,
}) + '\n');
