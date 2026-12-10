// POSE INSPECTOR model (src/scenes/pose-inspector.js; scene src/scenes/poses.js):
//  - every clip × key × facing poses deterministically, joints finite; the stored joints are what
//    game/view/characters.js pose() writes into a CharacterDraw (same animator path);
//  - facing: stepOfAngle / resolveStep agree with the character view's resolveFace (hysteresis);
//  - reports: make → export bundle → JSON → import round trip; re-posing a report gives the same
//    joints (reproducible); junk is rejected; merge dedupes by id; localStorage save / load with
//    quota trimming;
//  - captures: captureFigures snapshots a view's draws (RGB ramps, joints, anim), rotateFigure
//    turns a figure exactly like posing it at the other facing; saveCapture keeps the newest N.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ROOT } from './helpers/browser.mjs';
import { makeTuning, TUNING_FILES } from '../src/game/tuning.js';
import { setProfile, profileFromTuning, PLAYER_SCALE } from '../src/game/pitch.js';
import { createClipLibrary, CLIP_NAMES } from '../src/engine/anim/clip.js';
import { createAnimator } from '../src/engine/anim/animator.js';
import { createPalette } from '../src/engine/render/palette.js';
import { createCharacterView } from '../src/game/view/characters.js';
import * as M from '../src/scenes/pose-inspector.js';

const read = (p) => JSON.parse(fs.readFileSync(`${ROOT}/${p}`, 'utf8'));
const T = makeTuning(Object.fromEntries(TUNING_FILES.map((f) => [f, read(`data/tuning/${f}.json`)])));
setProfile(profileFromTuning(T, false));     // the game's profile (players × playerScale)
const lib = createClipLibrary(Object.fromEntries(CLIP_NAMES.map((n) => [n, read(`data/anim/${n}.json`)])));
const env = { lib, T };
const teams = read('data/teams.json');

function memStorage(limit = Infinity) {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { if (String(v).length > limit) { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; } m.set(k, String(v)); },
    removeItem: (k) => m.delete(k), size: (k) => (m.get(k) || '').length,
  };
}

test('every clip × key × facing poses deterministically (finite joints, figure above ground)', () => {
  assert.ok(PLAYER_SCALE > 1, 'game profile');
  const names = M.clipNames(lib, CLIP_NAMES);
  assert.ok(names.length >= 19 && names[0] === 'loco' && names.includes('dive_R') && names.includes('throwin'));
  let n = 0;
  for (const clip of names) {
    const tl = M.clipTimeline(lib, clip, 5);
    for (let k = 0; k < tl.nKeys; k++) for (let s = 0; s < 8; s++) {
      const spec = { clip, ...M.atKey(tl, k), speed: 5, yawStep: s };
      const a = M.poseSpec(spec, env), b = M.poseSpec(spec, env);
      assert.equal(a.key, k, `${clip} key`);
      assert.equal(a.yawStep, s);
      assert.equal(M.jointsDiff(a.joints, b.joints), 0, `${clip} k${k} s${s} deterministic`);
      for (const v of a.joints) assert.ok(Number.isFinite(v));
      const headZ = a.joints[3 * 3 + 2];
      assert.ok(headZ > 0.2 && headZ < 3.5, `${clip} k${k}: head z ${headZ}`);
      n++;
    }
  }
  assert.ok(n > 1000);
});

test('the stored joints are what the character view draws (same animator + cv.pose path)', () => {
  const cv = createCharacterView({ T, palette: createPalette(T.render.palette) });
  for (const [clip, k, s] of [['run', 3, 5], ['shot', 5, 1], ['idle', 2, 6], ['slide', 4, 3]]) {
    const tl = M.clipTimeline(lib, clip, 5);
    const spec = M.normalizeSpec({ clip, ...M.atKey(tl, k), speed: 5, yawStep: s, ball: false }, lib);
    const p = M.poseSpec(spec, env);
    // the scene path written out by hand: animator at that clip time, cv.pose with the drawn facing
    const an = createAnimator({ lib, T, blend: M.LOCO_CLIPS.includes(clip) ? [[clip, 0]] : null, tuning: { footPlant: false } });
    const face = cv.stepAngle(s);
    if (M.LOCO_CLIPS.includes(clip)) { an.state.phase = spec.phase; an.state.idlePhase = spec.phase; an.state.blendSpeed = clip === 'idle' ? 0 : 5; }
    else { an.play(clip, { fade: false }); an.state.action.t = spec.t; an.state.action.holdEnd = true; }
    an.update(0, { speed: M.LOCO_CLIPS.includes(clip) && clip !== 'idle' ? 5 : 0, face, x: 0, y: 0, accel: 0, heightClass: 1 });
    const d = cv.createDraw(0);
    cv.pose(d, { x: 0, y: 0, face, faceResolved: true, pose: an.pose });
    assert.ok(M.jointsDiff(d.joints, p.joints) < 1e-6, `${clip}: ${M.jointsDiff(d.joints, p.joints)}`);
    assert.ok(M.jointsDiff(d.axes, p.axes) < 1e-6);
  }
});

