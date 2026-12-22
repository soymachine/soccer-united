// U68: the elastico keyed from a real one: which side of the ball the foot is on, the planted foot, and every skill draws its clip.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import { motionOf } from '../src/scenes/pose-motion.js';
import { createRig, createPose, fk, J } from '../src/engine/anim/skeleton.js';

const { T } = loadData(), rd = (f) => JSON.parse(fs.readFileSync(`${ROOT}/${f}`, 'utf8'));
const rig = createRig(rd('data/tuning/anim.json')), clip = rd('data/anim/skill_elastico.json'), RP = 0.14 * rd('data/tuning/render.json').playerScale;

test('elastico: the outside of the foot pushes the ball out, the foot goes round it, the inside brings it back', () => {
  // unmirrored = left foot, feint to HIS LEFT; side + = his left (the feint side), rig px
  const m = motionOf('skill_elastico', { T, speed: 5, face: 0 }), p = createPose(), at = [];
  assert.equal(clip.frames.length, 8);
  for (let k = 0; k < 8; k++) {
    const i = Math.round((m.n * k) / 8), f = clip.frames[k]; fk(rig, f.rot.flat(), f.root, p, 1);
    const mid = (a) => (p.P[J.anL * 3 + a] + p.P[J.toeL * 3 + a]) / 2;
    at.push({ foot: -mid(0), fwd: p.P[J.toeL * 3 + 1], z: p.P[J.anL * 3 + 2], ball: -(m.by[i] - m.y[i]) / RP, ballFwd: (m.bx[i] - m.x[i]) / RP, pelvis: p.P[2], other: -p.P[J.anR * 3] });
  }
  for (const k of [1, 2, 3]) { const g = at[k].ball - at[k].foot; assert.ok(g > 0.5 && g < 1.6, `k${k}: outside contact, gap ${g.toFixed(2)}`); assert.ok(Math.abs(at[k].ballFwd - at[k].fwd) < 0.6, `k${k} beside the ball`); }
  assert.ok(at[4].foot > at[4].ball + 0.2, 'k4: the foot is on the far side'); assert.ok(at[5].foot > at[5].ball + 1.5, 'k5: the ball leaves, the foot stays out');
  for (const k of [1, 2, 3, 4, 5]) assert.ok(at[k].z < 1.4, `k${k}: the foot stays low ${at[k].z}`);
  assert.ok(at[3].foot - at[3].other > 5, 'a long stretch'); assert.equal(Math.min(...at.map((a) => a.pelvis)), Math.min(at[3].pelvis, at[4].pelvis));
  assert.ok(at[7].ball < 0, 'away on the other side');
});

test('match view: every skill kind maps to its clip (the roulette had lost its own since U60)', () => {
  const src = fs.readFileSync(`${ROOT}/src/game/view/match.js`, 'utf8').replace(/\/\/.*$/gm, '');
  const kinds = { 1: 'skill_cut', 2: 'skill_knockon', 3: 'skill_dragback', 4: 'skill_elastico', 5: 'skill_roulette', 6: 'skill_cut' };
  for (const [k, n] of Object.entries(kinds)) assert.match(src, new RegExp(`k === ${k} \\? (\\(L \\? )?'${n}`), `kind ${k}`);
});
