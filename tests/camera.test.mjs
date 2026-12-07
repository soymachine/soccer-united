// B3/S7-camera-audio-replay — match camera (src/game/camera.js) acceptance
// (SYNTHESIS §8 S7): "the camera never shows beyond the clamp; no 1-px
// ping-pong jitter in 60 s of play (frame-diff test)".
//
// The frame diff of a scrolling view is the integer camera step between two
// presented frames, so the test records camPx per presented frame over 60 s
// of AI-vs-AI play at 60, 144 and 50 Hz displays (alpha interpolation as in
// engine/core/loop.js) and counts 1-px "blips": the view steps one pixel,
// holds, steps back to where it was and stays (no continued motion) within
// 0.25 s. A real reversal (the ball changes direction) keeps moving and is
// not a blip.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { matchSetup } from '../src/game/teams.js';
import { createMatch } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { createCamera, easeInOut } from '../src/game/camera.js';
import { PX , WORLD_SCALE } from '../src/game/pitch.js';

const { T, teams } = loadData();

/** Run `seconds` of AI play, presenting at `fps`; returns per-frame camPx arrays. */
function runCam(seed, fps, seconds = 60, hook = null) {
  const setup = matchSetup(teams, { seed, humans: [null, null] });
  const st = createMatch(setup), sim = createSim(T), cam = createCamera(T);
  cam.reset(st);
  const out = [0, 0], xs = [], ys = [], dt = 1 / 60;
  let acc = 0;
  for (let f = 0; f < seconds * fps; f++) {
    acc += 1 / fps;
    while (acc >= dt) { acc -= dt; const ev = sim.step(st, [null, null]); if (hook) hook(cam, st, ev); cam.update(st, dt); }
    cam.snap(acc / dt, out);
    xs.push(out[0]); ys.push(out[1]);
  }
  return { xs, ys, cam };
}

/** 1-px there-and-back blips within W frames (then still for W frames). */
export function countBlips(a, W) {
  let n = 0;
  for (let i = 1; i < a.length; i++) {
    const d = a[i] - a[i - 1];
    if (d !== 1 && d !== -1) continue;
    for (let j = i + 1; j <= Math.min(a.length - 1, i + W); j++) {
      if (a[j] !== a[i] && a[j] !== a[i - 1]) break;          // moved on: not a blip
      if (a[j] === a[i - 1]) {
        let cont = false;
        for (let k = j + 1; k <= Math.min(a.length - 1, j + W); k++) if (a[k] !== a[j]) { cont = Math.sign(a[k] - a[j]) === Math.sign(a[j] - a[i]); break; }
        if (!cont) n++;
        break;
      }
    }
  }
  return n;
}

test('camera clamp box is integer and inside the pitch + clampMargin_px', () => {
  const cam = createCamera(T), M = T.camera.clampMargin_px, L = cam.lim;
  for (const k of ['x0', 'x1', 'y0', 'y1']) assert.ok(Number.isInteger(L[k]), k);
  assert.equal(L.x0, -M.side); assert.equal(L.y0, -M.top);
  assert.equal(L.x1 + 319, PX.width + M.side);
  assert.equal(L.y1 + 255, PX.length + M.bottom);
});

test('60 s of play at 60/144/50 Hz: camera never beyond the clamp, no 1-px ping-pong blips', () => {
  const report = [];
  for (const seed of [1, 2, 3, 4, 5]) for (const fps of [60, 144, 50]) {
    const { xs, ys, cam } = runCam(seed, fps);
    const L = cam.lim;
    for (let i = 0; i < xs.length; i++) {
      assert.ok(Number.isInteger(xs[i]) && Number.isInteger(ys[i]), 'integer camPx');
      assert.ok(xs[i] >= L.x0 && xs[i] <= L.x1 && ys[i] >= L.y0 && ys[i] <= L.y1, `frame ${i}: (${xs[i]}, ${ys[i]}) outside the clamp`);
    }
    const W = Math.round(fps * 0.25);
    const bx = countBlips(xs, W), by = countBlips(ys, W);
    let maxStep = 0;
    for (let i = 1; i < xs.length; i++) maxStep = Math.max(maxStep, Math.abs(xs[i] - xs[i - 1]), Math.abs(ys[i] - ys[i - 1]));
    report.push(`seed ${seed} ${fps} Hz: blips ${bx}/${by}, max step ${maxStep} px`);
    assert.equal(bx + by, 0, `seed ${seed} at ${fps} Hz: ${bx} x / ${by} y 1-px ping-pong blips`);
    assert.ok(maxStep <= 16 * WORLD_SCALE, `max per-frame scroll ${maxStep} px`);   // U1: 16 px legacy ×worldScale
  }
  console.log(report.join('\n'));
});

