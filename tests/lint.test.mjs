// Determinism lint (SYNTHESIS §9 risk 9): the sim code must not call
// non-deterministic or unspecified-precision functions. Scans src/game,
// src/engine/physics and src/engine/math (dmath itself must be clean) for
// Math.sin/cos/tan/asin/acos/atan/atan2/sinh/cosh/tanh/exp/expm1/log*/pow/
// hypot/cbrt/random and the ** operator. Comments are stripped first; a line
// can opt out with `// lint-allow: <reason>` (use for presentation-only code).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIRS = ['src/game', 'src/engine/physics', 'src/engine/math', 'src/net'];   // src/net: the guest re-runs the sim inside sync.js
const BANNED = /\bMath\s*\.\s*(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|exp|expm1|log|log1p|log2|log10|pow|hypot|cbrt|random)\b/;
const POW_OP = /\*\*/;

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else if (/\.m?js$/.test(e.name)) out.push(p);
  }
  return out;
}

/** Replace comments and string/template contents with spaces (keeps line numbers). */
export function stripComments(src) {
  let out = '', i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') { out += ' '; i++; } }
    else if (c === '/' && d === '*') { out += '  '; i += 2; while (i < n && !(src[i] === '*' && src[i + 1] === '/')) { out += src[i] === '\n' ? '\n' : ' '; i++; } out += '  '; i += 2; }
    else if (c === '"' || c === "'" || c === '`') {
      out += c; i++;
      while (i < n && src[i] !== c) { if (src[i] === '\\') { out += '  '; i += 2; continue; } out += src[i] === '\n' ? '\n' : ' '; i++; }
      out += c; i++;
    } else { out += c; i++; }
  }
  return out;
}

test('stripComments removes comments and strings', () => {
  assert.ok(!BANNED.test(stripComments('// Math.sin(x)\n/* Math.pow */ const s = "Math.random()";')));
  assert.ok(BANNED.test(stripComments('const y = Math.sin(x); // ok')));
});

test('no banned Math calls or ** in deterministic code', () => {
  const files = DIRS.flatMap((d) => walk(path.join(ROOT, d)));
  assert.ok(files.length > 0, 'expected source files to scan');
  const hits = [];
  for (const f of files) {
    const raw = fs.readFileSync(f, 'utf8').split('\n');
    const code = stripComments(fs.readFileSync(f, 'utf8')).split('\n');
    code.forEach((line, i) => {
      if (/lint-allow:/.test(raw[i])) return;
      if (BANNED.test(line) || POW_OP.test(line)) hits.push(`${path.relative(ROOT, f)}:${i + 1}: ${raw[i].trim()}`);
    });
  }
  assert.deepEqual(hits, [], `banned calls found:\n${hits.join('\n')}`);
});
