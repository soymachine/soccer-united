// B3/S7-camera-audio-replay — goal replay ring buffer (src/game/replay.js) and
// match director (src/game/director.js).
//  1. Replay determinism: every buffered MatchState equals (hashState) the
//     state the live sim produced at that tick, and re-running the sim from
//     the oldest buffered state with the buffered inputs reproduces every
//     following buffered state bit for bit (a human bot on P1, AI elsewhere,
//     up to a real goal).
//  2. The view track plays back exactly what was recorded (figures' joints /
//     axes / roots / facing, ball, camera); in-betweens for the slow motion.
//  3. Director: goal → banner (T_BANNER ticks, camera on the scorer) → rewind
//     → replay (replay_s, last slow_s at 0.5×) → return → live; fire skips;
//     online: no replay (the sim is never held); restart phases start pans.
// The pixel-level check (replayed frames == the original frames) is in
// tests/browser-replay-audio.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, makeBot } from './helpers/sim-harness.mjs';
import { matchSetup } from '../src/game/teams.js';
import { createMatch, copyInto, hashState, createInput } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { createReplay } from '../src/game/replay.js';
import { createDirector } from '../src/game/director.js';
import { createCamera } from '../src/game/camera.js';
import { T_BANNER } from '../src/game/hud.js';

const { T, teams } = loadData();

/** The first seed (of a fixed list) whose bot-vs-CPU match has a goal within 4 min and no offside before it (U57: that has a
 *  replay of its own). The sim's balance changes between rounds. */
const GOAL_SEED = (() => {
  for (const seed of [7, 3, 11, 5, 1, 2, 4, 6, 8, 9, 10, 12, 13, 14, 15]) {
    const st = createMatch(matchSetup(teams, { seed, humans: [{ team: 0 }, null] })), sim = createSim(T), bot = makeBot(0);
    for (let i = 0; i < 60 * 240; i++) {
      const ev = sim.step(st, [bot(st), null]);
      if (ev.some((e) => e.kind === 'offside')) break;
      if (ev.some((e) => e.kind === 'goal')) return seed;
    }
  }
  return -1;
})();

/** Play (bot P1 vs CPU) until the first goal (+extra ticks); records into rp; returns { goalT, hashes }. */
function playToGoal(seed, rp, extra = 0, onTick = null) {
  const setup = matchSetup(teams, { seed, humans: [{ team: 0 }, null] });
  const st = createMatch(setup), sim = createSim(T), bot = makeBot(0);
  const hashes = new Map();
  let goalT = -1;
  for (let i = 0; i < 60 * 300; i++) {
    const inp = [bot(st), null];
    const ev = sim.step(st, inp);
    rp.record(st, inp, ev);
    hashes.set(st.tick, hashState(st));
    if (onTick) onTick(st, ev);
    for (const e of ev) if (e.kind === 'goal' && goalT < 0) goalT = st.tick;
    if (goalT >= 0 && st.tick >= goalT + extra) break;
  }
  return { goalT, hashes, setup, st };
}

test('replay buffer: buffered states == live states; re-sim from the buffer reproduces them (to a real goal)', () => {
  assert.ok(GOAL_SEED > 0, 'a seed with a goal');
  const setup0 = matchSetup(teams, { seed: GOAL_SEED, humans: [{ team: 0 }, null] });
  const rp = createReplay({ T, setup: setup0 });
  const { goalT, hashes, setup } = playToGoal(GOAL_SEED, rp, 30);
  assert.ok(goalT > 0, 'a goal within 5 min');
  assert.equal(rp.newest - rp.oldest + 1, rp.CAP, 'buffer full');
  assert.ok(rp.has(goalT) && rp.CAP >= Math.round((T.camera.replay.replay_s + 1) * 60));
  let bad = 0;
  for (let t = rp.oldest; t <= rp.newest; t++) if (hashState(rp.stateAt(t)) !== hashes.get(t)) bad++;
  assert.equal(bad, 0, 'buffered state mismatches');
  // input determinism: the sim from the oldest buffered state + buffered inputs
  const s2 = createMatch(setup), sim2 = createSim(T), f = [createInput(), createInput()];
  copyInto(s2, rp.stateAt(rp.oldest));
  let rbad = 0, humanTicks = 0, goalSeen = false;
  for (let t = rp.oldest + 1; t <= rp.newest; t++) {
    const a = rp.inputAt(t, 0, f[0]), b = rp.inputAt(t, 1, f[1]);
    if (a) humanTicks++;
    const ev = sim2.step(s2, [a, b]);
    if (ev.some((e) => e.kind === 'goal')) goalSeen = true;
    if (hashState(s2) !== hashes.get(t)) rbad++;
  }
  assert.equal(rbad, 0, 're-simulated state mismatches');
  assert.ok(humanTicks > 0.8 * rp.CAP && goalSeen, 'the re-run covers human input and the goal');
  // events of the goal tick are kept for the replayed sounds
  assert.ok(rp.eventsAt(goalT).some((e) => e.kind === 'goal'));
});

