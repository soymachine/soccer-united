// physics.test.mjs — stream S5 acceptance (SYNTHESIS §8): roll and flight
// tables within ±5% of mechanics.md §4.2, aftertouch bend 5 ± 1 m, no
// tunnelling through posts/bar/net at 32 m/s, ball stays in the net, mover
// acceleration/stop/turn limits, separation, determinism (golden + Chromium),
// and the per-tick cost budget (ball + 22 movers ≤ 0.3 ms).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTuning } from '../src/game/tuning.js';
import { makeBall, createMatch, BALL_FLAGS } from '../src/game/state.js';
import { GOAL, CX, LENGTH } from '../src/game/pitch.js';
import { makeBallParams, stepBall, kickBall, applyAftertouch, createContacts, CONTACT, isGrounded } from '../src/engine/physics/ball.js';
import { createGoals, stepBallTick, centreInGoal, FLAG_IN_NET, FLAG_HELD } from '../src/engine/physics/collide.js';
import { makeMoverParams, makeSeparationParams, stepMover, separateMovers, MOVER } from '../src/engine/physics/kinematic.js';
import { mulberry32 } from '../src/engine/math/prng.js';
import { runPhysicsScenario } from './helpers/physics-scenario.mjs';
import { serve, launchChromium } from './helpers/browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = {};
for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) RAW[n] = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tuning', `${n}.json`), 'utf8'));
// U6 (D-U6-game-5): these tables check the integrator against the B1 reference ball; U6 retuned the shipped
// ball (g 13, drag 0.008, roll 0.33/0.85; table: tools/qa/tactics-ball.mjs), so the reference constants are pinned here.
Object.assign(RAW.gameplay.ball, { gravity_mps2: 11, gravityRef_mps2: 11, airDrag: 0.010, rollLinear_hz: 0.36, rollConst_mps2: 0.9 });
const T = makeTuning(RAW);
const P = makeBallParams(T);
const GOALS = createGoals(GOAL, CX, LENGTH);
const within = (got, want, tol) => Math.abs(got - want) <= Math.abs(want) * tol;

/** Ball at (x, y, z) at rest, no flags. */
function ballAt(x, y, z = 0) { const b = makeBall(); b.x = x; b.y = y; b.z = z; return b; }

// ---------------------------------------------------------------------------
// Tables (mechanics.md §4.2)
// ---------------------------------------------------------------------------
test('ground roll table within ±5% (distance and stop time)', (t) => {
  // U1 (D-U1-7): rolling friction −10 % (rollLinear 0.40 → 0.36, rollConst 1.0 → 0.9); closed-form values
  // (B1 table: [6, 7.3, 3.0] … [14, 23.1, 4.7] … [32, 63.4, 6.5])
  const table = [[6, 8.2, 3.4], [10, 16.6, 4.5], [14, 25.8, 5.2], [18, 35.4, 5.8], [22, 45.3, 6.3], [26, 55.3, 6.8], [32, 70.7, 7.3]];
  const rows = [];
  for (const [v0, dist, time] of table) {
    const b = ballAt(0, 0); b.vx = v0;
    let tt = 0;
    while (b.vx > 0 && tt < 30) { stepBall(b, P, P.dt); tt += P.dt; }
    rows.push(`${v0}:${b.x.toFixed(2)}m/${tt.toFixed(2)}s`);
    assert.ok(within(b.x, dist, 0.05), `roll v0 ${v0}: ${b.x} vs ${dist}`);
    assert.ok(within(tt, time, 0.05), `roll time v0 ${v0}: ${tt} vs ${time}`);
    assert.equal(b.z, 0); assert.equal(b.vy, 0);
  }
  t.diagnostic(rows.join(' '));
});

