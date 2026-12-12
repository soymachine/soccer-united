#!/usr/bin/env node
// u13_clips.mjs — hand-keyed U13 clips (owner round 13): writes data/anim/slide.json (one-leg slide),
// data/anim/divehead.json (diving header) and data/anim/roll.json (tumble after a hard foul).
//
//   node tools/anim/specs/gen/u13_clips.mjs [slide|divehead|roll ...]     (default: all three)
//
// Keys are written as joint Euler overrides (clip convention, tools/anim/README.md): every joint not
// named is 0 (rest). The root is solved per key: dx = dy = 0 (the sim moves the body) and dz puts the
// lowest body primitive (validate.mjs radii: pelvis 1.0, spine 1.3, head 2.4, limbs 0.5, thighs 0.95,
// shins 0.9, boots 0.6 at ankle and toe) on the rig ground (rest ankle z − boot radius = 0.3 rp), plus
// `lift` rp for airborne keys. Then tools/anim/validate.mjs runs on the result.
//
// slide.json (13 keys = tackle.slideDuration_s + downTime_s at 12 fps). LEFT leg leads (the clip as
//   authored; slide_R = the mirror at load, chosen by the view for a ball on the slider's right):
//   k0  already low with the left leg swinging forward (the view's slide fade-in is 0.03 s, so the
//       run → slide change is ~2 render frames),
//   k1  THE TACKLE FRAME: left leg straight along the ground, toe up; right leg folded under (knee out,
//       shin tucked back); trunk leaning back on the right hip; right hand on the ground behind, left
//       arm up and out for balance,
//   k2–k8 the slide held (small arm / head settle), ground [1, 8], hold key 8 for the 'down' act,
//   k9–k12 get up (getup 9): sit up over the folded leg, crouch, rise, stand.
// divehead.json (16 keys = header.dive.flight_s + down_s): k0 take-off crouch, k1–k3 airborne with the
//   body horizontal, head leading, arms sideways/forward (headContact k2), k4 lands on the chest with
//   the arms catching, k5–k9 lying prone (ground [4, 9]), k10–k15 push-up, kneel, rise (getup 10).
// roll.json (13 keys): k0 tripped (pitching forward), k1 hands/shoulder to the ground, k2–k5 a tucked
//   forward roll over the shoulders (pelvis pitch −140 → −250°, wrapped into ±180), k6–k7 on the back
//   with the feet forward (ground [6, 7], hold key 7), k8–k12 sit up and stand (getup 8). The sim moves
//   the body along his running direction (actions.js 'roll'); the pitch keeps turning the same way
//   through the get-up, so the clip never rotates back through the ground.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fk, validate } from '../../validate.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const JOINTS = ['pelvis', 'spine', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'hipL', 'knL', 'anL', 'hipR', 'knR', 'anR'];
const R = [1.0, 1.3, 0.5, 2.4, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.95, 0.9, 0.6, 0.95, 0.9, 0.6];
const GROUND = 0.3;
const wrap = (a) => { let v = ((a + 180) % 360 + 360) % 360 - 180; if (v === -180) v = 180; return Math.round(v * 10) / 10; };

/** One key: { joint: [rx, ry, rz] } overrides, lift rp → { root, rot }. */
function key(o, lift = 0) {
  const rot = JOINTS.map((j) => (o[j] ? o[j].map((v) => wrap(v)) : [0, 0, 0]));
  const r0 = [0, 0, 0];
  const { P, toeL, toeR } = fk(rot, r0);
  let lo = Infinity;
  P.forEach((p, j) => { lo = Math.min(lo, p[2] - R[j]); });
  lo = Math.min(lo, toeL[2] - 0.6, toeR[2] - 0.6);
  const dz = Math.round((GROUND + lift - lo) * 1000) / 1000;
  return { root: [0, 0, dz], rot };
}
/** Linear mix of two override sets (per component, unwrapped values). */
function mix(a, b, t) {
  const o = {};
  for (const j of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[j] || [0, 0, 0], y = b[j] || [0, 0, 0];
    o[j] = [0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t);
  }
  return o;
}
const add = (a, d) => { const o = { ...a }; for (const j of Object.keys(d)) { const x = a[j] || [0, 0, 0]; o[j] = [0, 1, 2].map((i) => x[i] + d[j][i]); } return o; };

