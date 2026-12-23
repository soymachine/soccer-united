// U56 (D-U56-2): dribbles from the pad's right stick. The gesture recognizer (engine/input/rstick.js), the
// InputFrame field skReq (byte 2 bits 2..7; old frames = no request), the sim side (skills.js
// skillFromRequest + control.js) and the equivalence with the SPRINT double tap (same move, same state hash).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector, encodeInput, decodeInput, hashState, SKREQ } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX } from '../src/game/pitch.js';
import { SK, SK_MIRROR } from '../src/game/skills.js';
import { createStickGestures } from '../src/engine/input/rstick.js';

const { T, teams } = loadData();
const UP = -Math.PI / 2;

/** Feed (x, y) samples (+ trailing centre ticks) to a recognizer; the first non-zero code and its tick. */
function run(samples, { tail = 12, r3 = [] } = {}) {
  const g = createStickGestures();
  const seq = [[0, 0], [0, 0], ...samples];
  for (let k = 0; k < tail; k++) seq.push([0, 0]);
  for (let t = 0; t < seq.length; t++) {
    const c = g.update(seq[t][0], seq[t][1], r3.includes(t));
    if (c) return { code: c, t };
  }
  return { code: 0, t: -1 };
}
const flick = (a, n = 3) => { const s = []; for (let k = 1; k <= n; k++) s.push([Math.cos(a) * k / n, Math.sin(a) * k / n]); s.push([Math.cos(a) * 0.4, Math.sin(a) * 0.4]); return s; };
const arc = (a0, a1, n = 12) => { const s = []; for (let k = 0; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; s.push([Math.cos(a), Math.sin(a)]); } return s; };

test('gestures: flick in 16 directions, side-to-side zig, half circle with its sense, R3, held stick = nothing', () => {
  for (let d = 0; d < 16; d++) {
    const r = run(flick(d * Math.PI / 8));
    assert.equal(r.code, SKREQ.FLICK + d, `flick toward direction ${d}`);
    assert.ok(r.t <= 2 + 4 + 5, `decided within ~0.15 s of the release (t ${r.t})`);
  }
  // zig: right then left through the centre
  assert.equal(run([...flick(0, 2), [0, 0], ...flick(Math.PI, 2)]).code, SKREQ.ZIG + 0);
  assert.equal(run([...flick(Math.PI / 2, 2), [0.1, 0], ...flick(-Math.PI / 2, 2)]).code, SKREQ.ZIG + 4);
  // spin: from down (π/2, y down) sweeping the angle up to π (ends at octant 4), and the other way to 0
  assert.equal(run(arc(Math.PI / 2, Math.PI + 0.05, 12).concat(arc(Math.PI, Math.PI * 1.5, 6))).code, SKREQ.SPIN + 6 * 2 + 1);
  assert.equal(run(arc(Math.PI / 2, -Math.PI / 2, 12)).code, SKREQ.SPIN + 6 * 2 + 0);
  // a flick back and forth on the same side is one flick, not a zig
  assert.equal(run([...flick(0, 2), [0.4, 0], [1, 0], [0.3, 0]]).code, SKREQ.FLICK + 0);
  // held out longer than maxTicks: no request
  const hold = []; for (let k = 0; k < 60; k++) hold.push([1, 0]);
  assert.equal(run(hold).code, 0);
  // R3
  assert.equal(run([], { r3: [3] }).code, SKREQ.R3);
});

test('gestures: the code is held for hold ticks, then 0; a stick already out at start needs the centre first', () => {
  const g = createStickGestures();
  const out = [];
  for (const [x, y] of [[1, 0], [1, 0], [0, 0], [0, 0], [1, 0], [0.2, 0], [0, 0], [0, 0], [0, 0], [0, 0], ...Array(12).fill([0, 0])]) out.push(g.update(x, y));
  const on = out.filter((c) => c).length;
  assert.equal(on, g.cfg.hold);
  assert.ok(out.every((c) => c === 0 || c === SKREQ.FLICK + 0));
  assert.equal(out[0] + out[1], 0, 'out at start: no gesture until it rested in the centre');
});

test('InputFrame: skReq round-trips in byte 2 bits 2..7 with SPRINT / KEEPER; old frames decode as no request', () => {
  const a = createInput(), b = createInput();
  for (let q = 0; q <= SKREQ.MAX; q++) {
    for (const spr of [false, true]) {
      inputFromVector(0.5, -1, true, false, a, false, true, spr, !spr, q);
      const bytes = encodeInput(a);
      assert.equal(bytes.length, 3);
      decodeInput(bytes, 0, b);
      assert.deepEqual(b, a);
    }
  }
  for (let v = 0; v < 4; v++) assert.equal(decodeInput(Uint8Array.of(0, 0, v)).skReq, 0, 'pre-U56 byte 2 (SPRINT / KEEPER only)');
  assert.equal(decodeInput(Uint8Array.of(0, 0, 55 << 2)).skReq, 0, 'codes above MAX read as none (U92: 57..63 are the duel buttons)');
  assert.equal(inputFromVector(0, 0, false, false, createInput(), false, false, false, false, 99).skReq, 0);
});

