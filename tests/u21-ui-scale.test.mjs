// U21 (UI-U21.md §1.1): the UI layer layout — modes, sizes, odd canvases, client → UI px mapping.
import test from 'node:test';
import assert from 'node:assert/strict';
import { uiLayout, uiModeFor, uiPoint, sameUiLayout, UI_SIZES } from '../src/engine/ui/scale.js';

test('auto mode: compact below 960×540 CSS px, full otherwise', () => {
  assert.equal(uiModeFor(1280, 720, 1), 'full');
  assert.equal(uiModeFor(960, 540, 1), 'full');
  assert.equal(uiModeFor(959, 720, 1), 'compact');
  assert.equal(uiModeFor(1280, 539, 1), 'compact');
  assert.equal(uiModeFor(2532, 1170, 3), 'compact');   // 844×390 phone
  assert.equal(uiModeFor(2560, 1440, 2), 'full');      // 1280×720 CSS at dpr 2
  assert.equal(uiModeFor(1920, 1080, 2), 'full');      // 960×540 CSS
  assert.equal(uiModeFor(800, 600, 1, 'full'), 'full');
  assert.equal(uiModeFor(3840, 2160, 1, 'compact'), 'compact');
});

test('full layouts: integer scale, the layer covers the canvas, leftover centred', () => {
  const cases = [
    [1280, 720, 1, { s: 2, uw: 640, uh: 360, x: 0, y: 0 }],
    [1920, 1080, 1, { s: 3, uw: 640, uh: 360, x: 0, y: 0 }],
    [1366, 768, 1, { s: 2, uw: 683, uh: 384, x: 0, y: 0 }],
    [1920, 1200, 1, { s: 3, uw: 640, uh: 400, x: 0, y: 0 }],
    [1281, 721, 1, { s: 2, uw: 640, uh: 360, x: 0, y: 0 }],
    [1283, 723, 1, { s: 2, uw: 641, uh: 361, x: 0, y: 0 }],
    [2000, 1100, 1, { s: 3, uw: 666, uh: 366, x: 1, y: 1 }],
    [2560, 1440, 2, { s: 4, uw: 640, uh: 360, x: 0, y: 0 }],
  ];
  for (const [w, h, d, e] of cases) {
    const L = uiLayout(w, h, d);
    assert.equal(L.mode, 'full', `${w}x${h}`);
    assert.deepEqual([L.s, L.uw, L.uh, L.x, L.y], [e.s, e.uw, e.uh, e.x, e.y], `${w}x${h}@${d}`);
    assert.ok(L.uw >= 640 && L.uh >= 360);
    assert.ok(L.uw * L.s <= w && w - L.uw * L.s < L.s && h - L.uh * L.s < L.s, 'covers the canvas');
    assert.ok(L.x >= 0 && L.x < L.s && L.y >= 0 && L.y < L.s);
  }
});

test('compact layouts: phones and small windows', () => {
  const L = uiLayout(2532, 1170, 3);
  assert.deepEqual([L.mode, L.dw, L.dh, L.s, L.uw, L.uh, L.x, L.y], ['compact', 480, 270, 4, 633, 292, 0, 1]);
  const M = uiLayout(800, 600, 1);
  assert.deepEqual([M.mode, M.s, M.uw, M.uh], ['compact', 1, 800, 600]);
  const N = uiLayout(1920, 1080, 2, { mode: 'compact' });
  assert.deepEqual([N.mode, N.s, N.uw, N.uh], ['compact', 4, 480, 270]);
});

test('too small screens: s = 1 and the layer is the canvas (layouts clip)', () => {
  const L = uiLayout(400, 300, 1);
  assert.deepEqual([L.mode, L.s, L.uw, L.uh, L.x, L.y], ['compact', 1, 400, 300, 0, 0]);
  const T = uiLayout(500, 1000, 1, { mode: 'full' });   // portrait, forced full
  assert.deepEqual([T.s, T.uw, T.uh], [1, 500, 1000]);
  const Z = uiLayout(0, 0, 0);
  assert.ok(Z.s >= 1 && Z.uw >= 1 && Z.uh >= 1 && Z.dpr === 1);
});

test('uiPoint maps client CSS px to UI px (dpr, scale, centring offset)', () => {
  const L = uiLayout(1280, 720, 1);
  assert.deepEqual(uiPoint(L, 0, 0), [0, 0]);
  assert.deepEqual(uiPoint(L, 1279, 719), [639, 359]);
  assert.deepEqual(uiPoint(L, 400, 330), [200, 165]);
  const P = uiLayout(2532, 1170, 3);                  // s 4, y offset 1
  assert.deepEqual(uiPoint(P, 400, 330), [300, 247]);
  assert.deepEqual(uiPoint(P, 0, 0), [0, -1]);        // the leftover device row is outside the layer
  const O = uiLayout(2000, 1100, 1);                  // x = y = 1
  assert.deepEqual(uiPoint(O, 1, 1), [0, 0]);
  assert.deepEqual(uiPoint(O, 3, 3), [0, 0]);
  assert.deepEqual(uiPoint(O, 4, 4), [1, 1]);
  const out = [9, 9];
  assert.equal(uiPoint(L, 2, 2, out), out);
});

test('out object reuse and sameUiLayout', () => {
  const o = {};
  const a = uiLayout(1280, 720, 1, {}, o);
  assert.equal(a, o);
  assert.ok(sameUiLayout(a, uiLayout(1281, 721, 1)));
  assert.ok(!sameUiLayout(a, uiLayout(1920, 1080, 1)));
  assert.ok(!sameUiLayout(a, uiLayout(1280, 720, 1, { mode: 'compact' })));
  assert.deepEqual(UI_SIZES.full, [640, 360]);
  assert.deepEqual(UI_SIZES.compact, [480, 270]);
});
