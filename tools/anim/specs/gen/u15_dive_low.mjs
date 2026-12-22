#!/usr/bin/env node
// SUPERSEDED by u74_dive_ground.mjs (U74): do not run, it overwrites data/anim/dive_low.json with the old clip.
// u15_dive_low.mjs — U15 (owner: "low shots went under a keeper whose dive was a mid-height one"):
// data/anim/dive_low.json, a LOW keeper dive derived from data/anim/dive.json (same 13 keys, same
// length = keeper.diveTime_s + diveGround_s, dive to HIS LEFT; R = mirror at load).
// The body tilts to the horizontal at once and stays on the grass: k0 set (dive k0), k1 = dive k2
// pose at root +0.2 rp, k2 = dive k4 at −0.8, k3 = dive k5 at −2.0, k4 = dive k6 (touchdown),
// k5–k12 lying = dive k7..k12 (+ k12 held). Arms keep the dive's overhead reach, which lying on the
// side is a reach along the ground toward the post.
//   node tools/anim/specs/gen/u15_dive_low.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/anim/dive.json'), 'utf8'));
const F = src.frames;
const cp = (k, z) => ({ root: [0, 0, z ?? F[k].root[2]], rot: F[k].rot.map((r) => r.slice()) });
const frames = [cp(0), cp(2, 0.2), cp(4, -0.8), cp(5, -2.0), cp(6), cp(7), cp(8), cp(9), cp(10), cp(11), cp(12), cp(12), cp(12)];
const out = {
  name: 'dive_low', version: 1, fps: src.fps, loop: false, mode: 'time', joints: src.joints, frames,
  events: { footDownL: [[0, 0]], footDownR: [], takeoff: 1, airborne: [1, 3], apex: 2, ground: [4, 12] },
  source: { video: 'none (derived from data/anim/dive.json)', frameRange: [0, 12], method: 'manual',
    reviewer: 'U15 self-review (pose inspector sheet)', spec: 'tools/anim/specs/gen/u15_dive_low.mjs',
    note: 'U15 low keeper dive: the dive poses retimed so the body is horizontal and on the ground from k3 (flat along the grass for ground shots).' },
  fadeOut_s: src.fadeOut_s,
};
fs.writeFileSync(path.join(ROOT, 'data/anim/dive_low.json'), JSON.stringify(out) + '\n');
console.log('wrote data/anim/dive_low.json', frames.length, 'keys');
