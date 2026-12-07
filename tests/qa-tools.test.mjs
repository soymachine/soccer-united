// qa-tools.test.mjs — S9 QA tools: PNG codec, the ref-scene fixture and the
// refcompare scorer (tools/ref/score.py) on the ref itself and a perturbed copy.
// (The Playwright tools refscene/shot/perf are exercised by critic-pack.mjs.)
import './helpers/legacy-profile.mjs';   // U1: locked legacy scale profile
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { encodePNG, decodePNG, upscale } from '../tools/qa/lib/png.mjs';
import { SX, SY } from '../src/game/pitch.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REF = path.join(ROOT, 'ref/soccer_ref.png');
const fixture = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/refscene.json'), 'utf8'));
const palette = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tuning/render.json'), 'utf8')).palette.base;
const hasPy = spawnSync('python3', ['-c', 'import numpy, PIL'], { encoding: 'utf8' }).status === 0;

function score(img, extra = []) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'su-score-'));
  const r = spawnSync('python3', [path.join(ROOT, 'tools/ref/score.py'), '--img', img, '--out', out, '--no-images', ...extra], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const raw = fs.readFileSync(path.join(out, 'score.json'), 'utf8');
  fs.rmSync(out, { recursive: true, force: true });
  return { raw, json: JSON.parse(raw) };
}

test('png: encode/decode round-trip and the palette ref decodes to the 11 colours', () => {
  const w = 7, h = 5, px = new Uint8Array(w * h * 4);
  for (let i = 0; i < px.length; i++) px[i] = (i * 37) & 255;
  for (let i = 3; i < px.length; i += 4) px[i] = 255;
  assert.deepEqual(decodePNG(encodePNG(px, w, h)).rgba, px);
  assert.deepEqual(decodePNG(encodePNG(px, w, h, { channels: 4 })).rgba, px);
  const up = upscale(px, w, h, 3);
  assert.equal(up.length, w * h * 36);
  assert.deepEqual([...up.subarray(0, 4)], [...px.subarray(0, 4)]);
  const ref = decodePNG(fs.readFileSync(REF));
  assert.equal(ref.w, 320); assert.equal(ref.h, 256);
  const seen = new Set();
  for (let i = 0; i < ref.rgba.length; i += 4) seen.add(`${ref.rgba[i]},${ref.rgba[i + 1]},${ref.rgba[i + 2]}`);
  assert.deepEqual([...seen].sort(), palette.map((c) => c.join(',')).sort());
});

test('refscene.json: 11 figures + ball, consistent screen/world positions and base-palette kits', () => {
  assert.deepEqual(fixture.camPx, [73, 341]);   // D-ORC-4: 110 m pitch (bottom goal line at py 580)
  assert.equal(fixture.figures.length, 11);
  assert.equal(new Set(fixture.figures.map((f) => f.refObj)).size, 11);
  assert.equal(fixture.figures.filter((f) => f.kind === 'keeper').length, 1);
  const teams = fixture.figures.reduce((m, f) => ((m[f.team] = (m[f.team] || 0) + 1), m), {});
  assert.deepEqual(teams, { white: 5, red: 5, keeper: 1 });
  for (const f of [...fixture.figures, fixture.ball]) {
    const [x0, y0, x1, y1] = f.refBBox;
    assert.ok(x0 >= 0 && y0 >= 0 && x1 < 320 && y1 < 256 && x0 <= x1 && y0 <= y1);
    const scr = f.rootScreen || f.groundScreen;
    assert.ok(scr[0] >= x0 && scr[0] <= x1 && scr[1] >= y0 && scr[1] <= y1, `root inside bbox for obj ${f.refObj}`);
    // metres → screen round-trip (§2.2) within 0.01 px
    assert.ok(Math.abs(SX * f.pos_m[0] - fixture.camPx[0] - scr[0]) < 0.01);
    assert.ok(Math.abs(SY * f.pos_m[1] - fixture.camPx[1] - scr[1]) < 0.01);
  }
  for (const f of fixture.figures) {
    for (const v of Object.values(f.kit)) assert.ok(Number.isInteger(v) && v >= 0 && v < palette.length);
    assert.ok(fixture.ramps.hair[f.hairRamp]);
    const step = ((Math.round(f.face_rad / (Math.PI / 4)) % 8) + 8) % 8;
    assert.equal(f.yawStep, step);
  }
});

test('score.py: ref vs itself = 100% everywhere, and the output is byte-stable', { skip: !hasPy && 'python3 numpy/PIL missing' }, () => {
  const a = score(REF), b = score(REF);
  assert.equal(a.raw, b.raw, 'same input → identical score.json');
  const s = a.json.summary;
  for (const k of ['palette', 'overall', 'grass', 'lines', 'dArc', 'spot', 'goal', 'shadowIoU', 'spriteExactMean', 'spriteIoUMean', 'spriteShadowIoUMean']) assert.equal(s[k], 1, k);
  assert.equal(s.histogramL1, 0);
  assert.equal(s.spritesPassing, 11);
  assert.ok(Object.values(s.checks).every((v) => v === true));
});

test('score.py: a perturbed copy moves exactly the affected metrics', { skip: !hasPy && 'python3 numpy/PIL missing' }, () => {
  const ref = decodePNG(fs.readFileSync(REF));
  const px = new Uint8Array(ref.rgba);
  const at = (x, y) => (y * 320 + x) * 4;
  const set = (x, y, c) => { const i = at(x, y); px[i] = c[0]; px[i + 1] = c[1]; px[i + 2] = c[2]; };
  // 1) shift obj 3 (bbox 206..217 × 57..70) right by 1 px, the gap column takes the grass column left of it
  for (let y = 57; y <= 70; y++) {
    for (let x = 218; x >= 207; x--) { const s = at(x - 1, y); set(x, y, [ref.rgba[s], ref.rgba[s + 1], ref.rgba[s + 2]]); }
    const g = at(205, y); set(206, y, [ref.rgba[g], ref.rgba[g + 1], ref.rgba[g + 2]]);
  }
  set(100, 100, [1, 2, 3]);                                         // 2) one off-palette grass pixel
  for (let x = 0; x < 10; x++) set(x, 239, palette[0]);            // 3) erase 10 goal-line pixels
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'su-pert-')), 'p.png');
  fs.writeFileSync(tmp, encodePNG(px, 320, 256));
  const { json } = score(tmp);
  const s = json.summary;
  assert.equal(json.palette.onPalette, 320 * 256 - 1);
  assert.equal(s.checks.palette, false);
  assert.equal(json.regions.lines.n - json.regions.lines.match, 10);
  assert.equal(json.regions.grass.n - json.regions.grass.match, 1);
  assert.equal(s.goal, 1); assert.equal(s.dArc, 1); assert.equal(s.spot, 1);
  const o3 = json.sprites.find((r) => r.refObj === 3);
  assert.ok(o3.silhouetteIoU < 0.7 && o3.exact < 0.6, JSON.stringify(o3));
  for (const r of json.sprites) if (r.refObj !== 3) assert.equal(r.exact, 1, r.name);
  // features off (meta) → figure metrics n/a, not failures
  const meta = path.join(path.dirname(tmp), 'meta.json');
  fs.writeFileSync(meta, JSON.stringify({ fallback: 'pitch', features: { pitch: true, characters: false, props: false, shadow: false, ball: false } }));
  const na = score(tmp, ['--meta', meta]).json;
  assert.equal(na.summary.spriteIoUMean, null);
  assert.equal(na.summary.goal, null);
  assert.equal(na.summary.checks.goal, null);
  assert.ok(na.sprites.every((r) => r.na));
  fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
});
