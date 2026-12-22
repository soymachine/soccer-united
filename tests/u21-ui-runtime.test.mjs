// U21 B-KIT: the immediate-mode UI runtime (src/game/ui/runtime.js) with synthetic events, in node.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLayer } from '../src/engine/render/font.js';
import { createUI, TIP_DELAY, TOAST_LIFE } from '../src/game/ui/runtime.js';
import * as W from '../src/game/ui/widgets.js';
import { drawFrame, FRAME_SAMPLE } from '../src/game/ui/frame.js';

/** A harness: draw() is the screen; f(tick) runs one frame. */
function setup(draw, { w = 640, h = 360, device = 'mouse' } = {}) {
  const L = createLayer(w, h), ui = createUI();
  let tick = 0;
  const env = { L, ui, device, f(t = tick) { tick = t; L.clear(); ui.frame(L, tick, { device: env.device }); draw(ui, env); ui.end(); }, ev(e) { const r = ui.event(e); env.f(tick); return r; } };
  env.f(0);
  return env;
}
const M = 'mouse';

test('spatial focus navigation picks the nearest region in the pressed direction', () => {
  const fired = [];
  const env = setup((ui) => {
    // 3×2 grid of buttons
    for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) W.button(ui, `b${r}${c}`, 100 + c * 60, 100 + r * 30, `B${r}${c}`, { fire: () => fired.push(`b${r}${c}`) });
  }, { device: 'key' });
  const { ui } = env;
  assert.equal(ui.focusId, null);
  env.ev({ type: 'down' });                 // nothing focused: the first focusable region
  assert.equal(ui.focusId, 'b00');
  env.ev({ type: 'right' }); assert.equal(ui.focusId, 'b01');
  env.ev({ type: 'down' }); assert.equal(ui.focusId, 'b11');
  env.ev({ type: 'right' }); assert.equal(ui.focusId, 'b12');
  assert.equal(env.ev({ type: 'right' }).used, false, 'no region further right: not consumed');
  env.ev({ type: 'up' }); assert.equal(ui.focusId, 'b02');
  env.ev({ type: 'left' }); env.ev({ type: 'left' }); assert.equal(ui.focusId, 'b00');
  const r = env.ev({ type: 'fire' });
  assert.equal(r.used, true);
  assert.deepEqual(fired, ['b00']);
});

test('autofocus and ui.focus set the default / explicit focus', () => {
  const env = setup((ui) => { W.button(ui, 'a', 10, 10, 'A', { fire() {} }); ui.region('b', 10, 40, 60, 52, { fire() {}, autofocus: true }); }, { device: 'key' });
  env.ev({ type: 'down' });
  assert.equal(env.ui.focusId, 'b');
  env.ui.focus('a'); env.f();
  assert.equal(env.ui.focusId, 'a');
});

test('TAB moves between focus groups in declaration order and remembers the last region of each', () => {
  const env = setup((ui) => {
    drawFrame(ui, FRAME_SAMPLE, { active: 'hub' });                 // group 'nav'
    W.button(ui, 'x1', 200, 50, 'ONE', { fire() {}, group: 'pane' });
    W.button(ui, 'x2', 200, 80, 'TWO', { fire() {}, group: 'pane' });
    W.button(ui, 'y1', 400, 50, 'THREE', { fire() {}, group: 'side' });
  }, { device: 'key' });
  const { ui } = env;
  env.ev({ type: 'tabNext' }); assert.equal(ui.focusId, 'nav:hub');
  env.ev({ type: 'down' }); assert.equal(ui.focusId, 'nav:squad');
  env.ev({ type: 'tabNext' }); assert.equal(ui.focusId, 'x1');
  env.ev({ type: 'down' }); assert.equal(ui.focusId, 'x2');
  env.ev({ type: 'tabNext' }); assert.equal(ui.focusId, 'y1');
  env.ev({ type: 'tabNext' }); assert.equal(ui.focusId, 'nav:squad', 'wraps to nav and remembers SQUAD');
  env.ev({ type: 'tabPrev' }); assert.equal(ui.focusId, 'y1');
  env.ev({ type: 'tabPrev' }); assert.equal(ui.focusId, 'x2', 'remembers TWO in its group');
});