test('flight table within ±5% (carry, flight time, apex)', (t) => {
  const table = [[30, 2.5, 12.4, 0.44, 0.3], [30, 5, 23.1, 0.87, 1.0], [24, 8, 28.4, 1.37, 2.6], [22, 10, 31.7, 1.70, 4.0],
    [16, 12, 28.0, 2.05, 5.8], [12, 13, 23.3, 2.23, 6.8], [18, 6, 17.3, 1.05, 1.5]];
  const rows = [];
  for (const [vxy, vz, carry, time, apex] of table) {
    const b = ballAt(0, 0); b.vx = vxy; b.vz = vz;
    let tt = 0, top = 0, px = 0, pz = 0;
    const c = createContacts();
    for (;;) {
      px = b.x; pz = b.z;
      stepBall(b, P, P.dt, c); tt += P.dt;
      if (b.z > top) top = b.z;
      if (c.n > 0 || isGrounded(b)) break;
    }
    // landing point/time interpolated within the last substep: z went pz → pz − vin·dt (vin = impact speed)
    const vin = c.n > 0 ? c.list[0].speed : Math.max(1e-9, -b.vz);
    const frac = Math.min(1, pz / (vin * P.dt));
    const land = px + (b.x - px) * frac;
    tt = tt - P.dt + frac * P.dt;
    rows.push(`(${vxy},${vz}):${land.toFixed(2)}m/${tt.toFixed(3)}s/apex ${top.toFixed(2)}`);
    assert.ok(within(land, carry, 0.05), `carry (${vxy},${vz}): ${land} vs ${carry}`);
    assert.ok(within(tt, time, 0.05), `time (${vxy},${vz}): ${tt} vs ${time}`);
    assert.ok(Math.abs(top - apex) <= Math.max(apex * 0.05, 0.05), `apex (${vxy},${vz}): ${top} vs ${apex}`);
  }
  t.diagnostic(rows.join(' '));
});

// ---------------------------------------------------------------------------
// Aftertouch (§3.3)
// ---------------------------------------------------------------------------
/** Kick along +x and hold the stick (sx, sy) through the window; returns { bend at 25 m (−y), apex, run }. */
function shotWithStick(vxy, vz, sx, sy, opts = {}) {
  const PP = opts.P ?? P;
  const b = ballAt(0, 0);
  kickBall(b, vxy, 0, vz, opts.mult ?? 1, 0);
  let bend = null, apex = 0, tt = 0, ticks = 0;
  while (tt < 8 && (b.vx > 0.3 || !isGrounded(b))) {
    if (applyAftertouch(b, sx, sy, PP, 1 / 60)) ticks++;
    for (let k = 0; k < PP.substeps; k++) stepBall(b, PP, PP.dt);
    tt += 1 / 60;
    if (b.z > apex) apex = b.z;
    if (bend === null && b.x >= (opts.at ?? 25)) bend = -b.y;
  }
  return { bend, apex, run: b.x, ticks, spin: b.spin };
}

test('aftertouch: a full shot with full side input bends 5 ± 1 m over 25 m', (t) => {
  const full = shotWithStick(32, 4.0, 0, -1);   // kick +x, stick −y = the kicker's left (n = (dy, −dx))
  const right = shotWithStick(32, 4.0, 0, 1);
  const none = shotWithStick(32, 4.0, 0, 0);
  t.diagnostic(`full side bend ${full.bend.toFixed(2)} m, mirrored ${right.bend.toFixed(2)} m, none ${none.bend.toFixed(3)} m, window ticks ${full.ticks}`);
  assert.ok(full.bend >= 4 && full.bend <= 6, `bend ${full.bend}`);
  assert.ok(Math.abs(full.bend + right.bend) < 1e-9, 'left/right symmetric');
  assert.ok(Math.abs(none.bend) < 1e-12);
  assert.equal(full.ticks, 18, '0.30 s window = 18 ticks at 60 Hz');
  // a late input (after the window) does nothing
  const b = ballAt(0, 0); kickBall(b, 32, 0, 4, 1, 0);
  for (let i = 0; i < 18; i++) applyAftertouch(b, 0, 0, P, 1 / 60);
  assert.equal(applyAftertouch(b, 0, -1, P, 1 / 60), false);
  assert.equal(b.spin, 0);
});

