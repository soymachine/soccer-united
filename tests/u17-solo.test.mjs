// U17 J2 — single-player mode, part 2 (docs/design/PLAN-U16.md §2, D-U17-J2-*): the full keeper (assisted
// repositioning, limited sweeper, distributions with the charge bars, CALL = a safe back pass), LOOK at the play
// (camera), the position aid (HUD), the substitution guard and the kick-off intro pan fix.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, makeBot } from './helpers/sim-harness.mjs';
import { matchSetup, squadCheck, applySquadChange } from '../src/game/teams.js';
import { createMatch, createInput, inputFromVector, hashState, BALL_FLAGS } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { createCamera } from '../src/game/camera.js';
import { createDirector } from '../src/game/director.js';
import { createHud } from '../src/game/hud.js';
import { createLayer } from '../src/engine/render/font.js';
import { createPalette } from '../src/engine/render/palette.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { catchBall } from '../src/game/actions.js';
import { keeperArcSpot } from '../src/game/ai/keeper.js';
import { backPassSafe } from '../src/game/ai/backpass.js';
import { posAid } from '../src/game/posaid.js';
import { DEFAULT_OPTIONS, OPTION_DEFS } from '../src/game/menus.js';
import { DEFAULT_BINDINGS, KEY_ACTIONS } from '../src/engine/input/index.js';
import { SX, SY, SZ, WIDTH, LENGTH, CX, PENALTY_BOX, defendedEnd } from '../src/game/pitch.js';

const { T, teams } = loadData();
const soloSetup = (seed, player, extra = {}, hx = {}) => matchSetup(teams, { seed, humans: [{ team: 0, solo: true, player, ...hx }, null], ...extra });
const NEUTRAL = createInput();

/** Step until open play (the kick-off taken). */
function toPlay(st, sim, inp = NEUTRAL) {
  for (let t = 0; t < 600 && st.phase !== 'play'; t++) sim.step(st, [inp, null]);
  assert.equal(st.phase, 'play');
}
/** Team 0's own goal line y and the direction into the pitch. */
function ownEnd(st) { const end = defendedEnd(0, st.half); return { gy: end === 0 ? 0 : LENGTH, into: end === 0 ? 1 : -1 }; }

/** 1-px there-and-back blips (tests/u16-solo.test.mjs countBlips). */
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

// ---------------------------------------------------------------------------------------------------------
// keeper
// ---------------------------------------------------------------------------------------------------------
/** Run a solo keeper with the stick neutral; mean distance to his arc spot over the ticks the ball is far. */
function assistRun(seed, gkAssist) {
  const st = createMatch(soloSetup(seed, 0, { halfLength_s: 90 }, { gkAssist })), sim = createSim(T);
  toPlay(st, sim);
  const spot = new Float64Array(2), hs = [];
  let n = 0, sum = 0, moved = 0;
  for (let t = 0; t < 60 * 40; t++) {
    const p = st.players[0], x0 = p.x, y0 = p.y;
    sim.step(st, [NEUTRAL, null]);
    if (Math.hypot(p.x - x0, p.y - y0) > 1e-6) moved++;
    const b = st.ball;
    if (st.phase === 'play' && b.owner !== 0 && Math.hypot(b.x - p.x, b.y - p.y) > T.gameplay.keeper.soloAssistFar_m + 5 && st.aux.passTo !== 0) {
      keeperArcSpot(sim, st, 0, spot);
      n++; sum += Math.hypot(spot[0] - p.x, spot[1] - p.y);
    }
    if (t % 300 === 0) hs.push(hashState(st));
  }
  return { mean: n ? sum / n : 0, n, moved, hs, st };
}

test('keeper assist: stick neutral + ball far → he holds his arc spot (ON); stays put (OFF); deterministic', () => {
  const on = assistRun(3, true), off = assistRun(3, false), again = assistRun(3, true);
  console.log(`assist ON: mean ${on.mean.toFixed(2)} m from the arc spot over ${on.n} far ticks (moved ${on.moved}); OFF: ${off.mean.toFixed(2)} m (moved ${off.moved})`);
  assert.ok(on.n > 600, `${on.n} far ticks`);
  assert.ok(on.mean < 1.2, `ON: mean ${on.mean.toFixed(2)} m from his spot`);
  assert.ok(off.mean > on.mean + 0.5, `OFF must not walk to the spot (${off.mean.toFixed(2)} vs ${on.mean.toFixed(2)})`);
  assert.equal(on.st.ctl[0].gkAuto, 1); assert.equal(off.st.ctl[0].gkAuto, 0);
  assert.deepEqual(on.hs, again.hs, 'same seed + inputs → same hashes');
  // an outfield solo player never has the keeper assist flag
  assert.equal(createMatch(soloSetup(3, 6)).ctl[0].gkAuto, 0);
});

