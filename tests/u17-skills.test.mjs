// U17/R2 (D-U17-R2-1..6): stepover (with the CPU "bite"), roulette, CPU dribbling moves (ai/carrier.js
// cpuSkill), the touch DRIBBLE button pulse. Geometry, determinism + clone mid-move, the FULL codec mid-bite,
// the bite odds by attributes, a human defender never bites, the CPU's pick against a committing / a waiting
// defender, and that the CPU moves get rarer from hard to easy.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector, hashState, clone } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX, LENGTH } from '../src/game/pitch.js';
import { setControl, attackAngle } from '../src/game/common.js';
import { SK, SK_MIRROR, skillTicks, skillStealMul, skillAdvantage } from '../src/game/skills.js';
import { encodeFull, decodeFull, encodeSnapshot, decodeSnapshot, SKILL_CODE } from '../src/net/codec.js';
import { computeTouchLayout, dribblePulse, DRIB_PULSE } from '../src/engine/input/touch.js';

const { T, teams } = loadData();
const S = T.gameplay.skill;
const UP = -Math.PI / 2, DT = 1 / 60;
const ctx0 = { T, dt: DT };

function live(seed, humans, T1 = T) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans })), sim = createSim(T1);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function give(st, i) {
  const p = st.players[i], b = st.ball;
  b.owner = i; b.flags = 0; b.x = p.x + Math.cos(p.face) * 0.4; b.y = p.y + Math.sin(p.face) * 0.4;
  b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.lastTouch = i; b.lastTeam = p.team;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1;
}
/** Human carrier (slot 0) standing at (CX, 110) facing UP with the ball; one defender `d` ahead (dist m), the rest far. */
function scene(o = {}) {
  const humans = o.humanDef ? [{ team: 0 }, { team: 1 }] : [{ team: 0 }, null];
  const { st, sim } = live(o.seed ?? 3, humans);
  const i = st.ctrlOf[0], p = st.players[i], d = 11 + 5, q = st.players[d];
  for (let k = 0; k < 22; k++) if (k !== i && k !== 0 && k !== 11) put(st.players[k], 2 + (k % 11) * 0.8, k < 11 ? 140 : 6);
  put(p, CX, 110, UP);
  if (o.dist != null) put(q, CX + (o.lat ?? 0), 110 - o.dist, Math.PI / 2);
  if (o.humanDef) setControl(st, 1, d);
  if (o.drib != null) p.attr.dribbling = o.drib;
  if (o.def != null) { q.attr.tackling = o.def; q.attr.positioning = o.def; }
  give(st, i);
  return { st, sim, i, p, q, d, b: st.ball };
}
/** SPRINT taps at ticks 0–1 and 4–5 with the stick (sx, sy) from tick 2 (neutral = (0, 0)), then the stick held. */
function stepTaps(c, n, sx, sy, each) {
  const inp = [createInput(), null];
  let start = -1;
  for (let t = 0; t < n; t++) {
    const tap = t < 2 || (t >= 4 && t < 6);
    inputFromVector(t >= 2 ? sx : 0, t >= 2 ? sy : 0, false, false, inp[0], false, false, tap);
    c.sim.step(c.st, inp);
    if (start < 0 && c.p.act === 'skill') start = t;
    each?.(t, start);
  }
  return start;
}

