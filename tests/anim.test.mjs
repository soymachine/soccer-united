// S4b animation runtime (SYNTHESIS §4.7/§8, DESIGN.md §5) — Node part:
//  - every data/anim clip loads + validates; mirroring at load; sampling = keys
//  - foot slide ≤ 0.5 px per stance at a jog (foot-plant IK ≤ 2.4 m/s)
//  - kick contact within 1 px of the ball at the kick tick (shot, pass; lead
//    times with and without windup compression; windupHold + release)
//  - crossfades: no joint moves more than 30°/frame because of a transition
//  - procedural layers: lean ≤ 12° and facing-scaled (N/S head ≤ 0.25 px), look-at ±60°
//  - keeper hands on the ball at the catch key; celebration pick from the seed
// The browser part (?scene=anim clip viewer) is tests/browser-anim.test.mjs.
import './helpers/legacy-profile.mjs';   // U1: locked legacy scale profile
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { ROOT } from './helpers/browser.mjs';
import {
  createClipLibrary, compileClip, validateClip, sampleClip, jointAngle, eulerToQuat, quatToEuler, quatAngle, inRanges, CLIP_NAMES,
} from '../src/engine/anim/clip.js';
import { createAnimator, pickCelebration, alignKeyOf } from '../src/engine/anim/animator.js';
import { solveTwoBone, IK_MISS } from '../src/engine/anim/ik.js';
import { createRig, createPose, fk, toWorld, rotFromFrame, J, NJ } from '../src/engine/anim/skeleton.js';
import { fk as refFk } from '../tools/anim/validate.mjs';
import { SX, SY, SZ } from '../src/game/pitch.js';

const read = (p) => JSON.parse(fs.readFileSync(`${ROOT}/${p}`, 'utf8'));
const T = { anim: read('data/tuning/anim.json'), gameplay: read('data/tuning/gameplay.json') };
const JSONS = Object.fromEntries(fs.readdirSync(`${ROOT}/data/anim`).filter((f) => f.endsWith('.json') && !f.startsWith('_'))
  .map((f) => [f.slice(0, -5), read(`data/anim/${f}`)]));
const lib = createClipLibrary(JSONS);
const DT = 1 / 60;
const BALL_R = T.gameplay.ball.radius_m;
const BOOT_R = T.anim.rig.bootRadius_rp * 0.14;
const SYK = SY * T.anim.rig.figureDepthScale;            // renderer depth projection of joint offsets

test('every clip in data/anim loads, validates and compiles (+ mirrors)', () => {
  for (const n of CLIP_NAMES) assert.ok(JSONS[n], `data/anim/${n}.json present`);
  for (const [n, j] of Object.entries(JSONS)) {
    const v = validateClip(j);
    assert.ok(v.ok, `${n}: ${v.errors.join('; ')}`);
  }
  assert.deepEqual(lib.errors, {});
  assert.equal(lib.names().length, Object.keys(JSONS).length + 8);     // + dive_R, gk_shuffle_R, slide_R (U13), dive_low_R (U15), skill_cut_R (U16/R1), skill_elastico_R (U60), skill_roulette_R (U17/R2), steal_R (U72)
  for (const n of lib.names()) {
    const c = lib.get(n);
    assert.equal(c.rot.length, c.nKeys * NJ * 3);
    assert.ok(c.mode === 'time' || c.cycleLength_m > 0 || c.cycle_s > 0, `${n} phase clip without a cycle`);
  }
  // a broken clip is reported, not thrown
  const bad = createClipLibrary({ x: { ...JSONS.idle, joints: ['pelvis'] } });
  assert.ok(bad.errors.x && !bad.get('x'));
});

