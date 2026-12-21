// U25 (R0, docs/research/SIM-REALISM-PLAN.md): deterministic academies (tools/qa/academy.mjs) as behaviour
// regression tests. Fixed scenes, CPU on both sides, 12 seeds each. The bands sit around the U25 baseline
// (docs/tracking/rounds/U25/academy.md): a change that moves a rate outside them changed the behaviour
// on purpose (update the band and say why) or broke it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadAll } from '../tools/qa/fun.mjs';
import { academy, runScene } from '../tools/qa/academy.mjs';

const { T, teams } = loadAll({});
const N = 12;

test('academies are deterministic (same seed, same outcome)', () => {
  for (const s of ['three_v_one', 'corner', 'throw_own']) assert.deepEqual(runScene(T, teams, s, 5), runScene(T, teams, s, 5), s);
});

test('3 v 1 at 28 m: the attackers often shoot (U25 baseline shot 0.58, goal 0.42; U26 braking receiver 0.33 / 0.25 on these 12 seeds, 0.40 / 0.30 vs 0.43 / 0.27 without it on 30)', () => {
  const r = academy(T, teams, 'three_v_one', N);
  assert.ok(r.shot >= 0.25, `shot ${r.shot}`);
  // U54 (D-U54-2): sprinting carriers shoot sooner, some from outside the box (30 seeds: shot 0.30 -> 0.40, goal 0.27 -> 0.23,
  // box 0.90 -> 0.57)
  assert.ok(r.reachedBox >= 0.4, `box ${r.reachedBox}`);
});

test('counter-attack 3 v 2 from the own half: reaches the box sometimes (U25 baseline box 0.25, lost 0.58)', () => {
  // U55: 30 seeds (U54 and U55 both reach the box 0.13 on 30; on the first 12 U55 reaches it 0 times, U54 twice)
  const r = academy(T, teams, 'counter', 30);
  assert.ok(r.reachedBox >= 0.07 && r.reachedBox <= 0.7, `box ${r.reachedBox}`);
});

test('corner: taken, the ball reaches the box (U25 baseline box 1, a second-ball shot 0.92)', () => {
  const r = academy(T, teams, 'corner', N);
  assert.equal(r.restarted, 1);
  assert.ok(r.reachedBox >= 0.9, `box ${r.reachedBox}`);
});

test('throw-in in the own half: taken, kept, rarely straight back out (U25 throwIn.toMate: untouched out 0.3 -> 0.08, kept 0.6 -> 0.92; U26 braking receiver: untouched 0 on 30 seeds)', () => {
  // U58: 30 seeds (12 sat on the edge: main 0.13.0 kept 0.75 exactly, a changed kick-off before the scene 0.67);
  // on 30 seeds main and U58 both keep 0.63, untouched out 0 / 0.03
  const r = academy(T, teams, 'throw_own', 30);
  assert.equal(r.restarted, 1);
  assert.ok(r.directOut <= 2 / 30, `out untouched ${r.directOut}`);
  assert.ok(r.kept >= 0.55, `kept ${r.kept}`);
});
