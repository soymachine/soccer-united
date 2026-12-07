// Input + menus logic tests (S7-hud-menus): touch layout acceptance (hud.md §5.5),
// 16-sector stick, room-code entry rules, option persistence.
import test from 'node:test';
import assert from 'node:assert/strict';
import { computeTouchLayout, quantizeStick, TOUCH } from '../src/engine/input/touch.js';
import { codeSymbols, formatCode, CODE_ALPHABET, loadOptions, saveOptions, DEFAULT_OPTIONS, roomErrorText } from '../src/game/menus.js';
import { computeLayout } from '../src/main.js';

/** Frame rect in CSS px for a viewport (main.js layout at DPR 1). */
const frameOf = (vw, vh) => { const L = computeLayout(vw, vh, 1, Infinity, vh > vw); return { x: L.x, y: L.y, w: L.w, h: L.h }; };
const circleRect = (c) => ({ x: c.cx - c.r, y: c.cy - c.r, w: 2 * c.r, h: 2 * c.r });
const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

test('touch: landscape 844x390 puts every control in the side bars (never over the frame)', () => {
  for (const left of [false, true]) {
    const f = frameOf(844, 390);
    const L = computeTouchLayout(844, 390, f, { leftHanded: left });
    assert.equal(L.mode, 'bars');
    assert.ok(f.x >= TOUCH.MIN_BAR);
    for (const r of [circleRect(L.fire), circleRect(L.b), L.pause]) assert.ok(!hits(r, f), `${JSON.stringify(r)} hits the frame (left=${left})`);
    assert.ok(!hits(L.stickZone, f), 'stick zone is the bar');
    assert.ok(!hits(circleRect(L.fire), circleRect(L.b)), 'FIRE and B do not overlap');
  }
});

test('touch: portrait 390x844 puts the controls below the frame; short screens ask to turn', () => {
  const f = frameOf(390, 844);
  const L = computeTouchLayout(390, 844, f);
  assert.equal(L.mode, 'portrait');
  for (const r of [circleRect(L.fire), circleRect(L.b), L.pause, L.stickZone]) assert.ok(!hits(r, f), `${JSON.stringify(r)} hits the frame`);
  const g = frameOf(390, 400);          // 144 CSS px below the frame (< 160)
  assert.equal(computeTouchLayout(390, 400, g).mode, 'turn');
  assert.equal(computeTouchLayout(560, 420, frameOf(560, 420)).mode, 'overlay');
});

test('touch: the stick reports 16 distinct directions, a dead zone and jog/run magnitudes', () => {
  const seen = new Set();
  for (let a = 0; a < 360; a += 3) {
    const s = quantizeStick(Math.cos(a * Math.PI / 180) * 50, Math.sin(a * Math.PI / 180) * 50);
    seen.add(`${s.dx.toFixed(3)},${s.dy.toFixed(3)}`);
    assert.equal(s.mag, 1);
  }
  assert.equal(seen.size, 16);
  assert.equal(quantizeStick(5, 0).mag, 0);                      // < 0.18 R
  assert.equal(quantizeStick(20, 0).mag, TOUCH.JOG_MAG);          // < 0.6 R: jog
});

test('room codes: alphabet without O/I/0/1, other symbols ignored, links fill all five', () => {
  assert.equal(CODE_ALPHABET.length, 32);
  for (const ch of 'OI01') assert.ok(!CODE_ALPHABET.includes(ch));
  assert.equal(codeSymbols('k7m-qx'), 'K7MQX');
  assert.equal(codeSymbols('O1I0Z'), 'Z');
  assert.equal(codeSymbols('https://x.y/index.html#join=K7MQX'), 'K7MQX');
  assert.equal(formatCode('K7MQX'), 'K7M-QX');
  assert.equal(roomErrorText({ code: 'room-not-found' }), 'ROOM NOT FOUND');
  assert.equal(roomErrorText({ code: 'room-full' }), 'ROOM FULL');
  assert.equal(roomErrorText({ code: 'ice-failed' }), 'NETWORK BLOCKED - TRY AGAIN');
});

test('options persist and ignore unknown values', () => {
  const mem = new Map();
  const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  assert.deepEqual(loadOptions(st), { ...DEFAULT_OPTIONS });
  saveOptions({ ...DEFAULT_OPTIONS, difficulty: 'hard', radar: true, sound: 3 }, st);
  const o = loadOptions(st);
  assert.equal(o.difficulty, 'hard'); assert.equal(o.radar, true); assert.equal(o.sound, 3);
  mem.set('su.options', JSON.stringify({ difficulty: 'insane' }));
  assert.equal(loadOptions(st).difficulty, 'normal');
});

test('computeLayout honours the PIXEL SCALE cap', () => {
  assert.equal(computeLayout(1920, 1080).scale, 4);
  assert.equal(computeLayout(1920, 1080, 1, 2).scale, 2);
});