test('STEPOVER (U60: the ELASTICO): neutral stick at the 2nd tap; the ball stays at his feet, dur_s long; feint to the defender side, away to the other side', () => {
  for (const lat of [1, -1]) {
    const c = scene({ dist: 3.2, lat });
    let kind = -1, end = null, maxBall = 0, x0 = 0;
    const s = stepTaps(c, 60, 0, 0, (t, s0) => {
      if (s0 === t) { kind = c.p.skill; x0 = c.p.x; }
      if (s0 >= 0 && c.p.act === 'skill') maxBall = Math.max(maxBall, Math.hypot(c.b.x - c.p.x, c.b.y - c.p.y));
      if (s0 >= 0 && !end && c.p.act !== 'skill') end = { t, owner: c.b.owner, dx: c.p.x - x0 };
    });
    assert.ok(s >= 0, 'the move started');
    assert.equal(kind & 7, SK.STEPOVER);
    // the defender leans to the carrier's right (+x running UP) → the feint shows that side (no mirror bit)
    assert.equal(kind & SK_MIRROR, lat > 0 ? 0 : SK_MIRROR, `feint toward the defender's side (lat ${lat})`);
    assert.ok(end, 'ended');
    assert.equal(end.t - s + 1, skillTicks(ctx0, SK.STEPOVER));
    assert.equal(end.owner, c.i, 'the ball stays with him');
    assert.ok(maxBall < T.gameplay.dribble.ownDist_m, `ball ${maxBall.toFixed(2)} m from him`);
    // U60 (D-U60-2): the elastico leaves side_m to the side opposite the feint (feint right → away left, −x)
    assert.ok(Math.abs(end.dx + lat * S.stepover.side_m) < 0.08, `away from the feint: dx ${end.dx.toFixed(2)} (lat ${lat})`);
  }
  assert.equal(skillStealMul(ctx0, { act: 'skill', actT: 0.2, skill: SK.STEPOVER, skCd: S.cooldown_s }), 1, 'no risk / advantage of its own');
  assert.ok(!skillAdvantage(ctx0, { act: 'run', actT: 0, skill: SK.STEPOVER, skCd: S.cooldown_s - 0.5 }), 'no advantage window after it');
});

/** Bites of the CPU defender over seeds (each seed = another match PRNG stream). */
function bites(o, seeds = 16) {
  let n = 0, lunge = [];
  for (let seed = 1; seed <= seeds; seed++) {
    const c = scene({ seed, dist: 3.0, lat: 0.4, ...o });
    let bit = false, qx0 = 0, qEnd = null;
    stepTaps(c, 70, 0, 0, () => {
      if (!bit && c.q.act === 'skill') { bit = true; qx0 = c.q.x; assert.equal(c.q.skill & 7, SK.BITE); assert.ok(c.q.ctrl < 0); }
      if (bit && !qEnd && c.q.act !== 'skill') qEnd = c.q.x - qx0;
    });
    if (bit) { n++; lunge.push({ dx: qEnd, mir: 0 }); }
  }
  return { n, lunge };
}

test('STEPOVER bite: a CPU defender ahead bites by attributes (match PRNG), lunges along the feint; a human never bites', () => {
  const hi = bites({ drib: 10, def: 1 }), lo = bites({ drib: 1, def: 10 });
  // p = clamp(biteBase + bitePerPoint·(drib − (tack + pos)/2)): 0.8 vs 0.1 (biteClamp)
  assert.ok(hi.n >= 8, `good dribbler v poor defender: ${hi.n}/16 bites`);
  assert.ok(lo.n <= 5, `poor dribbler v good defender: ${lo.n}/16 bites`);
  assert.ok(hi.n > lo.n);
  // the defender leans to the carrier's right (lat 0.4): the feint shows that side, he lunges further that way (+x)
  for (const l of hi.lunge) assert.ok(l.dx != null && l.dx > 0.6, `lunge ${l.dx?.toFixed(2)} m toward the feint`);
  // a human-controlled defender only sees the animation
  assert.equal(bites({ drib: 10, def: 1, humanDef: true }).n, 0);
  // deterministic: the same seed bites the same way
  const once = () => { const c = scene({ seed: 5, dist: 3.0, lat: 0.4, drib: 10, def: 1 }); stepTaps(c, 50, 0, 0); return hashState(c.st); };
  assert.equal(once(), once());
});