test('facing: steps, hysteresis = the character view resolveFace', () => {
  assert.equal(M.stepOfAngle(0), 0); assert.equal(M.stepOfAngle(90), 2); assert.equal(M.stepOfAngle(-45), 7); assert.equal(M.stepOfAngle(337), 7); assert.equal(M.stepOfAngle(340), 0);
  assert.equal(M.angleOfStep(5), 225);
  const cv = createCharacterView({ T, palette: createPalette(T.render.palette) });
  const hyst = T.render.characters.facingHysteresis_deg;
  const d = cv.createDraw(0);
  let prev = 2; d.yawStep = 2;
  // sweep up and down through every boundary: identical drawn steps
  const seq = [];
  for (let a = 90; a <= 450; a += 1) seq.push(a);
  for (let a = 450; a >= -90; a -= 1) seq.push(a);
  for (const a of seq) {
    cv.resolveFace(d, a * Math.PI / 180, true);
    prev = M.resolveStep(M.wrapDeg(a), prev, hyst);
    assert.equal(prev, d.yawStep, `angle ${a}`);
  }
  // inside the hysteresis band the previous step is kept, beyond it the nearest step wins
  assert.equal(M.resolveStep(22.5 + hyst - 1, 0, hyst), 0);
  assert.equal(M.resolveStep(22.5 + hyst + 1, 0, hyst), 1);
  // RAW spec: drawn at the exact angle
  const raw = M.poseSpec({ clip: 'idle', quantize: 'raw', angle_deg: 100 }, env);
  assert.ok(Math.abs(raw.face - 100 * Math.PI / 180) < 1e-12);
  assert.equal(raw.yawStep, 2);
});

test('reports: export → import round trip; re-posing reproduces the joints', () => {
  const reps = [];
  const cases = [
    { clip: 'run', k: 3, yawStep: 5, speed: 6 },
    { clip: 'shot', k: 5, yawStep: 1, ik: true, ball: true },
    { clip: 'dive_R', k: 4, yawStep: 6, team: 'ARG', kit: 'gk' },
    { clip: 'loco', k: 2, yawStep: 3, speed: 2.1, look: { skin: 3, hairColor: 'blond', hairStyle: 'afro', height: 2 } },
    { clip: 'idle', k: 1, quantize: 'raw', angle_deg: 112 },
  ];
  for (const c of cases) {
    const tl = M.clipTimeline(lib, c.clip, c.speed ?? 5);
    const spec = M.normalizeSpec({ ...c, ...M.atKey(tl, c.k) }, lib);
    const posed = M.poseSpec(spec, env);
    const r = M.makeReport({ spec, posed, note: `case ${c.clip} ✓ "quoted"`, png: 'data:image/png;base64,AAAA', team: spec.team || 'BRA' });
    // the requested fields
    for (const k of ['clip', 't', 'frameKey', 'yawStep', 'angle_deg', 'speed', 'team', 'kit', 'look', 'ik', 'note', 'joints']) assert.ok(k in r, `report has ${k}`);
    assert.equal(r.frameKey, c.k);
    assert.equal(r.joints.length, 54);
    reps.push(r);
  }
  assert.equal(new Set(reps.map((r) => r.id)).size, reps.length, 'unique ids');
  const text = JSON.stringify(M.exportBundle(reps));
  const back = M.parseImport(text);
  assert.equal(back.kind, 'reports');
  assert.equal(back.skipped, 0);
  assert.deepEqual(back.reports, JSON.parse(JSON.stringify(reps)));
  for (const r of back.reports) {
    const chk = M.checkReport(r, env);
    assert.ok(chk.ok, `${r.clip}: re-posed within ${chk.maxErr_m}`);
    // and directly: the spec alone re-poses to the stored joints (≤ 1e-6 m rounding)
    assert.ok(M.jointsDiff(Array.from(M.poseSpec(r.spec, env).joints), r.joints) <= 1e-6);
  }
  // a tampered report is detected
  const bad = JSON.parse(JSON.stringify(back.reports[0])); bad.joints[11] += 0.01;
  assert.equal(M.checkReport(bad, env).ok, false);
  // single report / array forms; images-off export
  assert.equal(M.parseImport(JSON.stringify(reps[0])).reports.length, 1);
  assert.equal(M.parseImport(JSON.stringify(reps)).reports.length, reps.length);
  assert.equal(M.exportBundle(reps, { images: false }).reports[0].png, null);
  // junk
  assert.throws(() => M.parseImport('{oops'), /JSON/);
  assert.throws(() => M.parseImport('{"format":"other"}'), /not a pose report/);
  const mixed = M.parseImport(JSON.stringify({ format: M.REPORT_FORMAT, reports: [reps[0], { id: 'x' }, null] }));
  assert.equal(mixed.reports.length, 1); assert.equal(mixed.skipped, 2);
  // merge: same id replaced, new appended
  const ed = { ...reps[1], note: 'edited' };
  const merged = M.mergeReports(reps.slice(0, 2), [ed, reps[4]]);
  assert.equal(merged.length, 3); assert.equal(merged[1].note, 'edited');
  assert.match(M.reportTitle(reps[0]), /^run k3 .* NW\(5\)/);
});

