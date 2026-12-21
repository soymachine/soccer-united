// U56 (D-U56-1, D-U56-3): model-v2 stature / girth factors and the DRIBBLE PRACTICE drill.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRig, createPose, rotFromFrame, fk } from '../src/engine/anim/skeleton.js';
import { createDeriver, createV2Pose, V2 } from '../src/engine/anim/skeleton-v2.js';
import { compileBodyDef } from '../src/engine/model/body-v2.js';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { createDribbleDrill } from '../src/game/drill.js';

const J = (f) => JSON.parse(fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8'));
const BODY = J('data/model/body-v2.json'), ANIM = J('data/tuning/anim.json');

function posed(clip, key) {
  const rig = createRig(ANIM), pose = createPose(), rot = new Float32Array(48), fr = J(`data/anim/${clip}.json`).frames[key];
  rotFromFrame(fr, rot); fk(rig, rot, new Float32Array(fr.root || [0, 0, 0]), pose, 1);
  const A = new Float32Array(27);
  for (const [a, j] of [[0, 0], [1, 1], [2, 3]]) for (let k = 0; k < 9; k++) A[a * 9 + k] = pose.G[j * 9 + k];
  return { P: pose.P, A };
}

test('stature all 1 (or absent) = the pre-U56 derivation, exactly', () => {
  const { P, A } = posed('run', 2);
  const a = createV2Pose(), b = createV2Pose();
  createDeriver({ ...BODY.skeleton, stature: null })(P, A, 1, a);
  createDeriver({ ...BODY.skeleton, stature: { torso: 1, neck: 1, leg: 1, arm: 1, shoulderW: 1, hipW: 1 } })(P, A, 1, b);
  assert.deepEqual([...b.P], [...a.P]);
});

test('shipped variant C: taller, the lowest foot keeps its clip height in every key of run / idle / header / slide', () => {
  const st = createDeriver(BODY.skeleton), id = createDeriver({ ...BODY.skeleton, stature: null });
  const o1 = createV2Pose(), o0 = createV2Pose();
  for (const clip of ['run', 'idle', 'header', 'slide']) {
    const n = J(`data/anim/${clip}.json`).frames.length;
    for (let k = 0; k < n; k++) {
      const { P, A } = posed(clip, k);
      st(P, A, 1, o1); id(P, A, 1, o0);
      const lo = (o) => Math.min(o.P[V2.anL * 3 + 2], o.P[V2.anR * 3 + 2], o.P[V2.toeL * 3 + 2], o.P[V2.toeR * 3 + 2]);
      assert.ok(Math.abs(lo(o1) - lo(o0)) < 1e-4, `${clip} k${k}: feet planted`);
      if (clip === 'idle') assert.ok(o1.P[V2.head * 3 + 2] > o0.P[V2.head * 3 + 2] * 1.05, 'head higher');
    }
  }
  const d = compileBodyDef(BODY), chest = d.parts.find((p) => p.name === 'chest'), head = d.parts.find((p) => p.name === 'head');
  assert.ok(Math.abs(chest.r0 - 2.15 * 0.83) < 1e-9 && head.r0 === 2.3, 'girth: body slimmer, head unchanged');
  const glove = d.parts.find((p) => p.name === 'gloveL');
  assert.equal(glove.r1, 0.82, 'keeper gloves keep their size');
});

test('DRIBBLE PRACTICE: each rep gives P1 the ball with one defender ahead, everybody else parked; dead balls skip restarts', () => {
  const { T, teams } = loadData();
  const st = createMatch(matchSetup(teams, { seed: 4, home: 'BRA', away: 'ARG', humans: [{ team: 0 }, null] })), sim = createSim(T);
  const drill = createDribbleDrill(T), inp = [createInput(), null];
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) { inputFromVector(0, 0, (k >> 3) & 1, false, inp[0]); sim.step(st, inp); }
  assert.equal(st.phase, 'play');
  let checked = 0;
  for (let t = 0; t < 4000; t++) {
    inputFromVector(0, -1, false, false, inp[0]);
    const r0 = drill.reps;
    sim.step(st, inp); drill.after(st);
    if (drill.reps !== r0) {
      const i = st.ctrlOf[0], p = st.players[i], q = st.players[drill.defender];
      assert.equal(st.ball.owner, i);
      assert.equal(q.team, 1 - p.team);
      assert.ok(Math.abs(Math.abs(q.y - p.y) - 10) < 1e-9, 'defender 10 m ahead');
      for (let k = 0; k < 22; k++) if (k !== i && k !== drill.defender && k % 11) assert.ok(Math.hypot(st.players[k].x - p.x, st.players[k].y - p.y) > 40, 'others parked far away');
      checked++;
    }
    if (st.phase !== 'play' && st.phase !== 'kickoff' && st.phase !== 'halftime') { drill.after(st); assert.equal(st.phase, 'play'); }
  }
  assert.ok(checked >= 4, `reps started: ${checked}`);
});