test('sampling: integer keys reproduce the keyframes (FK = validate.mjs reference), loops wrap', () => {
  const rig = createRig(T.anim, read('data/anim/_rig.json'));
  const pose = createPose(), rot = new Float32Array(48), root = new Float32Array(3);
  let worst = 0;
  for (const n of ['run', 'shot', 'gk_catch', 'idle']) {
    const c = lib.get(n), j = JSONS[n];
    for (let k = 0; k < c.nKeys; k++) {
      sampleClip(c, k, rot, root);
      fk(rig, rot, root, pose, 1);
      const r = refFk(j.frames[k].rot, j.frames[k].root);
      for (let q = 0; q < 16; q++) for (let a = 0; a < 3; a++) worst = Math.max(worst, Math.abs(pose.P[q * 3 + a] - r.P[q][a]));
    }
  }
  assert.ok(worst < 1e-4, `max |Δ| ${worst}`);
  const c = lib.get('run'), a = new Float32Array(48), b = new Float32Array(48);
  sampleClip(c, 8.25, a); sampleClip(c, 0.25, b);
  assert.deepEqual(Array.from(a), Array.from(b), 'loop wraps');
  sampleClip(c, 0.5, a, null, true); sampleClip(c, 0, b);
  assert.deepEqual(Array.from(a), Array.from(b), 'stepped holds the key');
  // Euler ↔ quaternion round trip
  const q = new Float32Array(4), e = new Float32Array(3);
  for (const [x, y, z] of [[10, 20, 30], [-120, 40, -75], [170, -10, 5]]) {
    eulerToQuat(x, y, z, q); quatToEuler(q, 0, e);
    const q2 = eulerToQuat(e[0], e[1], e[2], new Float32Array(4));
    assert.ok(quatAngle(q, 0, q2, 0) < 0.1);   // degrees (float32 buffers)
  }
});

test('mirroring at load: dive_R = dive reflected x → −x (FK), events swapped', () => {
  const rig = createRig(T.anim);
  const L = lib.get('dive'), R = lib.get('dive_R');
  const pl = createPose(), pr = createPose(), rl = new Float32Array(48), rr = new Float32Array(48), ol = new Float32Array(3), or = new Float32Array(3);
  const MIR = [0, 1, 2, 3, 7, 8, 9, 4, 5, 6, 13, 14, 15, 10, 11, 12, 17, 16];
  let worst = 0;
  for (let k = 0; k < L.nKeys; k++) {
    sampleClip(L, k, rl, ol); sampleClip(R, k, rr, or);
    fk(rig, rl, ol, pl); fk(rig, rr, or, pr);
    for (let p = 0; p < 18; p++) {
      const m = MIR[p];
      worst = Math.max(worst, Math.abs(pl.P[p * 3] + pr.P[m * 3]), Math.abs(pl.P[p * 3 + 1] - pr.P[m * 3 + 1]), Math.abs(pl.P[p * 3 + 2] - pr.P[m * 3 + 2]));
    }
  }
  assert.ok(worst < 1e-4, `mirror FK error ${worst}`);
  assert.deepEqual(R.events.footDown, [L.events.footDown[1], L.events.footDown[0]]);
  const passR = compileClip(JSONS.pass, { mirror: true });
  assert.equal(passR.events.contact.foot, 0, 'pass kicks with R → mirrored L');
});

test('IK: two-bone solve reaches a reachable target and keeps bone lengths', () => {
  const P = new Float32Array([0, 0, 4.4, 0, 0.3, 2.4, 0, 0, 0.9]);
  const l1 = Math.hypot(0, 0.3, 2), l2 = Math.hypot(0, 0.3, 1.5);
  solveTwoBone(P, 0, 1, 2, [0, 1.2, 1.2, 0, 1, 2.4]);
  const miss = IK_MISS[0];
  assert.ok(miss < 1e-5);
  assert.ok(Math.abs(Math.hypot(P[3], P[4], P[5] - 4.4) - l1) < 1e-5);
  assert.ok(Math.abs(Math.hypot(P[6] - P[3], P[7] - P[4], P[8] - P[5]) - l2) < 1e-5);
  assert.ok(P[4] > 0.6, 'knee bends toward the pole (forward)');
  solveTwoBone(P, 0, 1, 2, [0, 0, -10, 0, 1, 0]);
  const far = IK_MISS[0];
  assert.ok(far > 10 && far < 12, 'unreachable: as far as possible');
});

