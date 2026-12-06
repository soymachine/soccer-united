// S2 characters (SYNTHESIS §8, DESIGN.md §3–4) — Node part:
//  - engine/anim/skeleton.js FK == the tools/anim/validate.mjs reference FK (same rig)
//  - toWorld facing mapping (face 0 = +x, π/2 = toward the viewer (+y), z up)
//  - yaw quantization (8 steps) and the facing hysteresis of game/view/characters.js
//  - kit ramps, keeper kit, readability guard (OKLab dE ≥ 0.10 vs every grass colour)
// The GPU part (ref figures, heights, flicker, 1 draw) is tests/browser-characters.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT } from './helpers/browser.mjs';
import { createRig, createPose, fk, toWorld, rotFromFrame, yawStepOf, yawOfStep, J, NP } from '../src/engine/anim/skeleton.js';
import { fk as refFk } from '../tools/anim/validate.mjs';
import { createCharacterView } from '../src/game/view/characters.js';
import { createPalette } from '../src/engine/render/palette.js';
import { deltaE } from '../src/engine/math/oklab.js';

const read = (p) => JSON.parse(fs.readFileSync(`${ROOT}/${p}`, 'utf8'));
const T = { render: read('data/tuning/render.json'), anim: read('data/tuning/anim.json') };
const RIGJSON = read('data/anim/_rig.json');
const teams = read('data/teams.json');

test('skeleton FK matches the validate.mjs reference FK (6 clips, every key)', () => {
  const rig = createRig(T.anim, RIGJSON);          // same rest + armReach as validate.mjs
  const pose = createPose();
  let worst = 0;
  for (const name of ['idle', 'run', 'jog', 'slide', 'shot', 'gk_catch']) {
    const clip = read(`data/anim/${name}.json`);
    for (const fr of clip.frames) {
      fk(rig, rotFromFrame(fr), fr.root, pose, 1);
      const r = refFk(fr.rot, fr.root);
      for (let j = 0; j < 16; j++) for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(pose.P[j * 3 + k] - r.P[j][k]));
      for (let k = 0; k < 3; k++) {
        worst = Math.max(worst, Math.abs(pose.P[J.toeL * 3 + k] - r.toeL[k]), Math.abs(pose.P[J.toeR * 3 + k] - r.toeR[k]));
      }
    }
  }
  assert.ok(worst < 1e-4, `max |Δ| ${worst} rp`);
});

test('height classes change only the leg length', () => {
  const rig = createRig(T.anim), a = createPose(), b = createPose();
  fk(rig, null, null, a, 1); fk(rig, null, null, b, 2);
  const dHead = b.P[J.head * 3 + 2] - a.P[J.head * 3 + 2];
  const dAnkle = b.P[J.anL * 3 + 2] - a.P[J.anL * 3 + 2];
  assert.ok(dHead > 0.5, `tall head +${dHead} rp`);
  assert.ok(Math.abs(dAnkle) < 1e-6, 'ankles stay on the ground');
});

test('toWorld: facing maps the character forward axis onto the world', () => {
  const rig = createRig(T.anim), pose = createPose(), out = new Float32Array(NP * 3);
  fk(rig, null, null, pose, 1);
  const fwd = (face) => {           // toe − ankle direction in world (x, y)
    toWorld(rig, pose, face, out);
    return [out[J.toeL * 3] - out[J.anL * 3], out[J.toeL * 3 + 1] - out[J.anL * 3 + 1]];
  };
  const e = fwd(0), s = fwd(Math.PI / 2);
  assert.ok(e[0] > 0.1 && Math.abs(e[1]) < 1e-6, `face 0 → +x ${e}`);
  assert.ok(s[1] > 0.1 && Math.abs(s[0]) < 1e-6, `face π/2 → +y (toward the viewer) ${s}`);
  toWorld(rig, pose, 0, out);
  assert.ok(out[J.head * 3 + 2] > 1.4 && out[J.head * 3 + 2] < 1.9, `head height ${out[J.head * 3 + 2]} m`);
});

