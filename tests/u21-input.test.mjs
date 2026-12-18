// U21 (UI-U21.md §2): the new nav events from synthetic DOM events (a tiny fake window /
// document; no browser): hover coalescing, ctx from right click / long press / keys / pad X,
// wheel in menus vs zoom in play, taps flagged after a drag or a long press, page / info keys,
// Shift+Tab, lastDevice 'mouse', CSS pixel cursors (hidden after keys).
import test from 'node:test';
import assert from 'node:assert/strict';

// ---- fake DOM ----
const L = new Map();
const win = {
  innerWidth: 1280, innerHeight: 720, devicePixelRatio: 1,
  addEventListener(t, f) { if (!L.has(t)) L.set(t, new Set()); L.get(t).add(f); },
  removeEventListener(t, f) { L.get(t)?.delete(f); },
};
const fire = (t, e) => { for (const f of [...(L.get(t) || [])]) f({ preventDefault() {}, target: { tagName: 'CANVAS' }, ...e, type: t }); };
const fake2d = { fills: 0, setTransform() {}, clearRect() {}, fillRect() { this.fills++; }, set fillStyle(v) { this._fs = v; } };
const mkCanvas = () => ({ style: {}, width: 0, height: 0, getContext: () => fake2d, toDataURL: () => 'data:image/png;base64,AAAA', remove() {} });
globalThis.window = win;
globalThis.document = { createElement: (k) => (k === 'canvas' ? mkCanvas() : { style: {}, addEventListener() {}, focus() {}, blur() {}, remove() {} }),
  body: { appendChild() {} }, documentElement: {} };
globalThis.getComputedStyle = () => ({ getPropertyValue: () => '' });
globalThis.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };

const { createInput, cursorCss } = await import('../src/engine/input/index.js');
const { createGamepads } = await import('../src/engine/input/gamepad.js');

let clock = 1000;
const now = () => clock;
const el = { style: { cursor: '' } };
function mk() {
  L.clear();
  return createInput({ getFrameRect: () => ({ x: 0, y: 0, w: 1280, h: 720, fw: 320, fh: 180, fill: true }), now, cursorTarget: el });
}
const drain = (inp) => { const out = []; inp.poll(); inp.drainNav((e) => out.push({ ...e })); return out; };
let pid = 1;
const ptr = (t, o) => fire(t, { pointerId: 1, pointerType: 'mouse', button: 0, buttons: 0, clientX: 0, clientY: 0, ...o });
const key = (code, o = {}) => fire('keydown', { code, key: o.key ?? code, repeat: false, shiftKey: !!o.shift, ctrlKey: false, metaKey: false, altKey: false });

test('hover: mouse moves without buttons, coalesced, menus only', () => {
  const inp = mk();
  ptr('pointermove', { clientX: 10, clientY: 20 });
  ptr('pointermove', { clientX: 30, clientY: 40 });
  ptr('pointermove', { clientX: 50, clientY: 60, pointerType: 'touch' });   // touch never hovers
  let ev = drain(inp);
  assert.deepEqual(ev.map((e) => [e.type, e.cx, e.cy]), [['hover', 30, 40]]);
  assert.equal(inp.lastDevice(), 'mouse');
  assert.equal(inp.lastDevice(false), null, 'legacy answer ignores the mouse');
  inp.setMode('play');
  ptr('pointermove', { clientX: 70, clientY: 80 });
  assert.deepEqual(drain(inp), []);
  inp.dispose();
});

test('right click: ctx at the pointer, no tap, no pdown', () => {
  const inp = mk();
  ptr('pointerdown', { button: 2, buttons: 2, clientX: 400, clientY: 300 });
  ptr('pointerup', { button: 2, clientX: 400, clientY: 300 });
  const ev = drain(inp);
  assert.deepEqual(ev.map((e) => e.type), ['ctx']);
  assert.deepEqual([ev[0].cx, ev[0].cy, ev[0].src], [400, 300, 'mouse']);
  inp.dispose();
});

