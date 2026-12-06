// dmath accuracy vs. the host Math (contract: |error| < 1e-6; we expect ~1e-15).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as dm from '../src/engine/math/dmath.js';
import { mulberry32 } from '../src/engine/math/prng.js';

const TOL = 1e-6;
const g = mulberry32(7);
const sample = (n, lo, hi) => Array.from({ length: n }, () => lo + (hi - lo) * g.float());

function maxErr(f, ref, xs, rel = false) {
  let m = 0, at = 0;
  for (const x of xs) {
    const a = f(x), b = ref(x);
    const e = rel ? Math.abs(a - b) / Math.max(Math.abs(b), 1e-300) : Math.abs(a - b);
    if (e > m) { m = e; at = x; }
  }
  return { m, at };
}

test('sin/cos accuracy over ±1000 rad and near multiples of π/2', () => {
  const xs = [...sample(50000, -1000, 1000), ...sample(5000, -4, 4)];
  for (let k = -64; k <= 64; k++) for (const e of [-1e-9, 0, 1e-9]) xs.push(k * Math.PI / 2 + e);
  for (const [name, f, ref] of [['sin', dm.sin, Math.sin], ['cos', dm.cos, Math.cos]]) {
    const { m, at } = maxErr(f, ref, xs);
    assert.ok(m < TOL, `${name} max error ${m} at ${at}`);
    assert.ok(m < 1e-14, `${name} expected ~ulp accuracy, got ${m}`);
  }
  assert.ok(Number.isNaN(dm.sin(Infinity)) && Number.isNaN(dm.cos(NaN)));
  assert.equal(dm.sin(0), 0);
  assert.equal(dm.cos(0), 1);
});

test('sincos matches sin and cos bit-for-bit', () => {
  for (const x of sample(5000, -100, 100)) {
    const [s, c] = dm.sincos(x, [0, 0]);
    assert.equal(s, dm.sin(x)); assert.equal(c, dm.cos(x));
  }
});

test('tan, atan, asin, acos accuracy', () => {
  assert.ok(maxErr(dm.tan, Math.tan, sample(20000, -1.5, 1.5), true).m < 1e-12);
  assert.ok(maxErr(dm.atan, Math.atan, [...sample(20000, -50, 50), ...sample(2000, -1e6, 1e6)]).m < 1e-15);
  assert.ok(maxErr(dm.asin, Math.asin, sample(20000, -1, 1)).m < 1e-14);
  assert.ok(maxErr(dm.acos, Math.acos, sample(20000, -1, 1)).m < 1e-14);
});

test('atan2 accuracy and IEEE special cases', () => {
  let m = 0;
  for (let i = 0; i < 50000; i++) {
    const y = (g.float() - 0.5) * 200, x = (g.float() - 0.5) * 200;
    m = Math.max(m, Math.abs(dm.atan2(y, x) - Math.atan2(y, x)));
  }
  assert.ok(m < 1e-15, `atan2 max error ${m}`);
  const cases = [[0, 0], [-0, 0], [0, -0], [-0, -0], [0, -1], [-0, -1], [1, 0], [-1, 0], [1, -0],
    [Infinity, Infinity], [-Infinity, Infinity], [Infinity, -Infinity], [1, Infinity], [1, -Infinity],
    [-1, -Infinity], [Infinity, 1], [1e300, 1e-300], [1e-300, -1e300], [-1e-300, -1e300], [3, 1]];
  for (const [y, x] of cases) assert.ok(Object.is(dm.atan2(y, x), Math.atan2(y, x)) || Math.abs(dm.atan2(y, x) - Math.atan2(y, x)) < 1e-15, `atan2(${y}, ${x})`);
});

test('exp, log, pow, cbrt accuracy (relative)', () => {
  assert.ok(maxErr(dm.exp, Math.exp, sample(50000, -700, 700), true).m < 1e-15);
  assert.ok(maxErr(dm.exp, Math.exp, sample(20000, -1, 1), true).m < 1e-15);
  assert.ok(maxErr(dm.log, Math.log, [...sample(20000, 1e-6, 10), ...sample(20000, 1, 1e12), 1e-310, 5e-324]).m < 1e-13);
  assert.equal(dm.exp(0), 1); assert.equal(dm.log(1), 0);
  assert.equal(dm.exp(1000), Infinity); assert.equal(dm.exp(-1000), 0);
  assert.equal(dm.log(0), -Infinity); assert.ok(Number.isNaN(dm.log(-1)));
  let m = 0;
  for (let i = 0; i < 20000; i++) {
    const x = g.float() * 100, y = (g.float() - 0.5) * 8;
    m = Math.max(m, Math.abs(dm.pow(x, y) - Math.pow(x, y)) / Math.pow(x, y));
  }
  assert.ok(m < 1e-13, `pow rel error ${m}`);
  assert.equal(dm.pow(2, 10), 1024); assert.equal(dm.pow(-2, 3), -8); assert.equal(dm.pow(5, 0), 1);
  assert.ok(Number.isNaN(dm.pow(-2, 0.5)));
  assert.ok(maxErr(dm.cbrt, Math.cbrt, sample(20000, -1e6, 1e6), true).m < 1e-15);
});

test('sqrt is the correctly rounded Math.sqrt; hypot', () => {
  for (const x of sample(1000, 0, 1e6)) assert.equal(dm.sqrt(x), Math.sqrt(x));
  assert.ok(Math.abs(dm.hypot(3, 4) - 5) < 1e-15);
});

test('angle helpers', () => {
  for (const a of sample(10000, -100, 100)) {
    const w = dm.wrapAngle(a);
    assert.ok(w > -Math.PI && w <= Math.PI, `wrap(${a}) = ${w}`);
    assert.ok(Math.abs(dm.sin(w) - dm.sin(a)) < 1e-12 && Math.abs(dm.cos(w) - dm.cos(a)) < 1e-12);
  }
  assert.equal(dm.wrapAngle(-Math.PI), Math.PI);
  assert.ok(Math.abs(dm.angleDiff(3, -3) - (2 * Math.PI - 6)) < 1e-12);
  assert.equal(dm.approachAngle(0, 1, 0.25), 0.25);
  assert.equal(dm.approachAngle(0, 0.1, 0.25), 0.1);
});