test('yaw quantization: 8 steps, round to nearest, wraps', () => {
  assert.equal(yawStepOf(0), 0);
  assert.equal(yawStepOf(Math.PI / 2), 2);
  assert.equal(yawStepOf(-Math.PI / 4), 7);
  assert.equal(yawStepOf(2 * Math.PI + 0.1), 0);
  assert.equal(yawStepOf(Math.PI / 8 + 0.01), 1);
  assert.ok(Math.abs(yawOfStep(3) - 3 * Math.PI / 4) < 1e-12);
});

test('facing hysteresis: a slow turn switches step once, not back and forth', () => {
  const cv = createCharacterView({ T, palette: createPalette(T.render.palette) });
  const d = cv.createDraw();
  const steps = [];
  // Oscillate ±3° around the 0/1 boundary (22.5°): without hysteresis this flickers.
  const b = Math.PI / 8, w = 3 * Math.PI / 180;
  cv.pose(d, { face: 0, rootPx: [0, 0], hysteresis: true });
  for (let i = 0; i < 40; i++) {
    cv.pose(d, { face: b + (i % 2 ? w : -w), rootPx: [0, 0], hysteresis: true });
    steps.push(d.yawStep);
  }
  assert.deepEqual([...new Set(steps)], [0]);
  // A real turn past boundary + hysteresis switches.
  cv.pose(d, { face: b + 7 * Math.PI / 180, rootPx: [0, 0], hysteresis: true });
  assert.equal(d.yawStep, 1);
  // Without hysteresis it follows the rounding.
  cv.pose(d, { face: b - w, rootPx: [0, 0] });
  assert.equal(d.yawStep, 0);
});

test('kits: every teams.json kit gets ramps; the readability guard reaches dE ≥ 0.10 in ≤ 3 steps', () => {
  const pal = createPalette({ ...T.render.palette, maxEntries: 255 });
  const cv = createCharacterView({ T, palette: pal });
  const grass = [0, 1, 2].map((i) => T.render.palette.base[i]);
  let guarded = 0;
  for (const team of teams.teams) {
    for (const kn of ['home', 'away']) {
      const kit = team.kits[kn];
      if (!kit) continue;
      const shirt = (kit.q12 || kit).shirt;
      const v = parseInt(String(shirt).slice(1), 16), rgb = [(v >> 16) & 255, (v >> 8) & 255, v & 255];
      const g = cv.readable(rgb);
      assert.ok(g.steps <= 3);
      if (g.steps < 3) assert.ok(g.dE >= 0.10 - 1e-9, `${team.code} ${kn} dE ${g.dE}`);
      assert.ok(Math.abs(Math.min(...grass.map((c) => deltaE(g.rgb, c))) - g.dE) < 1e-9);
      assert.ok(g.rgb.every((c) => c % 16 === 0 && c >= 0 && c <= 240), 'q12');
      if (g.steps) guarded++;
    }
  }
  assert.ok(guarded >= 1, 'at least one grass-like kit is guarded');
  // Guard off (ref fixture, D-DL4) leaves the colour untouched.
  assert.deepEqual(cv.readable([48, 112, 48], false).rgb, [48, 112, 48]);
});

test('kit / keeper / skin / hair ramps are palette ramps (flat kits, 3-level skin)', () => {
  const pal = createPalette({ ...T.render.palette, maxEntries: 255 });
  const cv = createCharacterView({ T, palette: pal });
  const team = teams.teams[0];
  const k = cv.kitRamps(team.kits.home, `${team.code}:home`);
  for (const s of ['shirt', 'shirt2', 'shorts', 'socks', 'boots']) assert.ok(Number.isInteger(k[s]) && k[s] > 0, s);
  const e = pal.rampEntries(k.shirt);
  assert.ok(e.every((x) => x === e[0]), 'kits are flat');
  const gk = cv.keeperRamps(team, team.code);
  assert.ok(gk.glove > 0 && gk.shirt !== k.shirt);
  const skin = pal.rampEntries(cv.skinRamp(1));
  assert.deepEqual(skin.slice(0, 3), [5, 6, 10], 'tone 1 = the ref skin ramp');
  assert.equal(cv.hairRamp('black'), cv.hairRamp('black'), 'ramps are deduped by name');
});
