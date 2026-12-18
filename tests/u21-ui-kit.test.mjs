// U21 B-KIT: palette table + pixel-exact checks of a few kit widgets (src/game/ui/kit.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createLayer, textWidth } from '../src/engine/render/font.js';
import { UI, UI_RGB, PAL_NODE, nearestUI } from '../src/game/ui/palette.js';
import { UI_COLOURS, IDX } from '../src/game/hud.js';
import * as K from '../src/game/ui/kit.js';
import { ICON, CURSORS, FIG } from '../src/game/ui/icons.js';

const render = JSON.parse(fs.readFileSync(new URL('../data/tuning/render.json', import.meta.url), 'utf8'));
const px = (L, x, y) => { const v = L.px[y * L.w + x]; return v ? v - 1 : -1; };   // palette index or -1 (transparent)

test('palette: UI indices = base 11 (render.json) + U1/U2 (hud.js) + HI/LO in registration order', () => {
  const base = render.palette.base;
  assert.equal(base.length, 11);
  for (let i = 0; i < 11; i++) assert.deepEqual(PAL_NODE[i], base[i], `base ${i}`);
  assert.deepEqual(PAL_NODE[UI.Y], UI_COLOURS.U1); assert.equal(UI.Y, base.length);
  assert.deepEqual(PAL_NODE[UI.CY], UI_COLOURS.U2); assert.equal(UI.CY, base.length + 1);
  assert.deepEqual(UI_RGB.map((e) => e[0]), ['ui:HI', 'ui:LO']);
  assert.equal(UI.HI, base.length + 2); assert.deepEqual(PAL_NODE[UI.HI], UI_RGB[0][1]);
  assert.equal(UI.LO, base.length + 3); assert.deepEqual(PAL_NODE[UI.LO], UI_RGB[1][1]);
  for (const k of ['BLACK', 'WHITE', 'PANEL', 'GREY', 'RED']) assert.equal(UI[k], IDX[k], k);
  for (const [, rgb] of UI_RGB) for (const c of rgb) assert.equal(c % 16, 0, 'on the 16-step palette grid');
  // no new slot duplicates an existing colour (palette.add would dedupe it to another index)
  const keys = PAL_NODE.map((c) => c.join(','));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(nearestUI([250, 250, 250]), UI.W);
  assert.equal(nearestUI([200, 20, 20]), UI.R);
  assert.equal(nearestUI([20, 40, 200]), UI.CY);
  assert.equal(nearestUI([0, 0, 128]), UI.CY, 'navy');
  assert.equal(nearestUI([255, 200, 0]), UI.Y);
  assert.equal(nearestUI([0, 128, 0]), UI.GA);
  assert.equal(nearestUI([20, 20, 20]), UI.K);
  assert.equal(nearestUI([128, 128, 128]), UI.GR);
});

test('button: bevel, outline and fill per state; label offset when pressed; width', () => {
  const L = createLayer(120, 40);
  const w = K.button(L, 10, 10, 'OK', 'normal');
  assert.equal(w, textWidth('OK') + 10);
  const x1 = 10 + w - 1, y1 = 22;
  assert.equal(px(L, 9, 9), UI.K, 'black outline outside (top-left)');
  assert.equal(px(L, x1 + 1, y1 + 1), UI.K, 'outline bottom-right');
  assert.equal(px(L, 10, 10), UI.GR, 'top-left highlight');
  assert.equal(px(L, x1, y1), UI.K, 'bottom-right shade');
  assert.equal(px(L, 12, 12), UI.HI, 'fill');
  L.px.fill(0);
  K.button(L, 10, 10, 'OK', 'hover'); assert.equal(px(L, 12, 12), UI.GA); assert.equal(px(L, 10, 10), UI.W);
  L.px.fill(0);
  K.button(L, 10, 10, 'OK', 'primary'); assert.equal(px(L, 12, 12), UI.Y); assert.equal(px(L, x1, y1), UI.BR);
  L.px.fill(0);
  K.button(L, 10, 10, 'OK', 'danger'); assert.equal(px(L, 12, 12), UI.R);
  L.px.fill(0);
  K.button(L, 10, 10, 'OK', 'disabled'); assert.equal(px(L, 12, 12), UI.P); assert.equal(px(L, 10, 10), UI.HI);
  // the label: first ink column of 'O' at x + ((w − tw) >> 1), row y + 3; pressed shifts by (1, 1) and inks yellow
  const lx = 10 + ((w - textWidth('OK')) >> 1);
  L.px.fill(0); K.button(L, 10, 10, 'OK', 'normal');
  assert.equal(px(L, lx + 1, 13), UI.W);
  L.px.fill(0); K.button(L, 10, 10, 'OK', 'pressed');
  assert.equal(px(L, lx + 2, 14), UI.Y); assert.equal(px(L, 12, 12), UI.LO);
});

