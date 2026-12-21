// Character model v2 (opt-in ?model=v2) — Node part:
//  - derived joints (engine/anim/skeleton-v2.js) are deterministic, mirror symmetric under the
//    clip mirror map (MIRROR_OF → V2_MIRROR), finite for every clip × key × 8 facings, and the
//    feet (heel / ball / toe tip) stay above the ground;
//  - the body definition (data/model/body-v2.json) compiles, every hair style / keeper builds a
//    finite primitive list within MAXP, and the pixel / 3D targets get their own parts.
// The browser part (pixel pass, 3D view, pose inspector toggle) is tests/browser-model-v2.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT } from './helpers/browser.mjs';
import { createClipLibrary, compileClip, sampleClip, CLIP_NAMES, MIRROR_OF } from '../src/engine/anim/clip.js';
import { createRig, createPose, fk, toWorld, yawOfStep, NJ } from '../src/engine/anim/skeleton.js';
import { createDeriver, createV2Pose, V2, NV2, V2_MIRROR, NVEC } from '../src/engine/anim/skeleton-v2.js';
import { compileBodyDef, createBodyBuilder, PF, MAXP, TARGET, HAIR_IDS, MAT, PFLAG } from '../src/engine/model/body-v2.js';

const read = (p) => JSON.parse(fs.readFileSync(`${ROOT}/${p}`, 'utf8'));
const T = { anim: read('data/tuning/anim.json') };
const JSONS = Object.fromEntries(CLIP_NAMES.map((n) => [n, read(`data/anim/${n}.json`)]));
const lib = createClipLibrary(JSONS);
const DEF = compileBodyDef(read('data/model/body-v2.json'));
const rig = createRig(T.anim);
const rpM = rig.rpMetres;

/** Char-frame (rp) joints + the 27-float axes block (pelvis, spine, head) of a posed skeleton. */
function charFrame(pose) {
  const A = new Float32Array(27);
  [0, 1, 3].forEach((j, m) => { for (let k = 0; k < 9; k++) A[m * 9 + k] = pose.G[j * 9 + k]; });
  return { J: pose.P, A };
}
function poseOf(clip, k, mirror = false) {
  const c = mirror ? compileClip(JSONS[clip], { mirror: true }) : lib.get(clip);
  const rot = new Float32Array(NJ * 3), root = new Float32Array(3);
  sampleClip(c, k, rot, root);
  return fk(rig, rot, root, createPose());
}

test('v2 derived joints: deterministic, finite and feet above the ground for every clip × key × 8 facings', () => {
  const derive = createDeriver(DEF.skeleton), out = createV2Pose(), out2 = createV2Pose();
  const J = new Float32Array(54), A = new Float32Array(27);
  let n = 0, minFoot = Infinity;
  for (const name of lib.names()) {
    const c = lib.get(name);
    for (let k = 0; k < c.nKeys; k++) {
      const pose = poseOf(name, k);
      for (let s = 0; s < 8; s++) {
        toWorld(rig, pose, yawOfStep(s), J, A);
        derive(J, A, rpM, out);
        derive(J, A, rpM, out2);
        for (let i = 0; i < NV2 * 3; i++) {
          assert.ok(Number.isFinite(out.P[i]), `${name} k${k} s${s} point ${i}`);
          assert.equal(out.P[i], out2.P[i], 'deterministic');
        }
        for (let i = 0; i < NVEC * 3; i++) assert.ok(Number.isFinite(out.V[i]), `${name} k${k} vec ${i}`);
        for (const p of ['heelL', 'ballL', 'tipL', 'heelR', 'ballR', 'tipR']) {
          const z = out.P[V2[p] * 3 + 2];
          minFoot = Math.min(minFoot, z);
          assert.ok(z >= DEF.skeleton.soleR_rp * rpM - 1e-6, `${name} k${k} ${p} z ${z}`);
        }
        n++;
      }
    }
  }
  assert.ok(n > 1000, `${n} poses`);
  assert.ok(minFoot > 0, 'feet above the ground');
});

