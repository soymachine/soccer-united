// DEBUG SETTINGS (?debug=true): slider paths exist in T, live overrides + persistence, export
// patch round trip (deepMerge / import), online suspension, sim retune, and
// tools/data/apply-tune.mjs on a temp copy of data/tuning.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTuning, get, deepMerge, TUNING_FILES } from '../src/game/tuning.js';
import {
  DEBUG_PAGES, DEBUG_KEY, PATCH_FORMAT, createDebugTune, allSliderPaths, rowPath, snap, slideDistance,
  validatePatch, flattenPatch, retuneSim, debugEnabled, fmtValue,
} from '../src/game/debug-tune.js';
import { applyTune, parseSpans } from '../tools/data/apply-tune.mjs';
import { createSim } from '../src/game/sim.js';
import { FONT, textWidth } from '../src/engine/render/font.js';
import { FONT3, smallWidth } from '../src/engine/render/font3x5.js';
import { parseParams } from '../src/main.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readRaw = (dir = path.join(ROOT, 'data/tuning')) => Object.fromEntries(TUNING_FILES.map((n) => [n, JSON.parse(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'))]));
const freshT = () => makeTuning(readRaw());
const memStorage = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };
const row = (page, label) => DEBUG_PAGES.find((p) => p.id === page).rows.find((r) => r.label === label);

test('every slider maps to an existing numeric tuning path, defaults inside [min, max], text fits the fonts', () => {
  const T = freshT();
  const paths = allSliderPaths(T);
  assert.ok(paths.length >= 70, `expected many slider paths, got ${paths.length}`);
  for (const p of paths) assert.equal(typeof get(T, p), 'number', p);
  const has5 = (s) => [...s].every((c) => c === ' ' || FONT.has(c) || FONT.has(c.toUpperCase()));
  const has3 = (s) => [...s].every((c) => c === ' ' || FONT3.has(c));
  const ids = new Set();
  for (const pg of DEBUG_PAGES) {
    assert.ok(pg.rows.length <= 14, `${pg.id}: ≤ 14 rows fit the screen`);
    assert.ok(has5(pg.title) && textWidth(pg.title, 2) <= 230, `${pg.id} title`);
    for (const d of pg.rows) {
      const v = d.get ? d.get(T) : get(T, rowPath(d, T));
      assert.ok(v >= d.min && v <= d.max, `${d.label}: default ${v} outside [${d.min}, ${d.max}]`);
      assert.ok(d.step > 0 && d.max > d.min, d.label);
      assert.ok(has5(d.label) && d.label.length <= 19, `label '${d.label}'`);
      assert.ok(has5(d.help || '') && textWidth(d.help || '') <= 296, `help '${d.help}'`);
      assert.ok(has5(fmtValue(d, d.max)) && textWidth(fmtValue(d, d.max)) <= 64, `value text ${d.label}`);
      if (d.path) assert.ok(textWidth(rowPath(d, T)) <= 296, `path ${d.path}`);
      const key = d.path || d.id; assert.ok(!ids.has(key), `duplicate row ${key}`); ids.add(key);
    }
    if (pg.info) { const s = pg.info(T); assert.ok(has3(s) && smallWidth(s) <= 296, `${pg.id} info '${s}'`); }
  }
});