const ROWS = Array.from({ length: 60 }, (_, i) => ({ name: 'PLAYER ' + i, age: 18 + (i % 15) }));
const COLS = [{ key: 'name', label: 'NAME', w: 90, sort: true }, { key: 'age', label: 'AGE', w: 30, align: 'r', sort: true }];
function tableScreen(st) {
  return (ui) => W.table(ui, 'list', [100, 40, 300, 240], {
    columns: COLS, rows: st.rows || ROWS, sort: st.sort, onSort: (k, d) => { st.sort = { key: k, dir: d }; st.sorts = (st.sorts || 0) + 1; },
    selected: st.sel, onSelect: (r, i) => { st.sel = i; }, onFire: (r, i) => { st.fired = i; return 'open'; },
    rowCtx: () => [{ label: 'VIEW', run: () => 'view' }, { label: 'LOAN', disabled: true, run: () => 'loan' }, '-', { label: 'SHORTLIST', run: () => 'short' }],
    rowDrag: (r) => ({ player: r }), rowTip: (r) => [r.name],
  });
}

test('table: focus follows rows and scrolls them into view; PG DN / HOME / END; FIRE on the row', () => {
  const st = { sel: -1 };
  const env = setup(tableScreen(st), { device: 'key' });
  const { ui } = env;
  env.ev({ type: 'down' });
  assert.equal(ui.focusId, 'list:r:0');
  const s = ui.scrollState('list:scroll');
  const vis = (s.view / 9) | 0;
  for (let i = 0; i < vis + 3; i++) env.ev({ type: 'down' });
  assert.equal(ui.focusId, `list:r:${vis + 3}`);
  assert.equal(st.sel, vis + 3, 'selection follows the keyboard focus');
  assert.ok(s.top > 0 && s.top % 9 === 0, 'scrolled by whole rows');
  const r = ui.rect(ui.focusId);
  assert.ok(r && r.y1 <= 240, 'the focused row is declared (visible)');
  env.ev({ type: 'end' }); assert.equal(ui.focusId, 'list:r:59'); assert.equal(s.top, s.max);
  env.ev({ type: 'home' }); assert.equal(ui.focusId, 'list:r:0'); assert.equal(s.top, 0);
  env.ev({ type: 'pageDown' }); assert.equal(ui.focusId, `list:r:${vis - 1}`);
  const f = env.ev({ type: 'fire' });
  assert.deepEqual(f, { used: true, action: 'open' });
  assert.equal(st.fired, vis - 1);
  env.ev({ type: 'home' }); env.ev({ type: 'up' });
  assert.equal(ui.focusId, 'list:h:name', 'up from the first row reaches the header');
  env.ev({ type: 'fire' }); assert.deepEqual(st.sort, { key: 'name', dir: 1 });
  env.ev({ type: 'fire' }); assert.deepEqual(st.sort, { key: 'name', dir: -1 }, 'again = reverse');
});

test('table: header click sorts (▲ first for text, ▼ for right-aligned numbers); row click selects then fires', () => {
  const st = { sel: -1 };
  const env = setup(tableScreen(st));
  env.ev({ type: 'pdown', x: 210, y: 45, button: 0, kind: M }); env.ev({ type: 'pup', x: 210, y: 45, kind: M });
  env.ev({ type: 'tap', x: 210, y: 45, kind: M });
  assert.deepEqual(st.sort, { key: 'age', dir: -1 });
  env.ev({ type: 'tap', x: 150, y: 56, kind: M });
  assert.equal(st.sel, 0);
  const r = env.ev({ type: 'tap', x: 150, y: 56, kind: M });
  assert.equal(r.action, 'open');
});