test('reports in localStorage: save / load, quota trims the images first', () => {
  const tl = M.clipTimeline(lib, 'run', 5);
  const spec = M.normalizeSpec({ clip: 'run', ...M.atKey(tl, 1), yawStep: 4 }, lib);
  const big = 'data:image/png;base64,' + 'A'.repeat(4000);
  const reps = [0, 1, 2].map((i) => M.makeReport({ spec, posed: M.poseSpec(spec, env), note: `n${i}`, png: big, png3d: big }));
  const s1 = memStorage();
  assert.deepEqual(M.saveReports(s1, reps), { ok: true, trimmed: 0 });
  assert.deepEqual(M.loadReports(s1), JSON.parse(JSON.stringify(reps)));
  const s2 = memStorage(20000);           // too small for the images
  const r2 = M.saveReports(s2, reps);
  assert.ok(r2.ok && r2.trimmed >= 1);
  assert.equal(M.loadReports(s2).length, 3);
  assert.equal(M.loadReports(s2)[0].png3d, null);
  assert.equal(M.saveReports(memStorage(100), reps).ok, false);
  assert.deepEqual(M.loadReports(memStorage()), []);
  const s3 = memStorage(); s3.setItem(M.REPORTS_KEY, 'garbage'); assert.deepEqual(M.loadReports(s3), []);
});

test('captures: snapshot of a view, rotateFigure = posing at another facing, newest N kept', () => {
  const palette = createPalette(T.render.palette);
  const cv = createCharacterView({ T, palette });
  const team = teams.teams.find((t) => t.code === 'BRA');
  const kit = cv.kitRamps(team.kits.home, 'BRA:home');
  const d = cv.createDraw(0);
  Object.assign(d.ramps, kit, { skin: cv.skinRamp(2), hair: cv.hairRamp('blond'), glove: cv.skinRamp(2) });
  d.pattern = kit.pattern; d.look.hairStyle = 'afro';
  const spec = M.normalizeSpec({ clip: 'run', phase: 0.375, yawStep: 2, ball: false }, lib);
  const p = M.poseSpec(spec, env);
  d.joints.set(p.joints); d.axes.set(p.axes); d.yawStep = 2; d.face = p.face;
  d.rootPx[0] = 500; d.rootPx[1] = 400;
  const far = cv.createDraw(1); far.rootPx[0] = 5000; far.rootPx[1] = 400; Object.assign(far.ramps, d.ramps);
  const view = { camPx: [400, 300], characters: [d, far] };
  const cap = M.captureFigures({ view, palette, frame: [320, 256], now: new Date('2026-12-10T10:00:00Z') });
  assert.equal(cap.format, M.CAPTURE_FORMAT);
  assert.equal(cap.figures.length, 1, 'off-screen figure left out');
  const f = cap.figures[0];
  assert.deepEqual(f.screen, [100, 100]);
  assert.equal(f.yawStep, 2); assert.equal(f.look.hairStyle, 'afro');
  assert.deepEqual(f.ramps.skin[0], [192, 96, 32], 'skin tone 2 lit colour');
  assert.equal(f.ramps.shirt.length, 4);
  assert.ok(M.jointsDiff(f.joints, Array.from(p.joints)) <= 1e-6);
  // turning the captured figure to step 5 = posing the same clip time at step 5
  const p5 = M.poseSpec({ ...spec, yawStep: 5 }, env);
  const rot = M.rotateFigure(f.joints, f.axes, f.face, 5 * Math.PI / 4);
  assert.ok(M.jointsDiff(rot.joints, p5.joints) < 2e-5, `rotated ${M.jointsDiff(rot.joints, p5.joints)}`);
  assert.ok(M.jointsDiff(rot.axes, p5.axes) < 2e-5);
  // a capture is importable, and a report from a captured figure keeps its joints
  const imp = M.parseImport(JSON.stringify(cap));
  assert.equal(imp.kind, 'capture'); assert.equal(imp.capture.figures.length, 1);
  const rep = M.makeReport({ figure: f, capture: cap, note: 'arm' });
  assert.equal(rep.source, 'capture'); assert.equal(rep.yawStep, 2);
  assert.ok(M.validReport(JSON.parse(JSON.stringify(rep))));
  assert.ok(M.checkReport(rep, env).ok);
  // saved captures: newest first, at most MAX_CAPTURES
  const st = memStorage();
  for (let i = 0; i < M.MAX_CAPTURES + 2; i++) assert.ok(M.saveCapture(st, { ...cap, id: `c${i}` }).ok);
  const list = M.loadCaptures(st);
  assert.equal(list.length, M.MAX_CAPTURES);
  assert.equal(list[0].id, `c${M.MAX_CAPTURES + 1}`);
});