/** Jog the animator over the ground at speed v / facing f; returns the max ankle slide per stance (px). */
function jogSlide(v, face, ticks = 900) {
  const an = createAnimator({ lib, T });
  const jog = lib.get('jog');
  const c = Math.cos(face), s = Math.sin(face);
  let x = 30, y = 50, worldPx = 0, screenPx = 0, stances = 0;
  const st = [null, null], w = [0, 0];
  for (let i = 0; i < ticks; i++) {
    x += v * DT * c; y += v * DT * s;
    // the renderer draws the root snapped to integer px; the animator gets that root
    const rx = Math.round(SX * x), ry = Math.round(SY * y);
    an.update(DT, { speed: v, face, x: rx / SX, y: ry / SY });
    const k = Math.floor(an.state.phase * jog.nKeys + 1e-6) % jog.nKeys;
    for (let sd = 0; sd < 2; sd++) {
      const a = sd ? J.anR : J.anL, P = an.pose.P;
      an.charToWorld(P[a * 3], P[a * 3 + 1], face, w);
      const gx = rx / SX + w[0], gy = ry / SY + w[1];                             // true ground point (shadow/contact)
      const sx = rx + SX * w[0], sy = ry + SYK * w[1] - SZ * P[a * 3 + 2] * 0.14; // drawn point (figureDepthScale)
      if (i > 60 && inRanges(jog.events.footDown[sd], k)) {
        if (!st[sd]) { st[sd] = [gx, gy, sx, sy]; stances++; }
        worldPx = Math.max(worldPx, Math.hypot((gx - st[sd][0]) * SX, (gy - st[sd][1]) * SY));
        screenPx = Math.max(screenPx, Math.hypot(sx - st[sd][2], sy - st[sd][3]));
      } else st[sd] = null;
    }
  }
  return { worldPx, screenPx, stances };
}

test('foot slide ≤ 0.5 px per stance at a jog (8 facings, 0.6–2.3 m/s)', () => {
  const lim = T.anim.ik.footSlideMax_px;
  let worst = 0, worstScreenEW = 0, n = 0;
  for (let f = 0; f < 8; f++) for (const v of [0.6, 1.0, 1.5, 2.0, 2.3]) {
    const face = f * Math.PI / 4, r = jogSlide(v, face);
    n += r.stances;
    worst = Math.max(worst, r.worldPx);
    if (f === 0 || f === 4) worstScreenEW = Math.max(worstScreenEW, r.screenPx);   // profile: no depth compression
  }
  assert.ok(n > 500, `${n} stances`);
  assert.ok(worst <= lim, `world slide ${worst.toFixed(3)} px`);
  assert.ok(worstScreenEW <= lim, `screen slide E/W ${worstScreenEW.toFixed(3)} px`);
  // without plant IK the same jog skates (the IK is what holds the foot)
  const an = createAnimator({ lib, T, tuning: { footPlant: false } });
  assert.equal(an.tuning.footPlant, false);
});

/** Play a kick so its contact key lands `lead` s from now; return the boot→ball gap (px) at that tick. */
function kickGap(clip, face, fwd, side, lead, { hold = 0, moving = 0 } = {}) {
  const an = createAnimator({ lib, T });
  const c = Math.cos(face), s = Math.sin(face);
  let x = 20, y = 40;
  for (let i = 0; i < 30; i++) { x += moving * DT * c; y += moving * DT * s; an.update(DT, { speed: moving, face, x, y }); }
  const ball = { x: 0, y: 0, z: 0 };
  const place = () => { ball.x = x + c * fwd - s * side; ball.y = y + s * fwd + c * side; };
  place();
  if (hold) {
    an.play(clip);
    for (let i = 0; i < hold; i++) an.update(DT, { speed: 0, face, x, y, hold: true, ball });
    const cl = lib.get(clip);
    assert.ok(Math.abs(an.actionTime - cl.events.windup / cl.fps) < 1e-9, 'windupHold freezes the windup key');
    an.release(lead);
  } else an.play(clip, { contactIn_s: lead });
  const n = Math.round(lead / DT);
  for (let i = 0; i < n; i++) an.update(DT, { speed: 0, face, x, y, ball });
  const cl = lib.get(clip), sd = cl.events.contact.foot;
  const key = an.actionTime * cl.fps;
  assert.ok(Math.abs(key - cl.events.contact.frame) < 1e-6, `${clip}: contact key ${cl.events.contact.frame} at the kick tick (got ${key})`);
  const P = an.pose.P, a = sd ? J.anR : J.anL, t = sd ? J.toeR : J.toeL, u = an.tuning.contactAlong;
  const bx = P[a * 3] + (P[t * 3] - P[a * 3]) * u, by = P[a * 3 + 1] + (P[t * 3 + 1] - P[a * 3 + 1]) * u, bz = P[a * 3 + 2] + (P[t * 3 + 2] - P[a * 3 + 2]) * u;
  const w = an.charToWorld(bx, by, face);
  const d = Math.hypot(x + w[0] - ball.x, y + w[1] - ball.y, bz * 0.14 - BALL_R) - (BALL_R + BOOT_R);
  return Math.abs(d) * SX;
}

