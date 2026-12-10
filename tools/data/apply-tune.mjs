#!/usr/bin/env node
// apply-tune.mjs — write a DEBUG SETTINGS export (`?debug=true` → DEBUG → EXPORT) into
// data/tuning/*.json. The exported values become the shipped tuning.
//
//   node tools/data/apply-tune.mjs <patch.json> [--dry] [--dir data/tuning] [--env] [--no-fold-ball]
//     --dry           print the changes, write nothing
//     --dir <dir>     tuning directory (default data/tuning next to this repo; tests use a temp copy)
//     --env           also print the patch as an SU_TUNE_PATCH='…' line (tools/qa A/B runs)
//     --no-fold-ball  ignore "ballOpts" (BALL PHYSICS multipliers) instead of folding them in
//
// Patch format (src/game/debug-tune.js): { format: 'soccer-united-tune', version, date, changes,
// _changes, <file>: { nested path: number | number[] }, ballOpts? }. Every leaf must be an
// existing number of that file (array elements by index); '_' keys and meta keys are ignored.
// Edits are made IN THE TEXT (only the number tokens change), so the files keep their layout,
// one-line objects and `_doc` keys. ballOpts are folded exactly: gravity × → ball.gravity_mps2,
// drag × → ball.airDrag, friction × → ball.rollLinear_hz and ball.rollConst_mps2, bounce × →
// ball.bounceZ (capped 0.95 like makeBallParams), curl × → ball.curlAccel_mps2; speed × (every
// kick) has no single key and is reported, not written.
// Exit codes: 0 ok, 1 invalid patch / IO error, 2 usage.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TUNING_FILES, get } from '../../src/game/tuning.js';
import { validatePatch, flattenPatch, META_KEYS, PATCH_FORMAT } from '../../src/game/debug-tune.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/**
 * Parse JSON text keeping the source span of every value: Map(JSON.stringify(pathArray) →
 * { start, end, value }). Strict JSON (the tuning files are plain JSON).
 */
export function parseSpans(text) {
  const spans = new Map();
  let i = 0;
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const fail = (m) => { throw new Error(`JSON parse error at ${i}: ${m}`); };
  function str() {
    const s = i; i++;
    while (i < text.length && text[i] !== '"') i += text[i] === '\\' ? 2 : 1;
    if (text[i] !== '"') fail('unterminated string');
    i++;
    return JSON.parse(text.slice(s, i));
  }
  function value(p) {
    ws();
    const start = i, c = text[i];
    let v;
    if (c === '{') {
      i++; v = {}; ws();
      if (text[i] === '}') i++;
      else for (;;) {
        ws(); if (text[i] !== '"') fail('key expected');
        const k = str(); ws(); if (text[i] !== ':') fail("':' expected"); i++;
        v[k] = value([...p, k]); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; break; }
        fail("',' or '}' expected");
      }
    } else if (c === '[') {
      i++; v = []; ws();
      if (text[i] === ']') i++;
      else for (let n = 0; ; n++) {
        v.push(value([...p, String(n)])); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; break; }
        fail("',' or ']' expected");
      }
    } else if (c === '"') v = str();
    else {
      const m = /^(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/.exec(text.slice(i, i + 40));
      if (!m) fail('value expected');
      i += m[0].length; v = JSON.parse(m[0]);
    }
    spans.set(JSON.stringify(p), { start, end: i, value: v });
    return v;
  }
  const root = value([]); ws();
  if (i !== text.length) fail('trailing characters');
  return { root, spans };
}

/** JSON number text for v (no float noise: 12 significant digits). */
export function numText(v) {
  const r = Number(v.toPrecision(12));
  return Object.is(r, -0) ? '0' : String(r);
}

/** Fold BALL PHYSICS multipliers into gameplay.ball leaves → { leaves: [[path, v]], notes: [] }. */
export function foldBall(ballOpts, gameplay, patched) {
  const leaves = [], notes = [];
  const cur = (k) => patched.get(`gameplay.ball.${k}`) ?? gameplay.ball[k];
  const r = (v) => Number(v.toPrecision(6));
  const mul = (k, m) => leaves.push([`gameplay.ball.${k}`, r(cur(k) * m)]);
  for (const [k, m] of Object.entries(ballOpts || {})) {
    if (typeof m !== 'number' || !Number.isFinite(m) || m === 1) continue;
    if (k === 'gravity') mul('gravity_mps2', m);
    else if (k === 'drag') mul('airDrag', m);
    else if (k === 'friction') { mul('rollLinear_hz', m); mul('rollConst_mps2', m); }
    else if (k === 'bounce') leaves.push(['gameplay.ball.bounceZ', r(Math.min(0.95, cur('bounceZ') * m))]);
    else if (k === 'curl') mul('curlAccel_mps2', m);
    else if (k === 'speed') notes.push(`ballOpts.speed x${m}: multiplies every kick's speed; no single tuning key, NOT written (set the kick tables by hand or keep it as the BALL PHYSICS option)`);
    else notes.push(`ballOpts.${k}: unknown, ignored`);
  }
  return { leaves, notes };
}