test('ROULETTE: stick on the back diagonal = a 360° spin to that side, side_m on along the drift line, ball kept', () => {
  const res = [];
  for (const sx of [1, -1]) {
    const c = scene();
    let kind = -1, x0 = 0, y0 = 0, end = null, prevF = 0, spin = 0, maxBall = 0;
    const s = stepTaps(c, 70, sx, 1, (t, s0) => {
      if (s0 === t) { kind = c.p.skill; x0 = c.p.x - c.p.vx * DT; y0 = c.p.y - c.p.vy * DT; prevF = UP; }
      if (s0 >= 0 && c.p.act === 'skill') {
        let d = c.p.face - prevF; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
        spin += d; prevF = c.p.face;
        maxBall = Math.max(maxBall, Math.hypot(c.b.x - c.p.x, c.b.y - c.p.y));
      }
      if (s0 >= 0 && !end && c.p.act !== 'skill') end = { t, dx: c.p.x - x0, dy: c.p.y - y0, owner: c.b.owner, face: c.p.face };
    });
    assert.ok(s >= 0, 'started');
    assert.equal(kind, SK.ROULETTE | (sx < 0 ? SK_MIRROR : 0), 'back-right = spin to his right, back-left = mirrored');
    assert.ok(end);
    assert.equal(end.t - s + 1, skillTicks(ctx0, SK.ROULETTE));
    const d = Math.hypot(end.dx, end.dy);
    assert.ok(Math.abs(d - S.roulette.side_m) < 0.05, `moved ${d.toFixed(2)} m (side_m ${S.roulette.side_m})`);
    assert.ok(end.dy < -0.9, 'on, up the pitch');
    assert.ok(Math.sign(end.dx) === sx, `drifting to the spin side (${end.dx.toFixed(2)})`);
    assert.ok(Math.abs(Math.abs(spin) - 2 * Math.PI) < 0.35 && Math.sign(spin) === sx, `spun ${(spin * 180 / Math.PI).toFixed(0)}°`);
    assert.equal(end.owner, c.i, 'ball kept');
    assert.ok(maxBall < T.gameplay.dribble.ownDist_m, `ball ${maxBall.toFixed(2)} m from him`);
    res.push(end);
  }
  assert.ok(Math.abs(res[0].dx + res[1].dx) < 0.05 && Math.abs(res[0].dy - res[1].dy) < 0.05, 'mirror');
  assert.equal(skillStealMul(ctx0, { act: 'skill', actT: S.roulette.dur_s * 0.5, skill: SK.ROULETTE, skCd: S.cooldown_s }), S.advStealMul, 'protected mid-spin');
});

test('determinism: clone mid-stepover / mid-bite / mid-roulette continues identically; FULL round trip mid-bite; SNAPSHOT codes', () => {
  const run = (sx, sy, cloneAt, o = {}) => {
    const c = scene({ seed: 4, dist: 3.0, lat: 0.4, drib: 10, def: 1, ...o });
    let st = c.st;
    const inp = [createInput(), null];
    for (let t = 0; t < 80; t++) {
      const tap = t < 2 || (t >= 4 && t < 6);
      inputFromVector(t >= 2 ? sx : 0, t >= 2 ? sy : 0, false, false, inp[0], false, false, tap);
      c.sim.step(st, inp);
      if (t === cloneAt) st = clone(st);
    }
    return hashState(st);
  };
  for (const [sx, sy] of [[0, 0], [1, 1]]) {
    const h = run(sx, sy, -1);
    for (const at of [8, 14, 20]) assert.equal(run(sx, sy, at), h, `stick (${sx}, ${sy}) clone at ${at}`);
  }
  // FULL mid-bite: find a seed whose defender bites, encode while he lunges, continue both
  let done = false;
  for (let seed = 1; seed <= 10 && !done; seed++) {
    const c = scene({ seed, dist: 3.0, lat: 0.4, drib: 10, def: 1 });
    const inp = [createInput(), null];
    for (let t = 0; t < 40 && !done; t++) {
      const tap = t < 2 || (t >= 4 && t < 6);
      inputFromVector(0, 0, false, false, inp[0], false, false, tap);
      c.sim.step(c.st, inp);
      if (c.q.act === 'skill' && c.q.actT > 0.05) {
        const back = decodeFull(encodeFull(c.st), createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })));
        assert.equal(hashState(back), hashState(c.st), 'FULL mid-bite');
        assert.equal(back.players[c.d].skill, c.q.skill); assert.equal(back.players[c.d].actDir, c.q.actDir);
        const s2 = createSim(T);
        for (let k = 0; k < 40; k++) { inputFromVector(0, -1, false, false, inp[0]); c.sim.step(c.st, inp); s2.step(back, inp); }
        assert.equal(hashState(back), hashState(c.st), 'both continue identically');
        const snap = encodeSnapshot(c.st, 1);
        assert.equal(snap.byteLength, 215);
        done = true;
      }
    }
  }
  assert.ok(done, 'a seed with a bite');
  // SNAPSHOT: the bitten defender's act + subtype (kind 6 | mirror bit → code ≤ 63)
  const c = scene({ seed: 1, dist: 3.0, lat: 0.4 });
  c.q.act = 'skill'; c.q.skill = SK.BITE | SK_MIRROR; c.q.skCd = 0.3; c.q.actT = 0.1;
  const g = createMatch(matchSetup(teams, { seed: 1, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] }));
  decodeSnapshot(encodeSnapshot(c.st, 1), g, 1);
  assert.equal(g.players[c.d].act, 'skill'); assert.equal(g.players[c.d].skill, SK.BITE | SK_MIRROR);
  assert.ok(SKILL_CODE + (SK.BITE | SK_MIRROR) <= 63);
});