test('keeper: a limited sweeper — out of his box only while the ball is in the opponents\' half, never beyond the limit', () => {
  const K = T.gameplay.keeper;
  for (const far of [true, false]) {
    const st = createMatch(soloSetup(4, 0)), sim = createSim(T), inp = createInput();
    toPlay(st, sim);
    const { gy, into } = ownEnd(st);
    let maxDepth = 0;
    for (let t = 0; t < 60 * 6; t++) {
      // the ball parked in the opponents' half (far) or 30 m out in ours, loose; the stick pushes him upfield
      const b = st.ball;
      b.owner = -1; b.flags &= ~BALL_FLAGS.HELD; b.x = CX + 15; b.y = gy + into * (far ? LENGTH * 0.75 : 30); b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0;
      inputFromVector(0, into, false, false, inp);
      sim.step(st, [inp, null]);
      if (st.phase !== 'play') break;
      maxDepth = Math.max(maxDepth, (st.players[0].y - gy) * into);
    }
    console.log(`sweeper (${far ? 'ball in their half' : 'ball in our half'}): max depth ${maxDepth.toFixed(1)} m (box ${PENALTY_BOX.depth}, limit ${PENALTY_BOX.depth + K.soloSweep_m})`);
    if (far) {
      assert.ok(maxDepth > PENALTY_BOX.depth + 3, `he leaves the box (${maxDepth.toFixed(1)} m)`);
      assert.ok(maxDepth < PENALTY_BOX.depth + K.soloSweep_m + 1.5, `limit ${maxDepth.toFixed(1)} m`);
    } else assert.ok(maxDepth < PENALTY_BOX.depth + 1.5, `stays in the box (${maxDepth.toFixed(1)} m)`);
  }
});

/** A solo keeper holding the ball in open play (catch, then the catch act ends). */
function keeperWithBall(seed) {
  const st = createMatch(soloSetup(seed, 0)), sim = createSim(T);
  toPlay(st, sim);
  const p = st.players[0], b = st.ball;
  b.x = p.x; b.y = p.y; b.z = 0;
  catchBall(sim, st, 0);
  for (let t = 0; t < 60 && p.act === 'catch'; t++) sim.step(st, [NEUTRAL, null]);
  assert.equal(b.owner, 0); assert.ok(b.flags & BALL_FLAGS.HELD);
  return { st, sim };
}
/** Hold one button for n ticks then release it; returns the keeper's kick event (or null). */
function release(st, sim, btn, n, dir) {
  const inp = createInput();
  for (let t = 0; t < n + 30; t++) {
    const held = t < n;
    inputFromVector(dir ? dir[0] : 0, dir ? dir[1] : 0, btn === 'fire' && held, btn === 'fire2' && held, inp, btn === 'shoot' && held, btn === 'thru' && held);
    const ev = sim.step(st, [inp, null]);
    for (const e of ev) if (e.kind === 'kick' && e.by === 0) return { e, v: Math.hypot(st.ball.vx, st.ball.vy), vz: st.ball.vz, held: st.ctl[0] };
  }
  return null;
}