test('kick contact lands within 1 px of the ball at the kick tick', () => {
  const lim = T.anim.ik.kickContactTolerance_px;
  let worst = 0, cases = 0;
  for (const clip of ['shot', 'pass']) for (let f = 0; f < 8; f += 1) for (const [fwd, side] of [[0.3, 0], [0.45, 0], [0.55, 0], [0.4, 0.15], [0.4, -0.15]]) {
    for (const lead of [0.1, 0.25, 0.5]) { worst = Math.max(worst, kickGap(clip, f * Math.PI / 4, fwd, side, lead)); cases++; }
  }
  // windupHold then release; a kick out of a jog
  worst = Math.max(worst, kickGap('shot', 0, 0.45, 0, 0.2, { hold: 40 }), kickGap('shot', Math.PI / 2, 0.45, 0, 0.3, { moving: 2 }));
  assert.ok(cases === 240);
  assert.ok(worst <= lim, `worst boot–ball gap ${worst.toFixed(3)} px`);
});

test('a short lead compresses the windup (backswing kept), a long one waits on key 0', () => {
  const shot = lib.get('shot'), tc = alignKeyOf(shot) / shot.fps;
  const an = createAnimator({ lib, T });
  an.update(DT, {});
  an.play('shot', { contactIn_s: 0.2 });
  assert.ok(an.state.action.warp > 1 && an.state.action.t >= -1e-9 && an.state.action.t < shot.events.windup / shot.fps,
    'starts before the windup key, played faster');
  an.play('shot', { contactIn_s: tc + 0.3 });
  assert.ok(Math.abs(an.actionTime + 0.3) < 1e-9, 'waits 0.3 s on key 0');
});

/** Max per-frame joint rotation caused by a transition into `name` (output minus the un-faded clip). */
function popExcess(name, speed, startAt, stepped) {
  const mk = () => createAnimator({ lib, T, tuning: { stepped } });
  const A = mk(), B = mk(), inp = { speed, face: 0, x: 0, y: 0 };
  for (let i = 0; i < Math.round(startAt * 60); i++) { A.update(DT, inp); B.update(DT, inp); }
  const pa = new Float32Array(A.base), pb = new Float32Array(B.base);
  A.play(name); B.play(name, { fade: false });
  let worst = 0;
  for (let i = 0; i < 150; i++) {        // the clip, its end and the fade back to locomotion
    A.update(DT, inp); B.update(DT, inp);
    for (let j = 0; j < NJ; j++) worst = Math.max(worst, jointAngle(A.base, pa, j) - jointAngle(B.base, pb, j));
    pa.set(A.base); pb.set(B.base);
  }
  return worst;
}

test('crossfades have no pops: ≤ 30° per frame from any locomotion speed into every clip and back', () => {
  const lim = T.anim.blend.maxJointDeltaPerFrame_deg;
  const actions = lib.names().filter((n) => !['idle', 'jog', 'run', 'sprint'].includes(n));
  let worst = 0, at = '';
  for (const stepped of [true, false]) for (const sp of [0, 1.5, 6, 8.5]) for (const name of actions) for (const t0 of [0.05, 0.37]) {
    const e = popExcess(name, sp, t0, stepped);
    if (e > worst) { worst = e; at = `${name} from ${sp} m/s${stepped ? '' : ' smooth'}`; }
  }
  assert.ok(worst <= lim, `worst transition delta ${worst.toFixed(1)}° (${at})`);
  // a hard cut WOULD pop: the limiter is doing the work
  assert.ok(popExcessCut() > lim);
});
function popExcessCut() {
  const an = createAnimator({ lib, T }); const prev = new Float32Array(48);
  for (let i = 0; i < 20; i++) an.update(DT, { speed: 6 });
  prev.set(an.base); an.play('throwin', { fade: false }); an.update(DT, { speed: 6 });
  let m = 0; for (let j = 0; j < NJ; j++) m = Math.max(m, jointAngle(an.base, prev, j)); return m;
}