/** CPU carrier (team 0, no humans) at midfield facing the attack with one defender `dist` m goal-side. */
function cpuScene(o) {
  const T1 = structuredClone(T);
  T1.ai.level.skillRate = 1; T1.gameplay.skill.cpu.perDribble = 0; T1.gameplay.skill.cpu.uGap = 10;
  Object.assign(T1.gameplay.skill.cpu, o.cpu ?? {});
  const { st, sim } = live(o.seed ?? 2, [null, null], T1);
  const i = 7, p = st.players[i], d = 11 + 5, q = st.players[d];
  for (let k = 0; k < 22; k++) if (k !== i && k !== 0 && k !== 11) put(st.players[k], 2 + (k % 11) * 0.8, k < 11 ? 6 : 140);
  const a = attackAngle(0, st.half), ux = Math.cos(a), uy = Math.sin(a);
  put(p, CX, LENGTH / 2, a); p.act = 'dribble'; p.attr.dribbling = 8;
  put(q, CX + ux * o.dist + 0.3 * -uy, LENGTH / 2 + uy * o.dist + 0.3 * ux, a + Math.PI);
  q.vx = -ux * o.closing; q.vy = -uy * o.closing;
  // keepers far from the duel
  give(st, i);
  return { st, sim, i, p, q, ux, uy };
}
function firstMove(c) {
  for (let t = 0; t < 30; t++) { c.sim.step(c.st, [null, null]); if (c.p.act === 'skill') return c.p.skill; }
  return -1;
}

test('CPU: takes on a defender 2–4.5 m goal-side; a charging defender is cut past, a waiting one gets a stepover', () => {
  const cut = firstMove(cpuScene({ dist: 3.2, closing: 5 }));
  assert.equal(cut & 7, SK.CUT, `charging defender → cut (${cut})`);
  const so = firstMove(cpuScene({ dist: 3.2, closing: -1, cpu: { stepoverP: 1 } }));
  assert.equal(so & 7, SK.STEPOVER, `backing-off defender → stepover (${so})`);
  // the cut goes to the open side, away from where the defender leans (0.3 m to the carrier's right)
  assert.equal(cut & SK_MIRROR, SK_MIRROR, 'cut to his left, away from the defender');
  // the stepover feints toward the defender's side (then he goes the other way)
  assert.equal(so & SK_MIRROR, 0, 'feint to his right, the defender side');
  // too far / too near: nothing
  assert.equal(firstMove(cpuScene({ dist: 6, closing: 0 })), -1, 'no duel at 6 m');
  // deterministic
  assert.equal(firstMove(cpuScene({ dist: 3.2, closing: 5 })), cut);
});

test('CPU knock-on is pushed after the AI pass (the other AI players still see their carrier that tick)', () => {
  const c = cpuScene({ dist: 4.0, closing: -1, cpu: { stepoverP: 0, knockP: 1, knockMinD_m: 3.5, knockPace: -10, knockMinSpeed: 0, knockMinRun: 0 } });   // U18/R3: standing carrier, any pace
  let k = -1, loose = false;
  for (let t = 0; t < 30 && !loose; t++) { c.sim.step(c.st, [null, null]); if (c.p.act === 'skill') { k = c.p.skill; loose = c.st.ball.owner < 0; } }
  assert.equal(k & 7, SK.KNOCKON, `knock-on (${k})`);
  assert.ok(loose, 'the ball is loose on the first tick of the move');
  const v = Math.hypot(c.st.ball.vx, c.st.ball.vy);
  assert.ok(v > 6, `pushed at ${v.toFixed(1)} m/s`);
});

