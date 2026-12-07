#!/usr/bin/env node
// charfit-apply.mjs — write a charfit result (tools/qa/charfit.mjs --out fit.json)
// into the tuning files and the ref test poses (B3/sprite-refit; replaces the
// "copy by hand" step):
//
//   node tools/qa/charfit-apply.mjs fit.json [--dry] [--rig]
//
//   shape  → data/tuning/render.json characters.shape   (one-line values, in place;
//            new keys are inserted after the block's _doc line)
//   shadow → data/tuning/render.json shadow.character
//   rig    → only with --rig: data/tuning/anim.json rig.rest (shX/hipX lateral spread,
//            headZ head height; rig.rest_rp), as deltas against the fitter's base 3.2 / 1.3 / 10.4
//   poses  → src/scenes/ref-poses.js REF_POSES (yawStep dropped when it equals the
//            fixture's data/refscene.json yawStep)
// Values are rounded to 4 decimals. The files keep their hand formatting: only
// the touched lines change.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const file = process.argv[2];
if (!file) { console.log(fs.readFileSync(new URL(import.meta.url)).toString().split('\n').slice(1, 16).join('\n')); process.exit(1); }
const dry = process.argv.includes('--dry');
const fit = JSON.parse(fs.readFileSync(file, 'utf8'));
const r4 = (v) => (Array.isArray(v) ? v.map(r4) : typeof v === 'number' ? Math.round(v * 1e4) / 1e4 : v);
const fmt = (v) => (Array.isArray(v) ? `[${v.map(fmt).join(', ')}]` : v && typeof v === 'object' ? JSON.stringify(v) : JSON.stringify(v));

/** Set one-line `"key": value` entries inside the JSON object that opens at `marker` (text edit). */
function setInBlock(text, marker, obj, skip = []) {
  const at = text.indexOf(marker);
  if (at < 0) throw new Error(`block ${marker} not found`);
  // block end: matching brace
  let depth = 0, end = -1;
  for (let i = text.indexOf('{', at); i < text.length; i++) {
    if (text[i] === '{') depth++; else if (text[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  let block = text.slice(at, end);
  const indent = (block.match(/\n(\s+)"/) || [, '  '])[1];
  for (const [k, v0] of Object.entries(obj)) {
    if (k.startsWith('_') || skip.includes(k)) continue;
    const v = r4(v0);
    if (v && typeof v === 'object' && !Array.isArray(v)) {   // nested object (skin, hairLit): set its keys
      const sub = `"${k}": {`;
      if (block.includes(sub)) { const pre = text.slice(0, at), post = text.slice(end); block = setInBlock(block, sub, v); text = pre + block + post; end = at + block.length; continue; }
    }
    const re = new RegExp(`(\\n\\s*"${k}": )([^\\n]*?)(,?)(\\n)`);
    if (re.test(block)) block = block.replace(re, (m, a, b, c, d) => `${a}${fmt(v)}${c}${d}`);
    else {   // insert after the _doc line (or the opening brace)
      const docM = block.match(/\n\s*"_doc": [^\n]*\n/);
      const pos = docM ? block.indexOf(docM[0]) + docM[0].length : block.indexOf('{') + 2;
      block = block.slice(0, pos) + `${indent}"${k}": ${fmt(v)},\n` + block.slice(pos);
    }
    text = text.slice(0, at) + block + text.slice(end); end = at + block.length;
  }
  return text;
}

const out = {};
// render.json: shape + shadow.character
{
  const p = path.join(ROOT, 'data/tuning/render.json');
  let t = fs.readFileSync(p, 'utf8');
  const shape = { ...fit.shape }; delete shape.debugPrim; delete shape.checkSize;
  t = setInBlock(t, '"shape": {', shape);
  if (fit.shadow) t = setInBlock(t, '"character": {', fit.shadow);
  JSON.parse(t);
  out[p] = t;
}
// anim.json: rig rest deltas
if (fit.rig && process.argv.includes('--rig')) {
  const p = path.join(ROOT, 'data/tuning/anim.json');
  let t = fs.readFileSync(p, 'utf8');
  const A = JSON.parse(t), rest = A.rig.rest_rp;
  const dS = fit.rig.shX - 3.2, dH = fit.rig.hipX - 1.3, dZ = fit.rig.headZ - 10.4;
  const set = (j, i, d) => { if (!d) return; const v = rest[j].slice(); v[i] = r4(v[i] + d); t = t.replace(new RegExp(`"${j}": \\[[^\\]]*\\]`), `"${j}": [${v.join(', ')}]`); };
  for (const j of ['shL', 'elL', 'haL']) set(j, 0, -dS); for (const j of ['shR', 'elR', 'haR']) set(j, 0, dS);
  for (const j of ['hipL', 'knL', 'anL']) set(j, 0, -dH); for (const j of ['hipR', 'knR', 'anR']) set(j, 0, dH);
  set('head', rest.head.length - 1, dZ);
  JSON.parse(t);
  out[p] = t;
}
// ref-poses.js
if (fit.poses) {
  const p = path.join(ROOT, 'src/scenes/ref-poses.js');
  let t = fs.readFileSync(p, 'utf8');
  const fx = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/refscene.json'), 'utf8'));
  const lines = Object.entries(fit.poses).map(([o, sp]) => {
    const f = fx.figures.find((x) => String(x.refObj) === o);
    const e = { clip: sp.clip, key: sp.key };
    if (sp.yawStep != null && sp.yawStep !== f?.yawStep) e.yawStep = sp.yawStep;
    if (sp.face != null) e.face = r4(sp.face);
    if (sp.root) e.root = r4(sp.root);
    if (sp.add) e.add = Object.fromEntries(Object.entries(sp.add).map(([j, v]) => [j, r4(v)]).filter(([, v]) => v.some((x) => x !== 0)));
    const body = Object.entries(e).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join(', ');
    return `  ${o}: {${body}},`;
  });
  const a = t.indexOf('export const REF_POSES = {'), b = t.indexOf('\n};', a);
  t = t.slice(0, a) + 'export const REF_POSES = {\n' + lines.join('\n') + t.slice(b);
  out[p] = t;
}
for (const [p, t] of Object.entries(out)) {
  if (dry) console.log(`would write ${path.relative(ROOT, p)} (${t.length} B)`);
  else { fs.writeFileSync(p, t); console.log(`wrote ${path.relative(ROOT, p)}`); }
}