test('view track: recorded figures / ball / camera play back exactly; in-betweens lerp roots', () => {
  const setup = matchSetup(teams, { seed: 3, humans: [null, null] });
  const rp = createReplay({ T, setup, seconds: 2 });
  const mkDraw = (i) => ({ id: i, objId: 40 + i, kind: 'outfield', rootPx: [0, 0], depthKey: 0, joints: new Float32Array(54), axes: new Float32Array(27), restZ: 1, yawStep: 2, face: 0, ramps: { shirt: 1 }, pattern: 'plain', look: { hairStyle: 'short', height: 1 }, flags: 0 });
  const live = Array.from({ length: 22 }, (_, i) => mkDraw(i));
  const mv = { draws: live, cv: { createDraw: mkDraw } };
  const st = createMatch(setup);
  const view = { camPx: [0, 0], characters: [], ball: { x: 0, y: 0, z: 0, rot: [1, 0, 0, 0], hidden: false } };
  const snap = new Map();
  for (let t = 1; t <= 150; t++) {
    st.tick = t;
    rp.record(st, [null, null], []);
    view.characters.length = 0;
    for (let i = 0; i < 22; i++) {
      if (i === 7 && t % 3 === 0) continue;                 // a sent-off / missing figure on some ticks
      const d = live[i];
      for (let j = 0; j < 54; j++) d.joints[j] = Math.fround(t * 0.01 + i + j * 1e-3);
      for (let j = 0; j < 27; j++) d.axes[j] = Math.fround(-t * 0.02 + j);
      d.rootPx[0] = 100 + t + i; d.rootPx[1] = 50 + 2 * t; d.depthKey = d.rootPx[1] * 0.25; d.yawStep = (t + i) % 16; d.face = t * 0.1; d.flags = i & 1;
      view.characters.push(d);
    }
    view.ball.x = t * 0.5; view.ball.y = t; view.ball.z = 0.1; view.ball.rot = [1, 0, 0, t * 1e-3];
    view.camPx[0] = t; view.camPx[1] = -t;
    rp.recordView(t, view);
    snap.set(t, JSON.stringify([view.characters.map((d) => [d.id, Array.from(d.joints), Array.from(d.axes), d.rootPx, d.depthKey, d.yawStep, d.face, d.flags]), [view.ball.x, view.ball.y, view.ball.z, view.ball.rot], view.camPx]));
  }
  rp.bind(mv);
  const out = { camPx: [0, 0], characters: [], ball: null };
  for (let t = rp.oldest; t <= rp.newest; t++) {
    assert.ok(rp.viewAt(t, out, 0));
    const got = JSON.stringify([out.characters.map((d) => [d.id, Array.from(d.joints), Array.from(d.axes), d.rootPx, d.depthKey, d.yawStep, d.face, d.flags]), [out.ball.x, out.ball.y, out.ball.z, out.ball.rot], out.camPx]);
    assert.equal(got, snap.get(t), `tick ${t}`);
  }
  assert.equal(rp.newest - rp.oldest + 1, 120, '2 s buffer');
  // in-between (slow motion): roots / ball / camera half-way, rounded; poses held
  rp.viewAt(100, out, 0.5);
  const d0 = out.characters.find((d) => d.id === 3);
  assert.equal(d0.rootPx[0], Math.round(100 + 100 + 3 + 0.5));
  assert.equal(out.ball.x, 50.25);
  assert.equal(out.camPx[0], Math.round(100.5));
  // a gap in the recorded views (frame drop) falls back to the previous view
  st.tick = 151; rp.record(st, [null, null], []);
  assert.ok(rp.viewAt(151, out, 0));
  assert.equal(out.camPx[0], 150);
});