test('focus ring: marching ants 2 px outside, corners and dash phase; red ▶ when asked', () => {
  const L = createLayer(80, 40);
  K.focusRing(L, 20, 10, 40, 20);
  // perimeter starts at the top-left corner: 2 yellow, 2 black, ...
  assert.equal(px(L, 18, 8), UI.Y); assert.equal(px(L, 19, 8), UI.Y);
  assert.equal(px(L, 20, 8), UI.K); assert.equal(px(L, 21, 8), UI.K);
  assert.equal(px(L, 22, 8), UI.Y);
  assert.notEqual(px(L, 42, 8), -1, 'top-right corner');
  assert.notEqual(px(L, 42, 22), -1, 'bottom-right corner');
  assert.notEqual(px(L, 18, 22), -1, 'bottom-left corner');
  assert.equal(px(L, 19, 9), -1, 'nothing inside the ring line');
  assert.equal(px(L, 30, 15), -1, 'the widget area is untouched');
  L.px.fill(0);
  K.focusRing(L, 20, 10, 40, 20, { phase: 2 });
  assert.equal(px(L, 18, 8), UI.K, 'phase 2 shifts the dashes by one dash');
  L.px.fill(0);
  K.focusRing(L, 20, 10, 40, 20, { arrow: true });
  let red = 0; for (let y = 0; y < 40; y++) for (let x = 0; x < 18; x++) if (px(L, x, y) === UI.R) red++;
  assert.ok(red > 5, 'the red ▶ left of the ring');
});

test('chip: cyan pill with rounded corners, black label, × ; hover = white; add = dashed grey', () => {
  const L = createLayer(120, 30);
  const w = K.chip(L, 10, 5, 'MF', 'on');
  assert.equal(w, textWidth('MF') + 16);
  assert.equal(px(L, 10, 5), -1, 'rounded corner');
  assert.equal(px(L, 11, 5), UI.CY);
  assert.equal(px(L, 10, 6), UI.CY);
  assert.equal(px(L, 12, 16), UI.K, 'drop shadow under');
  let k = 0, p = 0;
  for (let y = 5; y <= 15; y++) for (let x = 10; x < 10 + w; x++) { if (px(L, x, y) === UI.K) k++; if (px(L, x, y) === UI.P) p++; }
  assert.ok(k > 10, 'black label'); assert.ok(p > 3, 'the × in panel green');
  L.px.fill(0); K.chip(L, 10, 5, 'MF', 'hover'); assert.equal(px(L, 11, 5), UI.W);
  L.px.fill(0);
  const wa = K.chip(L, 10, 5, '+ ADD', 'add');
  assert.equal(wa, textWidth('+ ADD') + 8);
  assert.equal(px(L, 10, 5), UI.GR); assert.equal(px(L, 11, 5), UI.GR); assert.equal(px(L, 12, 5), -1, 'dashed');
});

test('table header: sort marker ▼ / ▲ in yellow after the label; hover underline', () => {
  const L = createLayer(120, 20);
  K.th(L, 'OVR', 10, 2, { sorted: -1 });
  const ax = 10 + textWidth('OVR') + 1;
  // ▼ glyph: first row is the widest
  let top = 0; for (let x = ax; x < ax + 5; x++) if (px(L, x, 2 + 1) === UI.Y || px(L, x, 2) === UI.Y) top++;
  assert.ok(top >= 3, 'the ▼ marker');
  assert.equal(px(L, 11, 2), UI.Y, 'sorted label is yellow');
  L.px.fill(0);
  K.th(L, 'AGE', 10, 2, { hover: true });
  assert.equal(px(L, 10, 10), UI.W, 'hover underline');
  assert.equal(px(L, 11, 2), UI.W);
  L.px.fill(0);
  K.th(L, 'AGE', 10, 2);
  assert.equal(px(L, 11, 2), UI.GR, 'idle header is grey');
});

