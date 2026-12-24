// U93 (owner: "I cannot control the players with the gamepad"): a pad on any port moves the only human, a trigger
// that does not rest at 0 does not hold GUARD for ever, a missed 'gamepadconnected' event does not lose the pad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createGamepads, DEFAULT_PAD_MAP } from '../src/engine/input/gamepad.js';

const mk = (o = {}) => ({ connected: true, axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), ...o });
/** Pads on ports 0-3; fires the connected event unless told not to. */
function setup(ports, event = true) {
  const keep = globalThis.window; let on = null, t = 1;
  globalThis.window = { addEventListener: (n, f) => { if (n === 'gamepadconnected') on = f; } };
  try { const gp = createGamepads({ getGamepads: () => ports }, () => t++); if (event) on(); return gp; } finally { globalThis.window = keep; }
}
const poll = (gp, n = 1) => { for (let k = 0; k < n; k++) gp.poll(null); };
const lt = (p, v) => { p.buttons[6] = { pressed: v >= 0.5, value: v }; };

test('one human: the pad he uses is his, whatever its port, also beside an idle one', () => {
  for (const at of [0, 1, 3]) for (const ghost of [false, true]) {
    const ports = [null, null, null, null]; if (ghost) ports[0] = mk(); const me = ports[at] = mk({ axes: [1, 0, 0, 0] });
    const gp = setup(ports); poll(gp, 2);
    assert.equal(gp.forSlot(0, true).dx, 1, `port ${at} ghost ${ghost}`);
    me.axes[0] = 0; poll(gp); assert.equal(gp.forSlot(0, true).dx, 0); assert.equal(gp.forSlot(0, true).connected, true);
  }
});

test('one human: he may change pads, and lose one', () => {
  const a = mk({ axes: [1, 0, 0, 0] }), b = mk(), ports = [a, b, null, null], gp = setup(ports); poll(gp);
  assert.equal(gp.forSlot(0, true).dx, 1);
  a.axes[0] = 0; b.axes[0] = -1; poll(gp); assert.equal(gp.forSlot(0, true).dx, -1);
  ports[1] = null; poll(gp); assert.equal(gp.forSlot(0, true), gp.state(0), 'back to the one that is left');
});

test('two humans: each has his pad in port order, holes left out; one pad is the first player\'s only', () => {
  const ports = [null, mk({ axes: [1, 0, 0, 0] }), null, mk({ axes: [-1, 0, 0, 0] })], gp = setup(ports); poll(gp);
  assert.deepEqual([gp.forSlot(0).dx, gp.forSlot(1).dx], [1, -1]);
  ports[3] = null; poll(gp); assert.equal(gp.forSlot(0).dx, 1); assert.equal(gp.forSlot(1).connected, false);
});

test('LT that does not rest at 0 never guards; a real press does, however long', () => {
  for (const rest of [0.5, 1]) { const p = mk(); lt(p, rest); const gp = setup([p]); poll(gp, 50); assert.equal(gp.state(0).guard, false, `rests at ${rest}`); }
  const p = mk(), gp = setup([p]); poll(gp); lt(p, 0.5); poll(gp, 500); assert.equal(gp.state(0).guard, false, 'read as 0 until first touched');
  lt(p, 0); poll(gp); lt(p, 1); poll(gp, 1200); assert.equal(gp.state(0).guard, true);
});

test('SPRINT moved to LT is not the keeper combo with itself', () => {
  const p = mk(), gp = setup([p]); gp.setMap({ ...DEFAULT_PAD_MAP, sprint: [6], guard: [7] }); poll(gp); lt(p, 1); poll(gp, 3);
  assert.deepEqual([gp.state(0).sprint, gp.state(0).keeper], [true, false]);
});

test('a pad already there when the page began to listen is found', () => {
  const gp = setup([mk({ axes: [1, 0, 0, 0] })], false); poll(gp, 40); assert.equal(gp.forSlot(0, true).dx, 1);
});
