// S1 render contracts that need no GL: projection matrix, palette/ramps,
// the grass tile and the stepped-ellipse rule that reproduces the ref D arc.
import './helpers/legacy-profile.mjs';   // U1: locked legacy scale profile
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as Pr from '../src/engine/render/projection.js';
import { createPalette, RAMP, STD_RAMPS } from '../src/engine/render/palette.js';
import { TILE64, tileIndices, ellipseExtents, ellipseLit } from '../src/engine/render/passes/pitch.js';
import { PX } from '../src/game/pitch.js';

const render = JSON.parse(fs.readFileSync(new URL('../data/tuning/render.json', import.meta.url)));
const analysis = JSON.parse(fs.readFileSync(new URL('../docs/research/ref-crops/analysis.json', import.meta.url)));

/** Apply a column-major mat4 to (x,y,z,1). */
function apply(m, x, y, z) {
  return [0, 1, 2].map((r) => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]);
}

test('projection matrix maps world metres onto target pixels (oblique, integer camera)', () => {
  const cam = [73, 341], W = 322, H = 258, M = 1;
  const m = Pr.matrix(cam, new Float32Array(16), { w: W, h: H, margin: M });
  for (const [x, y, z] of [[0, 0, 0], [34, 94, 0], [34, 110, 2.5], [10.3, 77.7, 1.1]]) {
    const [cx, cy, cz] = apply(m, x, y, z);
    const tx = (cx + 1) / 2 * W, ty = (1 - cy) / 2 * H;   // target px, top-down
    const p = Pr.worldToPx(x, y, z);
    assert.ok(Math.abs(tx - (p[0] - cam[0] + M)) < 1e-3, `x ${x},${y},${z}`);
    assert.ok(Math.abs(ty - (p[1] - cam[1] + M)) < 1e-3, `y ${x},${y},${z}`);
    assert.ok(Math.abs((cz + 1) / 2 - Pr.depth01(Pr.depthKey(y, z))) < 1e-5, 'depth');
    assert.ok(cz > -1 && cz < 1);
  }
  // nearer (larger key) → smaller depth; a raised point beats the ground under its pixel
  assert.ok(Pr.depth01(Pr.depthKey(50, 1)) < Pr.depth01(Pr.depthKey(50, 0)));
  const yG = 50 + 0, z = 2; // point at (y=50+SZ·z/SY, z) projects onto the ground pixel of y=50
  assert.ok(Pr.depth01(Pr.depthKey(yG + Pr.SZ * z / Pr.SY, z)) < Pr.depth01(Pr.depthKey(yG, 0)));
  assert.deepEqual(Pr.worldToScreen(34, 105, 0, cam), [241 - 73, 554 - 341]);
});

test('shadowGround follows the locked sun (+0.55·z, +0.21·z)', () => {
  const s = Pr.shadowGround(10, 20, 1.8, render.light.sunDir);
  assert.ok(Math.abs(s[0] - (10 + 0.55 * 1.8)) < 1e-12 && Math.abs(s[1] - (20 + 0.21 * 1.8)) < 1e-12);
  // a 1.8 m head: about +7 px right, +2 px down (§2.5)
  assert.equal(Math.round(0.55 * 1.8 * Pr.SX), 7); assert.equal(Math.round(0.21 * 1.8 * Pr.SY), 2);
});