test('wheel scrolls the container under the pointer by whole rows', () => {
  const st = { sel: -1 };
  const env = setup(tableScreen(st));
  const s = env.ui.scrollState('list:scroll');
  assert.equal(env.ev({ type: 'wheel', dy: 100, x: 150, y: 100, kind: M }).used, true);
  assert.equal(s.top, 3 * 9, '100 px = 3 steps of one row');
  env.ev({ type: 'wheel', dy: 16, x: 150, y: 100 });
  env.ev({ type: 'wheel', dy: 16, x: 150, y: 100 });
  assert.equal(s.top, 4 * 9, 'small deltas accumulate');
  env.ev({ type: 'wheel', dy: -1000, x: 150, y: 100 });
  assert.equal(s.top, 0);
  assert.equal(env.ev({ type: 'wheel', dy: 100, x: 500, y: 300 }).used, false, 'not over a scroll container');
});

test('scroll-bar thumb drag scrolls', () => {
  const env = setup(tableScreen({ sel: -1 }));
  const th = env.ui.rect('list:scroll:thumb');
  assert.ok(th);
  env.ev({ type: 'pdown', x: th.x0 + 2, y: th.y0 + 2, button: 0, kind: M });
  assert.equal(env.ui.dragMode, 'thumb');
  env.ev({ type: 'pmove', x: th.x0 + 2, y: th.y0 + 80, kind: M });
  assert.ok(env.ui.scrollState('list:scroll').top > 0);
  env.ev({ type: 'pup', x: th.x0 + 2, y: th.y0 + 80, kind: M });
  assert.equal(env.ui.dragMode, null);
});

test('tooltip: after 24 ticks of mouse stillness; info shows it for the focused region; help line', () => {
  const env = setup((ui) => { W.button(ui, 'b', 100, 100, 'SIMULATE', { fire() {}, tip: ['SIMULATE (S)', 'INSTANT RESULT'], help: 'PLAY THE MATCH INSTANTLY' }); });
  const { ui } = env;
  env.ev({ type: 'hover', x: 110, y: 105, kind: M });
  assert.equal(ui.hoverId, 'b');
  assert.equal(ui.help, 'PLAY THE MATCH INSTANTLY');
  env.f(TIP_DELAY - 1); assert.equal(ui.tipShown, null);
  env.f(TIP_DELAY); assert.equal(ui.tipShown, 'b');
  env.ev({ type: 'hover', x: 112, y: 105, kind: M });
  assert.equal(ui.tipShown, null, 'moving hides it');
  env.f(TIP_DELAY * 2 + 1); assert.equal(ui.tipShown, 'b');
  assert.equal(ui.cursor, 'hand');
  // keys: info toggles the focused region's tooltip
  env.device = 'key';
  env.ui.focus('b'); env.f(100);
  assert.equal(ui.tipShown, null);
  env.ev({ type: 'info' }); assert.equal(ui.tipShown, 'b');
  env.ev({ type: 'info' }); assert.equal(ui.tipShown, null);
  env.ev({ type: 'info' }); env.ev({ type: 'back' }); assert.equal(ui.tipShown, null, 'back closes it');
});

test('touch long press (ctx) shows the tooltip of a region without a context menu', () => {
  const env = setup((ui) => { ui.region('flag', 50, 50, 80, 60, { tip: ['OVER BUDGET'] }); });
  env.ev({ type: 'ctx', x: 60, y: 55, kind: 'touch' });
  assert.equal(env.ui.tipShown, 'flag');
});