test('aftertouch: earlier input is stronger; option multipliers scale the bend', (t) => {
  // only the first half vs only the second half of the window
  const run = (from, to) => {
    const b = ballAt(0, 0); kickBall(b, 32, 0, 4, 1, 0);
    for (let i = 0; i < 18; i++) applyAftertouch(b, 0, i >= from && i < to ? -1 : 0, P, 1 / 60);
    return b.spin;
  };
  const early = run(0, 9), late = run(9, 18);
  assert.ok(early > 2 * late, `early ${early} vs late ${late}`);
  const PL = makeBallParams(makeTuning(RAW, { aftertouch: 'low' }));
  const PH = makeBallParams(makeTuning(RAW, { aftertouch: 'high' }));
  const lo = shotWithStick(32, 4, 0, -1, { P: PL }).bend, hi = shotWithStick(32, 4, 0, -1, { P: PH }).bend;
  const pen = shotWithStick(32, 4, 0, -1, { mult: T.gameplay.aftertouch.penaltyMul }).bend;
  t.diagnostic(`bend low ${lo.toFixed(2)} / normal ${shotWithStick(32, 4, 0, -1).bend.toFixed(2)} / high ${hi.toFixed(2)} / penalty ${pen.toFixed(2)} m; spin early ${early.toFixed(3)} late ${late.toFixed(3)}`);
  assert.ok(lo < shotWithStick(32, 4, 0, -1).bend && hi > shotWithStick(32, 4, 0, -1).bend);
  assert.ok(pen < lo);
});

test('aftertouch: pull back lifts (higher, slower), push forward dips (lower, faster)', (t) => {
  const base = shotWithStick(30, 5, 0, 0), lift = shotWithStick(30, 5, -1, 0), dip = shotWithStick(30, 5, 1, 0);
  t.diagnostic(`apex base ${base.apex.toFixed(2)} lift ${lift.apex.toFixed(2)} dip ${dip.apex.toFixed(2)} m`);
  assert.ok(lift.apex > base.apex + 1.5, 'lift adds height');
  assert.ok(dip.apex < base.apex, 'dip lowers the flight');
  // the dip never drives vz below the floor
  const b = ballAt(0, 0); kickBall(b, 30, 0, 0.5, 1, 0);
  for (let i = 0; i < 18; i++) { applyAftertouch(b, 1, 0, P, 1 / 60); assert.ok(b.vz >= P.atDipFloorVz - 1e-12); }
});

// ---------------------------------------------------------------------------
// Goal frame and net
// ---------------------------------------------------------------------------
const R_POST = P.r + GOAL.postRadius;
/** Min distance of the ball centre to every post/bar axis of goal g (for penetration checks). */
function frameClearance(b, g) {
  const cz = b.z + P.r;
  let m = Infinity;
  for (const px of [g.xL, g.xR]) {
    const zz = Math.min(Math.max(cz, 0), g.barZ);
    m = Math.min(m, Math.hypot(b.x - px, b.y - g.lineY, cz - zz));
  }
  const xx = Math.min(Math.max(b.x, g.xL), g.xR);
  m = Math.min(m, Math.hypot(b.x - xx, b.y - g.lineY, cz - g.barZ));
  return m;
}

/** Run the ball until rest or `secs`, calling check(b, prev) after every tick. */
function runBall(b, secs, check, rng = mulberry32(7), contacts = createContacts()) {
  const prev = { x: 0, y: 0, z: 0 };
  let posts = 0, nets = 0;
  for (let i = 0; i < secs * 60; i++) {
    prev.x = b.x; prev.y = b.y; prev.z = b.z;
    stepBallTick(b, P, GOALS, null, -1, -1, rng, contacts);
    for (let k = 0; k < contacts.n; k++) {
      const c = contacts.list[k].kind;
      if (c === CONTACT.POST || c === CONTACT.BAR) posts++;
      if (c === CONTACT.NET) nets++;
    }
    if (check) check(b, prev, i);
  }
  return { posts, nets };
}

