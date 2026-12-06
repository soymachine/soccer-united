// engine/core: fixed-step loop (driven by a fake clock) and the scene registry.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createLoop } from '../src/engine/core/loop.js';
import { createScene } from '../src/engine/core/scene.js';

function fakeLoop(extra = {}) {
  const steps = [], renders = [];
  const loop = createLoop({ step: (dt, tick) => steps.push([dt, tick]), render: (a, f) => renders.push([a, f]),
    raf: () => 0, caf: () => {}, now: () => 0, keepRunningHidden: true, ...extra });
  return { loop, steps, renders };
}

test('loop runs fixed 60 Hz steps with interpolation alpha', () => {
  const { loop, steps, renders } = fakeLoop();
  assert.equal(loop.advance(1 / 60 * 2.5), 2);
  assert.ok(Math.abs(renders[0][0] - 0.5) < 1e-9, `alpha ${renders[0][0]}`);
  let n = 0; for (let i = 0; i < 144; i++) n += loop.advance(1 / 144); // 1 s at 144 Hz
  assert.ok(n === 60 || n === 61, `steps in 1 s: ${n}`);
  assert.ok(steps.every(([dt]) => dt === 1 / 60));
  assert.deepEqual(steps.slice(0, 3).map((s) => s[1]), [0, 1, 2]);
  assert.equal(loop.tick, steps.length);
});

test('loop clamps long frames (0.25 s) and honours pause/speed', () => {
  const { loop } = fakeLoop();
  assert.equal(loop.advance(5), 15);                // clamp → 0.25 s = 15 steps
  assert.ok(loop.stats.droppedTime >= 4.75 - 1e-9);
  loop.pause(); assert.equal(loop.advance(0.1), 0); loop.resume();
  loop.speed = 0.5; assert.equal(loop.advance(0.2), 6);
  loop.speed = 1; loop.stepN(3); assert.equal(loop.tick, 15 + 6 + 3);
});

test('loop start uses the scheduler', () => {
  let cb = null, t = 0;
  const { loop, steps } = fakeLoop({ raf: (f) => { cb = f; return 1; }, now: () => t });
  loop.start();
  cb(); t = 100; cb(); // 0.1 s
  assert.equal(steps.length, 6);
  loop.stop(); assert.equal(loop.running, false);
});

test('scene registry iterates in stable id order', () => {
  const sc = createScene();
  sc.add({ kind: 'player', id: 7 }); sc.add({ kind: 'ball', id: 100 }); sc.add({ kind: 'player', id: 2 });
  sc.add({ kind: 'goal', id: 'goalTop' }); sc.add({ kind: 'player', id: 15 });
  assert.deepEqual(sc.all().map((o) => o.id), [2, 7, 15, 100, 'goalTop']);
  assert.deepEqual(sc.ofKind('player').map((o) => o.id), [2, 7, 15]);
  sc.add({ kind: 'player', id: 7, x: 1 });                 // replace
  assert.equal(sc.get(7).x, 1); assert.equal(sc.size, 5);
  sc.remove(2); assert.deepEqual(sc.ofKind('player').map((o) => o.id), [7, 15]);
  const seen = []; sc.each((o) => seen.push(o.id), 'player'); assert.deepEqual(seen, [7, 15]);
  assert.deepEqual(sc.ofKind('nothing'), []);
  assert.throws(() => sc.add({ id: 1 }));
  sc.clear(); assert.equal(sc.size, 0);
});