test('mouse click: pdown / pup / tap carry client px; a drag flags the tap', () => {
  const inp = mk();
  ptr('pointerdown', { clientX: 400, clientY: 300, buttons: 1 });
  ptr('pointerup', { clientX: 401, clientY: 300 });
  let ev = drain(inp);
  assert.deepEqual(ev.map((e) => e.type), ['pdown', 'pup', 'tap']);
  assert.deepEqual([ev[0].x, ev[0].y, ev[0].cx, ev[0].cy, ev[0].button], [100, 75, 400, 300, 0]);
  assert.equal(ev[2].drag, false); assert.equal(ev[2].long, false); assert.equal(ev[2].cx, 401);
  ptr('pointerdown', { clientX: 400, clientY: 300, buttons: 1 });
  ptr('pointermove', { clientX: 406, clientY: 300, buttons: 1 });
  ptr('pointermove', { clientX: 420, clientY: 310, buttons: 1 });
  ptr('pointerup', { clientX: 420, clientY: 310 });
  ev = drain(inp);
  assert.deepEqual(ev.map((e) => e.type), ['pdown', 'pmove', 'pup', 'tap']);
  assert.deepEqual([ev[1].cx, ev[1].cy], [420, 310], 'pmove coalesced to the last position');
  assert.equal(ev[3].drag, true, 'a drag never taps on the new UI');
  inp.dispose();
});

test('touch long press: ctx after 0.5 s still; the tap is flagged long; movement cancels', () => {
  const inp = mk();
  const t = { pointerType: 'touch', pointerId: 7 };
  ptr('pointerdown', { ...t, clientX: 200, clientY: 200, buttons: 1 });
  clock += 300; let ev = drain(inp);
  assert.deepEqual(ev.map((e) => e.type), ['pdown']);
  clock += 250; ev = drain(inp);
  assert.deepEqual(ev.map((e) => [e.type, e.cx, e.cy, e.src]), [['ctx', 200, 200, 'long']]);
  clock += 500; assert.deepEqual(drain(inp), [], 'fires once');
  ptr('pointerup', { ...t, clientX: 201, clientY: 200 });
  ev = drain(inp);
  assert.deepEqual(ev.map((e) => e.type), ['pup', 'tap']);
  assert.equal(ev[1].long, true);
  // a quick tap: no ctx, plain tap
  ptr('pointerdown', { ...t, clientX: 200, clientY: 200, buttons: 1 });
  clock += 100; ptr('pointerup', { ...t, clientX: 200, clientY: 200 });
  ev = drain(inp);
  assert.deepEqual(ev.map((e) => e.type), ['pdown', 'pup', 'tap']);
  assert.equal(ev[2].long, false); assert.equal(ev[2].drag, false);
  // moving > 8 px before 0.5 s: no ctx (a drag)
  ptr('pointerdown', { ...t, clientX: 200, clientY: 200, buttons: 1 });
  ptr('pointermove', { ...t, clientX: 212, clientY: 200, buttons: 1 });
  clock += 700; ev = drain(inp);
  assert.ok(!ev.some((e) => e.type === 'ctx'));
  ptr('pointerup', { ...t, clientX: 212, clientY: 200 });
  ev = drain(inp);
  assert.equal(ev.find((e) => e.type === 'tap').drag, true);
  // in play the touch controls own the screen: no long-press ctx
  inp.setMode('play');
  ptr('pointerdown', { ...t, clientX: 200, clientY: 200, buttons: 1 });
  clock += 700; ev = drain(inp);
  assert.ok(!ev.some((e) => e.type === 'ctx'));
  ptr('pointerup', { ...t, clientX: 200, clientY: 200 });
  inp.dispose();
});

test('wheel: scroll events in menus (coalesced, line mode ×16), zoom in play', () => {
  const inp = mk();
  fire('wheel', { deltaY: 40, deltaMode: 0, clientX: 10, clientY: 20 });
  fire('wheel', { deltaY: 3, deltaMode: 1, clientX: 11, clientY: 21 });
  let ev = drain(inp);
  assert.deepEqual(ev.map((e) => [e.type, e.dy, e.cx, e.cy]), [['wheel', 88, 11, 21]]);
  inp.setMode('play');
  fire('wheel', { deltaY: 120, deltaMode: 0, clientX: 0, clientY: 0 });
  ev = drain(inp);
  assert.deepEqual(ev.map((e) => e.type), ['zoomOut']);
  inp.dispose();
});