test('no tunnelling through posts or crossbar at 32 m/s (sweep of 1 800 shots)', (t) => {
  const g = GOALS[1];
  let hits = 0, minClear = Infinity, shots = 0;
  for (const zc of [P.r, 1.2, 2.3, g.barZ - 0.05, g.barZ + 0.1]) {
    for (const post of [g.xL, g.xR]) {
      for (let off = -0.3; off <= 0.3 + 1e-9; off += 0.001) {
        // from 16 m out, aimed at the post column (+off), flat-ish flight
        const b = ballAt(CX + (post - CX) * 0.3, LENGTH - 16, Math.max(0, zc - P.r));
        const tx = post + off, ty = LENGTH;
        const dx = tx - b.x, dy = ty - b.y, l = Math.hypot(dx, dy);
        // vz so the ball arrives at height ≈ zc (compensates gravity over the flight)
        const tf = l / 32;
        const vz = zc > P.r ? (P.g * tf) / 2 : 0;
        kickBall(b, (dx / l) * 32, (dy / l) * 32, vz, 0);
        const res = runBall(b, 1.2, (bb) => {
          const c = frameClearance(bb, g);
          if (c < minClear) minClear = c;
        });
        if (res.posts > 0) hits++;
        shots++;
        if (shots > 1800) break;
      }
    }
  }
  t.diagnostic(`${shots} shots, ${hits} frame contacts, min centre–axis clearance ${minClear.toFixed(5)} m (R = ${R_POST.toFixed(3)})`);
  assert.ok(hits > 300, 'many of the shots must actually hit the frame');
  assert.ok(minClear >= R_POST - 1e-4, `ball penetrated the frame: ${minClear}`);
});

test('a dead-centre post hit rebounds (e 0.6 ± 5°) and a bar hit deflects', () => {
  const g = GOALS[1];
  const b = ballAt(g.xL, LENGTH - 10, 1.0); kickBall(b, 0, 32, P.g * (10 / 32) / 2, 0);
  const c = createContacts();
  let speedAfter = 0;
  for (let i = 0; i < 60; i++) {
    stepBallTick(b, P, GOALS, null, -1, -1, mulberry32(3), c);
    if (c.n && c.list[0].kind === CONTACT.POST) { speedAfter = Math.hypot(b.vx, b.vy); break; }
  }
  assert.ok(b.vy < 0, 'ball comes back off the post');
  assert.ok(speedAfter > 0.5 * 32 && speedAfter < 0.7 * 32, `rebound speed ${speedAfter}`);
  // crossbar: a ball whose centre arrives at bar height comes back out (never in the net)
  const bb = ballAt(CX + 1, LENGTH - 8, g.barZ - P.r); kickBall(bb, 0, 30, (P.g * (8 / 30)) / 2, 0);
  let bar = 0;
  for (let i = 0; i < 90; i++) {
    stepBallTick(bb, P, GOALS, null, -1, -1, mulberry32(4), c);
    for (let k = 0; k < c.n; k++) if (c.list[k].kind === CONTACT.BAR) bar++;
  }
  assert.equal(bar, 1);
  assert.ok(bb.y < LENGTH && (bb.flags & FLAG_IN_NET) === 0, `ball after bar hit at y ${bb.y}`);
});