test('blip detector: catches A→A+1→A, ignores real reversals', () => {
  assert.equal(countBlips([5, 5, 6, 6, 5, 5, 5, 5], 4), 1);
  assert.equal(countBlips([5, 6, 7, 7, 6, 5, 4], 4), 0);          // a reversal that keeps going
  assert.equal(countBlips([5, 6, 6, 6, 6, 6, 6, 5, 5], 3), 0);    // back only after the window
});

test('restart/kick-off pans: ease-in-out, inside the clamp, then back to following; focus holds a player', () => {
  const setup = matchSetup(teams, { seed: 4, humans: [null, null] });
  const st = createMatch(setup), cam = createCamera(T);
  cam.reset(st);
  cam.place(PX.centreSpot[0], PX.length - 40);          // the intro start (over a goal)
  const y0 = cam.y;
  cam.panToBall(st, 0.7);
  assert.equal(cam.mode, 'pan');
  const ys = [];
  for (let i = 0; i < 42; i++) { cam.update(st, 1 / 60); ys.push(cam.y); }
  assert.equal(cam.mode, 'follow');
  // monotone, slow at both ends (ease-in-out), arrives at the ball target
  for (let i = 1; i < ys.length; i++) assert.ok(ys[i] <= ys[i - 1] + 1e-9);
  const total = y0 - ys[ys.length - 1];
  assert.ok(total > 50, `pan distance ${total}`);
  assert.ok(y0 - ys[2] < total * 0.05 && ys[ys.length - 4] - ys[ys.length - 1] < total * 0.05, 'eases in and out');
  assert.equal(easeInOut(0.5), 0.5);
  // focus: follows player 5 (not the ball)
  const p = st.players[5];
  p.x = 10; p.y = 20;
  cam.focus(5);
  for (let i = 0; i < 240; i++) cam.update(st, 1 / 60);
  const out = cam.snap(1, [0, 0]);
  assert.ok(Math.abs(out[0] + 160 - Math.max(cam.lim.x0 + 160, p.x * 7.0735)) < 14, 'x on the player (clamped)');
  cam.focus(-1);
  assert.equal(cam.mode, 'follow');
});

test('U1 windup look-ahead: a human winding up moves the follow target windupLead_px along his facing (D-U1-front-2)', async () => {
  const PITCH = await import('../src/game/pitch.js');   // live bindings (U2 pitch presets)
  const st = createMatch(matchSetup(teams, { seed: 3, humans: [{ team: 0 }, null] }));
  const i = st.ctrlOf[0], p = st.players[i], b = st.ball;
  assert.ok(i >= 0);
  const W = T.camera.windupLead_px;
  assert.ok(W > 0);
  const place = (act, face, ctrl = i) => {
    p.x = PITCH.CX; p.y = PITCH.CY; p.act = act; p.face = face; st.ctrlOf[0] = ctrl;
    b.owner = i; b.x = PITCH.CX; b.y = PITCH.CY; b.vx = b.vy = 0;
    const cam = createCamera(T); cam.reset(st); return [cam.x, cam.y];
  };
  const base = place('idle', 0), right = place('windup', 0), up = place('windup', -Math.PI / 2);
  assert.ok(Math.abs(right[0] - base[0] - W) < 1e-6 && Math.abs(right[1] - base[1]) < 1e-6, `${right} vs ${base}`);
  assert.ok(up[1] < base[1] && Math.abs(up[0] - base[0]) < 1e-6, `${up} vs ${base}`);
  // a CPU player winding up (not controlled by a human) does not move the camera
  const cpu = place('windup', 0, -1);
  assert.ok(Math.abs(cpu[0] - base[0]) < 1e-6);
});
