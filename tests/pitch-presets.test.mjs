// pitch-presets.test.mjs — U2 (D-U2-game-0..3): pitch size as a per-match
// setting. Presets/clamp, switching presets between matches in one process
// (no stale geometry in the sim context, AI view, kick-off), codec range of
// the largest preset, the FULL keyframe carrying the pitch, and a loopback
// host/guest match on a non-default preset with keyframe hash checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as P from '../src/game/pitch.js';
import { createMatch, createInput, hashState, clone } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { scaledAi } from '../src/game/ai/scale.js';
import { qPos, dPos, encodeSnapshot, decodeSnapshot, snapshotQuantize, SNAPSHOT_BYTES, INPUT_BYTES, encodeFull, decodeFull } from '../src/net/codec.js';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { runNet } from './helpers/net-harness.mjs';

const HUGE = P.pitchPreset('huge').pitchScale, DEF = P.PROFILES.default.pitchScale, LARGE = P.pitchPreset('large').pitchScale;
// U10: the default pitch is HUGE 3/2 (owner: "make the pitch bigger"); ai.json stays tuned on LARGE 4/3
// (pitchScaling.ref), so the AI reference pitch is no longer the default one
const REF = loadData().T.ai.pitchScaling.ref;

test('presets: ids, order, default = huge 3/2 (U10; was large 4/3), clamp and lookup', () => {
  P.setProfile('default');
  assert.deepEqual(P.PITCH_PRESETS.map((p) => p.id), ['classic', 'medium', 'large', 'huge']);
  assert.deepEqual(P.PITCH_PRESETS.map((p) => p.pitchScale), [1, 7 / 6, 4 / 3, 1.95]);
  assert.equal(P.DEFAULT_PITCH_PRESET, 'huge');
  assert.equal(P.pitchPreset('huge').pitchScale, 1.95);   // U15: HUGE 3/2 → 1.95 (the reference profile stays 3/2)
  assert.equal(P.pitchPreset('nope').id, 'huge');
  assert.equal(REF, LARGE, 'the AI is tuned on LARGE');
  assert.equal(P.pitchPreset(1.4).id, 'large'); assert.equal(P.pitchPreset(1.45).id, 'large'); assert.equal(P.pitchPreset(1.7).id, 'huge');
  assert.equal(P.clampPitchScale(9), P.PITCH_SCALE_MAX); assert.equal(P.clampPitchScale(0.2), P.PITCH_SCALE_MIN);
  assert.equal(P.clampPitchScale('x'), DEF); assert.equal(P.clampPitchScale(NaN), DEF);
  for (const p of P.PITCH_PRESETS) assert.ok(p.pitchScale >= P.PITCH_SCALE_MIN && p.pitchScale <= P.PITCH_SCALE_MAX);
});

test('setPitchScale keeps the render scale, recomputes the pitch, fires listeners only on change', () => {
  P.setProfile('default');
  let n = 0;
  const off = P.onProfile(() => n++);
  n = 0;
  P.setPitchScale(DEF); assert.equal(n, 0, 'unchanged → no listener call');
  P.setPitchScale(1);
  assert.equal(n, 1); assert.equal(P.WORLD_SCALE, 1.5); assert.equal(P.PITCH_SCALE, 1);
  assert.ok(Math.abs(P.WIDTH - 68) < 0.1 && Math.abs(P.LENGTH - 110) < 0.1, `${P.WIDTH} × ${P.LENGTH}`);
  assert.equal(P.pxCol(P.WIDTH), P.PX.width); assert.equal(P.pxRow(P.LENGTH), P.PX.length);
  P.setPitchScale(HUGE);
  assert.ok(Math.abs(P.WIDTH - 132.6) < 0.1 && Math.abs(P.LENGTH - 214.5) < 0.1, `${P.WIDTH} × ${P.LENGTH}`);
  P.setPitchScale(DEF);
  assert.equal(P.PROFILE.name, 'default', 'back to the named default profile');
  off();
});

