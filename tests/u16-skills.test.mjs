// U16/R1 (D-U16-R1-1..5): dribbling moves of a human carrier (src/game/skills.js).
// Entry = SPRINT double tap; the stick vs the run picks CUT / KNOCK-ON / DRAG-BACK. Geometry of each
// move, the tap window / cooldown / cost rules, determinism + clone mid-move, the codec round trips,
// the risk / advantage multipliers, and that a CPU-only match never starts a move.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector, hashState, clone, ACTS } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX } from '../src/game/pitch.js';
import { SK, SK_MIRROR, SKILLS, skillPick, skillStealMul, skillAdvantage, skillTicks } from '../src/game/skills.js';
import { encodeFull, decodeFull, encodeSnapshot, decodeSnapshot, SKILL_CODE } from '../src/net/codec.js';

const { T, teams } = loadData();
const S = T.gameplay.skill;
const UP = -Math.PI / 2;

function live(seed = 3) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
/** The human carrier alone near the bottom, running UP with the ball; everybody else far away. */
function scene(o = {}) {
  const { st, sim } = live(o.seed ?? 3);
  const i = st.ctrlOf[0], p = st.players[i], b = st.ball;
  for (let k = 0; k < 22; k++) if (k !== i && k !== 0 && k !== 11) put(st.players[k], 2 + (k % 11) * 0.8, k < 11 ? 140 : 6);
  if (o.pace) p.attr.speed = o.pace;
  put(p, CX, 110, UP);
  b.owner = i; b.flags = 0; b.x = p.x; b.y = p.y - 0.5; b.z = 0; b.vx = 0; b.vy = 0; b.lastTouch = i; b.lastTeam = 0;
  st.aux.kickId = -1; st.aux.noOwnT = 0;
  return { st, sim, i, p, b };
}
/**
 * Input script: run up (stick up) for 40 ticks, SPRINT taps at ticks 40–41 and from `t2` (held `hold`
 * ticks), stick (sx, sy) from tick t2 − 2 (the flick just before the second tap). Returns the start tick.
 */
function play(ctx, n, sx, sy, o = {}) {
  const { st, sim, p } = ctx, t2 = o.t2 ?? 46, hold = o.hold ?? 4, inp = [createInput(), null];
  let start = -1;
  for (let t = 0; t < n; t++) {
    const tap = (t >= 40 && t < 42) || (t >= t2 && t < t2 + hold);
    const flick = t >= t2 - 2 && (o.flickFor == null || t < t2 + o.flickFor);
    inputFromVector(flick ? sx : 0, flick ? sy : -1, false, false, inp[0], false, false, tap);
    sim.step(st, inp);
    if (start < 0 && p.act === 'skill') start = t;
    o.each?.(t, start);
  }
  return start;
}

test('skillPick: ahead = knock-on, side (60–120°) = cut to that side, back = drag-back (U17/R2: 120–150° roulette, neutral stepover)', () => {
  const f = 0.3, D = Math.PI / 180;
  assert.equal(skillPick(S, f, f, 1), SK.KNOCKON);
  assert.equal(skillPick(S, f, f + 55 * D, 1), SK.KNOCKON);
  assert.equal(skillPick(S, f, f + 65 * D, 1), SK.CUT);
  assert.equal(skillPick(S, f, f - 90 * D, 1), SK.CUT | SK_MIRROR);
  assert.equal(skillPick(S, f, f + 115 * D, 1), SK.CUT);
  assert.equal(skillPick(S, f, f + 125 * D, 1), SK.ROULETTE, 'U17/R2: the back diagonal is the roulette');
  assert.equal(skillPick(S, f, f + 155 * D, 1), SK.DRAGBACK);
  assert.equal(skillPick(S, f, f - 180 * D, 1), SK.DRAGBACK);
  assert.equal(skillPick(S, f, f, 0), SK.STEPOVER, 'U17/R2: neutral stick = stepover');
  assert.deepEqual([...SKILLS], ['none', 'cut', 'knockon', 'dragback', 'stepover', 'roulette', 'bite'], '5 moves + none + the bitten defender fit the 3-bit kind');
  assert.equal(ACTS.indexOf('skill'), 16);   // (U22: 'trap' appended after it)
});