function clip(name, frames, events, note, extra = {}) {
  return {
    name, version: 1, fps: 12, loop: false, mode: 'time', joints: JOINTS, frames, events, ...extra,
    source: { video: 'none (hand-keyed)', frameRange: [0, frames.length - 1], method: 'manual', reviewer: 'U13 anim self-review (pose inspector v1/v2 sheets, 8 facings)', spec: 'tools/anim/specs/gen/u13_clips.mjs', note },
  };
}

// ------------------------------------------------------------------ slide (left leg leads)
function slide() {
  const STAND = { pelvis: [-8, 0, 0], hipL: [25, 0, 0], knL: [-25, 0, 0], hipR: [-15, 0, 0], knR: [-40, 0, 0], shL: [-20, 0, 0], shR: [25, 0, 0], elL: [20, 0, 0], elR: [30, 0, 0] };
  // the tackle frame: leg straight along the ground (pelvis 56 back + hip 20 = 76° pitch: boot ~0.15 m up), right leg folded under
  const TACKLE = {
    pelvis: [56, 10, -8], spine: [6, 0, 0], neck: [-30, 0, 0], head: [-18, 0, 6],
    hipL: [20, 6, 0], knL: [-2, 0, 0], anL: [18, 0, 0],
    hipR: [45, -45, -70], knR: [-125, 0, 0], anR: [-20, 0, 0],   // figure-4: knee out, shin flat under the left knee
    shR: [-55, -38, 0], elR: [12, 0, 0],                // support hand on the ground behind
    shL: [40, 80, 0], elL: [20, 0, 0],                  // balance arm out to the side
  };
  const ENTRY = {                                       // k0: dropping, the left leg already swinging through
    pelvis: [30, 14, -4], spine: [4, 0, 0], neck: [-18, 0, 0], head: [-8, 0, 0],
    hipL: [52, 4, 0], knL: [-10, 0, 0], anL: [12, 0, 0],
    hipR: [34, -30, -40], knR: [-100, 0, 0], anR: [-20, 0, 0],
    shR: [-30, -30, 0], elR: [18, 0, 0], shL: [55, 40, 0], elL: [30, 0, 0],
  };
  const settle = (i) => add(TACKLE, { shL: [-3 * i, -2 * i, 0], neck: [i, 0, 0], pelvis: [-i, 0, 0], hipL: [-i, 0, 0] });
  const SIT = {                                         // get up: sit up over the folded right leg, left knee bends
    pelvis: [12, 14, -4], spine: [-6, 0, 0], neck: [-10, 0, 0],
    hipL: [70, 4, 0], knL: [-80, 0, 0], anL: [-6, 0, 0],
    hipR: [46, -26, 0], knR: [-135, 0, 0], anR: [-36, 0, 0],
    shR: [-15, -22, 0], elR: [20, 0, 0], shL: [40, 18, 0], elL: [30, 0, 0],
  };
  const CROUCH = {
    pelvis: [-22, 4, 0], spine: [-6, 0, 0], neck: [10, 0, 0],
    hipL: [95, 2, 0], knL: [-118, 0, 0], anL: [24, 0, 0],
    hipR: [70, -10, 0], knR: [-120, 0, 0], anR: [30, 0, 0],
    shR: [30, -14, 0], elR: [30, 0, 0], shL: [34, 14, 0], elL: [30, 0, 0],
  };
  const RISE = {
    pelvis: [-14, 0, 0], neck: [6, 0, 0],
    hipL: [48, 0, 0], knL: [-60, 0, 0], anL: [12, 0, 0],
    hipR: [40, -4, 0], knR: [-56, 0, 0], anR: [14, 0, 0],
    shR: [20, -8, 0], elR: [25, 0, 0], shL: [20, 8, 0], elL: [25, 0, 0],
  };
  const UP = { pelvis: [-4, 0, 0], hipL: [8, 0, 0], knL: [-10, 0, 0], hipR: [6, 0, 0], knR: [-8, 0, 0], shL: [6, 0, 0], shR: [6, 0, 0], elL: [12, 0, 0], elR: [12, 0, 0] };
  void STAND;
  const frames = [
    key(ENTRY), key(TACKLE), key(settle(1)), key(settle(2)), key(settle(3)), key(settle(3)), key(settle(4)), key(settle(4)), key(settle(4)),
    key(SIT), key(CROUCH), key(RISE), key(UP),
  ];
  return clip('slide', frames, { footDownL: [], footDownR: [[11, 12]], ground: [1, 8], getup: 9 },
    'U13 (owner: "the slide tackle with a single leg stretched out, and go quickly to the tackle frame"). Hand-keyed, replaces the V6_slide/k2 lift (both legs forward, a 0.25 s run-in before the tackle pose). LEFT leg leads; slide_R (mirror at load) leads with the right leg; the view picks the leg on the ball side. 13 keys = slideDuration 0.65 + downTime 0.45 s. k1 = the tackle frame (left leg straight along the ground, right leg folded under, trunk back on the right hip, right hand down, left arm up); ground [1,8], getup 9.',
    { fadeIn_s: 0.03 });
}