test('side, back and roof netting stop balls from outside (no entry at 32 m/s)', (t) => {
  const g = GOALS[1];
  const cases = [];
  // side net from outside, flat flights at several depths and heights
  for (const dep of [0.3, 0.9, 1.5]) for (const z of [0, 0.8, 1.6]) for (const dir of [-1, 1]) {
    const b = ballAt(dir < 0 ? g.xR + 6 : g.xL - 6, LENGTH + dep, z);
    kickBall(b, dir * 32, 0, z > 0 ? 1.2 : 0, 0); cases.push(b);
  }
  // back net from behind
  for (const x of [CX - 4, CX, CX + 4.9]) { const b = ballAt(x, LENGTH + 6, 0.5); kickBall(b, 0, -32, 1, 0); cases.push(b); }
  // lobs dropping onto the roof
  for (const x of [CX - 3, CX + 2]) { const b = ballAt(x, LENGTH + 0.8, 6); kickBall(b, 0, 0, -12, 0); cases.push(b); }
  let entered = 0, nets = 0;
  for (const b of cases) {
    const r = runBall(b, 3, (bb) => { if (centreInGoal(g, bb.x, bb.y, bb.z + P.r, 0)) entered++; });
    nets += r.nets;
    assert.ok(r.nets <= 4, `resting contacts must not spam events (${r.nets})`);
    assert.equal(b.flags & FLAG_IN_NET, 0);
    assert.ok(b.z < 0.01 || !centreInGoal(g, b.x, b.y, b.z + P.r, -0.3), 'a ball on the roof slides off');
  }
  t.diagnostic(`${cases.length} outside shots, ${nets} net contacts, ${entered} ticks inside the goal volume`);
  assert.equal(entered, 0);
  assert.ok(nets >= cases.length);
});

test('shots into the goal stay in the net (500 random shots incl. 32 m/s, lobs, curl)', (t) => {
  const rng = mulberry32(99);
  let scored = 0, escaped = 0, illegal = 0, worst = 0;
  for (let n = 0; n < 500; n++) {
    const end = n & 1, g = GOALS[end];
    const b = ballAt(CX + (rng.float() * 2 - 1) * 15, end ? LENGTH - 6 - rng.float() * 20 : 6 + rng.float() * 20, 0);
    const tx = CX + (rng.float() * 2 - 1) * 4.6, ty = g.lineY;
    const dx = tx - b.x, dy = ty - b.y, l = Math.hypot(dx, dy);
    const v = 14 + rng.float() * 18, vz = rng.float() * 4;
    kickBall(b, (dx / l) * v, (dy / l) * v, vz, 1, 0);
    const sx = rng.float() * 2 - 1, sy = rng.float() * 2 - 1;
    let inside = false;
    for (let i = 0; i < 5 * 60; i++) {
      const prevIn = centreInGoal(g, b.x, b.y, b.z + P.r, 0);
      const pdep = g.s * (b.y - g.lineY);
      applyAftertouch(b, sx, sy, P, 1 / 60);
      stepBallTick(b, P, GOALS, null, -1, -1, rng, null);
      const nowIn = centreInGoal(g, b.x, b.y, b.z + P.r, 0);
      if (!prevIn && nowIn && pdep > 1e-3) illegal++;       // entered through a panel, not the mouth
      if (b.flags & FLAG_IN_NET) inside = true;
      if (inside) {
        const dep = g.s * (b.y - g.lineY);
        if (dep < P.r - 1e-6) { escaped++; worst = Math.min(worst, dep); break; }
      }
    }
    if (inside) scored++;
  }
  t.diagnostic(`${scored}/500 went in; ${escaped} escaped the net; ${illegal} illegal entries`);
  assert.ok(scored > 250, `most shots should score (${scored})`);
  assert.equal(escaped, 0, `worst depth ${worst}`);
  assert.equal(illegal, 0);
});