test('set / reset / reset all write T in place and restore the shipped values exactly; values persist', () => {
  const T = freshT(), st = memStorage();
  const dt = createDebugTune(T, { storage: st });
  const run = row('players', 'RUN SPEED BASE'), shot = row('shoot', 'SHOT POWER MAX'), lvl = row('cpu', 'CPU SPEED');
  dt.set(run, 12.537);
  assert.equal(T.gameplay.player.topSpeed_mps, 12.55, 'snapped to the 0.05 grid');
  dt.set(shot, 99);
  assert.equal(T.gameplay.kicks.shot.vxy_mps[1], shot.max, 'clamped');
  dt.set(lvl, 1.07);
  assert.equal(T.ai.levels.normal.cpuSpeedMul, 1.07);
  assert.equal(T.ai.level.cpuSpeedMul, 1.07, 'the resolved level view sees it');
  assert.equal(dt.count, 3);
  // a fresh T + the same storage re-applies the overrides (localStorage su.debugTune)
  const T2 = freshT(), dt2 = createDebugTune(T2, { storage: st });
  assert.equal(T2.gameplay.player.topSpeed_mps, 12.55);
  assert.equal(T2.gameplay.kicks.shot.vxy_mps[1], shot.max);
  assert.equal(dt2.count, 3);
  dt.reset(run);
  assert.equal(T.gameplay.player.topSpeed_mps, 11.05);
  dt.resetAll();
  assert.equal(dt.count, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(T.gameplay)), JSON.parse(JSON.stringify(freshT().gameplay)));
  assert.deepEqual(JSON.parse(JSON.stringify(T.ai.levels)), JSON.parse(JSON.stringify(freshT().ai.levels)));
  // corrupt / stale storage entries are ignored
  st.setItem(DEBUG_KEY, JSON.stringify({ v: 1, values: { 'gameplay.nope.x': 3, 'gameplay.player.topSpeed_mps': 'fast', 'gameplay.ball.gravity_mps2': 14 } }));
  const T3 = freshT(), dt3 = createDebugTune(T3, { storage: st });
  assert.equal(dt3.count, 1); assert.equal(T3.gameplay.ball.gravity_mps2, 14); assert.equal(T3.gameplay.player.topSpeed_mps, 11.05);
});

test('derived rows: SLIDE DISTANCE solves slideBoost, REFEREE scales all three referees', () => {
  const T = freshT(), dt = createDebugTune(T, { storage: memStorage() });
  const sd = row('tackles', 'SLIDE DISTANCE');
  assert.ok(Math.abs(slideDistance(T, 0) - 6.52) < 0.05, `shipped standing slide ${slideDistance(T, 0)}`);
  dt.set(sd, 9);
  assert.ok(Math.abs(slideDistance(T, 0) - 9) < 0.05, `slide ${slideDistance(T, 0)}`);
  assert.ok(T.gameplay.tackle.slideBoost_mps > 5);
  assert.ok(dt.changed(sd));
  dt.reset(sd);
  assert.equal(T.gameplay.tackle.slideBoost_mps, 5);
  const ref = row('tackles', 'REFEREE STRICTNESS');
  dt.set(ref, 1.5);
  assert.deepEqual(T.gameplay.tackle.refereeMul, [1.05, 1.5, 1.95]);
  dt.reset(ref);
  assert.deepEqual(T.gameplay.tackle.refereeMul, [0.7, 1, 1.3]);
  assert.equal(dt.count, 0);
});

test('export patch: only changed values, nested by file, arrays whole; deepMerge (SU_TUNE_PATCH) and import reproduce it', () => {
  const T = freshT(), dt = createDebugTune(T, { storage: memStorage(), now: () => new Date('2026-12-10T12:00:00Z') });
  dt.set(row('players', 'RUN SPEED BASE'), 12.5);
  dt.set(row('shoot', 'SHOT POWER MIN'), 26);
  dt.set(row('keepers', 'REACTION (LEVEL)'), 0.2);
  dt.set(row('match', 'HALF LENGTH'), 300);
  const p = dt.buildPatch({ speed: 1, gravity: 1.2, drag: 1, friction: 1, bounce: 1, curl: 1 });
  assert.equal(p.format, PATCH_FORMAT); assert.equal(p.version, 1); assert.equal(p.date, '2026-12-10T12:00:00.000Z'); assert.equal(p.changes, 4);
  assert.deepEqual(p.gameplay.kicks.shot, { vxy_mps: [26, 34] }, 'array written whole, nothing else of shot');
  assert.deepEqual(p.gameplay.player, { topSpeed_mps: 12.5 });
  assert.deepEqual(p.ai, { levels: { normal: { keeperReaction_s: 0.2 } } });
  assert.deepEqual(p.ballOpts, { gravity: 1.2 }, 'only non-default ball multipliers');
  assert.equal(p._changes.length, 4);
  assert.ok(validatePatch(p, T).ok);
  // SU_TUNE_PATCH semantics: deepMerge of the tuning parts on a fresh raw gives the same values
  const raw = readRaw();
  deepMerge(raw, { gameplay: p.gameplay, ai: p.ai });
  const T2 = makeTuning(raw);
  for (const [path] of dt.over) assert.equal(get(T2, path), get(T, path), path);
  // import into a fresh model
  const T3 = freshT(), dt3 = createDebugTune(T3, { storage: memStorage() });
  const r = dt3.importPatch(JSON.stringify(p));
  assert.equal(r.skipped.length, 0); assert.deepEqual(r.ballOpts, { gravity: 1.2 });
  assert.deepEqual([...dt3.over.entries()].sort(), [...dt.over.entries()].sort());
  // nothing changed → an empty patch
  dt.resetAll();
  const e = dt.buildPatch();
  assert.equal(e.changes, 0); assert.equal(e.gameplay, undefined); assert.equal(e.ballOpts, undefined);
});