// ------------------------------------------------------------------ diving header
function divehead() {
  const LAUNCH = {
    pelvis: [-42, 0, 0], spine: [-8, 0, 0], neck: [24, 0, 0], head: [10, 0, 0],
    hipL: [70, 0, 0], knL: [-82, 0, 0], anL: [10, 0, 0],
    hipR: [8, 0, 0], knR: [-40, 0, 0], anR: [-18, 0, 0],
    shL: [-35, 18, 0], elL: [30, 0, 0], shR: [-35, -18, 0], elR: [30, 0, 0],
  };
  const FLY = {                                         // body horizontal, head leading, face toward the ball
    pelvis: [-84, 0, 0], spine: [-4, 0, 0], neck: [44, 0, 0], head: [22, 0, 0],
    hipL: [-4, 4, 0], knL: [-34, 0, 0], anL: [-30, 0, 0],
    hipR: [-10, -4, 0], knR: [-48, 0, 0], anR: [-30, 0, 0],
    shL: [60, 72, 0], elL: [18, 0, 0], shR: [60, -72, 0], elR: [18, 0, 0],
  };
  const HIT = add(FLY, { neck: [10, 0, 0], head: [8, 0, 0], shL: [10, 4, 0], shR: [10, -4, 0] });
  const DROP = add(FLY, { pelvis: [-4, 0, 0], shL: [55, -40, 0], shR: [55, 40, 0], elL: [10, 0, 0], elR: [10, 0, 0], hipL: [-6, 0, 0], hipR: [-6, 0, 0] });
  const LAND = {                                        // on the chest, arms forward catching
    pelvis: [-90, 0, 0], spine: [0, 0, 0], neck: [40, 0, 0], head: [18, 0, 0],
    hipL: [-2, 6, 0], knL: [-30, 0, 0], anL: [-40, 0, 0],
    hipR: [-6, -6, 0], knR: [-40, 0, 0], anR: [-40, 0, 0],
    shL: [150, 30, 0], elL: [30, 0, 0], shR: [150, -30, 0], elR: [30, 0, 0],
  };
  const LIE = add(LAND, { knL: [12, 0, 0], knR: [16, 0, 0], neck: [-14, 0, 0], shL: [-10, 10, 0], shR: [-10, -10, 0], elL: [30, 0, 0], elR: [30, 0, 0] });
  const PUSH = {                                        // hands under the shoulders, pelvis rising, knees in
    pelvis: [-70, 0, 0], spine: [8, 0, 0], neck: [24, 0, 0], head: [6, 0, 0],
    hipL: [50, 6, 0], knL: [-110, 0, 0], anL: [-30, 0, 0],
    hipR: [40, -6, 0], knR: [-100, 0, 0], anR: [-30, 0, 0],
    shL: [80, 10, 0], elL: [6, 0, 0], shR: [80, -10, 0], elR: [6, 0, 0],
  };
  const KNEEL = {
    pelvis: [-40, 0, 0], spine: [6, 0, 0], neck: [14, 0, 0],
    hipL: [110, 4, 0], knL: [-125, 0, 0], anL: [10, 0, 0],
    hipR: [40, -6, 0], knR: [-120, 0, 0], anR: [-40, 0, 0],
    shL: [40, 8, 0], elL: [20, 0, 0], shR: [40, -8, 0], elR: [20, 0, 0],
  };
  const RISE = { pelvis: [-20, 0, 0], neck: [8, 0, 0], hipL: [70, 0, 0], knL: [-80, 0, 0], anL: [12, 0, 0], hipR: [30, 0, 0], knR: [-60, 0, 0], anR: [10, 0, 0],
    shL: [24, 6, 0], elL: [24, 0, 0], shR: [24, -6, 0], elR: [24, 0, 0] };
  const UP = { pelvis: [-4, 0, 0], hipL: [10, 0, 0], knL: [-12, 0, 0], hipR: [6, 0, 0], knR: [-8, 0, 0], shL: [6, 0, 0], shR: [6, 0, 0], elL: [12, 0, 0], elR: [12, 0, 0] };
  const frames = [
    key(LAUNCH), key(FLY, 1.6), key(HIT, 1.2), key(DROP, 0.5), key(LAND),
    key(mix(LAND, LIE, 0.5)), key(LIE), key(LIE), key(LIE), key(LIE),
    key(mix(LIE, PUSH, 0.5)), key(PUSH), key(KNEEL), key(mix(KNEEL, RISE, 0.5)), key(RISE), key(UP),
  ];
  return clip('divehead', frames, { footDownL: [[0, 0], [15, 15]], footDownR: [[0, 0], [15, 15]], takeoff: 0, airborne: [1, 3], headContact: 2, ground: [4, 9], getup: 10 },
    'U13 diving header (owner: "he should throw himself into a diving header if the ball is going to pass further ahead of him"). Hand-keyed. 16 keys = header.dive.flight_s 0.35 + down_s 1.0 at 12 fps: k0 take-off, k1-k3 airborne with the body horizontal, head leading, arms sideways (headContact k2), k4 lands on the chest with the arms catching, k5-k9 prone (ground [4,9]), k10-k15 push-up, kneel, rise (getup 10).',
    { fadeIn_s: 0.04 });
}