test('fuzz: 3 000 random fast shots around the goal never penetrate the frame or enter through the netting', (t) => {
  const rng = mulberry32(2024);
  let minClear = Infinity, illegal = 0, contacts = 0;
  const c = createContacts();
  for (let n = 0; n < 3000; n++) {
    const g = GOALS[n & 1];
    const ang = rng.float() * Math.PI * 2, dist = 3 + rng.float() * 8;
    const b = ballAt(CX + Math.cos(ang) * dist, g.lineY + Math.sin(ang) * dist * 0.7, rng.float() * 3);
    const tx = CX + (rng.float() * 2 - 1) * 7, ty = g.lineY + g.s * rng.float() * 2, tz = rng.float() * 3;
    const dx = tx - b.x, dy = ty - b.y, l = Math.hypot(dx, dy) + 1e-9, v = 20 + rng.float() * 12;
    kickBall(b, (dx / l) * v, (dy / l) * v, (tz - b.z) / (l / v) + rng.float() * 3, 0);
    b.spin = rng.float() * 2 - 1;
    for (let i = 0; i < 90; i++) {
      const prevIn = centreInGoal(g, b.x, b.y, b.z + P.r, 0);
      const pdep = g.s * (b.y - g.lineY);
      stepBallTick(b, P, GOALS, null, -1, -1, rng, c);
      contacts += c.n;
      const cl = frameClearance(b, g); if (cl < minClear) minClear = cl;
      if (!prevIn && centreInGoal(g, b.x, b.y, b.z + P.r, 0) && pdep > 1e-3) illegal++;
    }
  }
  t.diagnostic(`${contacts} contacts, min frame clearance ${minClear.toFixed(5)} (R ${R_POST.toFixed(3)}), ${illegal} illegal entries`);
  assert.ok(minClear >= R_POST - 1e-4);
  assert.equal(illegal, 0);
});

test('IN_NET/HELD flag bits match state.BALL_FLAGS; held balls are frozen; IN_NET clears when the ball is moved out', () => {
  assert.equal(FLAG_IN_NET, BALL_FLAGS.IN_NET);
  assert.equal(FLAG_HELD, BALL_FLAGS.HELD);
  const b = ballAt(CX, LENGTH - 10, 1); b.vy = 20; b.flags = FLAG_HELD;
  stepBallTick(b, P, GOALS, null, -1, -1, null, null);
  assert.equal(b.y, LENGTH - 10);
  b.flags = 0;
  runBall(b, 2);
  assert.ok(b.flags & FLAG_IN_NET);
  b.x = CX; b.y = CY_(); b.z = 0; b.vx = b.vy = b.vz = 0;           // rules re-spot the ball
  stepBallTick(b, P, GOALS, null, -1, -1, null, null);
  assert.equal(b.flags & FLAG_IN_NET, 0);
});
function CY_() { return LENGTH / 2; }

// ---------------------------------------------------------------------------
// Ball vs players
// ---------------------------------------------------------------------------
test('ball deflects off a player body (e 0.3), passes ignored players', (t) => {
  const st = createMatch({ seed: 5 });
  for (const p of st.players) { p.x = -50; p.y = -50; }
  const p = st.players[4]; p.x = 30; p.y = 50; p.vx = 0; p.vy = 0;
  const run = (ignore) => {
    const b = ballAt(30, 40, 0); b.vy = 20;
    const c = createContacts(); let hit = -1;
    for (let i = 0; i < 60; i++) {
      stepBallTick(b, P, GOALS, st.players, ignore, -1, st, c);
      for (let k = 0; k < c.n; k++) if (c.list[k].kind === CONTACT.PLAYER && hit < 0) hit = c.list[k].id;
    }
    return { b, hit };
  };
  const a = run(-1), z = run(4);
  t.diagnostic(`after deflection ball v = (${a.b.vx.toFixed(2)}, ${a.b.vy.toFixed(2)}), at y ${a.b.y.toFixed(2)}`);
  assert.equal(a.hit, 4);
  assert.ok(a.b.y < 50, 'ball bounced back');
  assert.equal(z.hit, -1);
  assert.ok(z.b.y > 55, 'ignored player is not hit');
});

