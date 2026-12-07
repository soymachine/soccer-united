// U2 (D-U2-front-1..2): fullscreen variable frame, zoom levels, camera setView,
// HUD anchoring to the frame edges, touch layout in fill mode, layer origin.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fillLayout, zoomLevels, levelIndex, menuScale, coverOf } from '../src/engine/render/viewport.js';
import { computeTouchLayout } from '../src/engine/input/touch.js';
import { createLayer, fillRect, plot } from '../src/engine/render/font.js';
import { radarBox, arrowClamp, RADAR, ARROW_CLAMP } from '../src/game/hud.js';

const SCREENS = [[1920, 1080], [1366, 768], [1280, 1024], [1170, 2532], [2532, 1170], [640, 512], [3840, 2160], [800, 600]];

test('fillLayout covers the canvas with integer s×s pixels and splits the overflow', () => {
  for (const [cw, ch] of SCREENS) for (let s = 1; s <= 8; s++) {
    const L = fillLayout(cw, ch, s);
    assert.equal(L.w, L.fw * s); assert.equal(L.h, L.fh * s);
    assert.ok(L.x <= 0 && L.y <= 0 && L.x > -s && L.y > -s, `${cw}x${ch} s${s} offset ${L.x},${L.y}`);
    assert.ok(L.x + L.w >= cw && L.y + L.h >= ch);
  }
});

test('zoom levels: cover band, pixel cap, default nearest the 320×256 cover, menu level holds 320×256', () => {
  const exp = { '1920x1080': [[2, 3, 4, 5, 6], 4], '1366x768': [[2, 3, 4], 3], '1280x1024': [[2, 3, 4, 5], 4],
    '1170x2532': [[3, 4, 5], 4], '2532x1170': [[3, 4, 5, 6], 5], '640x512': [[1, 2], 2] };
  for (const [cw, ch] of SCREENS) {
    const lv = zoomLevels(cw, ch);
    for (const s of lv.scales) {
      const fw = Math.ceil(cw / s), fh = Math.ceil(ch / s), k = coverOf(fw, fh);
      assert.ok(k >= 0.7 && k <= 2.15 && fw * fh <= 960 * 544, `${cw}x${ch} s${s} k ${k}`);
    }
    const e = exp[`${cw}x${ch}`];
    if (e) { assert.deepEqual(lv.scales, e[0], `${cw}x${ch}`); assert.equal(lv.scales[lv.def], e[1], `${cw}x${ch} default`); }
    const ms = menuScale(lv, cw, ch, lv.scales[lv.scales.length - 1]);
    assert.ok(Math.ceil(cw / ms) >= 320 && Math.ceil(ch / ms) >= 256, `${cw}x${ch} menu scale ${ms}`);
    // U2-fix: a far frame ≥ 2× 320×256 shows the menus at the UI level (they would be ≤ 1/2 of the screen)
    const far = menuScale(lv, cw, ch, lv.scales[0]), ff = [Math.ceil(cw / far), Math.ceil(ch / far)];
    assert.ok(ff[0] >= 320 && ff[1] >= 256 && (ff[0] < 640 || ff[1] < 512), `${cw}x${ch} far menu frame ${ff}`);
    assert.equal(levelIndex(lv, -99), 0); assert.equal(levelIndex(lv, 99), lv.scales.length - 1); assert.equal(levelIndex(lv, 0), lv.def);
  }
  // 640×512 (the QA/test viewport): the default level is exactly the old 320×256 frame
  const lv = zoomLevels(640, 512), L = fillLayout(640, 512, lv.scales[lv.def]);
  assert.deepEqual([L.fw, L.fh, L.x, L.y], [320, 256, 0, 0]);
});

test('HUD boxes anchor to the frame edges (= the 320×256 constants at 320×256)', () => {
  assert.deepEqual({ ...radarBox(320, 256) }, { ...RADAR, k: 1 });
  assert.deepEqual({ ...arrowClamp(320, 256) }, { ...ARROW_CLAMP });
  const r = radarBox(960, 540);
  assert.deepEqual([r.x1, r.y1, r.x1 - r.x0, r.y1 - r.y0, r.k], [955, 535, 79, 103, 2]);   // U2-fix: 2× radar at a far zoom
  const r2 = radarBox(480, 270);
  assert.deepEqual([r2.x1, r2.y1, r2.x1 - r2.x0, r2.y1 - r2.y0, r2.k], [475, 265, 39, 51, 1]);
});

test('layer resize and drawing origin', () => {
  const L = createLayer();
  assert.equal(L.resize(480, 270), true);
  assert.equal(L.px.length, 480 * 270);
  L.origin(80, 7);
  plot(L, 0, 0, 4); fillRect(L, 1, 0, 2, 0, 4);
  assert.equal(L.px[7 * 480 + 80], 5); assert.equal(L.px[7 * 480 + 82], 5);
  L.origin(0, 0);
  assert.equal(L.resize(480, 270), false);
});

test('touch layout in fill mode: overlay in every orientation, never turn', () => {
  for (const [vw, vh] of [[390, 844], [844, 390], [1024, 768]]) {
    const L = computeTouchLayout(vw, vh, { x: 0, y: 0, w: vw, h: vh }, { fill: true });
    assert.equal(L.mode, 'overlay');
    assert.ok(L.fire.cx < vw && L.fire.cy < vh && L.stickZone.y + L.stickZone.h <= vh + 1e-9);
    assert.ok(L.pause.y >= 40 && L.pause.y < 60, 'pause top-right, under the clock row');
  }
  // without fill the old letterbox layouts are unchanged
  assert.equal(computeTouchLayout(390, 844, { x: 0, y: 0, w: 390, h: 312 }).mode, 'portrait');
});