test('CUT: 1.5–2 m sideways to the stick side in dur_s, the ball stays at his feet; both sides mirror', () => {
  const res = [];
  for (const sx of [1, -1]) {
    const c = scene();
    let x0 = 0, y0 = 0, end = null, maxBall = 0, kind = -1;
    const s = play(c, 80, sx, 0, { each: (t, st0) => {
      if (st0 === t) { x0 = c.p.x - c.p.vx / 60; y0 = c.p.y - c.p.vy / 60; kind = c.p.skill; }
      if (st0 >= 0 && c.p.act === 'skill') maxBall = Math.max(maxBall, Math.hypot(c.b.x - c.p.x, c.b.y - c.p.y));
      if (st0 >= 0 && !end && c.p.act !== 'skill') end = { dx: c.p.x - x0, dy: c.p.y - y0, t, owner: c.b.owner, vx: c.p.vx };
    } });
    assert.ok(s >= 0, 'the move started');
    assert.equal(kind, SK.CUT | (sx < 0 ? SK_MIRROR : 0), 'stick to his left (−x running up) = mirrored');
    assert.ok(end, 'the move ended');
    assert.equal(end.t - s + 1, skillTicks({ T, dt: 1 / 60 }, SK.CUT), 'lasts cut.dur_s (the start tick is its first)');
    // the run is UP (−y): the cut is along x, toward the stick; the start tick's own move is part of it
    const lat = Math.abs(end.dx) + 0;
    assert.ok(Math.sign(end.dx) === sx, `toward the stick (${end.dx.toFixed(2)})`);
    assert.ok(lat >= 1.4 && lat <= 2.1, `lateral ${lat.toFixed(2)} m ≈ side_m ${S.cut.side_m}`);
    assert.ok(end.dy < 0, 'still going forward');
    assert.equal(end.owner, c.i, 'the ball stays with him');
    assert.ok(maxBall < T.gameplay.dribble.ownDist_m, `ball ≤ ${maxBall.toFixed(2)} m from him`);
    assert.ok(Math.abs(end.vx) > 6, `explosive exit ${end.vx.toFixed(1)} m/s sideways`);
    res.push(end);
  }
  assert.ok(Math.abs(res[0].dx + res[1].dx) < 0.05 && Math.abs(res[0].dy - res[1].dy) < 0.05, 'left and right mirror');
});

test('KNOCK-ON: the ball is pushed loose along the stick and retaken 5–8.6 m on, sprinting (pace 3–9)', () => {
  for (const pace of [3, 6, 9]) {
    const c = scene({ pace });
    let y0 = 0, reg = null, loose = false, kind = -1;
    const s = play(c, 200, 0, -1, { hold: 200, each: (t, st0) => {
      if (st0 === t) { y0 = c.b.y; loose = c.b.owner < 0; kind = c.p.skill; }
      if (st0 >= 0 && t > st0 + 2 && !reg && c.b.owner === c.i) reg = { d: y0 - c.b.y, t: t - st0 };
    } });
    assert.ok(s >= 0); assert.equal(kind, SK.KNOCKON);
    assert.ok(loose, 'loose on the touch');
    assert.ok(reg, `pace ${pace}: retaken`);
    assert.ok(reg.d >= 5 && reg.d <= 8.6, `pace ${pace}: retaken ${reg.d.toFixed(2)} m on (${reg.t} ticks)`);
  }
});