test('createMatch({ pitchScale }) applies the pitch and records it; omitted → the active pitch', () => {
  P.setProfile('default');
  const a = createMatch({ seed: 5, pitchScale: 1 });
  assert.equal(P.PITCH_SCALE, 1); assert.equal(a.aux.pitch, 1);
  assert.ok(Math.abs(a.ball.x - P.CX) < 1e-9 && Math.abs(a.ball.y - P.CY) < 1e-9);
  for (const p of a.players) assert.ok(p.x >= 0 && p.x <= P.WIDTH && p.y >= 0 && p.y <= P.LENGTH, `p${p.id} ${p.x},${p.y}`);
  const b = createMatch({ seed: 5 });
  assert.equal(b.aux.pitch, 1, 'omitted → active');
  const c = createMatch({ seed: 5, pitchScale: 7 });
  assert.equal(c.aux.pitch, P.PITCH_SCALE_MAX, 'clamped');
  const d = createMatch({ seed: 5, pitchScale: LARGE });   // U10: DEF = HUGE = the clamp bound (c)
  assert.notEqual(hashState(a), hashState(c)); assert.notEqual(hashState(a), hashState(d)); assert.notEqual(hashState(c), hashState(d));
  assert.equal(clone(c).aux.pitch, c.aux.pitch);
});

/** Play n ticks of an AI-vs-AI match on a pitch with a given sim context; returns the hash. */
function play(T, sim, setup, ps, n) {
  const st = createMatch({ ...setup, pitchScale: ps });
  const inputs = [createInput(), createInput()];
  for (let i = 0; i < n; i++) sim.step(st, inputs);
  return { st, h: hashState(st) };
}

test('switching presets between matches in one page: no stale sim geometry / AI view', () => {
  P.setProfile('default');
  const { T, teams } = loadData();
  const setup = matchSetup(teams, { seed: 11, home: 'BRA', away: 'ENG', humans: [null, null], halfLength_s: 60 });
  const fresh = {};
  for (const p of P.PITCH_PRESETS) fresh[p.id] = play(T, createSim(T), setup, p.pitchScale, 1500).h;
  // one shared context across presets (as the page does), in a different order
  const sim = createSim(T);
  for (const id of ['huge', 'classic', 'large', 'medium', 'huge', 'classic']) {
    const r = play(T, sim, setup, P.pitchPreset(id).pitchScale, 1500);
    assert.equal(r.h, fresh[id], `${id} with a reused context`);
    // goal colliders follow the pitch
    assert.equal(sim.goals[1].lineY, P.LENGTH); assert.equal(sim.goals[0].cx, P.CX);
    // the AI view: T.ai itself on the reference pitch, scaled copy elsewhere
    if (id === 'large') assert.equal(sim.AI, T.ai);
    else assert.ok(Math.abs(sim.AI.formations.lineMax_m - T.ai.formations.lineMax_m * P.PITCH_SCALE / REF) < 1e-9);
  }
  // the sim follows the STATE's pitch: a state made on 'huge' stepped while the page is on classic
  const st = createMatch({ ...setup, pitchScale: HUGE });
  P.setPitchScale(1);
  sim.step(st, [createInput(), createInput()]);
  assert.equal(P.PITCH_SCALE, HUGE);
  P.setProfile('default');
});

test('scaledAi: listed keys × k^e, unlisted keys and levels untouched, identity on the reference pitch', () => {
  const { T } = loadData();
  assert.equal(scaledAi(T.ai, REF), T.ai);
  const A = scaledAi(T.ai, 1), k = 1 / REF;
  assert.ok(Math.abs(A.carrier.passMax_m - T.ai.carrier.passMax_m * k) < 1e-12);
  assert.ok(Math.abs(A.utility.valueRange_m - T.ai.utility.valueRange_m * Math.sqrt(k)) < 1e-12);
  assert.ok(Math.abs(A.roles.supportShift_m - T.ai.roles.supportShift_m * Math.sqrt(k)) < 1e-12);
  assert.ok(Math.abs(A.formations.attackShift_m - T.ai.formations.attackShift_m * k * Math.sqrt(k)) < 1e-12, 'exponent 1.5 (D-U2-fix-game-1)');
  assert.equal(A.carrier.shootRange_m, T.ai.carrier.shootRange_m, 'goal-tied key unchanged');
  assert.equal(A.level, T.ai.level); assert.equal(A.lanes, T.ai.lanes, 'unlisted section shared');
  assert.notEqual(A.carrier, T.ai.carrier, 'scaled section is a copy (T.ai not mutated)');
  for (const path of Object.keys(T.ai.pitchScaling.keys)) {
    const [s, key] = path.split('.');
    assert.equal(typeof T.ai[s][key], 'number', `${path} exists`);
  }
});

