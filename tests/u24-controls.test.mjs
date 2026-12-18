// U24 (D-U24-6, owner: CONTROLS in the manager's side menu, and the actions on other buttons): the pad's
// in-match buttons are remappable (input/gamepad.js PAD_ACTIONS, saved 'su.pad'), the v2 CONTROLS screen
// captures the next pad button, and the manager rail has CONTROLS (BACK returns to the manager).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGamepads, DEFAULT_PAD_MAP, rebindPad, loadPadMap, savePadMap, padActionLabel } from '../src/engine/input/gamepad.js';
import { menusHarness } from '../tools/qa/lib/menus-ui-harness.mjs';
import { MGR_NAV } from '../src/game/view/mgr-ui/common.js';

// gamepad.js polls only after a 'gamepadconnected' event: a window stub that fires it at once
globalThis.window ??= { addEventListener: (t, f) => { if (t === 'gamepadconnected') f(); } };

/** A fake navigator with one standard pad whose pressed buttons are `down` (a Set of indices). */
function fakePad(down) {
  const pad = { connected: true, axes: [0, 0, 0, 0], get buttons() { return Array.from({ length: 17 }, (_, k) => ({ pressed: down.has(k), value: down.has(k) ? 1 : 0 })); } };
  return { getGamepads: () => [pad, null, null, null] };
}
function padWith(down) { return createGamepads(fakePad(down), () => 0); }
function poll(gp, onNav) { gp.poll(onNav); return gp.state(0); }

test('pad map: defaults (A pass, X shoot, RT sprint, LT+RT keeper); a remap swaps the buttons of two actions', () => {
  const down = new Set([0]);
  const gp = padWith(down);
  let s = poll(gp);
  assert.equal(s.fire, true); assert.equal(s.shoot, false);
  const mp = rebindPad(DEFAULT_PAD_MAP, 'shoot', 0);
  assert.deepEqual(mp.shoot, [0]); assert.deepEqual(mp.fire, [2], 'PASS gets SHOOT\'s old button (X)');
  gp.setMap(mp);
  s = poll(gp); assert.equal(s.shoot, true); assert.equal(s.fire, false);
  down.clear(); down.add(2); s = poll(gp); assert.equal(s.fire, true);
  down.clear(); down.add(6); down.add(7); s = poll(gp); assert.equal(s.sprint, true); assert.equal(s.keeper, true, 'LT + RT = keeper');
  assert.equal(padActionLabel(DEFAULT_PAD_MAP, 'keeper'), 'LT+RT');
});

test('pad capture: the next newly pressed button comes as padcap; the in-match state is idle meanwhile', () => {
  const down = new Set();
  const gp = padWith(down), got = [];
  gp.capture(true);
  poll(gp, (t, i, b) => got.push([t, i, b]));
  down.add(4);
  const s = poll(gp, (t, i, b) => got.push([t, i, b]));
  assert.deepEqual(got, [['padcap', 0, 4]]);
  assert.equal(s.sw, false, 'no in-match action while capturing');
  poll(gp, (t, i, b) => got.push([t, i, b]));
  assert.equal(got.length, 1, 'a held button is reported once');
});

test('pad map storage: saved and loaded; reserved buttons (START, SELECT, d-pad) are refused', () => {
  const mem = new Map(), st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  savePadMap(rebindPad(DEFAULT_PAD_MAP, 'thru', 5), st);
  assert.deepEqual(loadPadMap(st).thru, [5]);
  mem.set('su.pad', JSON.stringify({ fire: [9], shoot: [13] }));
  const l = loadPadMap(st);
  assert.deepEqual(l.fire, [0]); assert.deepEqual(l.shoot, [2]);
});

test('CONTROLS (v2): click a pad cell → capture on; the pressed button is bound (swap), a reserved one refused', () => {
  let map = null, cap = false;
  const h = menusHarness({ env: { padMap: () => map || DEFAULT_PAD_MAP, setPadMap: (m) => { map = m; }, capturePad: (on) => { cap = on; } } });
  h.m.go('title'); h.m.go('play'); h.m.go('options'); h.m.go('controls');
  h.draw('mouse'); h.draw('mouse');
  assert.ok(h.click('ct:pad:shoot'), 'pad cell');
  h.draw('mouse');
  assert.equal(cap, true, 'capturePad(true)');
  h.ev({ type: 'padcap', pad: 0, btn: 0 }); h.draw('mouse');
  assert.equal(cap, false);
  assert.deepEqual(map.shoot, [0]); assert.deepEqual(map.fire, [2]);
  h.click('ct:pad:fire'); h.draw('mouse');
  h.ev({ type: 'padcap', pad: 0, btn: 9 }); h.draw('mouse');
  assert.deepEqual(map.fire, [2], 'START is reserved');
  h.click('ct:pad:thru'); h.draw('mouse');
  h.ev({ type: 'back' }); h.draw('mouse');
  assert.equal(cap, false, 'BACK cancels the capture'); assert.equal(h.m.screen, 'controls');
});

test('manager: the rail has CONTROLS; CONTROLS opened from a manager screen goes back there', () => {
  assert.ok(MGR_NAV.some((n) => n.id === 'controls'), 'rail item');
  const h = menusHarness();
  h.m.go('title'); h.m.go('mgrhub', { replace: true }); h.m.go('controls');
  h.draw('mouse');
  h.ev({ type: 'back' });
  assert.equal(h.m.screen, 'mgrhub');
});