test('keeper distributions: B / Y / SHOOT charge bars from the hands, A tap = throw, A hold = full punt', () => {
  const { into } = ownEnd(keeperWithBall(5).st);
  const up = [0, into];
  // B: a lofted kick to a mate (bar = distance); Y: a ground ball; A tap: throw; SHOOT short vs long: weak vs full punt
  let k = keeperWithBall(5), r = release(k.st, k.sim, 'fire2', 20, up);
  assert.ok(r, 'B bar kicks'); assert.equal(r.e.type, 'lob');
  k = keeperWithBall(5); r = release(k.st, k.sim, 'thru', 20, up);
  assert.ok(r, 'Y bar kicks'); assert.equal(r.e.type, 'pass');
  k = keeperWithBall(5); r = release(k.st, k.sim, 'fire', 3, up);
  assert.ok(r); assert.equal(r.e.type, 'gkthrow');
  k = keeperWithBall(5); const weak = release(k.st, k.sim, 'shoot', 3, up);
  k = keeperWithBall(5); const full = release(k.st, k.sim, 'shoot', 60, up);
  k = keeperWithBall(5); const aHold = release(k.st, k.sim, 'fire', 60, up);
  assert.equal(weak.e.type, 'punt'); assert.equal(full.e.type, 'punt'); assert.equal(aHold.e.type, 'punt');
  console.log(`punt speeds: SHOOT tap ${weak.v.toFixed(1)} m/s, SHOOT full bar ${full.v.toFixed(1)}, A hold ${aHold.v.toFixed(1)}`);
  assert.ok(weak.v < 0.75 * full.v, 'a short SHOOT bar punts weaker');
  assert.ok(Math.abs(full.v - aHold.v) < 0.01, 'a full SHOOT bar = the old full punt');
  // while a bar charges the keeper keeps the ball past the auto-release time? no: the bar fires at its maximum
  // first; with no bar the throw goes after holdAutoRelease_s
  k = keeperWithBall(6);
  let auto = null;
  for (let t = 0; t < 60 * 5 && !auto; t++) for (const e of k.sim.step(k.st, [NEUTRAL, null])) if (e.kind === 'kick' && e.by === 0) auto = { e, t };
  assert.ok(auto && auto.e.type === 'gkthrow', 'auto throw');
});

/** A back-pass scene: our centre-back (formation slot 2) with the ball 25 m out, opponents far up the pitch. */
function backPassScene(seed, oppNearKeeper = false) {
  const st = createMatch(soloSetup(seed, 0)), sim = createSim(T);
  toPlay(st, sim);
  const { gy, into } = ownEnd(st), b = st.ball, k = st.players[0], d = st.players[2];
  k.x = CX; k.y = gy + into * 3; k.vx = k.vy = 0;
  d.x = CX - 6; d.y = gy + into * 26; d.vx = d.vy = 0; d.act = 'run';
  for (let j = 11; j < 22; j++) { const o = st.players[j]; o.x = 5 + (j - 11) * 5; o.y = gy + into * 70; o.vx = o.vy = 0; o.act = 'run'; }
  if (oppNearKeeper) { const o = st.players[20]; o.x = CX + 3; o.y = gy + into * 8; }
  b.owner = 2; b.flags &= ~BALL_FLAGS.HELD; b.x = d.x; b.y = d.y + into * 0.6; b.z = 0; b.vx = b.vy = b.vz = 0;
  b.lastTouch = 2; b.lastTeam = 0;
  return { st, sim };
}
/** Who our next kick goes to (within n ticks), pressing CALL (Y) on the first tick when `call`. */
function nextPass(st, sim, call, n = 90) {
  const inp = createInput();
  for (let t = 0; t < n; t++) {
    inputFromVector(0, 0, false, false, inp, false, call && t < 3);
    for (const e of sim.step(st, [inp, null])) if (e.kind === 'kick' && e.by !== 0 && st.players[e.by].team === 0) return e.to;
  }
  return -2;
}

