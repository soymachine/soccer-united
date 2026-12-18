// U16 J1 — single-player mode ("un jugador", docs/design/PLAN-U16.md §2, D-U16-J1-*): the human controls ONE
// footballer for the whole match. Control rules (no switching of any kind; the switch buttons call for the
// ball; the AI carrier honours the call), camera framing (rules 1–4: the player always on screen, together /
// split with hysteresis, eased transitions, no 1-px jitter), the HUD ball arrow, determinism and the codec.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, makeBot } from './helpers/sim-harness.mjs';
import { matchSetup } from '../src/game/teams.js';
import { createMatch, createInput, inputFromVector, hashState } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { createCamera } from '../src/game/camera.js';
import { createHud } from '../src/game/hud.js';
import { createLayer } from '../src/engine/render/font.js';
import { createPalette } from '../src/engine/render/palette.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { setControl } from '../src/game/common.js';
import { humanCaller } from '../src/game/ai/carrier.js';
import { SX, SY, SZ, WIDTH, LENGTH, CX } from '../src/game/pitch.js';

/** 1-px there-and-back blips within W frames (then still for W frames) — as tests/camera.test.mjs countBlips. */
function countBlips(a, W) {
  let n = 0;
  for (let i = 1; i < a.length; i++) {
    const d = a[i] - a[i - 1];
    if (d !== 1 && d !== -1) continue;
    for (let j = i + 1; j <= Math.min(a.length - 1, i + W); j++) {
      if (a[j] !== a[i] && a[j] !== a[i - 1]) break;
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

const { T, teams } = loadData();
const soloSetup = (seed, player, extra = {}) => matchSetup(teams, { seed, humans: [{ team: 0, solo: true, player }, null], ...extra });

// ---------------------------------------------------------------------------------------------------------
// control rules
// ---------------------------------------------------------------------------------------------------------
test('solo setup: slot 0 controls formation slot k from the kick-off; a keeper is the selected keeper', () => {
  for (const k of [0, 3, 6, 9]) {
    const st = createMatch(soloSetup(1, k));
    assert.equal(st.ctrlOf[0], k);
    assert.equal(st.players[k].ctrl, 0);
    assert.equal(st.ctl[0].solo, 1);
    assert.equal(st.ctl[0].gk, k === 0 ? 1 : 0);
  }
  // a normal match is unchanged (no solo fields set; hash identical to a setup without them)
  const a = createMatch(matchSetup(teams, { seed: 3 })), b = createMatch(matchSetup(teams, { seed: 3, humans: [{ team: 0 }, null] }));
  assert.equal(a.ctl[0].solo, 0);
  assert.equal(hashState(a), hashState(b));
});

test('solo: setControl never moves the slot (restart taker, catch, hand-over and send-off all go through it)', () => {
  const st = createMatch(soloSetup(2, 6));
  setControl(st, 0, 9);
  assert.equal(st.ctrlOf[0], 6);
  assert.equal(st.players[9].ctrl, -1);
});

/** A human who presses every switch button now and then (B, Y, LB/RB = B+Y, KEEPER, tap FIRE) and plays. */
function switchHammer(slot) {
  const bot = makeBot(slot), inp = createInput();
  return (st) => {
    const b = bot(st), t = st.tick;
    Object.assign(inp, b); inp.keeper = false;
    const ph = t % 50;
    if (ph < 4) { inp.fire2 = (t % 200) < 100; inp.thru = (t % 200) >= 50; }   // B, B+Y (LB/RB), Y
    if (ph >= 20 && ph < 23) inp.keeper = true;
    if (ph >= 30 && ph < 33 && st.ball.owner !== st.ctrlOf[slot]) inp.fire = true;   // tap FIRE without the ball
    return inp;
  };
}

test('solo: no switching in 3 minutes of play with every switch button hammered (outfielder and keeper)', () => {
  for (const k of [7, 0]) {
    const st = createMatch(soloSetup(5, k, { halfLength_s: 90 })), sim = createSim(T), drive = switchHammer(0);
    let calls = 0, kicks = 0;
    for (let t = 0; t < 60 * 180; t++) {
      const ev = sim.step(st, [drive(st), null]);
      assert.equal(st.ctrlOf[0], k, `tick ${st.tick}: control moved to ${st.ctrlOf[0]}`);
      if (st.ctl[0].call) calls++;
      for (const e of ev) if (e.kind === 'kick') kicks++;
      assert.equal(sim.swNext[0], -1, 'no NEXT-switch marker in single-player mode');
      if (k === 0) assert.equal(st.ctl[0].gk, st.players[0].sentOff ? 0 : 1);
    }
    assert.ok(calls > 0, 'the switch buttons call for the ball');
    assert.ok(kicks > 50, `the match is played (${kicks} kicks)`);
  }
});

test('solo: the human\'s own pass keeps control on him (no hand-over to the receiver)', () => {
  const st = createMatch(soloSetup(11, 9)), sim = createSim(T), bot = makeBot(0);
  let passes = 0;
  for (let t = 0; t < 60 * 120; t++) {
    const ev = sim.step(st, [bot(st), null]);
    for (const e of ev) if (e.kind === 'kick' && e.by === 9 && e.to >= 0 && e.to !== 9) passes++;
    assert.equal(st.ctrlOf[0], 9);
  }
  assert.ok(passes > 0, 'the human passed at least once');
});

/**
 * Calls for the ball at moments a CPU team-mate has it 8–35 m away; counts whether our next kick (within
 * the call) goes to the human. mode: 'none' (the same moments, no button), 'feet' (B), 'space' (Y + a run).
 */
function callStats(mode, seeds = [1, 2, 3, 4]) {
  const tot = { moments: 0, toMe: 0, other: 0 };
  for (const seed of seeds) {
    const st = createMatch(soloSetup(seed, 6, { halfLength_s: 90 })), sim = createSim(T), inp = createInput(), me = 6;
    let pending = -1, cool = 0;
    for (let t = 0; t < 60 * 150 && st.phase !== 'end'; t++) {
      const p = st.players[me], b = st.ball, d = Math.hypot(b.x - p.x, b.y - p.y);
      const ours = b.owner >= 0 && b.owner !== me && st.players[b.owner].team === 0;
      let fire2 = false, thru = false, mx = d < 20 ? b.x - p.x : 0, my = d < 20 ? b.y - p.y : 0;
      if (ours && d > 8 && d < 35 && pending < 0 && cool <= 0 && st.phase === 'play') {
        pending = 96; cool = 120; tot.moments++;
        if (mode === 'feet') fire2 = true; else if (mode === 'space') thru = true;
      }
      if (mode === 'space' && pending > 0) { mx = 0; my = st.half === 1 ? -1 : 1; if (st.players[0].y < LENGTH / 2) my = -my; }
      cool--;
      inputFromVector(mx, my, b.owner === me && (t % 30) === 0, fire2, inp, false, thru, mode === 'space' && pending > 0);
      const ev = sim.step(st, [inp, null]);
      if (pending > 0) {
        pending--;
        for (const e of ev) if (e.kind === 'kick' && e.by !== me && st.players[e.by].team === 0) { if (e.to === me) tot.toMe++; else tot.other++; pending = -1; break; }
        if (pending === 0) pending = -1;
      }
    }
  }
  return tot;
}

test('solo: PIDE (B) makes the CPU carrier pass to the human far more often; PIDE AL HUECO (Y) too', () => {
  const none = callStats('none'), feet = callStats('feet'), space = callStats('space');
  const f = (s) => s.toMe / Math.max(1, s.toMe + s.other);
  // measured (seeds 1–4, 150 s): none ≈ 0.15, feet ≈ 0.5, space ≈ 0.3
  // U24: the faster human A pass (arrive 17 m/s) moved seed 1-4 to none 0.09, feet 0.29 (+0.19): still 3x; the gate is +0.15 and at least 2x
  assert.ok(f(feet) > f(none) + 0.15 && f(feet) > 2 * f(none), `B call: ${JSON.stringify(feet)} vs no call ${JSON.stringify(none)}`);
  assert.ok(f(space) > f(none) + 0.05, `Y call: ${JSON.stringify(space)} vs no call ${JSON.stringify(none)}`);
});

test('solo: humanCaller reads only a solo call of that team; the call ends when he gets the ball / times out', () => {
  const st = createMatch(soloSetup(4, 9));
  assert.equal(humanCaller(st, 0), -1);
  st.ctl[0].call = 2; st.ctl[0].callT = 0;
  assert.equal(humanCaller(st, 0), 9);
  assert.equal(humanCaller(st, 1), -1);
  st.ctl[0].solo = 0;
  assert.equal(humanCaller(st, 0), -1, 'a normal-mode slot never calls');
  // timeout: the call lasts controls.soloCall_s
  const s2 = createMatch(soloSetup(4, 9)), sim = createSim(T), inp = createInput();
  for (let t = 0; t < 60 * 6; t++) sim.step(s2, [inp, null]);
  assert.equal(s2.phase, 'play');
  s2.ctl[0].call = 1; s2.ctl[0].callT = 0;
  const n = Math.round((T.gameplay.controls.soloCall_s + 0.2) * 60);
  let alive = 0;
  for (let t = 0; t < n; t++) { sim.step(s2, [inp, null]); if (s2.ctl[0].call) alive++; }
  assert.equal(s2.ctl[0].call, 0);
  assert.ok(alive <= Math.round(T.gameplay.controls.soloCall_s * 60) + 1, `alive ${alive} ticks`);
});

test('solo: a sent-off single player watches — no switch, the team plays on, the camera follows the ball', () => {
  const st = createMatch(soloSetup(8, 5)), sim = createSim(T), cam = createCamera(T), inp = createInput();
  cam.setSolo(0); cam.reset(st);
  for (let t = 0; t < 60 * 8; t++) { sim.step(st, [inp, null]); cam.update(st, 1 / 60); }
  const p = st.players[5];
  p.sentOff = true; p.x = -4; p.y = LENGTH / 2; p.vx = 0; p.vy = 0;
  let kicksUs = 0;
  for (let t = 0; t < 60 * 60; t++) {
    const ev = sim.step(st, [inputFromVector(1, 0, (t & 7) === 0, (t & 15) === 0, inp), null]);
    cam.update(st, 1 / 60);
    assert.equal(st.ctrlOf[0], 5);
    assert.equal(cam.solo.on, false);
    for (const e of ev) if (e.kind === 'kick' && st.players[e.by].team === 0) kicksUs++;
  }
  assert.ok(kicksUs > 5, `his team plays on (${kicksUs} kicks)`);
});

// ---------------------------------------------------------------------------------------------------------
// determinism and the codec
// ---------------------------------------------------------------------------------------------------------
test('solo: deterministic (same seed + inputs → same hash), and the FULL keyframe carries solo + call', () => {
  const run = () => {
    const st = createMatch(soloSetup(21, 8)), sim = createSim(T), drive = switchHammer(0);
    const hs = [];
    for (let t = 0; t < 60 * 40; t++) { sim.step(st, [drive(st), null]); if (t % 300 === 0) hs.push(hashState(st)); }
    return { st, hs };
  };
  const a = run(), b = run();
  assert.deepEqual(a.hs, b.hs);
  const st = a.st;
  st.ctl[0].call = 2; st.ctl[0].callT = 0.25;
  const dst = createMatch(soloSetup(99, 0));
  decodeFull(encodeFull(st), dst);
  assert.equal(dst.ctl[0].solo, 1); assert.equal(dst.ctl[0].call, 2); assert.equal(dst.ctl[0].callT, 0.25);
  assert.equal(hashState(dst), hashState(st));
  // a normal match's keyframe is unchanged in size by the U16 bits
  const n = createMatch(matchSetup(teams, { seed: 3 })), m = createMatch(matchSetup(teams, { seed: 3 }));
  m.ctl[0].solo = 1; m.ctl[0].call = 1; m.ctl[0].callT = 0;
  assert.equal(encodeFull(m).length, encodeFull(n).length + 9);
  const back = createMatch(matchSetup(teams, { seed: 3 }));
  decodeFull(encodeFull(n), back);
  assert.equal(back.ctl[0].solo, 0); assert.equal(back.ctl[0].callT, -1);
});

// ---------------------------------------------------------------------------------------------------------
// camera (rules 1–4) and the ball arrow
// ---------------------------------------------------------------------------------------------------------
const W = 320, H = 256, SAFE = T.camera.solo.safe;
/** The solo player's body on screen (camPx = top-left). */
function onScreen(st, i, cam) {
  const p = st.players[i];
  return [p.x * SX - cam[0], p.y * SY - 0.85 * SZ - cam[1]];
}
const inView = (x, y) => x >= 0 && x < W && y >= 0 && y < H;
const inSafe = (x, y, pad = 0) => Math.abs(x - W / 2) <= SAFE * W / 2 + pad && Math.abs(y - H / 2) <= SAFE * H / 2 + pad;

/** A frozen open-play state: everybody parked, the ball where we put it (camera scenarios only read the state). */
function scene(player, px, py) {
  const st = createMatch(soloSetup(1, player));
  st.phase = 'play';
  const p = st.players[player];
  p.x = px; p.y = py; p.vx = 0; p.vy = 0;
  return st;
}
function hudFor(st) {
  const setup = soloSetup(1, 0);
  return createHud({ T, setup: { ...setup, kits: ['home', 'home'] }, palette: createPalette(T.render.palette) });
}
/** Step the camera n ticks on a static state; returns the snapped camPx history. */
function settle(cam, st, n, out = [0, 0], xs = [], ys = []) {
  for (let t = 0; t < n; t++) { cam.update(st, 1 / 60); cam.snap(1, out); xs.push(out[0]); ys.push(out[1]); }
  return out;
}

test('camera: keeper with the ball 90 m away — he never leaves the screen, split framing, arrow toward the ball', () => {
  const st0 = createMatch(soloSetup(1, 0));
  const kp = st0.players[0], ownY = kp.y < LENGTH / 2 ? 4 : LENGTH - 4, far = ownY < LENGTH / 2 ? ownY + 90 : ownY - 90;
  const st = scene(0, CX, ownY);
  st.ball.x = CX + 10; st.ball.y = far; st.ball.owner = -1;
  const cam = createCamera(T); cam.setSolo(0); cam.reset(st);
  const out = [0, 0];
  for (let t = 0; t < 120; t++) {
    cam.update(st, 1 / 60); cam.snap(1, out);
    const [x, y] = onScreen(st, 0, out);
    assert.ok(inView(x, y), `tick ${t}: the keeper is off screen (${x}, ${y})`);
  }
  assert.equal(cam.solo.split, true);
  const [x, y] = onScreen(st, 0, out);
  assert.ok(inSafe(x, y), `inside the safe box (${x}, ${y})`);
  // rule 3: about 25 % from the edge opposite the ball (pitch clamp permitting)
  const want = far > ownY ? 0.25 * H : 0.75 * H;
  if (out[1] > cam.lim.y0 && out[1] < cam.lim.y1) assert.ok(Math.abs(y - want) < 12, `y ${y} vs ${want}`);
  const hud = hudFor(st), L = createLayer();
  hud.draw(L, { state: st, prev: st, alpha: 1, camPx: out, radar: true });
  const ba = hud._s.ballArrow;
  assert.equal(ba.tick, st.tick);
  assert.equal(ba.dir, far > ownY ? 'd' : 'u');
  assert.ok(Math.abs(ba.d - 90) <= 2, `distance ${ba.d} m`);
});

test('camera: full-back on the left touchline, ball 90 m away to the right — arrow points right', () => {
  const st = scene(1, 4, LENGTH / 2);
  st.ball.x = WIDTH - 4; st.ball.y = LENGTH / 2 + 30; st.ball.owner = -1;
  const d = Math.hypot(st.ball.x - 4, 30);
  assert.ok(d > 80, `${d} m`);
  const cam = createCamera(T); cam.setSolo(0); cam.reset(st);
  const out = settle(cam, st, 120);
  const [x, y] = onScreen(st, 1, out);
  assert.ok(inView(x, y));
  assert.ok(x < W / 2, 'he is on the side away from the ball');
  const hud = hudFor(st), L = createLayer();
  hud.draw(L, { state: st, prev: st, alpha: 1, camPx: out, radar: true });
  assert.equal(hud._s.ballArrow.dir, 'r');
  assert.ok(Math.abs(hud._s.ballArrow.d - Math.round(d)) <= 1);
  // the arrow is drawn: white pixels near its centre on the right edge
  const ba = hud._s.ballArrow;
  assert.ok(ba.x > W - 20, `arrow x ${ba.x}`);
});

test('camera: striker defending — the ball in his own box ~70 m behind him, he stays on screen', () => {
  const st0 = createMatch(soloSetup(1, 9));
  const own = st0.players[0].y < LENGTH / 2 ? 0 : LENGTH;     // the goal team 0 defends
  const sy = own === 0 ? 75 : LENGTH - 75;
  const st = scene(9, CX + 5, sy);
  st.ball.x = CX - 6; st.ball.y = own === 0 ? 8 : LENGTH - 8; st.ball.owner = 12;
  const cam = createCamera(T); cam.setSolo(0); cam.reset(st);
  const out = [0, 0];
  for (let t = 0; t < 120; t++) {
    cam.update(st, 1 / 60); cam.snap(1, out);
    assert.ok(inView(...onScreen(st, 9, out)), `tick ${t}`);
  }
  const hud = hudFor(st), L = createLayer();
  hud.draw(L, { state: st, prev: st, alpha: 1, camPx: out, radar: true });
  assert.equal(hud._s.ballArrow.dir, own === 0 ? 'u' : 'd');
});

test('camera: ball close → ball-centred (together), the weighted midpoint as they separate; hysteresis, no pumping', () => {
  const st = scene(6, CX, LENGTH / 2);
  const cam = createCamera(T); cam.setSolo(0);
  st.ball.x = CX + 1; st.ball.y = LENGTH / 2 + 1; st.ball.owner = -1;
  cam.reset(st);
  settle(cam, st, 60);
  assert.equal(cam.solo.split, false);
  assert.ok(cam.solo.wb > 0.95, `wb ${cam.solo.wb}`);
  // the ball moves away along x at 15 m/s, then wobbles ±1.5 m around the split threshold for 10 s
  const thr = (SAFE * W) / SX;                         // m at s = 1 along x
  let toggles = 0, last = cam.solo.split;
  const out = [0, 0], xs = [], ys = [];
  for (let t = 0; t < 60 * 14; t++) {
    const tt = t / 60;
    const bx = tt < 4 ? CX + 1 + Math.min(thr, 15 * tt) : CX + thr + 1.5 * Math.sin(tt * 5);
    st.ball.vx = (bx - st.ball.x) * 60; st.ball.x = bx;
    cam.update(st, 1 / 60); cam.snap(1, out); xs.push(out[0]); ys.push(out[1]);
    if (cam.solo.split !== last) { toggles++; last = cam.solo.split; }
    assert.ok(inView(...onScreen(st, 6, out)));
  }
  assert.ok(toggles <= 1, `${toggles} together/split toggles around the threshold`);
  assert.equal(countBlips(xs, 15) + countBlips(ys, 15), 0);
});

test('camera: a split change is an eased transition of ~0.4–0.75 s (S-shaped: starts and ends slow)', () => {
  const st = scene(6, CX, LENGTH / 2);
  st.ball.x = CX + 2; st.ball.y = LENGTH / 2; st.ball.owner = -1;
  const cam = createCamera(T); cam.setSolo(0); cam.reset(st);
  settle(cam, st, 90);
  // a long ball: 60 m up the pitch in one go
  st.ball.y = LENGTH / 2 - 60;
  const ys = [], start = cam.y;
  for (let t = 0; t < 120; t++) { cam.update(st, 1 / 60); ys.push(cam.y); }
  assert.equal(cam.solo.split, true);
  const end = ys[ys.length - 1];
  const total = Math.abs(end - start);
  const v = ys.map((y, i) => Math.abs(y - (i ? ys[i - 1] : start)));
  const peak = Math.max(...v), at = v.indexOf(peak);
  const doneAt = ys.findIndex((y) => Math.abs(y - end) <= 2);
  assert.ok(total > 50, `moved ${total} px`);
  console.log(`transition: ${total.toFixed(0)} px, first ${v[0].toFixed(2)}, peak ${peak.toFixed(2)} px/tick at tick ${at}, settled (±2 px) at tick ${ys.findIndex((y) => Math.abs(y - end) <= 2)}`);
  assert.ok(v[0] < 0.2 * peak, `eases in (first ${v[0].toFixed(1)} vs peak ${peak.toFixed(1)} px/tick)`);
  assert.ok(at >= 5, `peak speed at tick ${at}`);
  assert.ok(doneAt >= 0.4 * 60 && doneAt <= 0.75 * 60, `settled after ${doneAt} ticks`);
});

test('camera: 60 s of AI play at 60/144/50 Hz with a solo player (bot-driven) — always on screen once framed, no 1-px blips', () => {
  const report = [];
  for (const [seed, k] of [[1, 0], [2, 4], [3, 6], [4, 9]]) for (const fps of [60, 144, 50]) {
    const st = createMatch(soloSetup(seed, k)), sim = createSim(T), cam = createCamera(T), bot = makeBot(0);
    cam.setSolo(0); cam.reset(st);
    const out = [0, 0], xs = [], ys = [], dt = 1 / 60;
    let acc = 0, framed = 0, off = 0, unsafe = 0, n = 0;
    for (let f = 0; f < 60 * fps; f++) {
      acc += 1 / fps;
      while (acc >= dt) { acc -= dt; sim.step(st, [bot(st), null]); cam.update(st, dt); framed = cam.solo.on ? framed + 1 : 0; }
      cam.snap(acc / dt, out);
      xs.push(out[0]); ys.push(out[1]);
      if (framed < 90) continue;                       // 1.5 s to ease in after a restart pan
      n++;
      const [x, y] = onScreen(st, k, out);
      if (!inView(x, y)) off++;
      // the safe box is kept unless the view rests on the pitch clamp (he is at a touchline / goal line)
      const clamped = out[0] <= cam.lim.x0 || out[0] >= cam.lim.x1 || out[1] <= cam.lim.y0 || out[1] >= cam.lim.y1;
      if (!inSafe(x, y, 2) && !clamped) unsafe++;
    }
    const W4 = Math.round(fps * 0.25), bl = countBlips(xs, W4) + countBlips(ys, W4);
    report.push(`seed ${seed} slot ${k} ${fps} Hz: framed ${n}, off ${off}, unsafe ${unsafe}, blips ${bl}`);
    assert.ok(n > 600, report.at(-1));
    assert.equal(off, 0, report.at(-1));
    assert.equal(unsafe, 0, report.at(-1));
    assert.equal(bl, 0, report.at(-1));
  }
});