test('context menu: open by right click, navigate, run, close (back / click outside); keys open it at the focus', () => {
  const st = { sel: -1 };
  const env = setup(tableScreen(st));
  const { ui } = env;
  assert.equal(env.ev({ type: 'ctx', x: 150, y: 74, kind: M }).used, true);
  assert.equal(ui.menuOpen, true);
  assert.equal(ui.focusId, 'list:r:2', 'right click focuses the row');
  env.ev({ type: 'down' }); assert.equal(ui.menuHover, 0);
  env.ev({ type: 'down' }); assert.equal(ui.menuHover, 3, 'skips the disabled item and the separator');
  const r = env.ev({ type: 'fire' });
  assert.deepEqual(r, { used: true, action: 'short' });
  assert.equal(ui.menuOpen, false);
  env.ev({ type: 'ctx', x: 150, y: 74, kind: M }); env.ev({ type: 'back' }); assert.equal(ui.menuOpen, false);
  env.ev({ type: 'ctx', x: 150, y: 74, kind: M });
  env.ev({ type: 'pdown', x: 600, y: 300, button: 0, kind: M }); env.ev({ type: 'pup', x: 600, y: 300, kind: M }); env.ev({ type: 'tap', x: 600, y: 300, kind: M });
  assert.equal(ui.menuOpen, false, 'a click outside closes it (and is swallowed)');
  // mouse: hover an item and click it
  env.ev({ type: 'ctx', x: 150, y: 74, kind: M });
  env.ev({ type: 'hover', x: 160, y: 79, kind: M });
  assert.equal(ui.menuHover, 0);
  assert.equal(ui.cursor, 'hand');
  assert.equal(env.ev({ type: 'tap', x: 160, y: 79, kind: M }).action, 'view');
  // keys: ctx on the focused row, the first item is highlighted
  env.device = 'key'; env.f();
  env.ev({ type: 'ctx', kind: 'key' });
  assert.equal(ui.menuOpen, true); assert.equal(ui.menuHover, 0);
});

test('modal: blocks regions below; FIRE runs the default button, back the cancel button', () => {
  let below = 0;
  const env = setup((ui) => { W.button(ui, 'under', 300, 170, 'UNDER', { fire: () => { below++; } }); });
  const { ui } = env;
  const log = [];
  ui.modal({ title: 'RELEASE?', lines: ['HE LEAVES FOR FREE'], danger: true, buttons: [{ label: 'YES', kind: 'danger', run: () => (log.push('yes'), 'released') }, { label: 'NO', cancel: true, run: () => log.push('no') }], def: 1 });
  env.f();
  assert.equal(ui.modalOpen, true);
  assert.equal(env.ev({ type: 'tap', x: 305, y: 175, kind: M }).used, true);
  assert.equal(below, 0, 'the region below is blocked');
  assert.equal(env.ev({ type: 'down' }).used, true, 'arrows move between the modal buttons (NO → YES)');
  assert.deepEqual(env.ev({ type: 'fire' }), { used: true, action: 'released' });
  assert.deepEqual(log, ['yes']); assert.equal(ui.modalOpen, false);
  ui.modal({ title: 'SURE?', lines: [], buttons: [{ label: 'OK', kind: 'primary', run: () => log.push('ok') }, { label: 'CANCEL', cancel: true, run: () => log.push('cancel') }] });
  env.f();
  env.ev({ type: 'back' });
  assert.deepEqual(log, ['yes', 'cancel']);
  ui.modal({ title: 'SURE?', lines: ['X'], buttons: [{ label: 'OK', kind: 'primary', run: () => log.push('ok') }] });
  env.f();
  assert.equal(env.ev({ type: 'fire' }).used, true, 'default = the primary button');
  assert.deepEqual(log, ['yes', 'cancel', 'ok']);
  // the mouse clicks a modal button
  ui.modal({ title: 'SURE?', lines: ['X'], buttons: [{ label: 'GO', kind: 'primary', run: () => 'go' }] });
  env.f();
  const L = env.L;
  let bx = -1, by = -1;
  for (let y = 0; y < L.h && bx < 0; y++) for (let x = 0; x < L.w; x++) if (L.px[y * L.w + x] === 11 + 1 && L.px[y * L.w + x + 4] === 11 + 1) { bx = x; by = y; break; }   // yellow button fill
  assert.ok(bx >= 0);
  env.ev({ type: 'hover', x: bx + 3, y: by + 3, kind: M });
  assert.equal(ui.cursor, 'hand');
  assert.equal(env.ev({ type: 'tap', x: bx + 3, y: by + 3, kind: M }).action, 'go');
});

