#!/usr/bin/env node
// u16_skills.mjs — U16/R1 (D-U16-R1-5, docs/design/PLAN-U16.md §1): the dribbling-move clips, derived
// (as U15's dive_low) from keys of existing clips; no fal spend. All at 12 fps, mode 'time', root x/y 0
// (the sim moves the player; src/game/skills.js), root z from the source key. Lengths ≈ the moves'
// gameplay.skill.<kind>.dur_s (the view fits the rate to the move anyway, view/match.js).
//
//   skill_cut       5 keys (0.42 s ≈ cut.dur_s 0.4): the cut to HIS LEFT (inside of the right foot carries
//                   the ball across); skill_cut_R = mirror at load (to his right).
//                   k0 run k4 (right foot down) · k1 pass k1 (right leg swings in) · k2 pass k2 (side-foot
//                   contact: the ball goes across) · k3 run k6 · k4 run k0 (push-off on the new line)
//   skill_knockon   4 keys (0.33 s ≈ knockon.dur_s 0.3): a poke past the defender, then the sprint.
//                   k0 sprint k3 · k1 pass k1 · k2 pass k2 (the touch) · k3 sprint k5
//   skill_dragback  6 keys (0.5 s ≈ dragback.dur_s 0.45): the left sole on the ball, rolled back, the turn.
//                   k0 run k4 · k1 shot k5 (left leg out over the ball) · k2 pass k0 (leg pulled back under
//                   the body) · k3 idle k0 (the turn: the sim flips his facing at mid-move) · k4 run k0 · k5 run k2
//
//   U17/R2 (D-U17-R2-5):
//   skill_stepover  6 keys (0.5 s ≈ stepover.dur_s 0.45): the feint to HIS LEFT (skill_stepover_R = mirror at
//                   load): weight on the left foot, the right leg swings round over the ball and lands outside
//                   it, the body dips the other way, back over the ball.
//                   k0 idle k0 · k1 pass k1 (right leg out, around) · k2 shot k1 (the leg high over the ball,
//                   the shoulder dips) · k3 run k6 (lands wide) · k4 mirrored pass k0 (weight back) · k5 idle k0
//   skill_roulette  7 keys (0.58 s ≈ roulette.dur_s 0.6): the spin to HIS LEFT (skill_roulette_R = mirror);
//                   the sim turns his facing through 360° (view/match.js draws it), the clip is the footwork:
//                   k0 run k4 · k1 shot k5 (right sole on the ball) · k2 pass k0 (dragged back under him, turning)
//                   · k3 idle k0 (back to the defender) · k4 mirrored shot k5 (the left sole takes it on)
//                   · k5 mirrored pass k0 · k6 run k0 (away)
//
//   node tools/anim/specs/gen/u16_skills.mjs && node tools/anim/validate.mjs data/anim/skill_*.json
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const load = (n) => JSON.parse(fs.readFileSync(path.join(ROOT, `data/anim/${n}.json`), 'utf8'));
const C = { run: load('run'), sprint: load('sprint'), pass: load('pass'), shot: load('shot'), idle: load('idle') };
const key = (clip, k) => { const f = C[clip].frames[k]; return { root: [0, 0, f.root[2]], rot: f.rot.map((r) => r.slice()) }; };
// U17/R2: the L/R mirror of a key (as src/engine/anim/clip.js compileClip mirror: joint ↔ its L/R twin, y and z negated)
const J = C.run.joints;
const twin = J.map((n) => J.indexOf(n.endsWith('L') ? n.slice(0, -1) + 'R' : n.endsWith('R') ? n.slice(0, -1) + 'L' : n));
const mkey = (clip, k) => { const f = key(clip, k); return { root: f.root, rot: f.rot.map((_, j) => { const r = f.rot[twin[j]]; return [r[0], -r[1], -r[2]]; }) }; };

function write(name, frames, events, note, fadeOut_s = 0.1) {
  const out = {
    name, version: 1, fps: 12, loop: false, mode: 'time', joints: C.run.joints, frames, events,
    source: { video: 'none (derived from data/anim/run, sprint, pass, shot, idle)', frameRange: [0, frames.length - 1], method: 'manual',
      reviewer: 'U16/R1 self-review (pose inspector ?scene=poses)', spec: 'tools/anim/specs/gen/u16_skills.mjs', note },
    fadeOut_s,
  };
  fs.writeFileSync(path.join(ROOT, `data/anim/${name}.json`), JSON.stringify(out) + '\n');
  console.log('wrote', `data/anim/${name}.json`, frames.length, 'keys');
}

write('skill_cut', [key('run', 4), key('pass', 1), key('pass', 2), key('run', 6), key('run', 0)],
  { footDownL: [[3, 4]], footDownR: [[0, 0]], contact: { frame: 2, foot: 'R' } },
  'U16 cut to his left: right-foot plant, inside of the right foot takes the ball across, push-off on the new line (skill_cut_R = mirror).');
write('skill_knockon', [key('sprint', 3), key('pass', 1), key('pass', 2), key('sprint', 5)],
  { footDownL: [], footDownR: [[0, 0]], contact: { frame: 2, foot: 'R' } },
  'U16 knock-on: a touch past the defender with the right foot, then the sprint.');
write('skill_dragback', [key('run', 4), key('shot', 5), key('pass', 0), key('idle', 0), key('run', 0), key('run', 2)],
  { footDownL: [[3, 4]], footDownR: [[0, 2]], contact: { frame: 1, foot: 'L' } },
  'U16 drag-back: left sole over the ball, rolled back under the body, the turn (the sim flips the facing at mid-move), away.');
write('skill_stepover', [key('idle', 0), key('pass', 1), key('shot', 1), key('run', 6), mkey('pass', 0), key('idle', 0)],
  { footDownL: [[0, 2]], footDownR: [[3, 5]], contact: { frame: 2, foot: 'R' } },
  'U17 stepover (feint to his left; skill_stepover_R = mirror): the right leg circles over the ball, the body dips, back over it. The ball does not move.');
write('skill_roulette', [key('run', 4), key('shot', 5), key('pass', 0), key('idle', 0), mkey('shot', 5), mkey('pass', 0), key('run', 0)],
  { footDownL: [[1, 2]], footDownR: [[4, 5]], contact: { frame: 1, foot: 'R' } },
  'U17 roulette (spin to his left; skill_roulette_R = mirror): right sole drags it back as he turns, back to the defender, left sole takes it on; the sim spins his facing 360 deg.');