test('validatePatch rejects unknown files, missing / doc / non-numeric paths', () => {
  const T = freshT();
  assert.ok(!validatePatch({ physics: { a: 1 } }, T).ok);
  assert.ok(!validatePatch({ gameplay: { player: { nope_mps: 1 } } }, T).ok);
  assert.ok(!validatePatch({ gameplay: { player: { topSpeed_mps: 'x' } } }, T).ok);
  assert.ok(!validatePatch({ gameplay: { ball: { aimedLoft: 1 } } }, T).ok, 'string leaf');
  assert.ok(!validatePatch({ format: 'other' }, T).ok);
  assert.ok(!validatePatch([], T).ok);
  assert.deepEqual(flattenPatch({ gameplay: { _doc: 'x', player: { topSpeed_mps: 9 } }, date: 'd' }), [['gameplay.player.topSpeed_mps', 9]]);
  assert.ok(validatePatch({ gameplay: { player: { topSpeed_mps: 9 } } }, T).ok, 'a bare nested patch is fine');
});

test('online suspension: T back to the shipped values, overrides return offline', () => {
  const T = freshT(), dt = createDebugTune(T, { storage: memStorage() });
  dt.set(row('players', 'RUN SPEED BASE'), 13);
  dt.suspend(true);
  assert.equal(T.gameplay.player.topSpeed_mps, 11.05);
  assert.equal(dt.set(row('players', 'RUN SPEED BASE'), 14), false, 'locked while suspended');
  assert.equal(dt.value(row('players', 'RUN SPEED BASE')), 11.05);
  dt.suspend(false);
  assert.equal(T.gameplay.player.topSpeed_mps, 13);
});

test('retuneSim refreshes a running sim context (ball params, mover params, AI view)', () => {
  const T = freshT(), dt = createDebugTune(T, { storage: memStorage() });
  const ctx = createSim(T);
  assert.equal(ctx.BP.g, 13);
  dt.set(row('ball', 'GRAVITY'), 15);
  ctx.mpKey.fill(3); ctx.aiSrc = T.ai;
  retuneSim(ctx);
  assert.equal(ctx.BP.g, 15);
  assert.ok(ctx.mpKey.every((k) => k === -1), 'mover params rebuilt next tick');
  assert.equal(ctx.aiSrc, null);
});

test('?debug flag: true / 1 / bare enable, absent / 0 / false do not', () => {
  for (const s of ['?debug=true', '?debug=1', '?debug']) assert.equal(debugEnabled(parseParams(s)), true, s);
  for (const s of ['', '?debug=0', '?debug=false', '?seed=1']) assert.equal(debugEnabled(parseParams(s)), false, s);
  // the scene builds the debug screen only with the flag: no import, no overrides otherwise
  const src = fs.readFileSync(path.join(ROOT, 'src/scenes/game.js'), 'utf8');
  assert.match(src, /if \(params\.debug\) env\.debugTune = \(await import\('\.\.\/game\/view\/debug-menu\.js'\)\)/);
  assert.ok(!/from '\.\.\/game\/(view\/debug-menu|debug-tune)\.js'/.test(src), 'no static import of the debug modules');
});