test('keeper CALL (Y / LB / RB) = a back pass from the CPU carrier, only when it is safe', () => {
  let s = backPassScene(7);
  assert.equal(backPassSafe(s.sim, s.st, 2, 0), true);
  const to = nextPass(s.st, s.sim, true);
  assert.equal(to, 0, `the back pass goes to the keeper (got ${to})`);
  s.sim.step(s.st, [NEUTRAL, null]);
  assert.equal(s.st.ctl[0].call, 0, 'the call ends once the pass is on its way');
  // without the call the CPU carrier never plays it back to him (the keeper is no CPU pass target)
  s = backPassScene(7);
  assert.notEqual(nextPass(s.st, s.sim, false), 0);
  // an opponent close to the keeper: not safe, no back pass
  s = backPassScene(7, true);
  assert.equal(backPassSafe(s.sim, s.st, 2, 0), false);
  assert.notEqual(nextPass(s.st, s.sim, true), 0);
  // the call is kind 3 for a keeper and is carried by the FULL keyframe (with the keeper-assist bit)
  s = backPassScene(8);
  const inp = createInput(); inputFromVector(0, 0, false, false, inp, false, true);
  s.sim.step(s.st, [inp, null]);
  assert.equal(s.st.ctl[0].call, 3);
  const dst = createMatch(soloSetup(99, 5, {}, { gkAssist: false }));
  decodeFull(encodeFull(s.st), dst);
  assert.equal(dst.ctl[0].call, 3); assert.equal(dst.ctl[0].gkAuto, 1); assert.equal(hashState(dst), hashState(s.st));
  const st2 = createMatch(soloSetup(9, 0, {}, { gkAssist: false })), back = createMatch(soloSetup(9, 0));
  decodeFull(encodeFull(st2), back);
  assert.equal(back.ctl[0].gkAuto, 0);
  assert.notEqual(hashState(st2), hashState(createMatch(soloSetup(9, 0))), 'gkAuto is hashed');
});

// ---------------------------------------------------------------------------------------------------------
// camera: LOOK at the play, intro pan
// ---------------------------------------------------------------------------------------------------------
const W = 320, H = 256, SAFE = T.camera.solo.safe;
function onScreen(st, i, cam) { const p = st.players[i]; return [p.x * SX - cam[0], p.y * SY - 0.85 * SZ - cam[1]]; }
const inView = (x, y) => x >= 0 && x < W && y >= 0 && y < H;
const inSafe = (x, y, pad = 0) => Math.abs(x - W / 2) <= SAFE * W / 2 + pad && Math.abs(y - H / 2) <= SAFE * H / 2 + pad;

test('camera LOOK: held → pans (eased) to the ball; released → eases back to the player; no 1-px jitter', () => {
  for (const [bx, by] of [[CX + 20, LENGTH / 2 - 55], [8, LENGTH / 2 + 40]]) {
    const st = createMatch(soloSetup(1, 6));
    st.phase = 'play';
    const p = st.players[6]; p.x = CX; p.y = LENGTH / 2; p.vx = p.vy = 0;
    st.ball.x = bx; st.ball.y = by; st.ball.owner = -1;
    const cam = createCamera(T); cam.setSolo(0); cam.reset(st);
    const out = [0, 0], xs = [], ys = [];
    const step = (n, look) => { for (let t = 0; t < n; t++) { cam.setLook(look); cam.update(st, 1 / 60); cam.snap(1, out); xs.push(out[0]); ys.push(out[1]); } };
    step(60, false);
    assert.ok(inSafe(...onScreen(st, 6, out)));
    const ballOn = () => inView(st.ball.x * SX - out[0], st.ball.y * SY - out[1]);
    assert.equal(ballOn(), false, 'the ball starts off screen');
    const look0 = xs.length;
    step(60, true);
    const v = []; for (let k = look0 + 1; k < ys.length; k++) v.push(Math.hypot(xs[k] - xs[k - 1], ys[k] - ys[k - 1]));
    assert.ok(ballOn(), 'LOOK held 1 s: the ball is on screen');
    assert.ok(v[0] <= Math.max(...v) * 0.35, 'the look pan eases in');
    const back0 = xs.length;
    step(90, false);
    const [x, y] = onScreen(st, 6, out);
    assert.ok(inSafe(x, y, 1), `released 1.5 s: back in the safe box (${x}, ${y})`);
    const vb = []; for (let k = back0 + 1; k < ys.length; k++) vb.push(Math.hypot(xs[k] - xs[k - 1], ys[k] - ys[k - 1]));
    const jump = Math.max(...vb);
    assert.ok(vb[0] < jump, 'the return eases (no jump on release)');
    assert.ok(jump <= T.camera.maxSpeed_pxps / 60 + 2, `return speed ${jump.toFixed(1)} px/tick`);
    assert.equal(countBlips(xs, 15) + countBlips(ys, 15), 0, 'no 1-px there-and-back');
  }
});