function directorRun({ online = false, skipAt = -1, seed = GOAL_SEED } = {}) {
  const setup = matchSetup(teams, { seed, humans: [{ team: 0 }, null] });
  const rp = createReplay({ T, setup });
  const cam = createCamera(T);
  const sounds = [];
  const audio = { play: (n) => { sounds.push(n); return true; }, crowd() {}, roar() { sounds.push('roar'); }, ooh() { sounds.push('ooh'); } };
  const dir = createDirector({ T, cam, replay: online ? null : rp, audio, online });
  const st = createMatch(setup), sim = createSim(T), bot = makeBot(0);
  cam.reset(st); dir.start(st);
  const intro = cam.mode;
  const phases = [];
  let focusSeen = -1, held = 0, goalT = -1;
  for (let i = 0; i < 60 * 300; i++) {
    if (dir.holdSim) { dir.held(held === skipAt); held++; phases.push(dir.phase); continue; }
    const inp = [bot(st), null];
    const ev = sim.step(st, inp);
    rp.record(st, inp, ev);
    cam.update(st, 1 / 60);
    dir.live(st, ev);
    phases.push(dir.phase);
    if (ev.some((e) => e.kind === 'goal') && goalT < 0) goalT = st.tick;
    if (dir.phase === 'banner' && cam.mode === 'focus') focusSeen = cam.focusId;
    if (goalT >= 0 && st.phase === 'play') break;
  }
  const runs = {};
  let prev = '';
  for (const p of phases) { if (p !== prev) { (runs[p] = runs[p] || []).push(0); prev = p; } runs[p][runs[p].length - 1]++; }
  return { runs, dir, sounds, intro, focusSeen, goalT, st, cam };
}

test('director: goal → banner on the scorer → rewind → replay (8 s, last 2 s at 0.5×) → return → kick-off pan', () => {
  const { runs, dir, sounds, intro, focusSeen, goalT } = directorRun();
  assert.equal(intro, 'pan', 'intro pan at the first kick-off');
  assert.ok(goalT > 0);
  assert.ok(focusSeen >= 0, 'camera holds on the scorer during the banner');
  assert.deepEqual(runs.banner, [T_BANNER]);
  assert.deepEqual(runs.rewind, [Math.round(T.camera.director.rewind_s * 60)]);
  const R = T.camera.replay;
  assert.deepEqual(runs.replay, [Math.round((R.replay_s - R.slow_s) * 60 + R.slow_s * 60 / R.slowRate)]);
  assert.deepEqual(runs.return, [Math.round(T.camera.director.return_s * 60)]);
  assert.equal(dir.stats.replays, 1);
  assert.ok(dir.stats.pans >= 2, 'intro + the kick-off after the goal');
  // replay window: ends afterGoal_s after the goal, replay_s long
  assert.equal(dir.win.end, goalT + Math.round(R.afterGoal_s * 60));
  assert.equal(dir.win.end - dir.win.start + 1, R.replay_s * 60);
  // sounds: live kicks + the goal roar + the whistle, then the replayed sounds again (roar twice)
  assert.ok(sounds.filter((s) => s === 'roar').length === 2, `roars: ${sounds.filter((s) => s === 'roar').length}`);
  assert.ok(sounds.includes('kick') && sounds.includes('whistle') && sounds.includes('rewind'));
});

test('director: fire skips the replay; online never holds the sim (no replay)', () => {
  const sk = directorRun({ skipAt: 100 });
  assert.equal(sk.dir.stats.skipped, 1);
  assert.deepEqual(sk.runs.replay, [100 - Math.round(T.camera.director.rewind_s * 60) + 1]);   // held ticks 29..99 (the rewind's last tick already shows the replay)
  const on = directorRun({ online: true });
  assert.equal(on.runs.replay, undefined);
  assert.equal(on.runs.rewind, undefined);
  assert.deepEqual(on.runs.banner, [T_BANNER]);
  assert.equal(on.dir.stats.replays, 0);
});