test('acceleration lean ≤ 12°, scaled for N/S facings (head moves ≤ 0.25 px), look-at clamped ±60°', () => {
  const head = (face, accel, ns) => {
    const an = createAnimator({ lib, T, tuning: ns === undefined ? null : { leanFacingNS: ns } });
    const out = new Float32Array(54); let top = -1e9;
    for (let i = 0; i < 120; i++) {
      an.update(DT, { speed: 6, face, accel });
      if (i > 60) { toWorld(an.rig, an.pose, face, out); top = Math.max(top, -(SYK * out[J.head * 3 + 1] - SZ * out[J.head * 3 + 2])); }
    }
    return { top, lean: an.state.lean };
  };
  const S = Math.PI / 2;
  const a = head(S, 0), b = head(S, 28), raw = head(S, 28, 1);
  assert.ok(Math.abs(b.lean) <= T.anim.procedural.leanMax_deg + 1e-9 && b.lean > 11, `lean ${b.lean}`);
  assert.ok(a.top - b.top <= 0.25, `S head drop ${(a.top - b.top).toFixed(2)} px`);
  assert.ok(a.top - raw.top > 0.5, 'unscaled lean would drop the head (the D-MC1 defect)');
  // look-at: ball far to the character's left → head yaw +60 (clamped)
  const an = createAnimator({ lib, T });
  for (let i = 0; i < 60; i++) an.update(DT, { speed: 0, face: 0, x: 10, y: 10, lookAt: [10, 0, 0] });
  assert.ok(Math.abs(an.rot[J.head * 3 + 2] - 60) < 1e-3, `head yaw ${an.rot[J.head * 3 + 2]}`);
});

test('keeper hands meet the ball at the catch key', () => {
  const an = createAnimator({ lib, T });
  const face = Math.PI / 2, x = 34, y = 5;
  an.update(DT, { x, y, face });
  const ball = { x, y: y + 0.4, z: 0.85 };
  const c = lib.get('gk_catch');
  an.play('gk_catch', { contactIn_s: 0.2 });
  for (let i = 0; i < 12; i++) an.update(DT, { x, y, face, ball });
  assert.ok(Math.abs(an.actionTime * c.fps - c.events.catch) < 1e-6);
  const bc = an.worldToChar(ball.x - x, ball.y - y, face), bz = (ball.z + BALL_R) / 0.14;
  for (const h of [J.haL, J.haR]) {
    const d = Math.hypot(an.pose.P[h * 3] - bc[0], an.pose.P[h * 3 + 1] - bc[1], an.pose.P[h * 3 + 2] - bz) * 0.14 * SX;
    assert.ok(d < 1.5, `hand ${h} ${d.toFixed(2)} px from the ball centre`);
  }
});

test('one-shots return to locomotion; celebration pick is deterministic and uses both clips', () => {
  const an = createAnimator({ lib, T });
  an.update(DT, {});
  an.play('fall');
  for (let i = 0; i < 70; i++) an.update(DT, {});
  assert.equal(an.action, null);
  const picks = new Set();
  for (let s = 0; s < 32; s++) { assert.equal(pickCelebration(s), pickCelebration(s)); picks.add(pickCelebration(s)); }
  assert.deepEqual([...picks].sort(), ['celeb_kneeslide', 'celeb_run']);
});