test('camera LOOK: 40 s of AI play with LOOK pressed now and then — always eased, no 1-px blips, player framed after', () => {
  const st = createMatch(soloSetup(2, 4)), sim = createSim(T), cam = createCamera(T), bot = makeBot(0);
  cam.setSolo(0); cam.reset(st);
  const out = [0, 0], xs = [], ys = [];
  let framedAfter = 0, off = 0;
  for (let t = 0; t < 60 * 40; t++) {
    const look = (t % 600) >= 300 && (t % 600) < 360;          // 1 s every 10 s
    sim.step(st, [bot(st), null]);
    cam.setLook(look); cam.update(st, 1 / 60); cam.snap(1, out);
    xs.push(out[0]); ys.push(out[1]);
    const since = (t % 600) - 360;
    // (U22: not during a kick-off after a goal: the players are teleported and this bare camera, with no
    // director cut, eases over; a goal at 28.5 s with the U22 sim — nothing to do with LOOK)
    // (U60: nor at a free kick: the set-up teleports the players (U57), a free kick at 37 s since the elastico)
    if (since >= 60 && cam.solo.on && st.phase !== 'kickoff' && st.phase !== 'freekick') { framedAfter++; if (!inView(...onScreen(st, 4, out))) off++; }
  }
  assert.ok(framedAfter > 300);
  assert.equal(off, 0, `${off} ticks off screen ≥ 1 s after a release`);
  assert.equal(countBlips(xs, 15) + countBlips(ys, 15), 0);
});

test('camera: the kick-off intro pan ends on the live framing — the player is on screen on every tick after it', () => {
  const report = [];
  for (const [seed, k] of [[1, 9], [2, 7], [3, 2], [4, 10], [5, 0], [6, 8]]) {
    const st = createMatch(soloSetup(seed, k)), sim = createSim(T), cam = createCamera(T);
    cam.setSolo(0); cam.reset(st);
    const dir = createDirector({ T, cam, replay: null, audio: null, online: false, sfx: false });
    dir.start(st);
    // the human runs sideways at full speed during the 1.4 s pan (the J1 probe case)
    const inp = createInput(), out = [0, 0];
    let off = 0, after = 0, panEnded = -1;
    for (let t = 0; t < 60 * 5; t++) {
      inputFromVector(t < 100 ? (k % 2 ? 1 : -1) : 0, t < 100 ? 0.4 : 0, false, false, inp, false, false, true);
      const ev = sim.step(st, [inp, null]);
      cam.update(st, 1 / 60); dir.live(st, ev); cam.snap(1, out);
      if (cam.mode === 'pan') continue;
      if (panEnded < 0) panEnded = t;
      if (t - panEnded > 120) break;
      after++;
      if (!inView(...onScreen(st, k, out))) off++;
    }
    report.push(`seed ${seed} slot ${k}: pan ended at tick ${panEnded}, ${off}/${after} ticks off screen`);
    assert.ok(panEnded > 0 && after > 60, report.at(-1));
    assert.equal(off, 0, report.at(-1));
  }
  console.log(report.join('\n'));
});