test('apply-tune.mjs writes an export into a temp copy of data/tuning, keeping layout and _doc keys', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'su-tune-'));
  try {
    for (const n of TUNING_FILES) fs.copyFileSync(path.join(ROOT, 'data/tuning', `${n}.json`), path.join(dir, `${n}.json`));
    const before = Object.fromEntries(TUNING_FILES.map((n) => [n, fs.readFileSync(path.join(dir, `${n}.json`), 'utf8')]));
    const T = freshT(), dt = createDebugTune(T, { storage: memStorage() });
    dt.set(row('players', 'RUN SPEED BASE'), 12.5);
    dt.set(row('shoot', 'SHOT POWER MAX'), 38);
    dt.set(row('tackles', 'REFEREE STRICTNESS'), 1.2);
    dt.set(row('cpu', 'CPU SPEED'), 1.05);
    dt.set(row('ball', 'AIR DRAG'), 0.0095);
    const patch = dt.buildPatch({ speed: 1.1, gravity: 1, drag: 1, friction: 1.5, bounce: 1, curl: 1 });
    const pf = path.join(dir, 'patch.json');
    fs.writeFileSync(pf, JSON.stringify(patch, null, 2));
    // --dry: prints, writes nothing
    const dry = spawnSync(process.execPath, [path.join(ROOT, 'tools/data/apply-tune.mjs'), pf, '--dry', '--dir', dir], { encoding: 'utf8' });
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /would set gameplay\.player\.topSpeed_mps: 11\.05 -> 12\.5/);
    assert.match(dry.stdout, /ballOpts\.speed x1\.1/);
    for (const n of TUNING_FILES) assert.equal(fs.readFileSync(path.join(dir, `${n}.json`), 'utf8'), before[n], `${n} untouched by --dry`);
    // real run
    const run = spawnSync(process.execPath, [path.join(ROOT, 'tools/data/apply-tune.mjs'), pf, '--dir', dir], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    const after = readRaw(dir), Ta = makeTuning(after);
    for (const [p, v] of dt.over) assert.equal(get(Ta, p), v, p);
    assert.equal(after.gameplay.ball.rollLinear_hz, 0.495, 'friction x1.5 folded');
    assert.equal(after.gameplay.ball.rollConst_mps2, 1.275);
    assert.equal(after.gameplay.ball.gravity_mps2, 13, 'x1 multipliers change nothing');
    assert.equal(after.gameplay._doc, readRaw().gameplay._doc);
    // only number tokens changed: same line count, the changed lines are the ones holding the values
    for (const n of TUNING_FILES) {
      const a = before[n].split('\n'), b = fs.readFileSync(path.join(dir, `${n}.json`), 'utf8').split('\n');
      assert.equal(b.length, a.length, `${n}: line count kept`);
      const diff = a.filter((l, i) => l !== b[i]).length;
      assert.ok(diff <= 6, `${n}: ${diff} lines changed`);
      if (n === 'camera' || n === 'render' || n === 'anim') assert.equal(diff, 0, `${n} untouched`);
    }
    // applying again changes nothing
    const again = applyTune(patch, { dir, write: false, foldBallOpts: false });
    assert.deepEqual(again.errors, []); assert.equal(again.changes.length, 0);
    // an invalid patch exits 1 and writes nothing
    fs.writeFileSync(pf, JSON.stringify({ format: PATCH_FORMAT, gameplay: { player: { warpSpeed: 3 } } }));
    const bad = spawnSync(process.execPath, [path.join(ROOT, 'tools/data/apply-tune.mjs'), pf, '--dir', dir], { encoding: 'utf8' });
    assert.equal(bad.status, 1); assert.match(bad.stderr, /warpSpeed/);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('parseSpans locates every value of the real tuning files', () => {
  for (const n of TUNING_FILES) {
    const text = fs.readFileSync(path.join(ROOT, 'data/tuning', `${n}.json`), 'utf8');
    const { root, spans } = parseSpans(text);
    assert.deepEqual(root, JSON.parse(text));
    for (const [k, s] of spans) if (typeof s.value === 'number') assert.equal(Number(text.slice(s.start, s.end)), s.value, `${n} ${k}`);
  }
  assert.equal(snap({ min: 0, max: 1, step: 0.05 }, 0.333), 0.35);
});
