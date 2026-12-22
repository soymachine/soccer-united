// U59 — the animation editor (?scene=poses): match motion, notes, body-shape tweaks.
//  - pose-motion: the roulette clip is drawn with the sim's 360° spin and side_m drift
//    (game/skills.js), the cut / drag-back / stepover / slide travel follows their tuning, the pixel
//    figure steps through the 8 facings with the match hysteresis, the clip rate is the match view's;
//  - pose-notes: notes keep the selected frames / parts / shape; export ↔ import; storage trims images;
//    shape multipliers change a COPY of body-v2.json that still compiles;
//  - browser: the editor boots with the drawer hidden, ▶ plays, the match motion moves and turns the
//    figure (3D root + pixel steps), frames are selected in the drawer and annotated, FORMAS changes
//    the pixel figure, no console errors.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { serve, launchChromium } from './helpers/browser.mjs';
import { motionOf, sampleMotion, pixelSteps, hasMotion, MOTION_CLIPS } from '../src/scenes/pose-motion.js';
import * as N from '../src/scenes/pose-notes.js';
import { compileBodyDef } from '../src/engine/model/body-v2.js';
import fs from 'node:fs';

const { T } = loadData();
const R2D = 180 / Math.PI;

test('match motion: roulette = the sim spin (360°) + side_m along the drift line', () => {
  const K = T.gameplay.skill.roulette;
  for (const [name, sign] of [['skill_roulette', -1], ['skill_roulette_R', 1]]) {
    const m = motionOf(name, { T, speed: 5, face: 0 });
    assert.equal(m.n, Math.round(K.dur_s * 60));
    const turn = (m.face[m.n] - m.face[0]) * R2D;
    assert.ok(Math.abs(Math.abs(turn) - 360) < 2, `${name} turns ${turn}`);
    assert.equal(Math.sign(turn), sign, `${name} spins to its side`);
    // exact side_m along the run turned drift_deg to the spin side
    const d = Math.hypot(m.x[m.n], m.y[m.n]);
    assert.ok(Math.abs(d - K.side_m) < 1e-6, `side ${d}`);
    const ang = Math.atan2(m.y[m.n], m.x[m.n]) * R2D;
    assert.ok(Math.abs(ang - sign * K.drift_deg) < 1e-6, `drift ${ang}`);
    // the facing passes every step (the pixel figure really turns round)
    const steps = new Set(pixelSteps(m, 6));
    assert.equal(steps.size, 8, `${name} pixel steps ${[...steps]}`);
    // the ball stays near his feet (the sole drags it round)
    for (let i = 0; i <= m.n; i++) assert.ok(Math.hypot(m.bx[i] - m.x[i], m.by[i] - m.y[i]) < 1.2, `ball off at ${i}`);
  }
});

test('match motion: cut / drag-back / stepover / knock-on / slide follow their tuning; facing rotates the path', () => {
  const S = T.gameplay.skill, Tk = T.gameplay.tackle;
  const cut = motionOf('skill_cut_R', { T, speed: 5, face: 0 });
  assert.ok(cut.y[cut.n] > 0 && Math.abs(cut.y[cut.n] - S.cut.side_m) < 0.05, `cut lateral ${cut.y[cut.n]}`);
  assert.ok(motionOf('skill_cut', { T, speed: 5, face: 0 }).y[cut.n] < 0, 'the unmirrored cut goes to his left');
  const db = motionOf('skill_dragback', { T, speed: 5, face: 0 });
  assert.ok(Math.abs(Math.abs((db.face[db.n] - db.face[0]) * R2D) - 180) < 1, 'drag-back ends facing back');
  // U60: kind 4 = the elastico: feint to his left (unmirrored), away to his right (+y at face 0) by side_m
  const so = motionOf('skill_elastico', { T, speed: 5, face: 0 });
  assert.ok(so.face.every((f) => Math.abs(f) < 1e-9), 'elastico keeps the facing');
  assert.ok(so.x[so.n] > 0.3, 'elastico keeps moving on');
  assert.ok(Math.abs(so.y[so.n] - S.stepover.side_m) < 0.05, `elastico goes the other way ${so.y[so.n]}`);
  const kMax = Math.round(so.n * S.stepover.feintTo);
  assert.ok(so.by[kMax] - so.y[kMax] < -0.25, `the ball is shown to the feint side first ${so.by[kMax] - so.y[kMax]}`);
  assert.ok(motionOf('skill_elastico_R', { T, speed: 5, face: 0 }).y[so.n] < -0.8, 'the mirror goes to his left');
  const ko = motionOf('skill_knockon', { T, speed: 5, face: 0 });
  assert.ok(ko.bx[ko.n] > ko.x[ko.n], 'knock-on: the ball runs ahead');
  const sl = motionOf('slide', { T, speed: 0, face: 0 });
  assert.equal(sl.n, Math.round((Tk.slideDuration_s + Tk.downTime_s) * 60));
  assert.equal(sl.bx, null);
  // v0 = slideMinV + boost from a standstill; decel over slideDuration (≈ v0·d − a·d²/2), then the floor drift
  const v0 = Tk.slideMinV_mps + Tk.slideBoost_mps, d = Tk.slideDuration_s;
  const slideOnly = v0 * d - Tk.slideDecel_mps2 * d * d / 2;
  assert.ok(sl.x[sl.n] > slideOnly && sl.x[sl.n] < slideOnly + 2.5, `slide ${sl.x[sl.n]} vs ${slideOnly}`);
  // the run direction rotates the whole path
  const r90 = motionOf('skill_roulette_R', { T, speed: 5, face: Math.PI / 2 }), r0 = motionOf('skill_roulette_R', { T, speed: 5, face: 0 });
  assert.ok(Math.abs(r90.x[r90.n] + r0.y[r0.n]) < 1e-6 && Math.abs(r90.y[r90.n] - r0.x[r0.n]) < 1e-6);
  // sampling: clip time at the match view's rate, clamped to the clip
  const s = sampleMotion(r0, r0.dur_s * 2);
  assert.equal(s.i, r0.n); assert.ok(s.clipT <= r0.clipDur_s + 1e-9);
  assert.ok(hasMotion('slide_R') && !hasMotion('run') && Object.keys(MOTION_CLIPS).length === 12);
  assert.equal(motionOf('run', { T }), null);
  // deterministic
  assert.deepEqual(motionOf('skill_cut', { T, speed: 4, face: 1 }), motionOf('skill_cut', { T, speed: 4, face: 1 }));
});