// ---------------------------------------------------------------------------------------------------------
// position aid, substitutions, options
// ---------------------------------------------------------------------------------------------------------
test('position aid: the formation spot (keeper: arc spot) does not change the match; HUD dotted ring (rigid) + arrow', () => {
  const run = (aid) => {
    const st = createMatch(soloSetup(12, 7)), sim = createSim(T), bot = makeBot(0), o = new Float64Array(3);
    let shown = 0, far = 0;
    for (let t = 0; t < 60 * 30; t++) {
      sim.step(st, [bot(st), null]);
      if (aid && posAid(sim, st, 0, o)) { shown++; if (o[2] > 12) far++; assert.ok(o[0] >= 0 && o[0] <= WIDTH && o[1] >= 0 && o[1] <= LENGTH); }
    }
    return { h: hashState(st), shown, far };
  };
  const a = run(true), b = run(false);
  assert.equal(a.h, b.h, 'computing the aid every tick leaves the match unchanged');
  assert.ok(a.shown > 600, `${a.shown} ticks shown`);
  // HUD: a striker 16 m from his spot, both on screen — ring on world-even pixels, arrow toward the spot
  const st = createMatch(soloSetup(1, 9));
  st.phase = 'play';
  const p = st.players[9]; p.x = CX - 10; p.y = LENGTH / 2;
  st.ball.x = p.x + 1; st.ball.y = p.y; st.ball.owner = 14;
  const hud = createHud({ T, setup: { ...soloSetup(1, 9), kits: ['home', 'home'] }, palette: createPalette(T.render.palette) });
  let prevDots = null;
  for (const [cam, dirWant] of [[[Math.round(CX * SX - 160), Math.round((LENGTH / 2) * SY - 128)], 0], [[Math.round(CX * SX - 161), Math.round((LENGTH / 2) * SY - 127)], 0]]) {
    const L = createLayer();
    const aid = { on: true, slot: 0, x: CX + 6, y: LENGTH / 2 + 2, d: 24 };
    hud.draw(L, { state: st, prev: st, alpha: 1, camPx: cam, posAid: aid, radar: false });
    const pa = hud._s.posAid;
    assert.equal(pa.mark, true); assert.equal(pa.dir, dirWant);
    // the ring is a rigid dotted sprite: the same 12 dots wherever the view is (nothing re-dithers as it scrolls)
    const dots = [];
    for (let y = pa.y - 2; y <= pa.y + 2; y++) for (let x = pa.x - 5; x <= pa.x + 5; x++) if (L.px[y * L.w + x]) dots.push(`${x - pa.x},${y - pa.y}`);
    assert.equal(dots.length, 12, `${dots.length} ring dots`);
    if (prevDots) assert.deepEqual(dots, prevDots);
    prevDots = dots;
  }
  // close to his spot: the ring only, no arrow
  const L = createLayer();
  hud.draw(L, { state: st, prev: st, alpha: 1, camPx: [Math.round(CX * SX - 160), Math.round((LENGTH / 2) * SY - 128)], posAid: { on: true, slot: 0, x: p.x + 3, y: p.y, d: 3 } });
  assert.equal(hud._s.posAid.dir, -1);
});

test('substitutions: the single player is never subbed off (squadCheck "solo"); others and swaps still allowed', () => {
  const setup = soloSetup(1, 6), st = createMatch(setup), td = setup.teams[0];
  st.phase = 'throw';
  const num = (k) => st.players[k].num;
  const bench = td.players.find((q) => !st.players.slice(0, 11).some((p) => p.num === q.num) && q.pos !== 'GK');
  assert.ok(bench);
  assert.deepEqual(squadCheck(T, st, 0, { kind: 'sub', out: num(6), in: bench.num }, td), { ok: false, why: 'solo' });
  assert.equal(applySquadChange(T, st, 0, { kind: 'sub', out: num(6), in: bench.num }, td), null);
  assert.equal(squadCheck(T, st, 0, { kind: 'sub', out: num(5), in: bench.num }, td).ok, true);
  // a swap keeps the human on his footballer (control follows the player to his new slot)
  const me = num(6);
  assert.ok(applySquadChange(T, st, 0, { kind: 'swap', a: me, b: num(8) }, td));
  assert.equal(st.players[st.ctrlOf[0]].num, me);
  // the opponents' subs are unaffected
  const st2 = createMatch(setup); st2.phase = 'throw';
  const td1 = setup.teams[1], b1 = td1.players.find((q) => !st2.players.slice(11).some((p) => p.num === q.num) && q.pos !== 'GK');
  assert.equal(squadCheck(T, st2, 1, { kind: 'sub', out: st2.players[17].num, in: b1.num }, td1).ok, true);
});

test('options and keys: KEEPER ASSIST / POSITION AID default ON; LOOK is a remappable key (B / U)', () => {
  assert.equal(DEFAULT_OPTIONS.keeperAssist, true);
  assert.equal(DEFAULT_OPTIONS.posAid, true);
  assert.ok(OPTION_DEFS.some((d) => d.key === 'keeperAssist') && OPTION_DEFS.some((d) => d.key === 'posAid'));
  assert.ok(KEY_ACTIONS.includes('look'));
  assert.deepEqual([DEFAULT_BINDINGS[0].look, DEFAULT_BINDINGS[1].look], [['KeyB'], ['KeyU']]);
  const used = new Set();
  for (const p of DEFAULT_BINDINGS) for (const a of KEY_ACTIONS) for (const k of p[a]) { assert.ok(!used.has(k), `${k} bound twice`); used.add(k); }
});
