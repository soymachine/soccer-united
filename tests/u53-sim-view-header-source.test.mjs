// U53 (D-U53-1/2): `?scene=match&cpu=1&sim=1` plays a SIMULATION match for visual QA, and the
// realism probe records, for every attempt, the kick it came from (P65 header source measurement).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('U53 match scene accepts ?sim=1 (SIMULATION tuning, real pitch)', () => {
  const m = src('src/scenes/match.js');
  assert.match(m, /q\.sim === '1' \? \{ sim: true, pitchScale: 1 \}/);
  assert.match(m, /if \(q\.sim === '1'\) setup\.sim = true/);
});

test('U53 realism attempt rows carry the previous kick (type, by a mate, seconds)', () => {
  const r = src('tools/qa/realism.mjs');
  assert.match(r, /const kPrev = x\.kAny;/);
  assert.match(r, /kPrev \? kPrev\[0\] : ''/);
});