test('v2 derived joints are mirror symmetric under the clip mirror map', () => {
  assert.equal(V2_MIRROR[V2.handL], V2.handR); assert.equal(V2_MIRROR[V2.waist], V2.waist);
  for (let j = 0; j < 16; j++) assert.equal(V2_MIRROR[j], MIRROR_OF[j], 'base joints map like MIRROR_OF');
  const derive = createDeriver(DEF.skeleton), a = createV2Pose(), b = createV2Pose();
  let worst = 0, cases = 0;
  for (const name of CLIP_NAMES) {
    const c = lib.get(name);
    for (let k = 0; k < c.nKeys; k++) {
      const o = charFrame(poseOf(name, k)), m = charFrame(poseOf(name, k, true));
      derive(o.J, o.A, 1, a); derive(m.J, m.A, 1, b);
      for (let i = 0; i < NV2; i++) {
        const q = V2_MIRROR[i];
        worst = Math.max(worst, Math.abs(b.P[i * 3] + a.P[q * 3]), Math.abs(b.P[i * 3 + 1] - a.P[q * 3 + 1]), Math.abs(b.P[i * 3 + 2] - a.P[q * 3 + 2]));
      }
      cases++;
    }
  }
  assert.ok(cases > 100);
  assert.ok(worst < 1e-3, `mirror error ${worst} rp`);
});

test('v2 shoulders rise with arm elevation; spine split puts the waist between pelvis and chest', () => {
  const derive = createDeriver(DEF.skeleton), out = createV2Pose();
  const rest = charFrame(fk(rig, null, null, createPose()));
  derive(rest.J, rest.A, 1, out);
  const z = (n) => out.P[V2[n] * 3 + 2];
  assert.ok(z('pelvis') < z('waist') && z('waist') < z('chest') && z('chest') < z('chestTop'));
  assert.ok(z('neck') < z('neckTop') && z('neckTop') < z('head'));
  assert.ok(z('heelL') < z('anL') && Math.abs(z('heelL') - z('ballL')) < 0.2, 'flat foot at rest');
  const restSh = z('shoulderL'), restShJ = out.P[V2.shL * 3 + 2];   // U56: the derived (stature-scaled) shoulder joint
  // raise the left arm overhead (shoulder rotation about the forward axis)
  const rot = new Float32Array(NJ * 3); rot[4 * 3 + 1] = 170;
  const up = charFrame(fk(rig, rot, null, createPose()));
  derive(up.J, up.A, 1, out);
  assert.ok(out.P[V2.elL * 3 + 2] > out.P[V2.shL * 3 + 2], 'elbow above the shoulder');
  assert.ok(z('shoulderL') - out.P[V2.shL * 3 + 2] > restSh - restShJ + 0.2, 'raised arm shrugs the shoulder');
});

test('body-v2.json compiles; every hair style and kind builds a finite primitive list', () => {
  const B = createBodyBuilder(DEF), out = new Float32Array(MAXP * PF);
  const J = new Float32Array(54), A = new Float32Array(27);
  toWorld(rig, poseOf('run', 2), yawOfStep(2), J, A);
  for (const target of [TARGET.PIXEL, TARGET.D3]) {
    for (let h = 0; h < HAIR_IDS.length; h++) for (const keeper of [false, true]) {
      const n = B.build(J, A, rpM, { keeper, sleeves: false, hair: h }, target, out);
      assert.ok(n > 25 && n <= MAXP, `${n} prims`);
      for (let i = 0; i < n * PF; i++) assert.ok(Number.isFinite(out[i]), `prim value ${i}`);
      const mats = new Set(); let toes = 0;
      for (let p = 0; p < n; p++) { mats.add(out[p * PF + 18]); if (out[p * PF + 20] & PFLAG.TOE) toes++; }
      assert.equal(toes, 2, 'two toe caps');
      assert.ok(mats.has(MAT.head) && mats.has(MAT.torso) && mats.has(MAT.boots) && mats.has(MAT.socks));
      assert.equal(mats.has(MAT.glove), keeper, 'gloves only on keepers');
      assert.equal(mats.has(MAT.sole), target === TARGET.D3, 'soles are 3D only');
      if (HAIR_IDS[h] === 'afro') assert.ok(mats.has(MAT.hair), 'afro volume in every target');
    }
  }
  // sleeves pattern → shirt2 sleeves
  const n = B.build(J, A, rpM, { keeper: false, sleeves: true, hair: 0 }, TARGET.PIXEL, out);
  let s2 = 0; for (let p = 0; p < n; p++) if (out[p * PF + 18] === MAT.shirt2) s2++;
  assert.ok(s2 >= 4, 'deltoids + sleeves in shirt2');
  assert.throws(() => compileBodyDef({ parts: [{ name: 'x', a: 'nope', b: 'head', r0: 1, mat: 'skin' }] }), /unknown point/);
});