// ---------------------------------------------------------------------------
// Movers
// ---------------------------------------------------------------------------
const MP = makeMoverParams(T, 5, false);
test('mover: 0 → top speed in 0.30 s, stop in 0.20 s, turn rate, reverse penalty', (t) => {
  const V = T.gameplay.player.topSpeed_mps;   // U8: 11.05 (was 8.5)
  assert.ok(Math.abs(MP.topSpeed - V) < 1e-12);
  const p = { x: 0, y: 0, vx: 0, vy: 0, face: 0 };
  let ticks = 0;
  while (Math.hypot(p.vx, p.vy) < MP.topSpeed - 1e-9 && ticks < 200) { stepMover(p, 100, 0, MP, 1 / 60); ticks++; }
  const accelT = ticks / 60;
  let stopTicks = 0;
  while (Math.hypot(p.vx, p.vy) > 0 && stopTicks < 200) { stepMover(p, 0, 0, MP, 1 / 60); stopTicks++; }
  const stopT = stopTicks / 60;
  // 90° turn at speed: 900 °/s → 0.1 s = 6 ticks
  const q = { x: 0, y: 0, vx: V, vy: 0, face: 0 };
  let turnTicks = 0;
  while (Math.abs(q.face - Math.PI / 2) > 1e-9 && turnTicks < 100) { stepMover(q, 0, V, MP, 1 / 60); turnTicks++; }
  // reverse
  const r = { x: 0, y: 0, vx: V, vy: 0, face: 0 };
  const fl = stepMover(r, -V, 0, MP, 1 / 60);
  t.diagnostic(`accel ${accelT.toFixed(3)} s, stop ${stopT.toFixed(3)} s, 90° turn ${turnTicks} ticks, reverse speed ${Math.hypot(r.vx, r.vy).toFixed(2)} m/s`);
  assert.ok(Math.abs(accelT - T.gameplay.player.accelTime_s) <= 1 / 60 + 1e-9, `accel ${accelT}`);
  assert.ok(Math.abs(stopT - T.gameplay.player.stopTime_s) <= 1 / 60 + 1e-9, `stop ${stopT}`);
  assert.equal(turnTicks, 6);
  assert.equal(fl & MOVER.REVERSED, MOVER.REVERSED);
  assert.ok(r.vx < 0 && Math.abs(Math.hypot(r.vx, r.vy) - (V * 0.6 + MP.accel / 60)) < 1e-9);
  // with-ball and attribute scaling
  assert.ok(Math.abs(makeMoverParams(T, 5, true).topSpeed - V * 0.95) < 1e-12);
  assert.ok(Math.abs(makeMoverParams(T, 10, false).topSpeed - V * 1.22) < 1e-12);
});

test('separation: overlapping movers spread, never closer than one radius', () => {
  const S = makeSeparationParams(T);
  const rng = mulberry32(11);
  const ms = Array.from({ length: 22 }, () => ({ x: 30 + rng.float() * 2, y: 50 + rng.float() * 2, vx: 0, vy: 0, face: 0 }));
  ms.push({ x: 31, y: 51, vx: 0, vy: 0, face: 0 }, { x: 31, y: 51, vx: 0, vy: 0, face: 0 });   // coincident pair
  let minD = Infinity;
  for (let k = 0; k < 600; k++) {
    for (const m of ms) stepMover(m, (31 - m.x) * 3, (51 - m.y) * 3, MP, 1 / 60);   // everyone crowds the same point
    separateMovers(ms, S, 1 / 60);
    if (k > 10) for (let i = 0; i < ms.length; i++) for (let j = i + 1; j < ms.length; j++) minD = Math.min(minD, Math.hypot(ms[i].x - ms[j].x, ms[i].y - ms[j].y));
  }
  // 24 bodies all driving into one point: the floor (0.45 m) holds to within 10%
  assert.ok(minD >= 0.9 * S.minDistFrac * 2 * S.radius, `min distance ${minD}`);
  // two touching movers drift apart when nobody pushes
  const a = { x: 0, y: 0, vx: 0, vy: 0, face: 0 }, b = { x: 0.6, y: 0, vx: 0, vy: 0, face: 0 };
  for (let k = 0; k < 120; k++) separateMovers([a, b], S, 1 / 60);
  assert.ok(b.x - a.x > 0.75);
});