test('notes: frames / parts / shape kept, export ↔ import, storage trims images when full', () => {
  const n = N.makeNote({ clip: 'skill_roulette', frames: [{ yawStep: 2, key: 1, t: 0.08 }, { yawStep: 2, key: 3, t: 0.25 }], parts: ['turn', 'legs', 'nope'], text: 'no se ve el giro', motion: true, shape: { 'part.head': 1.2, 'girth.body': 1 }, png: 'data:image/png;base64,AA', png3d: 'x' });
  assert.deepEqual(n.parts, ['turn', 'legs']);
  assert.deepEqual(n.shape, { 'part.head': 1.2 });
  assert.equal(N.noteTitle(n), 'skill_roulette · k1–k3 (2) · S · partido');
  const text = JSON.stringify(N.notesBundle([n]));
  const back = N.parseNotes(text);
  assert.equal(back.notes.length, 1); assert.equal(back.notes[0].text, 'no se ve el giro');
  assert.equal(N.notesBundle([n], { images: false }).notes[0].png, null);
  assert.throws(() => N.parseNotes('{"format":"x"}'));
  assert.equal(N.mergeNotes([n], [n, { ...n, id: 'other' }]).length, 2);
  // a tiny storage: the second save drops the oldest images first
  const mem = new Map(), storage = { getItem: (k) => mem.get(k) ?? null, setItem(k, v) { if (v.length > 900) throw new Error('QuotaExceededError'); mem.set(k, v); } };
  const big = { ...n, png: 'data:' + 'A'.repeat(500) };
  const r = N.saveNotes(storage, [big, { ...big, id: 'n2' }]);
  assert.ok(r.ok && r.trimmed);
  const loaded = N.loadNotes(storage);
  assert.equal(loaded.length, 2); assert.equal(loaded[0].png, null);
});

test('shape: multipliers change a copy of body-v2.json, which still compiles', () => {
  const json = JSON.parse(fs.readFileSync(new URL('../data/model/body-v2.json', import.meta.url), 'utf8'));
  const before = JSON.stringify(json);
  const mods = { 'part.head': 1.25, 'girth.limb': 1.1, 'stature.leg': 0.9, 'part.boots': 3, junk: 2 };
  assert.deepEqual(N.cleanShape(mods), { 'part.head': 1.25, 'girth.limb': 1.1, 'stature.leg': 0.9, 'part.boots': 1.6 });
  const j = N.applyShape(json, mods);
  assert.equal(JSON.stringify(json), before, 'input untouched');
  const head0 = json.parts.find((p) => p.name === 'head'), head1 = j.parts.find((p) => p.name === 'head');
  assert.ok(Math.abs(head1.r0 - head0.r0 * 1.25) < 1e-3 && Math.abs(j.head.r - json.head.r * 1.25) < 1e-3);
  assert.ok(Math.abs(j.girth.limb - json.girth.limb * 1.1) < 1e-3);
  assert.ok(Math.abs(j.skeleton.stature.leg - json.skeleton.stature.leg * 0.9) < 1e-3);
  assert.ok(compileBodyDef(j).compiled !== undefined || compileBodyDef(j));
  const rep = N.shapeReport(json, mods);
  assert.deepEqual(Object.keys(rep).sort(), ['girth.limb', 'part.boots', 'part.head', 'stature.leg']);
  assert.equal(rep['stature.leg'].to, j.skeleton.stature.leg);
});