test('DRAG-BACK: stops, turns 180° with the ball and leaves the other way', () => {
  const c = scene();
  let end = null, kind = -1;
  const s = play(c, 90, 0, 1, { each: (t, st0) => { if (st0 === t) kind = c.p.skill; if (st0 >= 0 && !end && c.p.act !== 'skill') end = { face: c.p.face, vy: c.p.vy, owner: c.b.owner, by: c.b.y - c.p.y }; } });
  assert.ok(s >= 0); assert.equal(kind, SK.DRAGBACK);
  assert.ok(end);
  assert.ok(Math.abs(Math.abs(end.face) - Math.PI / 2) < 0.05 && end.face > 0, `faces down now (${end.face.toFixed(2)})`);
  assert.ok(end.vy > 3, `leaving the other way at ${end.vy.toFixed(1)} m/s`);
  assert.equal(end.owner, c.i, 'the ball stays with him');
  assert.ok(end.by > 0, 'the ball is in front of him on the new line');
});

test('entry rules: taps too far apart, one long hold, no ball, cooldown and sprint cost', () => {
  // second tap after the window (0.25 s): no move
  { const c = scene(); assert.equal(play(c, 80, 1, 0, { t2: 40 + Math.round(S.tapWindow_s * 60) + 2 }), -1); }
  // a single hold of SPRINT: no move
  { const c = scene(), inp = [createInput(), null]; let any = false;
    for (let t = 0; t < 80; t++) { inputFromVector(t > 44 ? 1 : 0, t > 44 ? 0 : -1, false, false, inp[0], false, false, t >= 40); c.sim.step(c.st, inp); any ||= c.p.act === 'skill'; }
    assert.ok(!any); }
  // without the ball: nothing (and the ball stays where it is)
  { const c = scene(); c.b.owner = -1; c.b.x = 10; c.b.y = 10; c.b.vx = 0; c.b.vy = 0; assert.equal(play(c, 80, 1, 0), -1); }
  // cost + cooldown: a second double tap right after the move is refused until cooldown_s
  { const c = scene(); const spr0 = c.p.spr;
    let started = 0, prev = '';
    const inp = [createInput(), null];
    const taps = new Set([40, 46, 70, 76, 100, 106]);   // pairs 6 ticks apart; 2nd pair 30 ticks (0.5 s) after the 1st
    let sprAfter = -1;
    for (let t = 0; t < 140; t++) {
      inputFromVector(t >= 44 ? 1 : 0, t >= 44 ? 0 : -1, false, false, inp[0], false, false, taps.has(t));
      c.sim.step(c.st, inp);
      if (c.p.act === 'skill' && prev !== 'skill') { started++; if (sprAfter < 0) sprAfter = c.p.spr; }
      prev = c.p.act;
    }
    assert.ok(sprAfter <= spr0 - S.sprCost + 0.01, `sprint energy paid (${spr0} → ${sprAfter})`);
    assert.equal(started, 2, 'the 2nd pair (0.5 s after) is inside the cooldown; the 3rd (1.0 s) starts again');
  }
});

test('determinism: clone mid-move continues identically; skill / skCd / ctl tap state are hashed', () => {
  const run = (cloneAt) => {
    const c = scene();
    let st = c.st;
    const inp = [createInput(), null];
    for (let t = 0; t < 90; t++) {
      const tap = (t >= 40 && t < 42) || (t >= 46 && t < 50);
      inputFromVector(t >= 44 ? 1 : 0, t >= 44 ? 0 : -1, false, false, inp[0], false, false, tap);
      c.sim.step(st, inp);
      if (t === cloneAt) { assert.equal(st.players[c.i].act, 'skill', 'cloned mid-move'); st = clone(st); }
    }
    return hashState(st);
  };
  const h = run(-1);
  assert.equal(run(52), h);
  assert.equal(run(55), h);
  // the hash sees the move state
  const c = scene(); const h0 = hashState(c.st);
  c.p.skCd = 0.5; c.p.skill = SK.CUT; assert.notEqual(hashState(c.st), h0);
  const c2 = scene(); const h1 = hashState(c2.st); c2.st.ctl[0].sprT = 0.1; assert.notEqual(hashState(c2.st), h1);
});