function dndScreen(st) {
  return (ui) => {
    ui.region('src', 20, 20, 80, 30, { drag: () => ({ id: 7 }), dragLabel: 'PLAYER 7', tip: ['PLAYER 7'] });
    W.dropZone(ui, 'ok', [200, 20, 260, 60], 'SHORTLIST', () => ({ ok: true, label: 'ADD' }), (p) => { st.dropped.push(['ok', p.id]); return 'added'; });
    W.dropZone(ui, 'full', [200, 80, 260, 120], 'BENCH', () => ({ ok: false, label: 'FULL' }), () => { st.dropped.push(['full']); });
  };
}

test('drag and drop by mouse: 4-px threshold, accepting / refusing targets, release drops, tap suppressed', () => {
  const st = { dropped: [] };
  const env = setup(dndScreen(st));
  const { ui } = env;
  env.ev({ type: 'pdown', x: 30, y: 25, button: 0, kind: M });
  env.ev({ type: 'pmove', x: 33, y: 25, kind: M });
  assert.equal(ui.dragMode, 'pending', 'below the threshold');
  env.ev({ type: 'pmove', x: 40, y: 25, kind: M });
  assert.equal(ui.dragMode, 'mouse');
  assert.equal(ui.cursor, 'grab');
  env.ev({ type: 'pmove', x: 230, y: 100, kind: M });
  assert.equal(ui.dragOver, 'full');
  assert.equal(ui.tipShown, 'full', 'the refusal label shows as a tooltip');
  env.ev({ type: 'pup', x: 230, y: 100, kind: M });
  assert.equal(env.ev({ type: 'tap', x: 230, y: 100, kind: M }).used, true);
  assert.deepEqual(st.dropped, [], 'refused: nothing dropped');
  env.ev({ type: 'pdown', x: 30, y: 25, button: 0, kind: M });
  env.ev({ type: 'pmove', x: 230, y: 40, kind: M });
  assert.equal(ui.dragOver, 'ok');
  // the widget sees its drop state while dragging
  const r = env.ev({ type: 'pup', x: 230, y: 40, kind: M });
  assert.deepEqual(r, { used: true, action: 'added' });
  assert.deepEqual(st.dropped, [['ok', 7]]);
  assert.equal(ui.dragMode, null);
  // touch: 8 px threshold
  env.ev({ type: 'pdown', x: 30, y: 25, button: 0, kind: 'touch' });
  env.ev({ type: 'pmove', x: 37, y: 25, kind: 'touch' });
  assert.equal(ui.dragMode, 'pending');
  env.ev({ type: 'pmove', x: 40, y: 25, kind: 'touch' });
  assert.equal(ui.dragMode, 'mouse');
  env.ev({ type: 'pcancel', x: 40, y: 25, kind: 'touch' });
  assert.equal(ui.dragMode, null);
});

test('drop state reaches the widgets: region() reports drop ok / no while dragging', () => {
  const st = { dropped: [] }, seen = {};
  const env = setup((ui) => { dndScreen(st)(ui); seen.ok = ui.region('probe-ok', 400, 20, 420, 30, { drop: { accept: () => true, onDrop() {} } }).drop; });
  env.ev({ type: 'pdown', x: 30, y: 25, button: 0, kind: M });
  env.ev({ type: 'pmove', x: 60, y: 60, kind: M });
  assert.equal(seen.ok, 'ok');
  env.ev({ type: 'pup', x: 60, y: 60, kind: M });
  assert.equal(seen.ok, null);
});

test('carry mode by keys: ctx → PICK UP, arrows choose accepting targets, FIRE drops, back cancels', () => {
  const st = { dropped: [] };
  const env = setup((ui) => { dndScreen(st)(ui); W.dropZone(ui, 'ok2', [200, 140, 260, 180], 'COMPARE', () => true, (p) => { st.dropped.push(['ok2', p.id]); }); }, { device: 'key' });
  const { ui } = env;
  ui.focus('src'); env.f();
  env.ev({ type: 'ctx', kind: 'key' });
  assert.equal(ui.menuOpen, true);
  assert.equal(ui.menuHover, 0, 'PICK UP is the only item');
  env.ev({ type: 'fire' });
  assert.equal(ui.dragMode, 'carry');
  assert.equal(ui.dragOver, 'ok', 'nearest accepting target first');
  env.ev({ type: 'down' });
  assert.equal(ui.dragOver, 'ok2', 'skips the refusing BENCH');
  env.ev({ type: 'up' }); assert.equal(ui.dragOver, 'ok');
  env.ev({ type: 'down' });
  env.ev({ type: 'fire' });
  assert.deepEqual(st.dropped, [['ok2', 7]]);
  assert.equal(ui.dragMode, null);
  // FIRE on a focused draggable without fire also picks it up; back cancels
  env.ev({ type: 'fire' }); assert.equal(ui.dragMode, 'carry');
  env.ev({ type: 'back' }); assert.equal(ui.dragMode, null);
  assert.equal(ui.help !== '', true);
});