test('animator update allocates nothing in steady state (loco + plant IK + look-at; --expose-gc child)', () => {
  // Child process with a semi-space big enough that no scavenge runs in the window (as critic-alloc.mjs).
  const script = `
    import fs from 'node:fs';
    import { createClipLibrary } from '${ROOT}/src/engine/anim/clip.js';
    import { createAnimator } from '${ROOT}/src/engine/anim/animator.js';
    const R = (p) => JSON.parse(fs.readFileSync('${ROOT}/' + p, 'utf8'));
    const js = {}; for (const f of fs.readdirSync('${ROOT}/data/anim')) if (f.endsWith('.json') && !f.startsWith('_')) js[f.slice(0, -5)] = R('data/anim/' + f);
    const an = createAnimator({ lib: createClipLibrary(js), T: { anim: R('data/tuning/anim.json'), gameplay: R('data/tuning/gameplay.json') } });
    const inp = { speed: 1.5, face: 0, x: 0, y: 0, ball: { x: 1, y: 0.4, z: 0 }, lookAt: [5, 5, 0] };
    function run(n) { for (let i = 0; i < n; i++) { inp.x += 0.025; an.update(1 / 60, inp); } }   // optimized loop (no harness boxing)
    run(20000);
    gc(); const m0 = process.memoryUsage().heapUsed;
    run(20000);
    console.log((process.memoryUsage().heapUsed - m0) / 20000);`;
  const r = spawnSync(process.execPath, ['--expose-gc', '--max-semi-space-size=256', '--min-semi-space-size=256', '--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const per = +r.stdout.trim();
  assert.ok(per < 8, `${per.toFixed(2)} B/update (D-ORC-5 slack 8 B)`);
});

test('rotFromFrame-compatible: sampled Euler feeds skeleton.fk exactly like the raw frame', () => {
  const rig = createRig(T.anim), p1 = createPose(), p2 = createPose(), rot = new Float32Array(48);
  const j = JSONS.header, c = lib.get('header');
  for (let k = 0; k < c.nKeys; k++) {
    fk(rig, rotFromFrame(j.frames[k]), j.frames[k].root, p1);
    sampleClip(c, k, rot); fk(rig, rot, j.frames[k].root, p2);
    for (let i = 0; i < 54; i++) assert.ok(Math.abs(p1.P[i] - p2.P[i]) < 1e-4);
  }
});

// ---- B2-fix-anim (D-FA1/D-FA2): per-clip extensions, held ball, run plant
test('U70 arms: one length in every key of every clip; the throw-in ball is over the head, in the drawn hands; a caught ball stays held', () => {
  const rig = createRig(T.anim), p = createPose(), rot = new Float32Array(NJ * 3), d = (a, b) => Math.hypot(...[0, 1, 2].map((k) => p.P[a * 3 + k] - p.P[b * 3 + k]));
  for (const n of lib.names()) for (const fr of lib.get(n).src?.frames || JSONS[n]?.frames || []) {
    fk(rig, rotFromFrame(fr, rot), fr.root, p);
    for (const s of ['L', 'R']) { const l = d(J['sh' + s], J['el' + s]) + d(J['el' + s], J['ha' + s]); assert.ok(Math.abs(l - 3.84) < 0.02, `${n} ${s} arm ${l}`); }
  }
  const sk = JSON.parse(fs.readFileSync(new URL('../data/model/body-v2.json', import.meta.url))).skeleton, scale = 1.35;
  const an = createAnimator({ lib, T, figure: { scale, stature: sk.stature, shrug: sk.shrugUp_rp } }), off = new Float64Array(3), up = { face: Math.PI / 2, x: 10, y: 20 };
  an.update(1 / 60, up); an.play('throwin', { fade: false, at: 2 / 12 }); an.update(0, up);
  assert.ok(an.heldBall(off)); assert.ok(off[2] > 12 * 0.14 * scale, `held ball z ${off[2]}`); assert.ok(off[1] < 0, 'behind the head');
  const P = an.pose.P, bend = (a, b, c) => { const u = [0, 1, 2].map((k) => P[b * 3 + k] - P[a * 3 + k]), v = [0, 1, 2].map((k) => P[c * 3 + k] - P[b * 3 + k]); return Math.acos(u.reduce((s, x, k) => s + x * v[k], 0) / Math.hypot(...u) / Math.hypot(...v)) * 57.3; };
  assert.ok(bend(J.shL, J.elL, J.haL) > 30, 'bent elbows at the windup');
  for (let i = 0; i < 180; i++) an.update(1 / 60, up);
  assert.equal(an.action, null); assert.equal(an.heldBall(off), false);
  an.play('gk_catch', { fade: false, holdAt_s: 5 / 12 }); for (let i = 0; i < 120; i++) an.update(1 / 60, up);
  if (an.action) assert.ok(an.heldBall(off), 'the keeper keeps the ball in his hands');
});

test('run-speed plant: a world-locked ankle during the first stance keys at 4.5 m/s', () => {
  const an = createAnimator({ lib, T });
  let x = 0, locked = 0;
  for (let i = 0; i < 300; i++) { x += 4.5 / 60; an.update(1 / 60, { speed: 4.5, face: 0, x, y: 0 }); if (an.state.ik.plant[0] + an.state.ik.plant[1] > 0) locked++; }
  assert.ok(locked > 60, `plant frames ${locked}`);
  const off = createAnimator({ lib, T, tuning: { runPlantKeys: 0 } });
  let none = 0;
  for (let i = 0; i < 300; i++) { off.update(1 / 60, { speed: 4.5, face: 0, x: i * 4.5 / 60, y: 0 }); none += off.state.ik.plant[0] + off.state.ik.plant[1]; }
  assert.equal(none, 0);
});