test('palette: base 11 + standard ramps; q12 grid and cap enforced', () => {
  const pal = createPalette(render.palette);
  assert.equal(pal.size, 11);
  assert.equal(pal.ramp('grass:normal'), RAMP.GRASS);
  assert.equal(pal.ramp('shadow'), RAMP.SHADOW);
  assert.equal(pal.ramp('line'), RAMP.LINE);
  assert.equal(pal.rampCount, STD_RAMPS.length);
  const tx = pal.rampTexels();
  const at = (r, l) => Array.from(tx.subarray((r * 4 + l) * 4, (r * 4 + l) * 4 + 4));
  assert.deepEqual(at(RAMP.GRASS, 0), [112, 144, 0, 0]);
  assert.deepEqual(at(RAMP.GRASS, 1), [96, 144, 0, 1]);
  assert.deepEqual(at(RAMP.GRASS, 2), [144, 144, 0, 2]);
  assert.deepEqual(at(RAMP.SHADOW, 0), [0, 48, 0, 7]);
  assert.deepEqual(at(RAMP.LINE, 0), [240, 240, 240, 4]);
  assert.deepEqual(at(RAMP.LINE, 1), [144, 144, 144, 8]);
  const v = pal.version;
  assert.equal(pal.add('red again', [240, 0, 0]), 9, 'dedupe');
  assert.equal(pal.version, v);
  assert.throws(() => pal.add('off-grid', [241, 0, 0]));
  const blue = pal.add('blue', [0, 64, 224]);
  assert.equal(blue, 11);
  assert.equal(pal.defineRamp('kit:blue', [3, blue]), STD_RAMPS.length);
  assert.deepEqual(pal.rampEntries(pal.ramp('kit:blue')), [3, blue, blue, blue]);
  assert.ok(pal.version > v);
  assert.throws(() => pal.defineRamp('bad', [99]));
  for (let i = pal.size; i < 48; i++) pal.add(`c${i}`, [16 * (i % 16), 16 * ((i >> 4) + 1), 48]);
  assert.equal(pal.size, 48);
  assert.throws(() => pal.add("one too many", [16, 16, 16]));
});

test('TILE64 is the exact ref grass tile (analysis.json)', () => {
  assert.deepEqual(TILE64, analysis.grass.tile_16x64);
  const t = tileIndices();
  assert.equal(t.length, 1024);
  assert.ok(t.every((v) => v <= 2));
  // world-anchored phase: ref screen (0,0) = world (73,341) → tile (0,0) (D-ORC-4)
  assert.equal((341 + PX.grassTileOffset[1]) & 63, 0);
  assert.equal((73 + PX.grassTileOffset[0]) & 15, 0);
});

test('stepped ellipse (rx 63.5, ry 50) reproduces the ref D-arc runs exactly', () => {
  // ref-analysis.md §3 / SYNTHESIS §2.3: screen rows 131..151, centre x 168 (spot at row 181)
  const runs = {
    131: [[160, 176]], 132: [[153, 159], [177, 183]], 133: [[149, 152], [184, 187]], 134: [[145, 148], [188, 191]],
    135: [[142, 144], [192, 194]], 136: [[140, 141], [195, 196]], 137: [[137, 139], [197, 199]],
    138: [[135, 136], [200, 201]], 139: [[133, 134], [202, 203]], 140: [[131, 132], [204, 205]],
    141: [[130, 130], [206, 206]], 142: [[128, 129], [207, 208]], 143: [[126, 127], [209, 210]],
    144: [[125, 125], [211, 211]], 145: [[124, 124], [212, 212]], 146: [[123, 123], [213, 213]],
    147: [[121, 122], [214, 215]], 148: [[120, 120], [216, 216]], 149: [[119, 119], [217, 217]],
    150: [[118, 118], [218, 218]], 151: [[117, 117], [219, 219]],
  };
  const { rx, ry } = PX.dArc;
  assert.equal(rx, 63.5); assert.equal(ry, 50);
  const ext = ellipseExtents(rx, ry);
  for (const [row, want] of Object.entries(runs)) {
    const lit = [];
    for (let x = 100; x < 240; x++) if (ellipseLit(ext, x - 168, Number(row) - 181)) lit.push(x);
    const got = [];
    for (const x of lit) { const last = got[got.length - 1]; if (last && last[1] === x - 1) last[1] = x; else got.push([x, x]); }
    assert.deepEqual(got, want, `row ${row}`);
  }
  // 8-connected closed curve: every lit pixel of the full ellipse has a lit 8-neighbour on each side
  let n = 0;
  for (let dy = -ry; dy <= ry; dy++) for (let dx = -70; dx <= 70; dx++) if (ellipseLit(ext, dx, dy)) {
    n++;
    let nb = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) if ((i || j) && ellipseLit(ext, dx + i, dy + j)) nb++;
    assert.ok(nb >= 2, `isolated/end pixel at ${dx},${dy}`);
  }
  assert.ok(n > 300);
});