/**
 * Apply a patch object to the tuning files in dir. Returns { changes: [{ file, path, from, to }],
 * notes, errors, texts: { file: newText } }. Writes only when write = true and there are no errors.
 */
export function applyTune(patch, { dir = path.join(ROOT, 'data/tuning'), write = false, foldBallOpts = true } = {}) {
  const texts = {}, parsed = {};
  for (const n of TUNING_FILES) {
    const f = path.join(dir, `${n}.json`);
    texts[n] = fs.readFileSync(f, 'utf8');
    parsed[n] = parseSpans(texts[n]);
  }
  const T = Object.fromEntries(TUNING_FILES.map((n) => [n, parsed[n].root]));
  const { errors, leaves } = validatePatch(patch, T);
  const notes = [];
  if (patch && patch.format === undefined) notes.push(`no "format" key: treated as a bare nested patch (${PATCH_FORMAT} expected from the game)`);
  const want = new Map(leaves);
  if (foldBallOpts && patch?.ballOpts && typeof patch.ballOpts === 'object') {
    const fb = foldBall(patch.ballOpts, T.gameplay, want);
    for (const [p, v] of fb.leaves) want.set(p, v);
    notes.push(...fb.notes);
    if (fb.leaves.length) notes.push('ballOpts folded into gameplay.ball: reset OPTIONS > BALL PHYSICS to x1.00 in the browser, or they apply twice');
  } else if (patch?.ballOpts) notes.push('ballOpts ignored (--no-fold-ball)');
  const changes = [];
  if (errors.length) return { changes, notes, errors, texts };
  const edits = Object.fromEntries(TUNING_FILES.map((n) => [n, []]));
  for (const [p, v] of want) {
    const [file, ...rest] = p.split('.');
    const sp = parsed[file].spans.get(JSON.stringify(rest));
    if (!sp || typeof sp.value !== 'number') { errors.push(`${p}: not found in ${file}.json`); continue; }
    if (sp.value === v) continue;
    edits[file].push({ start: sp.start, end: sp.end, text: numText(v) });
    changes.push({ file, path: p, from: sp.value, to: Number(numText(v)) });
  }
  if (errors.length) return { changes, notes, errors, texts };
  const out = {};
  for (const n of TUNING_FILES) {
    let t = texts[n];
    for (const e of edits[n].sort((a, b) => b.start - a.start)) t = t.slice(0, e.start) + e.text + t.slice(e.end);
    out[n] = t;
    // sanity: still valid JSON and the values landed where intended
    const chk = JSON.parse(t);
    for (const c of changes) if (c.file === n && get({ [n]: chk }, c.path) !== c.to) errors.push(`${c.path}: write check failed`);
  }
  if (!errors.length && write) for (const n of TUNING_FILES) if (out[n] !== texts[n]) fs.writeFileSync(path.join(dir, `${n}.json`), out[n]);
  return { changes, notes, errors, texts: out };
}

/** The SU_TUNE_PATCH form of a patch (only the tuning files; tools/qa deep-merge it). */
export function envPatch(patch) {
  const o = {};
  for (const k of Object.keys(patch || {})) if (!k.startsWith('_') && !META_KEYS.has(k) && TUNING_FILES.includes(k)) o[k] = patch[k];
  return JSON.stringify(o);
}

function main(argv) {
  const args = argv.slice(2);
  const flag = (f) => { const i = args.indexOf(f); if (i >= 0) { args.splice(i, 1); return true; } return false; };
  const opt = (f) => { const i = args.indexOf(f); if (i >= 0) { const v = args[i + 1]; args.splice(i, 2); return v; } return null; };
  const dry = flag('--dry'), env = flag('--env'), noFold = flag('--no-fold-ball');
  const dir = opt('--dir');
  if (args.length !== 1 || args[0].startsWith('--')) {
    console.error('usage: node tools/data/apply-tune.mjs <patch.json> [--dry] [--dir data/tuning] [--env] [--no-fold-ball]');
    return 2;
  }
  let patch;
  try { patch = JSON.parse(fs.readFileSync(args[0], 'utf8')); } catch (e) { console.error(`apply-tune: cannot read ${args[0]}: ${e.message}`); return 1; }
  let r;
  try { r = applyTune(patch, { dir: dir ? path.resolve(dir) : undefined, write: !dry, foldBallOpts: !noFold }); } catch (e) { console.error(`apply-tune: ${e.message}`); return 1; }
  for (const n of r.notes) console.log(`note: ${n}`);
  if (r.errors.length) { for (const e of r.errors) console.error(`error: ${e}`); console.error('apply-tune: nothing written'); return 1; }
  if (patch.date) console.log(`patch from ${patch.date} (${flattenPatch(patch).length} numbers in it)`);
  for (const c of r.changes) console.log(`${dry ? 'would set' : 'set'} ${c.path}: ${c.from} -> ${c.to}`);
  console.log(r.changes.length ? `${r.changes.length} value${r.changes.length === 1 ? '' : 's'} ${dry ? 'would change (dry run, nothing written)' : 'written'}` : 'no changes (already the shipped values)');
  if (env) console.log(`SU_TUNE_PATCH='${envPatch(patch)}'`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv);
