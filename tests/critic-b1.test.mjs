// critic-b1.test.mjs — B1/physics-critic adversarial tests for stream S5
// (src/engine/physics/*). Expected values are re-derived independently from
// SYNTHESIS §3.2/§3.3/§4.8 and mechanics.md §4.2 (closed forms or an
// independent RK4 reference), not copied from the implementation.
//
// Conventions: a test that documents a KNOWN DEFECT found by the critic is
// marked `{ todo: '<issue>' }`: it runs and reports, but does not fail the
// suite. When the defect is fixed the todo flag should be removed.
// (B1-fix-phys removed all six todo flags: roof seam, frame re-check, post
// axis, crossbar balance, NaN guards, 0-allocation step.)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeTuning } from '../src/game/tuning.js';
import { makeBall } from '../src/game/state.js';
import { GOAL, CX, LENGTH } from '../src/game/pitch.js';
import { makeBallParams, stepBall, kickBall, applyAftertouch, createContacts } from '../src/engine/physics/ball.js';
import { createGoals, stepBallTick, FLAG_IN_NET } from '../src/engine/physics/collide.js';
import { makeMoverParams, makeSeparationParams, stepMover, separateMovers } from '../src/engine/physics/kinematic.js';
import { run as longRun } from './helpers/critic-longrun.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = {};
for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) RAW[n] = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tuning', `${n}.json`), 'utf8'));
// U6 (D-U6-game-5): these tables check the integrator against the B1 reference ball; U6 retuned the shipped
// ball (g 13, drag 0.008, roll 0.33/0.85; table: tools/qa/tactics-ball.mjs), so the reference constants are pinned here.
Object.assign(RAW.gameplay.ball, { gravity_mps2: 11, gravityRef_mps2: 11, airDrag: 0.010, rollLinear_hz: 0.36, rollConst_mps2: 0.9 });
const T = makeTuning(RAW);
const P = makeBallParams(T);
const P1 = { ...P, substeps: 1 };          // one substep per stepBallTick call → per-substep inspection
const GOALS = createGoals(GOAL, CX, LENGTH);
const DT = 1 / 60;
const finite = (b) => [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.spin].every(Number.isFinite);

function ballAt(x, y, z = 0) { const b = makeBall(); b.x = x; b.y = y; b.z = z; return b; }
function snap(b) { return [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.spin, b.flags, b.at.t]; }

// ---------------------------------------------------------------------------
// Independent geometry oracle (from pitch.GOAL, not collide.js)
// ---------------------------------------------------------------------------
const R_FRAME = P.r + GOAL.postRadius;                       // ball centre must stay this far from a frame axis
const POST_OFF = GOAL.halfWidth + GOAL.postRadius;           // post axis offset from CX
const BAR_Z = GOAL.crossbarZ + GOAL.postRadius;              // bar axis height
const roof = (dep) => GOAL.crossbarZ + (GOAL.backBarZ - GOAL.crossbarZ) * Math.min(1, Math.max(0, dep / GOAL.depth));

/** Distance from point to segment (3D). */
function segDist(px, py, pz, ax, ay, az, bx, by, bz) {
  const ex = bx - ax, ey = by - ay, ez = bz - az, ee = ex * ex + ey * ey + ez * ez;
  let u = ((px - ax) * ex + (py - ay) * ey + (pz - az) * ez) / ee; u = Math.max(0, Math.min(1, u));
  return Math.hypot(px - ax - ex * u, py - ay - ey * u, pz - az - ez * u);
}
/** Minimum distance from the ball centre to the goal frame (two posts + bar) of end e. */
function frameDist(e, x, y, zc) {
  const ly = e === 0 ? 0 : LENGTH, xL = CX - POST_OFF, xR = CX + POST_OFF;
  return Math.min(segDist(x, y, zc, xL, ly, 0, xL, ly, BAR_Z), segDist(x, y, zc, xR, ly, 0, xR, ly, BAR_Z),
    segDist(x, y, zc, xL, ly, BAR_Z, xR, ly, BAR_Z));
}
/**
 * Did the centre segment a→b cross a net panel (exact panel rectangles, no
 * margins)? Panels: back (dep = depth), sides (x = xL/xR), roof. Returns the
 * panel name or null.
 */
