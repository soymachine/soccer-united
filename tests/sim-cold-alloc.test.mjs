// sim-cold-alloc.test.mjs — allocation of the FIRST match in a fresh process
// (B3-fix-game; B3 fun-det critic: "gate the cold first-match number, not only the
// warmed probe"). A player starts a match seconds after boot, so the number that
// matters is a fresh process: boot warm-up, then one full human-vs-CPU match
// (tests/helpers/sim-cold-probe.mjs; GC-free 600-tick windows).
//
// Measured (B3-fix-game, Node 22): warmUpPhysics only → median ~3.8 KB/tick,
// ~134 MB per match (critic: 4.7 KB, 153 MB); createWarmUp/warmUpSim (≈1.4–2 s
// in Node, run incrementally on the menu by the scene) → median ~0.2–0.3 KB/tick,
// ~7–9 MB per match. The gate is on the warmUpSim path; the steady-state (warm)
// 8 B/tick budget stays a todo in critic-b2-net.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers/sim-harness.mjs';

function coldProbe(warm) {
  const res = spawnSync(process.execPath, ['--expose-gc', '--min-semi-space-size=256', '--max-semi-space-size=256',
    path.join(ROOT, 'tests/helpers/sim-cold-probe.mjs'), '--warm', warm], { encoding: 'utf8', timeout: 240000 });
  assert.equal(res.status, 0, res.stderr);
  return JSON.parse(res.stdout.trim().split('\n').pop());
}

test('cold first match after warmUpSim: ≤ 1 KB/tick median, ≤ 27 MB per match', { timeout: 300000 }, (t) => {
  const p = coldProbe('sim');
  t.diagnostic(`warm-up ${p.warmMs} ms; first match median ${p.median} B/tick, p90 ${p.p90}, max ${p.max}, ${p.mbPerMatch} MB/match (${p.windows} windows)`);
  assert.ok(p.windows >= 10, 'enough GC-free windows');
  assert.ok(p.median <= 1000, `median ${p.median} B/tick`);
  // U15: the same per-tick cost (median 859 vs 868 B, mean 1034 vs 997 B) but the probe match runs 14 % more
  // ticks (25046 vs 21900: more stoppage time) → 24.9–26.2 MB (HEAD before U15: 21.6–22.4) → gate 25 → 27 MB
  assert.ok(p.mbPerMatch <= 27, `${p.mbPerMatch} MB per match`);
});