test('codec: the largest preset round-trips exactly at the far corners (same 215 B snapshots; INPUT 33 B since U10, was 25)', () => {
  P.setProfile('default');
  const st = createMatch({ seed: 3, pitchScale: P.PITCH_SCALE_MAX });
  assert.ok(P.LENGTH + 48 < 464 - 20, 'room beyond the far goal line inside the u16 range');
  for (const v of [-47.9, -31.9, -10, 0, P.WIDTH, P.WIDTH + 20, P.LENGTH, P.LENGTH + 30, P.LENGTH + 55]) {
    const q = dPos(qPos(v));
    assert.ok(Math.abs(q - v) <= 1 / 256 + 1e-12, `${v} → ${q}`);
  }
  const spots = [[0, 0], [P.WIDTH, 0], [0, P.LENGTH], [P.WIDTH, P.LENGTH], [-3, -2], [P.WIDTH + 3, P.LENGTH + 2.5]];
  spots.forEach(([x, y], k) => { st.players[k * 3].x = x; st.players[k * 3].y = y; });
  st.ball.x = P.WIDTH + 4.3; st.ball.y = P.LENGTH + 9.7;
  snapshotQuantize(st);
  const bytes = encodeSnapshot(st, { ackInput: 0, echoMs: 0, eventSeq: 0 }, 1);
  assert.equal(bytes.length, SNAPSHOT_BYTES); assert.equal(SNAPSHOT_BYTES, 215); assert.equal(INPUT_BYTES, 33);   // U10: 3-byte input frames (SPRINT)
  const dst = createMatch({ seed: 3, pitchScale: P.PITCH_SCALE_MAX });
  decodeSnapshot(bytes, dst, 1);
  for (const k of ['x', 'y']) {
    assert.equal(dst.ball[k], st.ball[k]);
    for (let i = 0; i < 6; i++) assert.equal(dst.players[i * 3][k], st.players[i * 3][k]);
  }
  P.setProfile('default');
});

test('FULL keyframe carries the pitch; the guest state follows it on its next step', () => {
  P.setProfile('default');
  const { T } = loadData();
  const host = createMatch({ seed: 8, pitchScale: HUGE });
  const bytes = encodeFull(host);
  P.setPitchScale(DEF);
  const guest = createMatch({ seed: 8 });
  assert.equal(guest.aux.pitch, DEF);
  decodeFull(bytes, guest);
  assert.equal(guest.aux.pitch, HUGE);
  assert.equal(hashState(guest), hashState(host));
  const sim = createSim(T), inp = [createInput(), createInput()];
  sim.step(guest, inp);
  assert.equal(P.PITCH_SCALE, HUGE);
  P.setProfile('default');
});

test('loopback host/guest on the HUGE pitch: 0 keyframe hash mismatches, presses delivered', () => {
  P.setProfile('default');
  const r = runNet({ latencyMs: 75, jitterMs: 15, loss: 0.05, ticks: 2400, seed: 6, linkSeed: 6, pitchScale: HUGE, checkKeyframes: true });
  assert.equal(P.PITCH_SCALE, HUGE);
  assert.equal(r.host.state.aux.pitch, HUGE); assert.equal(r.guest.view.aux.pitch, HUGE);
  assert.ok(r.keyCheck.checks >= 40, `${r.keyCheck.checks} keyframe checks`);
  assert.equal(r.keyCheck.mismatches, 0);
  assert.equal(r.applied, r.presses);
  assert.ok(r.p95 < 0.3, `prediction p95 ${r.p95}`);
  P.setProfile('default');
});