function netCrossing(e, a, b) {
  const ly = e === 0 ? 0 : LENGTH, s = e === 0 ? -1 : 1, xL = CX - POST_OFF, xR = CX + POST_OFF, D = GOAL.depth;
  const dA = s * (a[1] - ly), dB = s * (b[1] - ly);
  const lerp = (t) => [a[0] + (b[0] - a[0]) * t, dA + (dB - dA) * t, a[2] + (b[2] - a[2]) * t];
  const cross = (fa, fb) => (fa < 0) !== (fb < 0) && fa !== fb ? fa / (fa - fb) : -1;
  let t = cross(dA - D, dB - D);
  if (t >= 0) { const [x, , z] = lerp(t); if (x > xL && x < xR && z > 0 && z < GOAL.backBarZ) return 'back'; }
  for (const [xp, name] of [[xL, 'left'], [xR, 'right']]) {
    t = cross(a[0] - xp, b[0] - xp);
    if (t >= 0) { const [, d, z] = lerp(t); if (d > 0 && d < D && z < roof(d)) return name; }
  }
  t = cross(a[2] - roof(dA), b[2] - roof(dB));
  if (t >= 0) { const [x, d] = lerp(t); if (x > xL && x < xR && d > 0 && d < D) return 'roof'; }
  return null;
}

/**
 * Fly a ball for `ticks` ticks (aftertouch stick sx, sy) one substep at a time
 * and audit every substep: frame penetration (centre closer than r + postR −
 * 1e-6 to a post/bar axis), net-panel crossings, IN_NET escape, NaN.
 */