test('touch: a vertical finger move on a draggable row pans the list instead of dragging', () => {
  const env = setup(tableScreen({ sel: -1 }));
  const s = env.ui.scrollState('list:scroll');
  env.ev({ type: 'pdown', x: 150, y: 200, button: 0, kind: 'touch' });
  env.ev({ type: 'pmove', x: 151, y: 150, kind: 'touch' });
  assert.equal(env.ui.dragMode, 'pan');
  assert.ok(s.top >= 45);
  env.ev({ type: 'pup', x: 151, y: 150, kind: 'touch' });
  assert.equal(env.ev({ type: 'tap', x: 151, y: 150, kind: 'touch' }).used, true, 'the tap after a pan is swallowed');
});

test('toasts: newest on top, max 3, expire after 4 s at 60 ticks/s; click runs go and closes', () => {
  const env = setup((ui) => { drawFrame(ui, FRAME_SAMPLE, { active: 'hub' }); });
  const { ui } = env;
  ui.toast({ kind: 'info', lines: ['A'] });
  env.f(10);
  ui.toast({ kind: 'offer', lines: ['B'], go: () => 'offers' });
  ui.toast({ kind: 'done', lines: ['C'] }); ui.toast({ kind: 'bad', lines: ['D'] });
  env.f(10);
  assert.deepEqual(ui.toasts.map((t) => t.lines[0]), ['D', 'C', 'B']);
  assert.equal(TOAST_LIFE, 240);
  const b = ui.toasts[2];
  assert.ok(b.y0 >= 17, 'under the top bar');
  assert.equal(env.ev({ type: 'tap', x: b.x0 + 20, y: b.y0 + 4, kind: M }).action, 'offers');
  assert.equal(ui.toasts.length, 2);
  env.f(10 + TOAST_LIFE - 1); assert.equal(ui.toasts.length, 2);
  env.f(10 + TOAST_LIFE); assert.equal(ui.toasts.length, 0);
});

test('cursor kinds: arrow, hand over clickable / draggable, grab while dragging', () => {
  const env = setup((ui) => { W.button(ui, 'b', 100, 100, 'GO', { fire() {} }); ui.region('d', 20, 20, 80, 30, { drag: 1 }); ui.region('t', 200, 200, 220, 210, { tip: ['X'] }); });
  const { ui } = env;
  env.ev({ type: 'hover', x: 5, y: 300, kind: M }); assert.equal(ui.cursor, 'arrow');
  env.ev({ type: 'hover', x: 105, y: 105, kind: M }); assert.equal(ui.cursor, 'hand');
  env.ev({ type: 'hover', x: 205, y: 205, kind: M }); assert.equal(ui.cursor, 'arrow', 'a tooltip-only region');
  env.ev({ type: 'hover', x: 30, y: 25, kind: M }); assert.equal(ui.cursor, 'hand');
  env.ev({ type: 'pdown', x: 30, y: 25, button: 0, kind: M }); env.ev({ type: 'pmove', x: 50, y: 50, kind: M });
  assert.equal(ui.cursor, 'grab');
});