// ---------------------------------------------------------------------------
// Determinism and budget
// ---------------------------------------------------------------------------
const GOLDEN = { final: 2273347865 };   // U89 (D-U89-3: pace), was 2480530315; U66 (D-U66-1): the goal 13.2 x 3.3 m, was 1643601330; U65 (D-U65-1): the goal ×1.2, was 28819868; U10 sprint energy p.spr hashed, default pitch HUGE 3/2, set-piece approach aux.spWait, faster referee (D-U10-*), was 1005478819; U8 player speed ×1.3 (D-U8-2), was 3983770350; U1-controls (D-U1-7): ball rolling friction −10 % (was 370267439); U1-scale (D-U1-1): pitch ×4/3 (was 2398105908);   // re-recorded B2/S6a-sim (D-ORC-4 110 m pitch + kick-off layout from the [x, d] slot frame, D-S6-2); before: 4179011015 (B1-fix-phys)
test('determinism: scenario tape is repeatable and matches the golden hash', (t) => {
  const a = runPhysicsScenario(RAW), b = runPhysicsScenario(RAW);
  assert.deepEqual(a.tape, b.tape);
  t.diagnostic(`final ${a.final}, ${a.tape.length} tape hashes, ${a.contacts} contacts`);
  assert.equal(a.final, GOLDEN.final, 'golden changed: re-record only with a DECISIONS note');
});

test('determinism: physics tape is bit-identical in Chromium and Node', async (t) => {
  const browser = await launchChromium();
  if (!browser) return t.skip('playwright/chromium unavailable');
  const srv = await serve();
  try {
    const page = await browser.newPage();
    await page.goto(`${srv.url}/__blank`);
    const inBrowser = await page.evaluate(async (pin) => {
      const m = await import('/tests/helpers/physics-scenario.mjs');
      const raw = { gameplay: await (await fetch('/data/tuning/gameplay.json')).json() };
      Object.assign(raw.gameplay.ball, pin);     // U6: the same pinned reference ball as RAW above
      return m.runPhysicsScenario(raw);
    }, { gravity_mps2: 11, gravityRef_mps2: 11, airDrag: 0.010, rollLinear_hz: 0.36, rollConst_mps2: 0.9 });
    const inNode = runPhysicsScenario({ gameplay: RAW.gameplay });
    assert.deepEqual(inBrowser.tape, inNode.tape);
    t.diagnostic(`${inNode.tape.length} tape hashes identical (final ${inNode.final})`);
  } finally { await browser.close(); await srv.close(); }
});

test('budget: ball tick + 22 movers + separation ≤ 0.3 ms per tick', (t) => {
  const st = createMatch({ seed: 3 });
  const S = makeSeparationParams(T), c = createContacts();
  const run = (n) => {
    for (let k = 0; k < n; k++) {
      if (k % 90 === 0) { const b = st.ball; b.x = CX; b.y = 80; b.z = 0; b.flags = 0; kickBall(b, 3, 30, 3, 1, 0); }
      for (let i = 0; i < 22; i++) { const p = st.players[i]; stepMover(p, st.ball.x - p.x, st.ball.y - p.y, MP, 1 / 60); }
      separateMovers(st.players, S, 1 / 60);
      applyAftertouch(st.ball, 1, 0, P, 1 / 60);
      stepBallTick(st.ball, P, GOALS, st.players, -1, -1, st, c);
    }
  };
  run(3000);
  const t0 = performance.now(); run(12000); const ms = (performance.now() - t0) / 12000;
  t.diagnostic(`${(ms * 1000).toFixed(1)} µs per tick`);
  assert.ok(ms < 0.3, `${ms} ms per tick`);
});
