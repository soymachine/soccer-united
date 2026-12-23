// U8 front: keyboard remap (engine/input bindings + the CONTROLS screen) and the
// co-op room entry in the PLAY menu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BINDINGS, KEY_ACTIONS, loadBindings, saveBindings, rebind, keyLabel, RESERVED_KEYS } from '../src/engine/input/index.js';
import { createMenus } from '../src/game/menus.js';

const mem = (init) => { const m = new Map(init ? [['su.keys', init]] : []); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m }; };

test('bindings: defaults, save → load round trip, junk ignored', () => {
  assert.deepEqual(loadBindings(mem()), DEFAULT_BINDINGS.map((p) => ({ ...p })));
  const b = rebind(DEFAULT_BINDINGS, 1, 'shoot', 'KeyK');
  const st = mem(); saveBindings(b, st);
  const back = loadBindings(st);
  assert.deepEqual(back[1].shoot, ['KeyK']);
  assert.deepEqual(back[0].fire, ['Space']);
  const junk = loadBindings(mem(JSON.stringify([{ fire: 'Escape', up: 42, shoot: '<script>' }, 'x'])));
  assert.deepEqual(junk[0].fire, ['Space'], 'a reserved key is not loaded');
  assert.deepEqual(junk[0].up, ['ArrowUp']);
  assert.deepEqual(junk[0].shoot, ['KeyX']);
  assert.deepEqual(loadBindings(mem('{not json')), DEFAULT_BINDINGS.map((p) => ({ ...p })));
});

test('rebind: a key already used elsewhere is swapped (never two actions on one key)', () => {
  const b = rebind(DEFAULT_BINDINGS, 0, 'shoot', 'KeyF');   // P2 FIRE's key
  assert.deepEqual(b[0].shoot, ['KeyF']);
  assert.deepEqual(b[1].fire, ['KeyX'], 'P2 FIRE gets the old P1 SHOOT key');
  const all = b.flatMap((p) => KEY_ACTIONS.map((a) => p[a][0]));
  assert.equal(new Set(all).size, all.length, 'all keys distinct');
  assert.deepEqual(DEFAULT_BINDINGS[0].shoot, ['KeyX'], 'defaults untouched');
});

test('key labels fit the font', () => {
  assert.equal(keyLabel('KeyQ'), 'Q');
  assert.equal(keyLabel('Digit7'), '7');
  assert.equal(keyLabel('ArrowLeft'), '◀');
  assert.equal(keyLabel('Space'), 'SPACE');
  assert.equal(keyLabel('Numpad4'), 'NUM 4');
  assert.ok(RESERVED_KEYS.has('Escape') && RESERVED_KEYS.has('KeyP'));
});

function menus() {
  let keys = DEFAULT_BINDINGS, cap = [];
  const rooms = [];
  const env = {
    actions() {}, bindings: () => keys, setBindings: (b) => { keys = b; }, captureKey: (on) => cap.push(on),
    roomApi: async () => ({ createRoom: async (o) => { rooms.push(o); return { code: 'ABCDE', on() {}, close() {} }; } }),
    lastDevice: () => 'key',
  };
  const m = createMenus({ teams: { teams: [{ code: 'AAA', name: 'A', kits: { home: {} } }, { code: 'BBB', name: 'B', kits: { home: {} } }] }, options: {}, env });
  return { m, keys: () => keys, cap, rooms };
}

test('CONTROLS: FIRE on a cell waits for a key; the key is bound (swap), ESC cancels, RESET restores', () => {
  const { m, keys, cap } = menus();
  m.go('options'); m.go('controls');
  for (let k = 0; k < 5; k++) m.handle({ type: 'down' });     // SHOOT row
  m.handle({ type: 'right' });                                  // P2 column
  m.handle({ type: 'fire' });
  assert.equal(cap.at(-1), true, 'capture on');
  m.handle({ type: 'keycap', code: 'KeyL' });
  assert.equal(cap.at(-1), false, 'capture off');
  assert.deepEqual(keys()[1].shoot, ['KeyL']);
  m.handle({ type: 'fire' }); m.handle({ type: 'keycap', code: 'Space' });   // P1 FIRE's key → swap
  assert.deepEqual(keys()[1].shoot, ['Space']);
  assert.deepEqual(keys()[0].fire, ['KeyL']);
  m.handle({ type: 'fire' }); m.handle({ type: 'keycap', code: 'Escape' });  // cancel
  assert.deepEqual(keys()[1].shoot, ['Space']);
  m.handle({ type: 'fire' }); m.handle({ type: 'keycap', code: 'KeyP' });    // reserved: refused
  assert.deepEqual(keys()[1].shoot, ['Space']);
  for (let k = 0; k < 9; k++) m.handle({ type: 'down' });      // RESET KEYS (U92: + GUARD, ASK RUN, ASK NEAR; U9: past the FIRE2 and THROUGH rows; U10: + SPRINT; U11: + KEEPER; U17 J2: + LOOK)
  m.handle({ type: 'fire' });
  assert.deepEqual(keys(), DEFAULT_BINDINGS);
  m.handle({ type: 'down' }); m.handle({ type: 'fire' });
  assert.equal(m.screen, 'howto');
  m.handle({ type: 'back' });
  assert.equal(m.screen, 'controls');
});

test('PLAY menu: ONLINE: CO-OP ROOM creates a room with coop', async () => {
  const { m, rooms } = menus();
  m.go('play');
  const it = m.items().find((x) => x.label === 'ONLINE: CO-OP ROOM');
  assert.ok(it, 'co-op entry');
  it.fire();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(rooms.at(-1)?.coop, true);
  assert.equal(m.room.coop, true);
});