test('editor in the browser: drawer, playback, match motion, selection + note, shape', { timeout: 120000 }, async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${srv.url}/index.html?scene=poses&clip=skill_roulette_R`);
    await page.waitForFunction(() => window.__SU && (window.__SU.ready || window.__SU.error), null, { timeout: 30000 });
    await page.evaluate(() => { localStorage.removeItem('su.poseNotes'); localStorage.removeItem('su.poseShape'); });
    let s = await page.evaluate(() => __SU.scene.state());
    assert.equal(s.drawer, false, 'the frames drawer starts hidden');
    assert.equal(await page.locator('#poses-sheet').isVisible(), false);
    assert.equal(s.motion, true, 'the roulette opens with its match motion');
    assert.ok(s.bbox, 'pixel figure drawn');
    // scrub: half-way he has turned ~180° and moved; the pixel figure is drawn at another step
    const m = await page.evaluate(() => __SU.scene.motion());
    assert.ok(Math.abs(m.turn_deg - 360) < 2);
    s = await page.evaluate((d) => __SU.scene.seek(d / 2), m.dur_s);
    assert.ok(Math.hypot(s.root[0], s.root[1]) > 0.5, `moved ${s.root}`);
    assert.notEqual(s.pixStep, 2, 'pixel step changed during the spin');
    const s0 = await page.evaluate(() => __SU.scene.seek(0));
    assert.notDeepEqual(s0.at, s.at, 'the pixel figure travels in its fixed frame');
    // motion off: the clip alone, on the spot
    s = await page.evaluate(() => __SU.scene.setMotion(false));
    assert.equal(s.motion, false); assert.deepEqual(s.root, [0, 0]);
    await page.click('#poses-motion');
    assert.equal((await page.evaluate(() => __SU.scene.state())).motion, true);
    // ▶ plays (main loop frames), ❚❚ pauses
    await page.click('#poses-play');
    await page.waitForFunction(() => __SU.scene.st.mt > 0.1, null, { timeout: 5000 });
    await page.click('#poses-play');
    assert.equal((await page.evaluate(() => __SU.scene.state())).playing, false);
    // slider seeks
    await page.evaluate(() => { const r = document.querySelector('#poses-time'); r.value = String(+r.max * 0.75); r.dispatchEvent(new Event('input')); });
    s = await page.evaluate(() => __SU.scene.state());
    assert.ok(Math.abs(s.mt - m.dur_s * 0.75) < 0.01, `seek ${s.mt}`);
    // drawer: select three frames (Ctrl-click in the DOM + API), annotate them
    await page.click('#poses-frames');
    assert.equal(await page.locator('#poses-sheet').isVisible(), true);
    const cells = await page.evaluate(() => __SU.scene.cells());
    const box = await page.locator('#poses-sheet').boundingBox();
    const c1 = cells.find((c) => c.row === 2 && c.col === 1);
    await page.keyboard.down('Control');
    await page.mouse.click(box.x + c1.x + c1.w / 2, box.y + c1.y + c1.h / 2);
    await page.keyboard.up('Control');
    assert.equal((await page.evaluate(() => __SU.scene.state())).sel, 1);
    await page.evaluate(() => __SU.scene.selectFrames([[2, 2], [2, 3]]));
    await page.click('#poses-tab-notas');
    await page.locator('button[data-part="turn"]').click();
    await page.fill('#poses-note', 'el giro no se aprecia');
    await page.click('#poses-annotate');
    const notes = await page.evaluate(() => JSON.parse(localStorage.getItem('su.poseNotes')));
    assert.equal(notes.length, 1);
    assert.equal(notes[0].clip, 'skill_roulette_R'); assert.equal(notes[0].frames.length, 3);
    assert.deepEqual(notes[0].parts, ['turn']); assert.equal(notes[0].motion, true);
    assert.match(notes[0].png, /^data:image\/png;base64,/); assert.match(notes[0].png3d, /^data:image\/jpeg;base64,/);
    assert.equal(await page.locator('#poses-notes .rep').count(), 1);
    const exp = JSON.parse(await page.evaluate(() => __SU.scene.exportNotes(false)));
    assert.equal(exp.format, 'su-pose-notes/1'); assert.equal(exp.notes.length, 1);
    // FORMAS: a bigger head changes the pixel figure; reset restores it
    const px0 = await page.evaluate(() => document.querySelector('#poses-pix').toDataURL());
    await page.evaluate(() => __SU.scene.setShape({ 'part.head': 1.5 }));
    const px1 = await page.evaluate(() => document.querySelector('#poses-pix').toDataURL());
    assert.notEqual(px1, px0, 'shape change reaches the pixel pass');
    assert.deepEqual((await page.evaluate(() => __SU.scene.state())).shape, { 'part.head': 1.5 });
    await page.evaluate(() => __SU.scene.resetShape());
    assert.equal(await page.evaluate(() => localStorage.getItem('su.poseShape')), '{}');
    assert.deepEqual(errors, []);
    await page.evaluate(() => { localStorage.removeItem('su.poseNotes'); localStorage.removeItem('su.poseShape'); });
    await ctx.close();
  } finally {
    await browser.close();
    await srv.close();
  }
});