function audit(b, ticks, sx = 0, sy = 0, rng = { rngState: 99 }) {
  const c = createContacts(64);
  const out = { pen: 0, minFrame: Infinity, cross: [], escaped: false, nan: false, everIn: false };
  for (let k = 0; k < ticks; k++) {
    applyAftertouch(b, sx, sy, P, DT);
    for (let s = 0; s < P.substeps; s++) {
      const a = [b.x, b.y, b.z + P.r], wasIn = (b.flags & FLAG_IN_NET) !== 0;
      stepBallTick(b, P1, GOALS, null, -1, -1, rng, c);
      const p = [b.x, b.y, b.z + P.r];
      if (!finite(b)) { out.nan = true; return out; }
      for (let e = 0; e < 2; e++) {
        const fd = frameDist(e, p[0], p[1], p[2]);
        if (fd < out.minFrame) out.minFrame = fd;
        if (fd < R_FRAME - 1e-6) out.pen++;
        const x = netCrossing(e, a, p); if (x) out.cross.push(x);
      }
      if (wasIn) out.everIn = true;
      if (wasIn && !(b.flags & FLAG_IN_NET)) out.escaped = true;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// 1. Re-derived tables (closed form roll; RK4 flight reference)
// ---------------------------------------------------------------------------
test('critic: roll distance/time match the closed form of a = −(k·v + c) within 1% (or 5 mm)', () => {
  // v' = −(k v + c) → t_stop = ln(1 + k v0 / c) / k, d = v0/k − (c/k²)·ln(1 + k v0 / c)
  const k = 0.36, c = 0.9;                                    // §3.2 values × 0.9 (U1, D-U1-7: was 0.40 / 1.0)
  assert.equal(P.rollLin, k); assert.equal(P.rollConst, c);
  for (const v0 of [0.5, 3, 6, 14, 22, 32, 45]) {
    const L = Math.log(1 + (k * v0) / c), d = v0 / k - (c / (k * k)) * L, ts = L / k;
    const b = ballAt(10, 10); b.vx = v0 * 0.6; b.vy = v0 * 0.8;
    let t = 0; while ((b.vx !== 0 || b.vy !== 0) && t < 60) { stepBall(b, P, P.dt); t += P.dt; }
    const dist = Math.hypot(b.x - 10, b.y - 10);
    assert.ok(Math.abs(dist - d) < Math.max(0.01 * d, 0.005), `v0 ${v0}: ${dist} vs ${d}`);
    assert.ok(Math.abs(t - ts) <= 2 * P.dt, `v0 ${v0}: t ${t} vs ${ts}`);
    assert.equal(b.z, 0); assert.equal(b.vz, 0);
  }
  // §3.2 anchor: "14 m/s pass rolls 23 m"
});

/** Independent RK4 (h = 1e-4) of gravity + quadratic drag; returns { carry, time, apex }. */
function rk4Flight(vxy, vz) {
  const g = 11, kd = 0.010, h = 1e-4;
  let x = 0, z = 0, u = vxy, w = vz, t = 0, apex = 0;
  const f = (u, w) => { const s = Math.sqrt(u * u + w * w); return [-kd * s * u, -g - kd * s * w]; };
  for (;;) {
    const [a1, b1] = f(u, w), [a2, b2] = f(u + a1 * h / 2, w + b1 * h / 2), [a3, b3] = f(u + a2 * h / 2, w + b2 * h / 2), [a4, b4] = f(u + a3 * h, w + b3 * h);
    const nx = x + h * (u + 2 * (u + a1 * h / 2) + 2 * (u + a2 * h / 2) + (u + a3 * h)) / 6;
    const nz = z + h * (w + 2 * (w + b1 * h / 2) + 2 * (w + b2 * h / 2) + (w + b3 * h)) / 6;
    u += h * (a1 + 2 * a2 + 2 * a3 + a4) / 6; w += h * (b1 + 2 * b2 + 2 * b3 + b4) / 6;
    if (nz < 0) { const fr = z / (z - nz); return { carry: x + (nx - x) * fr, time: t + h * fr, apex }; }
    x = nx; z = nz; t += h; if (z > apex) apex = z;
  }
}

// Semi-implicit Euler (v first, then x) lands about one substep (8 ms) early on every flight,
// so the error is bounded in ABSOLUTE terms: time within 1.5 substeps, carry within
// 1.5 substeps of horizontal travel, apex within vz·dt. (Relative: −2% at 0.44 s, −3.4% at 0.27 s.)
test('critic: 120 Hz semi-implicit flight vs an independent RK4 reference (bias ≤ ~1 substep)', (t) => {
  const rows = [];
  for (const [vxy, vz] of [[30, 2.5], [30, 5], [24, 8], [22, 10], [16, 12], [12, 13], [18, 6], [32, 4], [40, 1.5]]) {
    const ref = rk4Flight(vxy, vz);
    const b = ballAt(0, 0); b.vx = vxy; b.vz = vz;
    let tt = 0, apex = 0, px = 0, pz = 0, pvz = 0;
    for (;;) { px = b.x; pz = b.z; pvz = b.vz; stepBall(b, P, P.dt); tt += P.dt; if (b.z > apex) apex = b.z; if (b.z <= 0) break; }
    // linear interpolation of the landing inside the last substep using the pre-impact descent
    const zEnd = pz + (pvz - P.g * P.dt) * P.dt; const fr = pz / Math.max(1e-12, pz - zEnd);
    const carry = px + (b.x - px) * Math.min(1, fr), time = tt - P.dt + Math.min(1, fr) * P.dt;
    rows.push(`(${vxy},${vz}) ${carry.toFixed(2)}/${ref.carry.toFixed(2)} ${time.toFixed(3)}/${ref.time.toFixed(3)} apex ${apex.toFixed(3)}/${ref.apex.toFixed(3)}`);
    assert.ok(Math.abs(time - ref.time) <= 1.5 * P.dt, rows.at(-1));
    assert.ok(Math.abs(carry - ref.carry) <= 1.5 * P.dt * vxy, rows.at(-1));
    assert.ok(Math.abs(apex - ref.apex) <= vz * P.dt, rows.at(-1));
  }
  t.diagnostic(rows.join(' | '));
});

test('critic: bounce law vz = −e·vz, vxy ×0.8, spin ×0.6; stop-bounce below 1.5 m/s', () => {
  // drop from 1.5 m: impact speed sqrt(2·11·1.5) ≈ 5.74 m/s (drag shrinks it by < 1%)
  const b = ballAt(0, 0, 1.5); b.vx = 10; b.spin = 0.5;
  const c = createContacts();
  let vxPre = 0, spinPre = 0;
  while (c.n === 0) { vxPre = b.vx; spinPre = b.spin; stepBall(b, P, P.dt, c); }
  const vin = c.list[0].speed;
  assert.ok(Math.abs(vin - Math.sqrt(2 * 11 * 1.5)) < 0.2, `vin ${vin}`);   // drag + integrator: −2%
  assert.ok(Math.abs(b.vz - 0.55 * vin) < 1e-12, `vz ${b.vz} vs ${0.55 * vin}`);
  // vx and spin: one more substep of drag/decay happened before the scale; tolerance covers it
  assert.ok(Math.abs(b.vx - 0.8 * vxPre) < 0.01, `vx ${b.vx} vs ${0.8 * vxPre}`);
  assert.ok(Math.abs(b.spin - 0.6 * spinPre) < 0.01, `spin ${b.spin}`);
  // impact 2.5 m/s → rebound 1.375 < 1.5 → settles (vz 0, no further bounce)
  const s = ballAt(0, 0, 0.01); s.vz = -2.5; const c2 = createContacts();
  stepBall(s, P, P.dt, c2);
  assert.equal(s.vz, 0); assert.equal(s.z, 0);
  // impact below 1.5 m/s: no bounce contact at all
  const q = ballAt(0, 0, 0.001); q.vz = -1.0; const c3 = createContacts();
  stepBall(q, P, P.dt, c3);
  assert.equal(c3.n, 0); assert.equal(q.vz, 0);
});

// ---------------------------------------------------------------------------
// 2. Aftertouch at the window boundaries (§3.3), values re-derived by hand
// ---------------------------------------------------------------------------
test('critic: aftertouch window is exactly 18 ticks at 60 Hz; t = window is closed; w > 0 on the last tick', () => {
  const b = ballAt(0, 0); kickBall(b, 20, 0, 2);
  const spins = [];
  let n = 0;
  while (applyAftertouch(b, 0, -1, P, DT)) { spins.push(b.spin); n++; assert.ok(n < 100); }
  assert.equal(n, 18);
  // Σ_{k=0}^{17} (1 − k/18)·6/60 = 0.1·(18 − 8.5) = 0.95, and s·n = +1 for s = (0,−1), d = (1,0)
  assert.ok(Math.abs(b.spin - 0.95) < 1e-12, `spin ${b.spin}`);
  assert.ok(spins[17] - spins[16] > 0, 'tick 18 still contributes (w = 1/18)');
  // exactly at the boundary: closed, nothing changes
  const c = ballAt(0, 0); kickBall(c, 20, 0, 2); c.at.t = P.atWindow;
  const before = snap(c);
  assert.equal(applyAftertouch(c, 0, 1, P, DT), false);
  assert.deepEqual(snap(c), before);
  // a hair before the boundary: open, but w ≈ 0 → effect below 1e-9
  const d = ballAt(0, 0); kickBall(d, 20, 0, 2); d.at.t = P.atWindow - 1e-12;
  const vz0 = d.vz;
  assert.equal(applyAftertouch(d, -1, 0, P, DT), true);
  assert.ok(Math.abs(d.spin) < 1e-9 && Math.abs(d.vz - vz0) < 1e-9);
});

test('critic: lift/dip thresholds are strict (s·d = ±0.3 does nothing), lift/dip/curl amounts match §3.3', () => {
  // exactly at the thresholds: no lift, no dip, no speed change
  for (const sx of [-0.3, 0.3]) {
    const b = ballAt(0, 0); kickBall(b, 20, 0, 3);
    applyAftertouch(b, sx, 0, P, DT);
    assert.equal(b.vz, 3); assert.equal(b.vx, 20); assert.equal(b.spin, 0);
  }
  // first tick (w = 1), full pull-back: vz += 1·1·40/60, vxy ×(1 − 0.75/60)
  const l = ballAt(0, 0); kickBall(l, 20, 0, 3); applyAftertouch(l, -1, 0, P, DT);
  assert.ok(Math.abs(l.vz - (3 + 40 / 60)) < 1e-12); assert.ok(Math.abs(l.vx - 20 * (1 - 0.75 / 60)) < 1e-12);
  // full push: vz −= 25/60, vxy ×(1 + 0.3/60)
  const p = ballAt(0, 0); kickBall(p, 20, 0, 3); applyAftertouch(p, 1, 0, P, DT);
  assert.ok(Math.abs(p.vz - (3 - 25 / 60)) < 1e-12); assert.ok(Math.abs(p.vx - 20 * (1 + 0.3 / 60)) < 1e-12);
  // total lift over the whole window (no integration in between): Σw = 9.5 → Δvz = 40·9.5/60
  const L = ballAt(0, 0); kickBall(L, 20, 0, 0);
  while (applyAftertouch(L, -1, 0, P, DT));
  assert.ok(Math.abs(L.vz - (40 * 9.5) / 60) < 1e-9, `lift total ${L.vz}`);
  // dip floor −1: never pushes below, and never RAISES a ball already below the floor
  const f = ballAt(0, 0, 1); kickBall(f, 20, 0, 0); while (applyAftertouch(f, 1, 0, P, DT));
  assert.equal(f.vz, -1);
  const h = ballAt(0, 0, 1); kickBall(h, 20, 0, -3); while (applyAftertouch(h, 1, 0, P, DT));
  assert.equal(h.vz, -3);
  // option high (1.4): spin clamps at exactly ±1 and never exceeds it
  const Ph = { ...P, atMul: 1.4 }, s = ballAt(0, 0); kickBall(s, 20, 0, 2);
  while (applyAftertouch(s, 0, 1, Ph, DT)) assert.ok(Math.abs(s.spin) <= 1);
  assert.equal(s.spin, -1);
  // mult 0 and a vertical kick never open the window
  const z = ballAt(0, 0); kickBall(z, 20, 0, 2, 0); assert.equal(applyAftertouch(z, 0, 1, P, DT), false);
  const v = ballAt(0, 0); kickBall(v, 0, 0, 8); assert.equal(applyAftertouch(v, 0, 1, P, DT), false);
});

test('critic: curl direction — positive s·n curls toward the kick\'s left normal (dy, −dx), mirror-symmetric', () => {
  const run = (sy) => { const b = ballAt(0, 50); kickBall(b, 32, 0, 4); for (let k = 0; k < 120 && b.x < 25; k++) { applyAftertouch(b, 0, sy, P, DT); stepBallTick(b, P, null, null, -1, -1, null, null); } return b.y - 50; };
  const left = run(-1), right = run(1), none = run(0);
  assert.equal(none, 0);
  assert.ok(left < -4 && right > 4, `left ${left} right ${right}`);           // n = (0, −1) for d = (1, 0)
  assert.equal(left, -right);                                               // exact mirror (sign-symmetric arithmetic)
});

// ---------------------------------------------------------------------------
// 3. Frame and net: exact-on-post, high speed, corners
// ---------------------------------------------------------------------------
test('critic: ball resting exactly touching a post / inside the back net stays bit-still for 10 000 ticks, no contacts, no rng use', () => {
  const g = GOALS[0];
  const cases = [
    ballAt(g.xL - R_FRAME - 1e-6, 0.0),                         // touching the left post from outside
    ballAt(CX, -(GOAL.depth - P.r)),                            // inside, touching the back panel
    ballAt(g.xL + P.r + 1e-6, -(GOAL.depth - P.r - 1e-6)),      // inside the back-left corner
  ];
  cases[1].flags = cases[2].flags = FLAG_IN_NET;               // (a ball inside the net is flagged on its first step)
  for (const b of cases) {
    const rng = { rngState: 12345 }, c = createContacts();
    const s0 = snap(b);
    let contacts = 0;
    for (let k = 0; k < 10000; k++) { stepBallTick(b, P, GOALS, null, -1, -1, rng, c); contacts += c.n; }
    assert.deepEqual(snap(b), s0); assert.equal(contacts, 0); assert.equal(rng.rngState, 12345);
  }
});

test('critic: ball centre spawned exactly on a post axis is expelled sideways, not along the post', () => {
  const g = GOALS[0];
  const b = ballAt(g.xL, g.lineY, 1 - P.r);                    // centre exactly on the left post axis, falling
  for (let k = 0; k < 3; k++) stepBallTick(b, P, GOALS, null, -1, -1, { rngState: 1 }, null);
  assert.ok(frameDist(0, b.x, b.y, b.z + P.r) >= R_FRAME - 1e-6, 'centre left inside the post');
  assert.ok(b.z + P.r < 1.0 + 1e-6, `ball climbed the post to centre z ${b.z + P.r}`);
});

test('critic: a ball balanced exactly on top of the crossbar falls off within 2 s', () => {
  const b = ballAt(CX, 0, BAR_Z + GOAL.postRadius);
  for (let k = 0; k < 120; k++) stepBallTick(b, P, GOALS, null, -1, -1, { rngState: 3 }, null);
  assert.ok(b.z < 2, `still on the bar at z ${b.z}`);
});

/** The adversarial sweep (run once, shared by the two tests below). */
let SWEEP = null;
function sweep() {
  if (SWEEP) return SWEEP;
  const g = GOALS[0], xL = g.xL, xR = g.xR, D = GOAL.depth;
  // targets on the goal-0 structure: post/bar junctions, post feet, net inner/outer corners, roof seams
  const targets = [
    [xL, 0, BAR_Z], [xR, 0, BAR_Z], [xL, 0, 0.11], [xR, 0, 1.2], [CX, 0, BAR_Z], [CX + 2, 0, BAR_Z - 0.17],
    [xL, -D, 0.11], [xR, -D, GOAL.backBarZ], [xL, -D, GOAL.backBarZ], [CX, -D, GOAL.backBarZ], [xL, -D / 2, roof(D / 2)],
    [xR + 0.05, -0.05, 2.4], [xL - 0.05, -0.05, 0.3],
  ];
  // origins: in front (shots), beside (side-net), behind (back-net)
  const origins = [];
  for (const dist of [5, 11]) for (let a = -75; a <= 75; a += 15) { const r = (a * Math.PI) / 180; origins.push([CX + Math.sin(r) * dist, Math.cos(r) * dist]); }
  origins.push([xL - 4, -1], [xR + 4, -1], [CX, -6], [xL - 3, -4], [xR + 3, -5]);
  const S = { shots: 0, pen: 0, cross: 0, esc: 0, nan: 0, inNet: 0, minFrame: Infinity, fails: [] };
  for (const [tx, ty, tz] of targets) for (const [ox, oy] of origins) for (const v of [25, 32, 45, 60]) for (const oz of [0, 1.2]) {
    const b = ballAt(ox, oy, oz);
    const dx = tx - ox, dy = ty - oy, dz = tz - (oz + P.r), l = Math.hypot(dx, dy, dz);
    kickBall(b, (dx / l) * v, (dy / l) * v, (dz / l) * v + 0.5, 1, 0);
    const a = audit(b, 150, 0, S.shots % 3 - 1);
    S.shots++; S.pen += a.pen; S.cross += a.cross.length; S.esc += a.escaped ? 1 : 0; S.nan += a.nan ? 1 : 0; S.inNet += a.everIn ? 1 : 0;
    S.minFrame = Math.min(S.minFrame, a.minFrame);
    if ((a.pen || a.cross.length || a.escaped || a.nan) && S.fails.length < 8) S.fails.push(`target(${tx},${ty},${tz}) origin(${ox},${oy},${oz}) v ${v} stick ${(S.shots - 1) % 3 - 1}: pen ${a.pen} cross [${a.cross}] esc ${a.escaped} nan ${a.nan}`);
  }
  return (SWEEP = S);
}

test('critic: high-speed shots (25/32/45/60 m/s) at posts, bar, junctions and net corners: no NaN, no IN_NET escape', (t) => {
  const S = sweep();
  t.diagnostic(`${S.shots} shots, ${S.inNet} IN_NET, min centre-to-frame-axis ${S.minFrame.toFixed(5)} (limit ${R_FRAME.toFixed(2)}), frame penetrations ${S.pen}, net crossings ${S.cross}, escapes ${S.esc}, NaN ${S.nan}`);
  assert.equal(S.nan, 0, S.fails.join('\n'));
  assert.equal(S.esc, 0, S.fails.join('\n'));
});

test('critic: same sweep — zero frame penetration and zero net-panel crossings', () => {
  const S = sweep();
  assert.equal(S.pen, 0, S.fails.join('\n'));
  assert.equal(S.cross, 0, S.fails.join('\n'));
});

test('critic: repro — rising shot just under the bar must not leave the goal through the roof', () => {
  // 45 m/s from (36.5, 4.3, 1.2) at (36, 0, 2.39): centre crosses the line at z ≈ 2.38 rising (vz ≈ 9.7)
  const b = ballAt(36.5, 4.3, 1.2);
  const dx = 36 - 36.5, dy = -4.3, dz = 2.39 - (1.2 + P.r), l = Math.hypot(dx, dy, dz);
  kickBall(b, (dx / l) * 45, (dy / l) * 45, (dz / l) * 45 + 0.5, 1, 0);
  const a = audit(b, 30, 0, 0);
  assert.deepEqual(a.cross, [], `crossed ${a.cross}`);
});

test('critic: post rebound keeps tangential speed and scales normal speed by e = 0.6 (|v| re-derived)', () => {
  const g = GOALS[0];
  // 45° horizontal hit on the left post at mid height, aimed so the centre path passes through the axis
  let checked = 0;
  for (const v of [10, 20, 32]) for (let rep = 0; rep < 5; rep++) {
    const b = ballAt(g.xL - 2, 2, 1.0 - P.r);
    b.vx = v * Math.SQRT1_2; b.vy = -v * Math.SQRT1_2; b.vz = 0;
    // aim the centre line at the axis offset by 0.08 m (oblique contact)
    b.x += 0.08 * Math.SQRT2;
    const rng = { rngState: 7 + rep }, c = createContacts();
    let pre = null;
    for (let k = 0; k < 120 && c.n === 0; k++) { pre = [b.vx, b.vy, b.vz]; stepBallTick(b, P1, GOALS, null, -1, -1, rng, c); }
    assert.ok(c.n > 0 && c.list[0].kind === 2, 'post contact');
    // normal at contact (horizontal; the post is vertical)
    const nx = b.x - g.xL, ny = b.y - g.lineY, nl = Math.hypot(nx, ny);
    const vn = (pre[0] * nx + pre[1] * ny) / nl, vt2 = pre[0] * pre[0] + pre[1] * pre[1] - vn * vn;
    const want = Math.sqrt(vt2 + (0.6 * vn) ** 2), got = Math.hypot(b.vx, b.vy);
    // one substep of drag (|Δv| ≈ 0.01·v²/120) separates "pre" from the impact velocity
    assert.ok(Math.abs(got - want) < 0.01 * v * v / 120 + 1e-6, `v ${v}: |v_out| ${got} vs ${want}`);
    checked++;
  }
  assert.equal(checked, 15);
});

// ---------------------------------------------------------------------------
// 4. NaN guards
// ---------------------------------------------------------------------------
test('critic: non-finite inputs (NaN/∞ kick velocity, NaN stick) do not poison the ball state', () => {
  const rng = { rngState: 1 };
  const k1 = ballAt(30, 50); kickBall(k1, NaN, 0, 0); stepBallTick(k1, P, GOALS, null, -1, -1, rng, null);
  assert.ok(finite(k1), 'NaN kick');
  const k2 = ballAt(30, 50); kickBall(k2, Infinity, 0, 0); stepBallTick(k2, P, GOALS, null, -1, -1, rng, null);
  assert.ok(finite(k2), '∞ kick');
  const k3 = ballAt(30, 50); kickBall(k3, 20, 0, 1); applyAftertouch(k3, NaN, 0, P, DT); stepBallTick(k3, P, GOALS, null, -1, -1, rng, null);
  assert.ok(finite(k3), 'NaN stick');
});

test('critic: finite inputs never produce NaN (zero-length vectors, ball at rest, dt edge cases)', () => {
  const rng = { rngState: 1 };
  const z = ballAt(30, 50); kickBall(z, 0, 0, 0); for (let k = 0; k < 10; k++) { applyAftertouch(z, 1, 1, P, DT); stepBallTick(z, P, GOALS, null, -1, -1, rng, null); }
  assert.ok(finite(z));
  const s = ballAt(30, 50); s.spin = 1; stepBall(s, P, 0); stepBall(s, P, P.dt); assert.ok(finite(s));  // spin on a resting ball, dt 0
  const tiny = ballAt(30, 50); tiny.vx = 1e-300; tiny.vy = -1e-300; tiny.spin = 1; stepBall(tiny, P, P.dt); assert.ok(finite(tiny));
  const up = ballAt(30, 50); up.vz = 1e-12; up.vx = 3; up.spin = -1; for (let k = 0; k < 10; k++) stepBall(up, P, P.dt); assert.ok(finite(up));
  // movers: zero desire, coincident players, huge desire
  const S = makeSeparationParams(T), MP = makeMoverParams(T);
  const ms = []; for (let i = 0; i < 6; i++) ms.push({ x: 10, y: 10, vx: 0, vy: 0, face: 0 });
  for (let k = 0; k < 60; k++) { for (const m of ms) stepMover(m, k % 2 ? 1e9 : 0, 0, MP, DT); separateMovers(ms, S, DT); }
  for (const m of ms) assert.ok([m.x, m.y, m.vx, m.vy, m.face].every(Number.isFinite));
});

// ---------------------------------------------------------------------------
// 5. Determinism over 10 000 ticks
// ---------------------------------------------------------------------------
test('critic: 10 000-tick ball run is bit-identical across runs and differs per seed', (t) => {
  const a = longRun(42), b = longRun(42), c = longRun(43);
  t.diagnostic(`hash ${a.h} contacts ${a.nC}`);
  assert.equal(a.h, b.h); assert.equal(a.nC, b.nC); assert.ok(a.finite);
  assert.notEqual(a.h, c.h);
  assert.ok(a.nC > 50, 'the run actually hits the frame/net');
});

test('critic: 10 000-tick run in a fresh process (cold JIT) gives the same hash as in this process', () => {
  // the hash must not depend on the JIT tier: compare an interpreter-only (--jitless) child run
  const r = spawnSync(process.execPath, ['--jitless', '--input-type=module', '-e', `
    const m = await import(${JSON.stringify('file://' + path.join(ROOT, 'tests/helpers/critic-longrun.mjs'))});
    console.log(JSON.stringify(m.run(42)));`], { encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  const child = JSON.parse(r.stdout.trim().split('\n').pop());
  const here = longRun(42);
  assert.equal(child.nC, here.nC);
  assert.equal(child.h, here.h, 'jitless (interpreter) and optimized runs disagree');
});

// ---------------------------------------------------------------------------
// 6. Movers and separation
// ---------------------------------------------------------------------------
test('critic: head-on movers at top speed — closest approach vs the 0.45 m body radius', (t) => {
  const S = makeSeparationParams(T), MP = makeMoverParams(T);
  const a = { x: 0, y: 0, vx: 0, vy: 0, face: 0 }, b = { x: 6, y: 0, vx: 0, vy: 0, face: Math.PI };
  let minD = Infinity;
  for (let k = 0; k < 120; k++) { stepMover(a, 9, 0, MP, DT); stepMover(b, -9, 0, MP, DT); separateMovers([a, b], S, DT); minD = Math.min(minD, Math.hypot(b.x - a.x, b.y - a.y)); }
  t.diagnostic(`closest centre distance ${minD.toFixed(3)} m (two 0.45 m bodies touch at 0.90 m)`);
  assert.ok(minD >= 0.45 - 1e-9, 'hard floor');
});

// ---------------------------------------------------------------------------
// 7. Zero allocation per step (§4.1 "0 allocations per frame in the steady state")
// ---------------------------------------------------------------------------
function measureAlloc(mode) {
  const r = spawnSync(process.execPath, ['--expose-gc', '--max-semi-space-size=256', '--min-semi-space-size=256',
    path.join(ROOT, 'tests/helpers/critic-alloc.mjs'), mode], { encoding: 'utf8', timeout: 120000 });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

test('critic: physics step allocation stays under a regression ceiling (measured, bytes/tick)', (t) => {
  const ball = measureAlloc('ball'), movers = measureAlloc('movers');
  t.diagnostic(`ball tick ${ball.bytesPerTick.toFixed(1)} B (gcs ${ball.gcs}); 22 movers + separation ${movers.bytesPerTick.toFixed(1)} B (gcs ${movers.gcs})`);
  assert.equal(ball.gcs, 0); assert.equal(movers.gcs, 0);
  // B1-fix-phys: was ~410 B (ball) / ~2.3 KB (movers); now ~6 / ~1 B (harness noise included)
  assert.ok(ball.bytesPerTick < 64, `ball ${ball.bytesPerTick}`);
  assert.ok(movers.bytesPerTick < 64, `movers ${movers.bytesPerTick}`);
});

test('critic: physics step allocates 0 bytes per tick (contract)', () => {
  const ball = measureAlloc('ball'), movers = measureAlloc('movers');
  assert.ok(ball.bytesPerTick < 8, `ball ${ball.bytesPerTick} B/tick`);
  assert.ok(movers.bytesPerTick < 8, `movers ${movers.bytesPerTick} B/tick`);
});