test('text box: click focuses, char / paste / Backspace reach it, ui.textFocus', () => {
  const st = { v: '' };
  const env = setup((ui) => { W.textBox(ui, 'name', [100, 20, 200, 30], st.v, { label: 'NAME:', onChar: (c) => { st.v += c; }, onBack: () => { st.v = st.v.slice(0, -1); } }); });
  const { ui } = env;
  assert.equal(env.ev({ type: 'char', ch: 'A' }).used, false, 'not focused yet');
  env.ev({ type: 'tap', x: 150, y: 25, kind: M });
  assert.equal(ui.textFocus, true);
  env.ev({ type: 'char', ch: 'L' }); env.ev({ type: 'paste', text: 'AU' });
  assert.equal(st.v, 'LAU');
  env.ev({ type: 'back', code: 'Backspace' });
  assert.equal(st.v, 'LA');
  assert.equal(env.ev({ type: 'back' }).used, false, 'Esc (no code) is left to the screen');
});

test('regions are resolved against the last drawn frame; hover state reported to the widget', () => {
  let state = null;
  const env = setup((ui) => { state = ui.region('r', 10, 10, 50, 20, { fire() {} }); });
  env.ev({ type: 'hover', x: 20, y: 15, kind: M });
  assert.equal(state.hover, true);
  env.device = 'key'; env.f();
  assert.equal(state.hover, false, 'no hover look while keys are in use');
  assert.equal(env.ui.focusVisible, true);
});

test('frame: rail is the nav group, badge is a drop target, help line from the hovered item', () => {
  const st = { got: null };
  const model = { ...FRAME_SAMPLE, badgeDrop: { accept: (p) => ({ ok: p.ok, label: p.ok ? 'BID' : 'NFS' }), onDrop: (p) => { st.got = p; return 'bid'; } } };
  let rect = null, navHit = null;
  const env = setup((ui) => {
    rect = drawFrame(ui, model, { active: 'market', onNav: (it) => { navHit = it.id; return 'nav:' + it.id; } });
    ui.region('row', 200, 100, 300, 110, { drag: { ok: true } });
  });
  assert.deepEqual(rect, { x0: 89, y0: 17, x1: 639, y1: 345 });
  const { ui } = env;
  const o = ui.rect('nav:offers'), oy = (o.y0 + o.y1) >> 1;   // U64: the place depends on the number of rail items
  env.ev({ type: 'hover', x: 40, y: oy, kind: M });
  assert.equal(ui.hoverId, 'nav:offers');
  assert.equal(ui.help, 'BIDS FOR YOUR PLAYERS');
  assert.equal(env.ev({ type: 'tap', x: 40, y: oy, kind: M }).action, 'nav:offers');
  assert.equal(navHit, 'offers');
  env.ev({ type: 'pdown', x: 250, y: 105, button: 0, kind: M });
  env.ev({ type: 'pmove', x: 8, y: 8, kind: M });
  assert.equal(ui.dragOver, 'frame:badge');
  assert.equal(env.ev({ type: 'pup', x: 8, y: 8, kind: M }).action, 'bid');
  assert.deepEqual(st.got, { ok: true });
});

test('compact frame: content rect and 5 tabs of w/5 × 22', () => {
  const L = createLayer(480, 270), ui = createUI({ mode: 'compact' });
  ui.frame(L, 0, { device: 'touch' });
  const r = drawFrame(ui, FRAME_SAMPLE, { active: 'offers', mode: 'compact' });
  ui.end();
  assert.deepEqual(r, { x0: 0, y0: 14, x1: 479, y1: 235 });
  const t = ui.rect('nav:market');
  assert.deepEqual([t.x0, t.y0, t.x1, t.y1], [192, 248, 287, 269]);
  assert.equal(ui.rect('nav:club').group, 'nav');
});

test('deterministic: same events and ticks → identical pixels', () => {
  const runOnce = () => {
    const st = { sel: -1 };
    const env = setup((ui) => { drawFrame(ui, FRAME_SAMPLE, { active: 'market' }); tableScreen(st)(ui); });
    env.ev({ type: 'hover', x: 150, y: 80, kind: M }); env.f(30);
    env.ui.toast({ kind: 'done', lines: ['DEAL DONE'] }); env.f(40);
    return Buffer.from(env.L.px).toString('base64');
  };
  assert.equal(runOnce(), runOnce());
});
