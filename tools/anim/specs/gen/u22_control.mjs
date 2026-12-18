#!/usr/bin/env node
// u22_control.mjs — U22 (D-U22-B1, owner: "the good player controls it with the thigh, the chest or the foot"):
// the first-touch clips, derived (as u16_skills.mjs) from keys of existing clips plus small joint offsets; no fal
// spend. 12 fps, mode 'time', root x/y 0 (the sim moves the player), root z from the source key. The sim's 'trap'
// act lasts gameplay.dribble.firstTouch.act_s (0.3 s); the view fits the rate (view/match.js).
//
//   ctrl_thigh  4 keys: right thigh raised to meet the ball (knee bent, foot under it), cushioned down, back to run.
//               k0 idle k0 · k1 idle k0 + hipR +70 / knR −80 / arms out · k2 hipR +40 / knR −50 (cushion) · k3 run k0
//   ctrl_chest  4 keys: chest out and leaning back to take it, the ball drops, back to run.
//               k0 idle k0 · k1 idle k0 + pelvis +8 / spine −22 / neck +12 / arms out and back · k2 spine −10 (give)
//               · k3 run k0
//
//   node tools/anim/specs/gen/u22_control.mjs && node tools/anim/validate.mjs data/anim/ctrl_*.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const load = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, `data/anim/${n}.json`), 'utf8'));
const C = { run: load('run'), idle: load('idle') };
const J = C.run.joints;
const key = (clip, k) => { const f = C[clip].frames[k]; return { root: [0, 0, f.root[2]], rot: f.rot.map((r) => r.slice()) }; };
/** A key with x/y/z offsets (deg) added per joint name. */
function pose(clip, k, add, rootZ) {
  const f = key(clip, k);
  for (const [n, d] of Object.entries(add)) { const j = J.indexOf(n); if (j < 0) throw new Error(n); for (let a = 0; a < 3; a++) f.rot[j][a] = +(f.rot[j][a] + (d[a] || 0)).toFixed(1); }
  if (rootZ !== undefined) f.root[2] = rootZ;
  return f;
}

function write(name, frames, events, note) {
  const out = {
    name, version: 1, fps: 12, loop: false, mode: 'time', joints: J, frames, events,
    source: { video: 'none (derived from data/anim/idle, run)', frameRange: [0, frames.length - 1], method: 'manual',
      reviewer: 'U22 self-review (pose inspector ?scene=poses)', spec: 'tools/anim/specs/gen/u22_control.mjs', note },
    fadeOut_s: 0.1,
  };
  fs.writeFileSync(path.join(ROOT, `data/anim/${name}.json`), JSON.stringify(out) + '\n');
  console.log('wrote', `data/anim/${name}.json`, frames.length, 'keys');
}

const armsOut = { shL: [0, 45, 0], elL: [25, 0, 0], shR: [0, -45, 0], elR: [25, 0, 0] };   // y = abduction (idle: shL +10, shR −13)
write('ctrl_thigh', [
  key('idle', 0),
  pose('idle', 0, { ...armsOut, hipR: [70, 0, 0], knR: [-80, 0, 0], anR: [20, 0, 0], pelvis: [-4, 0, 0] }),
  pose('idle', 0, { ...armsOut, hipR: [40, 0, 0], knR: [-50, 0, 0], anR: [10, 0, 0] }),
  key('run', 0),
], { footDownL: [[0, 3]], footDownR: [[0, 0], [3, 3]], contact: { frame: 1, foot: 'R' } },
'U22 thigh control: the right thigh rises to meet the ball, cushions it down to the feet.');
write('ctrl_chest', [
  key('idle', 0),
  pose('idle', 0, { shL: [-20, 65, 0], elL: [35, 0, 0], shR: [-20, -65, 0], elR: [35, 0, 0], pelvis: [8, 0, 0], spine: [-22, 0, 0], neck: [12, 0, 0], head: [8, 0, 0], knL: [-15, 0, 0], knR: [-15, 0, 0] }),
  pose('idle', 0, { ...armsOut, pelvis: [4, 0, 0], spine: [-10, 0, 0], neck: [10, 0, 0], head: [10, 0, 0], knL: [-10, 0, 0], knR: [-10, 0, 0] }),
  key('run', 0),
], { footDownL: [[0, 2]], footDownR: [[0, 2]], contact: { frame: 1, foot: 'R' } },
'U22 chest control: chest out, leaning back, arms wide; the ball drops to the feet.');
