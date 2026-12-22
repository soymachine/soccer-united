// data/tuning/*.json: parse, required keys, finite numbers, loader overrides.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTuning, numericLeaves, deepMerge, get, set, applyOptions, TUNING_FILES } from '../src/game/tuning.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJson = async (p) => JSON.parse(await fs.readFile(path.join(ROOT, p), 'utf8'));
const load = (options) => loadTuning({ base: 'data/tuning/', readJson, options });

test('all tuning files load and every number is finite', async () => {
  const T = await load();
  for (const n of TUNING_FILES) { assert.ok(T[n] && typeof T[n] === 'object', n); assert.ok(typeof T[n]._doc === 'string', `${n}._doc`); }
  const leaves = numericLeaves(T);
  assert.ok(leaves.length > 250, `expected many numeric leaves, got ${leaves.length}`);
  for (const [p, v] of leaves) assert.ok(Number.isFinite(v), `${p} = ${v}`);
});

test('spot-check SYNTHESIS §2–§3 values', async () => {
  const T = await load();
  const expect = {
    'gameplay.player.topSpeed_mps': 11.05 /* U8 D-U8-2: owner 'players 30 % faster' (was 8.5) */, 'gameplay.ball.gravity_mps2': 13, 'gameplay.ball.airDrag': 0.008,   /* U6-game D-U6-game-5, owner 'ball faster / comes down faster' (was 11 / 0.01) */
    'gameplay.ball.bounceZ': 0.55, 'gameplay.aftertouch.window_s': 0.3, 'gameplay.kicks.shot.vxy_mps.1': 34, // U1 (D-U1-7): was 32
    'gameplay.tackle.slideDecel_mps2': 6,   /* U7 longer slide (U3: 7, was 18) */ 'gameplay.keeper.diveSpeed_mps': 8.8,   /* U66 D-U66-1 (was 8); U1-fix-game D-U1-fix-3 (was 7.5) */ 'gameplay.match.halfLength_s': 150,
    'camera.follow_hz': 7, 'camera.leadMax_px': 64, 'camera.clampMargin_px.top': 70, 'camera.snapHysteresis_px': 0.6,
    'render.frame.width_px': 320, 'render.frame.height_px': 256, 'render.light.sunDir.0': -0.55, 'render.shadow.shadowIndex': 7,
    'anim.animFps_hz': 12, 'anim.locomotion.cycleRun_m': 2.4 /* D-FA2 (was 4.0) */, 'anim.rig.headRadius_rp': 2.4,
    'ai.levels.hard.aimSigma_deg': 0.8,   /* U5c-game D-U5c-game-6: finer than normal 1.0 (was 2; U1-fix-game 2.5) */ 'ai.roles.repick_s': 0.2,
  };
  for (const [p, v] of Object.entries(expect)) assert.equal(get(T, p), v, p);
  assert.equal(T.render.palette.base.length, 11);
  for (const c of T.render.palette.base) assert.ok(c.every((ch) => ch % 16 === 0 && ch <= 240));
  assert.equal(T.anim.joints.length, 16); assert.equal(T.anim.parents.length, 16);
  for (const j of T.anim.joints) assert.ok(T.anim.rig.rest_rp[j], `rest pose for ${j}`);
});

test('options resolve difficulty, pitch type and aftertouch', async () => {
  const T = await load({ difficulty: 'hard', pitchType: 'muddy', aftertouch: 'high' });
  assert.equal(T.ai.level.decisionInterval_s, 0.15);
  assert.equal(T.gameplay.surface.rollMul, 1.5);
  assert.equal(T.gameplay.aftertouch.mul, 1.4);
  applyOptions(T, { difficulty: 'easy' });
  assert.equal(T.ai.level.cpuSpeedMul, 0.96); assert.equal(T.gameplay.surface.rollMul, 1.5, 'other options kept');
  assert.throws(() => applyOptions(T, { difficulty: 'insane' }));
  const D = await load();
  assert.equal(D.options.difficulty, 'normal'); assert.equal(D.gameplay.surface.rollMul, 1); assert.equal(D.gameplay.aftertouch.mul, 1);
});

test('deepMerge / get / set', () => {
  const a = { x: { y: 1, z: [1, 2] }, k: 1 };
  deepMerge(a, { x: { y: 2, z: [3] }, n: 5 });
  assert.deepEqual(a, { x: { y: 2, z: [3] }, k: 1, n: 5 });
  set(a, 'x.w.v', 9); assert.equal(get(a, 'x.w.v'), 9); assert.equal(get(a, 'nope.no'), undefined);
});