test('tooltip, menu, toast, modal panel, scroll bars, meters draw inside their boxes', () => {
  const L = createLayer(320, 200);
  const [tw, th] = K.tooltip(L, 20, 30, ['OVER BUDGET', { s: 'ASKING 1.5M', ink: UI.BR }], { tail: 'up', tx: 30 });
  assert.equal(tw, textWidth('OVER BUDGET') + 7); assert.equal(th, 2 * 9 + 4);
  assert.equal(px(L, 20, 30), UI.K); assert.equal(px(L, 21, 31), UI.Y);
  assert.equal(px(L, 30, 25), UI.K, 'tail tip');
  assert.deepEqual(K.menuSize([{ label: 'VIEW', key: 'ENTER' }, '-', { label: 'BID' }]), [textWidth('VIEW') + textWidth('ENTER') + 18 + 12, 4 + 11 + 5 + 11]);
  L.px.fill(0);
  K.menu(L, 10, 10, [{ label: 'VIEW' }, { label: 'BID' }], { hover: 1 });
  assert.equal(px(L, 12, 23), UI.Y, 'hovered item bar');
  L.px.fill(0);
  K.toast(L, 10, 10, 150, ['DEAL DONE'], { edge: UI.GA, timer: 0.5 });
  assert.equal(px(L, 11, 12), UI.GA, 'coloured edge');
  L.px.fill(0);
  const [a, b] = K.vscrollBar(L, 10, 10, 100, 0.5, 0.6);
  assert.ok(a > 50 && b > a + 5 && b < 93);
  assert.equal(px(L, 11, a), UI.W);
  L.px.fill(0);
  K.attrBar(L, 10, 10, 8);
  assert.equal(px(L, 11, 11), UI.Y); assert.equal(px(L, 11 + 4 * 8, 11), UI.LO);
  L.px.fill(0);
  K.checker(L, 0, 0, 3, 1);
  assert.deepEqual([px(L, 0, 0), px(L, 1, 0), px(L, 0, 1), px(L, 1, 1)], [UI.K, -1, -1, UI.K]);
});

test('circle uses the integer midpoint algorithm (symmetric, no trig)', () => {
  const L = createLayer(40, 40);
  K.circle(L, 20, 20, 10, UI.W);
  for (const [x, y] of [[30, 20], [10, 20], [20, 30], [20, 10]]) assert.equal(px(L, x, y), UI.W);
  assert.equal(px(L, 20, 20), -1);
});

test('icons and cursors: rectangular row strings, valid characters, hotspots inside', () => {
  for (const [k, ic] of Object.entries(ICON)) {
    assert.equal(ic.rows.length, 7, k);
    for (const r of ic.rows) { assert.equal(r.length, 7, k); assert.match(r, /^[#.oy]+$/, k); }
  }
  for (const [k, c] of Object.entries(CURSORS)) {
    const w = c.rows[0].length;
    for (const r of c.rows) { assert.equal(r.length, w, k); assert.match(r, /^[KW.]+$/, k); }
    assert.ok(c.hot[0] >= 0 && c.hot[0] < w && c.hot[1] >= 0 && c.hot[1] < c.rows.length, k);
    assert.notEqual(c.rows[c.hot[1]][c.hot[0]], '.', `${k}: hotspot on the shape`);
  }
  assert.equal(FIG.rows.length, 12);
});

test('cards: big and small sizes, hole state, position stripe colour', () => {
  const L = createLayer(200, 120);
  const [w, h] = K.card(L, 10, 10, { pos: 'FW', ovr: '9.8', age: 27, name: 'GULLITT', club: 'MIL', price: '1.5M' });
  assert.deepEqual([w, h], [70, 104]);
  assert.equal(px(L, 12, 12), K.POS_INK.FW);
  L.px.fill(0);
  K.card(L, 10, 10, { pos: 'DF', ovr: '7.0', name: 'X' }, { size: 'small' });
  assert.equal(px(L, 12, 12), UI.CY);
  L.px.fill(0);
  K.card(L, 10, 10, { pos: 'DF', name: 'X' }, { size: 'small', state: 'hole' });
  assert.equal(px(L, 10, 10), UI.GR); assert.equal(px(L, 12, 12), UI.LO);
});