// ---- sim
function live(seed = 3) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function scene(seed = 3, defender = false) {
  const { st, sim } = live(seed);
  const i = st.ctrlOf[0], p = st.players[i], b = st.ball;
  for (let k = 0; k < 22; k++) if (k !== i && k !== 0 && k !== 11) put(st.players[k], 2 + (k % 11) * 0.8, k < 11 ? 140 : 6);
  if (defender) put(st.players[15], CX + 0.4, 104, Math.PI / 2);   // a defender 6 m ahead (stepover side)
  put(p, CX, 110, UP);
  b.owner = i; b.flags = 0; b.x = p.x; b.y = p.y - 0.5; b.z = 0; b.vx = 0; b.vy = 0; b.lastTouch = i; b.lastTeam = 0;
  st.aux.kickId = -1; st.aux.noOwnT = 0;
  return { st, sim, i, p, b };
}
/** Run up for 40 ticks, then: mode 'dbl' = SPRINT taps at 40 and 46 with the stick (sx, sy) from 46; mode 'rq' =
 *  one SPRINT tap at 40 (same as the first tap), the same left stick from 46 and the request q held from 46. */
function drive(c, mode, sx, sy, q, n = 120) {
  const { st, sim, p } = c, inp = [createInput(), null];
  let start = -1, sub = -1, h60 = null;
  for (let t = 0; t < n; t++) {
    const tap = (t >= 40 && t < 42) || (mode === 'dbl' && t === 46);
    const st2 = t >= 46;   // the left stick turns at the second tap in both (a flick before it would turn him first)
    inputFromVector(st2 ? sx : 0, st2 ? sy : -1, false, false, inp[0], false, false, tap, false, mode === 'rq' && t >= 46 && t < 54 ? q : 0);
    sim.step(st, inp);
    if (start < 0 && p.act === 'skill') { start = t; sub = p.skill; }
    if (t === 90) h60 = hashState(st);
  }
  return { start, sub, h: h60 };
}
const d16 = (a) => ((Math.round(a / (2 * Math.PI) * 16) % 16) + 16) % 16;

test('right-stick flick = the SPRINT double tap with the stick there: same move, same tick, same state hash', () => {
  for (const [sx, sy, kind] of [[0, -1, SK.KNOCKON], [1, 0, SK.CUT], [-1, 0, SK.CUT | SK_MIRROR], [0, 1, SK.DRAGBACK], [Math.SQRT1_2, Math.SQRT1_2, SK.ROULETTE]]) {
    const a = drive(scene(), 'dbl', sx, sy);
    const b = drive(scene(), 'rq', sx, sy, SKREQ.FLICK + d16(Math.atan2(sy, sx)));
    assert.equal(a.start, 46); assert.equal(b.start, 46, `request started on its first tick (${kind})`);
    assert.equal(a.sub & 7, kind & 7); assert.equal(b.sub, a.sub);
    assert.equal(b.h, a.h, `identical state 0.75 s later (kind ${kind})`);
  }
});

test('right-stick zig = stepover feinting to that side; R3 = stepover, automatic side; half circle = roulette', () => {
  // running UP (−π/2): his right is +x (direction 0), his left −x (direction 8)
  const z = (q) => drive(scene(), 'rq', 0, -1, q).sub;
  assert.equal(z(SKREQ.ZIG + 0), SK.STEPOVER, 'zig starting to his right: feint right');
  assert.equal(z(SKREQ.ZIG + 8), SK.STEPOVER | SK_MIRROR, 'zig starting to his left: feint left');
  assert.equal(z(SKREQ.R3) & 7, SK.STEPOVER);
  assert.equal(z(SKREQ.SPIN + 0 * 2 + 0), SK.ROULETTE, 'ended on his right (octant 0)');
  assert.equal(z(SKREQ.SPIN + 4 * 2 + 1), SK.ROULETTE | SK_MIRROR, 'ended on his left (octant 4)');
  assert.equal(z(SKREQ.SPIN + 6 * 2 + 1), SK.ROULETTE | SK_MIRROR, 'ended ahead: the sense decides (angle growing = his left)');
  assert.equal(z(SKREQ.SPIN + 6 * 2 + 0), SK.ROULETTE);
});

test('a request without the ball, in cooldown or with the move disabled starts nothing; deterministic', () => {
  const c = scene();
  c.st.ball.owner = -1; c.st.ball.x += 10;
  assert.equal(drive(c, 'rq', 0, -1, SKREQ.FLICK + 12).start, -1, 'no ball');
  const a = drive(scene(5), 'rq', 1, 0, SKREQ.FLICK + 0), b = drive(scene(5), 'rq', 1, 0, SKREQ.FLICK + 0);
  assert.equal(a.h, b.h);
  const T2 = structuredClone(T); T2.gameplay.skill.enabled = false;
  const { st, sim } = live(3);
  const sim2 = createSim(T2); void sim;
  const c2 = scene(); c2.sim = sim2;
  assert.equal(drive(c2, 'rq', 1, 0, SKREQ.FLICK + 0).start, -1, 'skill.enabled false');
  void st;
});