test('CPU moves get rarer from hard to easy (ai.levels.*.skillRate; owner: easy too, but rarely)', { timeout: 120000 }, () => {
  const count = (difficulty) => {
    const D = loadData(difficulty === 'normal' ? {} : { difficulty });
    let n = 0;
    for (const seed of [11, 12, 13]) {
      const st = createMatch(matchSetup(D.teams, { seed, home: 'ENG', away: 'FRA', humans: [null, null] })), sim = createSim(D.T);
      const prev = new Array(22).fill('');
      for (let t = 0; t < 9000 && st.phase !== 'end'; t++) {
        sim.step(st, [null, null]);
        for (let i = 0; i < 22; i++) { const p = st.players[i]; if (p.act === 'skill' && prev[i] !== 'skill' && (p.skill & 7) !== SK.BITE) n++; prev[i] = p.act; }
      }
    }
    return n;
  };
  const e = count('easy'), h = count('hard');
  assert.ok(e >= 1, `easy still dribbles now and then (${e})`);
  assert.ok(e < h, `easy ${e} < hard ${h}`);
});

test('touch: a small D (DRIBBLE) button clear of every other button and the stick zone; its pulse is a SPRINT double tap', () => {
  const ov = (a, b) => Math.hypot(a.cx - b.cx, a.cy - b.cy) < a.r + b.r;
  const frames = [[844, 390, { x: 182, y: 0, w: 480, h: 384 }], [390, 844, { x: 0, y: 0, w: 390, h: 312 }], [560, 420, { x: 20, y: 0, w: 520, h: 416 }],
    [1280, 720, { x: 190, y: 0, w: 900, h: 720 }], [667, 375, { x: 120, y: 0, w: 427, h: 342 }], [1024, 768, { x: 32, y: 0, w: 960, h: 768 }]];
  for (const [vw, vh, f] of frames) for (const fill of [false, true]) for (const leftHanded of [false, true]) {
    const L = computeTouchLayout(vw, vh, fill ? { x: 0, y: 0, w: vw, h: vh, fill: true } : f, { fill, leftHanded });
    const tag = `${vw}x${vh} ${L.mode}${fill ? ' fill' : ''}${leftHanded ? ' LH' : ''}`;
    assert.ok(L.d && L.d.r < L.s.r, `${tag}: a small D button`);
    for (const k of ['fire', 'b', 'x', 'y', 's', 'k']) if (L[k]) assert.ok(!ov(L.d, L[k]), `${tag}: D overlaps ${k}`);
    const z = L.stickZone;
    assert.ok(L.d.cx + L.d.r <= z.x || L.d.cx - L.d.r >= z.x + z.w || L.d.cy + L.d.r <= z.y, `${tag}: D off the stick zone`);
    assert.ok(L.d.cx - L.d.r >= 0 && L.d.cx + L.d.r <= vw && L.d.cy - L.d.r >= 0 && L.d.cy + L.d.r <= vh, `${tag}: on screen`);
  }
  // the pulse: on, off, on → two presses 2 ticks apart, inside the tap window
  const bits = Array.from({ length: DRIB_PULSE + 2 }, (_, k) => k < DRIB_PULSE && dribblePulse(k));
  assert.deepEqual(bits, [true, false, true, false, false]);
  assert.ok(2 * DT <= S.tapWindow_s);
  // and the sim reads it as a double tap: the pulse with the stick sideways starts a cut
  const c = scene(), inp = [createInput(), null];
  let k = -1;
  for (let t = 0; t < 12; t++) {
    inputFromVector(1, 0, false, false, inp[0], false, false, t < DRIB_PULSE && dribblePulse(t));
    c.sim.step(c.st, inp);
    if (k < 0 && c.p.act === 'skill') k = c.p.skill;
  }
  assert.equal(k & 7, SK.CUT);
});
