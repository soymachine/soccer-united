// B2 motion critic — regression guards + open defects as `todo` tests
// (numbers from tools/qa/motion-metrics.mjs, measured in DRAWN screen px:
// joint depth offsets × figureDepthScale, root snapped like the renderer).
// Passing guards fail the suite if they regress; `todo` tests report the open
// defects without failing it — flip them to normal tests once fixed.
import './helpers/legacy-profile.mjs';   // U1: locked legacy scale profile
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers/browser.mjs';

const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'motion-')), 'm.json');
const run = spawnSync(process.execPath, [path.join(ROOT, 'tools/qa/motion-metrics.mjs'), '--out', out], { encoding: 'utf8' });
const M = run.status === 0 ? JSON.parse(fs.readFileSync(out, 'utf8')) : null;
const worst = (o, k) => Math.max(...Object.values(o).map((v) => v[k]));

test('motion-metrics runs', () => assert.ok(M, run.stderr));

test('guard: jog plant IK holds the ground point (world ≤ 0.5 px) and E/W drawn ≤ 0.5 px', () => {
  for (const v of Object.values(M.slide.jog)) {
    assert.ok(worst(v, 'worldPx') <= 0.5);
    assert.ok(v.E.screenPx <= 0.5 && v.W.screenPx <= 0.5);
  }
});

test('guard: kick boot meets the ball in 3-D (≤ 1 px) in all 8 facings', () => {
  for (const c of ['shot', 'pass']) assert.ok(worst(M.kick[c], 'gap3dPx') <= 1);
});

test('guard: lean moves the head ≤ 0.4 px in any facing (no N/S silhouette break)', () => {
  for (const v of Object.values(M.lean)) assert.ok(Math.abs(v) <= 0.4, String(v));
});

test('fixed (B3/sprite-refit, rig.figureDepthPivot_m): jog drawn foot slide ≤ 0.5 px in all facings (was 1.0 px N/S)', () => {
  for (const v of Object.values(M.slide.jog)) assert.ok(worst(v, 'screenPx') <= 0.5, JSON.stringify(v));
});

test('fixed (B2-fix-anim, D-FA2): run ≤ 2 px and sprint ≤ 2.5 px drawn skate per stance (was 4.3–7.2 px)', () => {
  for (const v of Object.values(M.slide.run)) assert.ok(worst(v, 'screenPx') <= 2, JSON.stringify(v));
  for (const v of Object.values(M.slide.sprint)) {
    assert.ok(worst(v, 'screenPx') <= 2.5, JSON.stringify(v));                     // N facing: figureDepthScale drift
    for (const f of ['E', 'W', 'SE', 'SW', 'S']) assert.ok(v[f].screenPx <= 2, `${f} ${v[f].screenPx}`);
  }
});

test('fixed (B2-fix-anim, D-FA1): throw-in hands clear the head top by ≥ 1 rp (was −1.8 rp)', () => {
  const t = M.overhead.find((o) => o.clip === 'throwin');
  assert.ok(t.maxHandAboveHeadTop_rp >= 1, String(t.maxHandAboveHeadTop_rp));
  for (const [f, r] of Object.entries(t.rowsAbove)) assert.ok(r >= 1, `${f} ${r}`);
});

test('fixed (B2-fix-anim): dive leaves the ground (pelvis ≥ 0.3 m above rest; was +0.08 m)', () => {
  assert.ok(M.dive.dive.maxPelvisZ_m - M.dive.dive.restPelvisZ_m >= 0.3);
});

test('fixed (B2-fix-anim): dive end → locomotion moves no tracked point > 4 px per anim frame (was 7.9 px)', () => {
  for (const s of M.segments.filter((g) => g.label.includes('dive'))) assert.ok(s.end.a <= 4, `${s.label} ${s.end.a}`);
});

test('fixed (B2-fix-anim): throw-in entry ≤ 4 px and shot end ≤ 2 px per anim frame (were 6.1 / 3.6 px)', () => {
  for (const s of M.segments.filter((g) => g.label.includes('throwin'))) assert.ok(s.start.a <= 4, `${s.label} ${s.start.a}`);
  for (const s of M.segments.filter((g) => g.label.includes('shot'))) assert.ok(s.end.a <= 2, `${s.label} ${s.end.a}`);
});