// ------------------------------------------------------------------ roll (tumble after a hard foul)
function roll() {
  const TRIP = {
    pelvis: [-38, 0, 0], spine: [-6, 0, 0], neck: [18, 0, 0],
    hipL: [50, 0, 0], knL: [-30, 0, 0], hipR: [-12, 0, 0], knR: [-70, 0, 0], anR: [-20, 0, 0],
    shL: [70, 20, 0], elL: [20, 0, 0], shR: [70, -20, 0], elR: [20, 0, 0],
  };
  const DOWN = {                                        // hands and right shoulder to the ground
    pelvis: [-85, -14, 0], spine: [-6, 0, 0], neck: [-10, 0, 0], head: [-10, 0, 0],
    hipL: [60, 0, 0], knL: [-60, 0, 0], hipR: [30, 0, 0], knR: [-90, 0, 0],
    shL: [130, 20, 0], elL: [40, 0, 0], shR: [120, -20, 0], elR: [50, 0, 0],
  };
  const TUCK = (p, extra = {}) => add({                 // curled ball: chin in, knees to the chest, arms hugging
    pelvis: [p, -10, 0], spine: [-14, 0, 0], neck: [-28, 0, 0], head: [-14, 0, 0],
    hipL: [115, 6, 0], knL: [-135, 0, 0], anL: [-20, 0, 0], hipR: [110, -6, 0], knR: [-135, 0, 0], anR: [-20, 0, 0],
    shL: [70, 20, 0], elL: [100, 0, 0], shR: [70, -20, 0], elR: [100, 0, 0],
  }, extra);
  const BACK = {                                        // on the back, feet forward (pelvis pitch −270 = +90)
    pelvis: [-270, 0, 0], spine: [-6, 0, 0], neck: [-20, 0, 0], head: [-10, 0, 0],
    hipL: [14, 4, 0], knL: [-20, 0, 0], anL: [10, 0, 0], hipR: [24, -4, 0], knR: [-40, 0, 0], anR: [10, 0, 0],
    shL: [30, 40, 0], elL: [20, 0, 0], shR: [30, -40, 0], elR: [20, 0, 0],
  };
  const SIT = {                                         // sit up (the pitch keeps turning forward: −300 = 60 back)
    pelvis: [-300, 0, 0], spine: [-16, 0, 0], neck: [-14, 0, 0],
    hipL: [40, 6, 0], knL: [-70, 0, 0], anL: [0, 0, 0], hipR: [55, -6, 0], knR: [-110, 0, 0], anR: [-10, 0, 0],
    shL: [-30, 14, 0], elL: [20, 0, 0], shR: [-30, -14, 0], elR: [20, 0, 0],
  };
  const CROUCH = {
    pelvis: [-382, 0, 0], spine: [-6, 0, 0], neck: [12, 0, 0],
    hipL: [100, 4, 0], knL: [-125, 0, 0], anL: [26, 0, 0], hipR: [96, -4, 0], knR: [-125, 0, 0], anR: [26, 0, 0],
    shL: [40, 10, 0], elL: [30, 0, 0], shR: [40, -10, 0], elR: [30, 0, 0],
  };
  const RISE = { pelvis: [-374, 0, 0], neck: [8, 0, 0], hipL: [50, 0, 0], knL: [-62, 0, 0], anL: [12, 0, 0], hipR: [50, 0, 0], knR: [-62, 0, 0], anR: [12, 0, 0],
    shL: [22, 6, 0], elL: [24, 0, 0], shR: [22, -6, 0], elR: [24, 0, 0] };
  const UP = { pelvis: [-364, 0, 0], hipL: [8, 0, 0], knL: [-10, 0, 0], hipR: [6, 0, 0], knR: [-8, 0, 0], shL: [6, 0, 0], shR: [6, 0, 0], elL: [12, 0, 0], elR: [12, 0, 0] };
  const frames = [
    key(TRIP), key(DOWN), key(TUCK(-145)), key(TUCK(-190)), key(TUCK(-232, { hipL: [-30, 0, 0], hipR: [-30, 0, 0], knL: [30, 0, 0], knR: [30, 0, 0] })),
    key(mix(TUCK(-262, { hipL: [-60, 0, 0], hipR: [-60, 0, 0], knL: [60, 0, 0], knR: [60, 0, 0] }), BACK, 0.5)),
    key(BACK), key(add(BACK, { shL: [-10, 6, 0], shR: [-10, -6, 0], neck: [6, 0, 0] })),
    key(SIT), key(mix(SIT, CROUCH, 0.5)), key(CROUCH), key(RISE), key(UP),
  ];
  return clip('roll', frames, { footDownL: [[0, 0], [10, 12]], footDownR: [[10, 12]], ground: [6, 7], getup: 8 },
    'U13 roll (owner: "if the tackle is on a running player and it happens violently, sometimes he could roll on the ground"). Hand-keyed. 13 keys: k0 tripped, k1 hands/shoulder down, k2-k5 tucked forward roll (pelvis pitch -145 -> -262 deg, stored wrapped in +-180; the sampler interpolates across the seam), k6-k7 on the back, feet forward (ground [6,7], held while the sim says down), k8-k12 sit up, crouch, stand (getup 8). k0-k5 = roll.time_s 0.5 at 12 fps; the sim slides the body along his running direction (actions.js roll).',
    { fadeIn_s: 0.04 });
}

const MAKERS = { slide, divehead, roll };
const want = process.argv.slice(2).filter((a) => MAKERS[a]);
let bad = 0;
for (const n of want.length ? want : Object.keys(MAKERS)) {
  const c = MAKERS[n]();
  const { E, W } = validate(c);
  fs.writeFileSync(path.join(ROOT, 'data', 'anim', `${n}.json`), JSON.stringify(c) + '\n');
  console.log(`${E.length ? 'FAIL' : 'ok  '} data/anim/${n}.json (${c.frames.length} keys)`);
  E.forEach((e) => console.log('  E ' + e)); [...new Set(W)].slice(0, 8).forEach((w) => console.log('  w ' + w));
  if (E.length) bad++;
}
process.exit(bad ? 1 : 0);