test('keys: page keys, info, context menu, Shift+Tab; menu-only in play; letters in text entry', () => {
  const inp = mk();
  const seq = [['PageUp'], ['PageDown'], ['Home'], ['End'], ['KeyI'], ['F1'], ['ContextMenu'], ['F10', { shift: true }], ['F10'], ['KeyM'], ['Tab', { shift: true }], ['Tab'], ['Enter'], ['Escape']];
  for (const [c, o] of seq) key(c, o);
  let ev = drain(inp);
  assert.deepEqual(ev.map((e) => e.type), ['pageUp', 'pageDown', 'home', 'end', 'info', 'info', 'ctx', 'ctx', 'ctx', 'tabPrev', 'tabNext', 'fire', 'back']);
  assert.equal(inp.lastDevice(), 'key');
  inp.setMode('play');
  for (const [c, o] of seq) key(c, o);
  ev = drain(inp);
  assert.deepEqual(ev.map((e) => e.type), ['tabPrev', 'tabNext', 'fire', 'pause'], 'play: none of the new UI keys');
  inp.setMode('menu');
  inp.textEntry(true, { full: true });
  key('KeyM', { key: 'm' }); key('KeyI', { key: 'i' });
  ev = drain(inp);
  assert.deepEqual(ev.map((e) => [e.type, e.ch]), [['char', 'm'], ['char', 'i']]);
  inp.dispose();
});

test('gamepad: X = ctx, SELECT = info, LT / RT = pages — menus only', () => {
  const inp = mk();
  const btns = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const pad = { connected: true, axes: [0, 0], buttons: btns };
  // drive a separate gamepad hub with a fake navigator (the same edge code the input hub uses)
  const gp = createGamepads({ getGamepads: () => [pad] });
  fire('gamepadconnected', {});
  const got = [];
  const press = (i) => { btns[i].pressed = true; btns[i].value = 1; gp.poll((t) => got.push(t)); btns[i].pressed = false; btns[i].value = 0; gp.poll((t) => got.push(t)); };
  press(2); press(8); press(6); press(7); press(0);
  assert.deepEqual(got, ['ctx', 'info', 'pageUp', 'pageDown', 'fire']);
  assert.equal(gp.state(0).shoot, false);
  btns[2].pressed = true; gp.poll(() => {}); assert.equal(gp.state(0).shoot, true, 'X is still SHOOT in the player state');
  inp.dispose();
});

test('input hub: pad X reaches the menus as ctx and is dropped in play', () => {
  const btns = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const pad = { connected: true, axes: [0, 0], buttons: btns };
  const realNav = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', { value: { getGamepads: () => [pad] }, configurable: true, writable: true });
  try {
    const inp = mk();
    fire('gamepadconnected', {});
    btns[2].pressed = true; let ev = drain(inp); btns[2].pressed = false; drain(inp);
    assert.deepEqual(ev.map((e) => e.type), ['ctx']);
    assert.equal(inp.lastDevice(), 'pad');
    inp.setMode('play');
    btns[2].pressed = true; ev = drain(inp); btns[2].pressed = false; drain(inp);
    assert.deepEqual(ev, []);
    inp.dispose();
  } finally { Object.defineProperty(globalThis, 'navigator', { value: realNav, configurable: true, writable: true }); }
});

test('cursor: pixel shapes as PNG data URLs at the UI scale; hidden after keys, back on mouse', () => {
  const inp = mk();
  const shapes = { arrow: { rows: ['KW', 'K.'], hot: [0, 0] }, hand: { rows: ['.K', 'KW'], hot: [1, 0] } };
  inp.setCursorShapes(shapes, 2);
  ptr('pointermove', { clientX: 5, clientY: 5 }); drain(inp);
  fake2d.fills = 0;
  inp.setCursor('hand');
  assert.equal(fake2d.fills, 3, "'.' is transparent: 3 painted shape px");
  assert.match(el.style.cursor, /^url\("data:image\/png;base64,AAAA"\) 2 0, default$/);
  inp.setCursor('grab');
  assert.equal(el.style.cursor, 'grab', 'no shape: the CSS keyword');
  clock += 10; key('ArrowDown'); drain(inp);
  assert.equal(el.style.cursor, 'none', 'keys hide the cursor');
  clock += 10; ptr('pointermove', { clientX: 6, clientY: 5 }); drain(inp);
  assert.equal(el.style.cursor, 'grab');
  inp.setCursor(null);
  assert.equal(el.style.cursor, '', 'null = the page default (legacy screens)');
  assert.equal(cursorCss({ rows: ['#'], hot: [0, 0] }, 3, null), null, 'no DOM: null');
  inp.dispose();
});
