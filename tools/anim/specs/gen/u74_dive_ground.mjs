#!/usr/bin/env node
// u74_dive_ground.mjs — U74 (owner: "add a keeper dive along the ground"): data/anim/dive_low.json re-keyed. The U15 clip
// was the high dive's poses a little lower (body in the air to k3, upper knee drawn up), hardly told apart from it.
// Now he drops onto his side at once (on the grass from k2), both arms long along the ground, the body flat and the
// legs almost straight, and slides like that. Same 13 keys and length, dive to HIS LEFT (R = mirror at load).
//   node tools/anim/specs/gen/u74_dive_ground.mjs
import { J, arms, read, write } from './arms_lib.mjs';
const c = read('dive'), F = c.frames;
const reach = (l, r) => ({ L: [l, [-0.6, 0.6, -0.4]], R: [r, [0.8, 0.5, -0.3]] });
const far = reach([-1.5, 0.9, 5.2], [0.2, 1.5, 5.0]), end = reach([-1.4, 1.3, 4.6], [0.4, 2.0, 4.2]);
arms(c, [{ R: [[3.3, 2.2, -1.8], [0.8, -0.6, -0.6]] }, reach([-3.0, 1.8, 2.2], [0.4, 2.8, 2.0]), far, far, far, far, end]);
const K = [   // root z, pelvis, spine, neck, head, hipL, knee / ankle L, hipR, knee / ankle R
  [0.05, [-26, -10, 0], [0, -4, 0], [8, 0, 0], [0, 0, 0], [48, 8, 0], -72, 18, [42, -14, 0], -56, 12],
  [-0.5, [-16, -58, 0], [0, -12, 0], [6, 24, 0], [0, 10, 0], [34, 20, 0], -96, -20, [14, -26, 0], -16, -24],
  [-2.8, [-10, -86, 0], [0, -4, 0], [6, 26, 0], [0, 12, 0], [6, 2, 0], -14, -36, [10, -4, 0], -12, -36],
  [-3.0, [-10, -90, 0], [0, 0, 0], [6, 28, 0], [0, 12, 0], [2, 0, 0], -8, -40, [8, -3, 0], -12, -38],
  [-3.0, [-12, -90, 0], [0, 2, 0], [6, 28, 0], [0, 12, 0], [4, 0, 0], -10, -38, [12, -3, 0], -20, -36],
  [-3.0, [-16, -90, 0], [0, 4, 0], [6, 28, 0], [0, 12, 0], [8, 0, 0], -16, -34, [18, -3, 0], -30, -32],
  [-3.0, [-22, -89, 0], [0, 6, 0], [8, 26, 0], [0, 12, 0], [12, 0, 0], -24, -30, [24, -3, 0], -42, -28]];
F.forEach((f, i) => {
  const [z, p, s, n, h, hl, kl, al, hr, kr, ar] = K[Math.min(i, K.length - 1)];
  f.root = [0, 0, z];
  for (const [j, v] of Object.entries({ pelvis: p, spine: s, neck: n, head: h, hipL: hl, knL: [kl, 0, 0], anL: [al, 0, 0], hipR: hr, knR: [kr, 0, 0], anR: [ar, 0, 0] })) f.rot[J[j]] = v;
});
c.name = 'dive_low';
c.events = { footDownL: [[0, 0]], footDownR: [], takeoff: 1, airborne: [1, 1], apex: 2, ground: [2, 12] };
c.source = { video: 'none (hand-keyed)', frameRange: [0, 12], method: 'manual', reviewer: 'U74 self-review (motion sheet)', spec: 'tools/anim/specs/gen/u74_dive_ground.mjs',
  note: 'U74 ground dive: onto the side at once, arms long along the grass, body flat, legs almost straight, sliding.' };
write('dive_low', c);