test('codec: FULL v14 round-trips a state mid-move exactly; SNAPSHOT carries act + subtype', () => {
  const c = scene();
  play(c, 52, -1, 0, { hold: 10 });
  assert.equal(c.p.act, 'skill');
  assert.equal(c.p.skill, SK.CUT | SK_MIRROR);
  assert.ok(c.st.ctl[0].prevSpr, 'SPRINT still held');
  const full = encodeFull(c.st);
  assert.equal(full[1], 14);   // U67: set plays; U66: zones; U65: attributes in tenths
  const back = decodeFull(full, createMatch(matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })));
  assert.equal(hashState(back), hashState(c.st));
  assert.equal(back.players[c.i].skill, c.p.skill); assert.equal(back.players[c.i].skCd, c.p.skCd);
  assert.equal(back.ctl[0].sprA, c.st.ctl[0].sprA); assert.equal(back.ctl[0].prevSpr, true);
  // both continue identically
  const s2 = createSim(T), inp = [createInput(), null];
  for (let t = 0; t < 30; t++) { inputFromVector(-1, 0, false, false, inp[0]); c.sim.step(c.st, inp); s2.step(back, inp); }
  assert.equal(hashState(back), hashState(c.st));
  // snapshot
  const c3 = scene(); play(c3, 50, 1, 0);
  assert.equal(c3.p.act, 'skill');
  const snap = encodeSnapshot(c3.st, 1);
  assert.equal(snap.byteLength, 215, 'still 215 B');
  const g = createMatch(matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] }));
  decodeSnapshot(snap, g, 1);
  assert.equal(g.players[c3.i].act, 'skill'); assert.equal(g.players[c3.i].skill, SK.CUT);
  assert.ok(SKILL_CODE > ACTS.length && SKILL_CODE + 15 <= 63, 'skill codes clear of the act indexes');
});

test('risk / advantage windows: autoSteal multipliers and the CPU late read', () => {
  const ctx = { T, dt: 1 / 60 };
  const o = { act: 'skill', actT: 0, skill: SK.CUT, skCd: S.cooldown_s };
  assert.equal(skillStealMul(ctx, o), S.riskStealMul, 'early in a cut: risk');
  o.actT = S.cut.dur_s * 0.45; assert.equal(skillStealMul(ctx, o), 1);
  o.actT = S.cut.dur_s * 0.8; assert.equal(skillStealMul(ctx, o), S.advStealMul, 'late in a cut: advantage');
  assert.ok(skillAdvantage(ctx, o));
  o.act = 'dribble'; o.skCd = S.cooldown_s - S.cut.dur_s - 0.1; assert.ok(skillAdvantage(ctx, o), 'just after the move');
  o.skCd = S.cooldown_s - S.cut.dur_s - S.advAfter_s - 0.05; assert.ok(!skillAdvantage(ctx, o), 'advantage over');
  o.skCd = 0; assert.ok(!skillAdvantage(ctx, o));
});

test('a CPU-only match never starts a move with the CPU moves off (U17/R2: ai.levels.*.skillRate 0)', () => {
  const T0 = structuredClone(T); for (const k of Object.keys(T0.ai.levels)) if (T0.ai.levels[k] && typeof T0.ai.levels[k] === 'object') T0.ai.levels[k].skillRate = 0;
  T0.ai.level.skillRate = 0;
  const st = createMatch(matchSetup(teams, { seed: 11, home: 'ENG', away: 'FRA', humans: [null, null] })), sim = createSim(T0);
  let n = 0;
  for (let t = 0; t < 3000; t++) { sim.step(st, [null, null]); for (const p of st.players) if (p.act === 'skill' || p.skCd) n++; }
  assert.equal(n, 0);
});
