// U10 controls (D-U10-1/2, owner round 10): a faster charge bar coloured white / yellow / red by
// zone, charging that never changes how the carrier runs or turns, stronger SHOOT-bar shots, and a
// SPRINT button (held: faster by pace while a per-player sprint energy lasts; recharges when
// released) carried through the input codec, the net packets and the FULL keyframe.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import {
  createMatch, inputFromVector, createInput, encodeInput, decodeInput, hashState, clone, INPUT_FRAME, BUTTONS2,
} from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX, LENGTH, SX, SY } from '../src/game/pitch.js';
import { sprintMul } from '../src/game/control.js';
import { encodeFull, decodeFull, encodeInputPacket, decodeInputPacket, INPUT_BYTES } from '../src/net/codec.js';
import { createHud, BAR, SPRINT, IDX, CARD_YELLOW } from '../src/game/hud.js';
import { createLayer } from '../src/engine/render/font.js';
import { createPalette } from '../src/engine/render/palette.js';
import { DEFAULT_BINDINGS, KEY_ACTIONS, loadBindings } from '../src/engine/input/index.js';
import { computeTouchLayout } from '../src/engine/input/touch.js';

const { T, teams } = loadData();
const C = T.gameplay.controls, SPR = T.gameplay.player.sprint;
const UP = -Math.PI / 2;

function live(seed = 3, extra = {}, TT = T) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null], ...extra })), sim = createSim(TT);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function control(st, i) { st.ctl[0].switchT = 5; const c = st.ctrlOf[0]; if (c === i) return; st.players[c].ctrl = -1; st.ctrlOf[0] = i; st.players[i].ctrl = 0; }
function give(st, i) {
  const p = st.players[i], b = st.ball;
  b.owner = i; b.flags = 0; b.x = p.x + Math.cos(p.face) * 0.4; b.y = p.y + Math.sin(p.face) * 0.4;
  b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0; b.lastTouch = i; b.lastTeam = p.team;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1;
  control(st, i);
}
function park(st, team, y0, keep = []) {
  for (let k = 1; k < 11; k++) if (!keep.includes(team * 11 + k)) put(st.players[team * 11 + k], 2 + k * 0.8, y0);
}
/** A quiet pitch: the CPU stands still (sim.ai off), player i (team 0) human-controlled at (CX, y). */
function quiet(seed = 3, i = 6, y = LENGTH / 2, TT = T) {
  const { st, sim } = live(seed, {}, TT);
  sim.ai = () => {};
  park(st, 1, 4); park(st, 0, LENGTH - 4, [i]);
  put(st.players[i], CX, y, UP);
  const b = st.ball; b.owner = -1; b.flags = 0; b.x = 3; b.y = LENGTH / 2; b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0;
  control(st, i);
  return { st, sim, i };
}
function steps(st, sim, n, fn) {
  const inp = [createInput(), null], evs = [];
  for (let t = 0; t < n; t++) { inputFromVector(0, 0, false, false, inp[0]); fn?.(t, inp[0]); for (const e of sim.step(st, inp)) evs.push({ ...e, t }); }
  return evs;
}
const speed = (p) => Math.hypot(p.vx, p.vy);

// ---------------------------------------------------------------------------
// 1. bar: faster, coloured by zone
// ---------------------------------------------------------------------------
test('bar: barTime_s is clearly faster than U9 (0.9 s) and tunable; barHoldFull_s keeps a short hold at full', () => {
  assert.ok(C.barTime_s <= 0.6 && C.barTime_s >= 0.3, `barTime_s ${C.barTime_s}`);
  assert.ok(C.barHoldFull_s > 0 && C.barHoldFull_s <= 0.3, `barHoldFull_s ${C.barHoldFull_s}`);
  const dbg = fs.readFileSync(new URL('../src/game/debug-tune.js', import.meta.url), 'utf8');
  assert.ok(dbg.includes("'gameplay.controls.barTime_s'"), 'BAR FILL TIME in ?debug=true');
});

/** HUD frame with slot 0's player at the screen centre and its charge set to hold time t (s). */
function hudFrame(t, kind = 'shootT', spr = 1) {
  const { st } = live(5);
  const i = st.ctrlOf[0], p = st.players[i];
  st.ctl[0].shootT = -1; st.ctl[0].loftT = -1; st.ctl[0].thruT = -1;
  if (t >= 0) st.ctl[0][kind] = t;
  p.spr = spr;
  const pal = createPalette(JSON.parse(fs.readFileSync(new URL('../data/tuning/render.json', import.meta.url))).palette);
  const hud = createHud({ T: { ...T, gameplay: T.gameplay }, setup: matchSetup(teams, { seed: 5, home: 'ENG', away: 'FRA' }), palette: pal });
  const L = createLayer();
  const cam = [Math.round(SX * p.x) - 160, Math.round(SY * p.y) - 128];
  hud.draw(L, { state: st, prev: null, alpha: 1, camPx: cam, pips: false });
  return { L, pal, y: 128 + BAR.dy };
}
/** Palette index at (x, y) (layers store index + 1; 0 = empty). */
const idxAt = (L, x, y) => L.px[y * 320 + x] - 1;
const rgbAt = (L, pal, x, y) => pal.colours[idxAt(L, x, y)];

test('bar colour: white below barZones[0], yellow between, red above barZones[1], for SHOOT, LOFT and THRU', () => {
  const Z = C.barZones;
  for (const kind of ['shootT', 'loftT', 'thruT']) {
    for (const [f, want] of [[Z[0] * 0.5, 'white'], [(Z[0] + Z[1]) / 2, 'yellow'], [(Z[1] + 1) / 2, 'red']]) {
      const { L, pal, y } = hudFrame(f * (kind === 'shootT' ? C.shotBarTime_s || C.barTime_s : C.barTime_s), kind);   // U22: SHOOT has its own fill time
      const x0 = 160 - (BAR.w >> 1) - 1;
      assert.equal(idxAt(L, x0, y), IDX.BLACK, 'bar frame');
      const c = rgbAt(L, pal, x0 + 1, y + 1);
      const exp = want === 'white' ? pal.colours[IDX.WHITE] : want === 'red' ? pal.colours[IDX.RED] : CARD_YELLOW;
      assert.deepEqual(c, exp, `${kind} f ${f.toFixed(2)}: ${want} (${c})`);
      // the whole fill has one colour
      const n = Math.round(f * BAR.w);
      for (let x = x0 + 1; x <= x0 + n; x++) assert.deepEqual(rgbAt(L, pal, x, y + 2), exp, `${kind} uniform fill at ${x}`);
    }
  }
});

// ---------------------------------------------------------------------------
// 2. charging = the same control as not charging
// ---------------------------------------------------------------------------
test('charging SHOOT / LOFT / THRU: the carrier moves and turns exactly as without a charge (same positions every tick)', () => {
  const stick = (t) => (t < 14 ? [0, -1] : t < 28 ? [1, -1] : t < 38 ? [1, 0] : [0, -1]);   // up, up-right, right, up (turns, no reverse)
  const N = Math.round((Math.min(C.barTime_s, C.shotBarTime_s || C.barTime_s) + C.barHoldFull_s) * 60) - 2;   // before the auto kick (U22: the SHOOT bar is the shorter)
  const trace = (btn) => {
    const { st, sim } = live(4);
    sim.ai = () => {};
    park(st, 1, 4); park(st, 0, LENGTH - 4, [8]);
    put(st.players[8], CX, LENGTH * 0.55, UP); give(st, 8);
    const out = [];
    steps(st, sim, N, (t, o) => {
      const [dx, dy] = stick(t);
      inputFromVector(dx, dy, false, btn === 'loft', o, btn === 'shoot', btn === 'thru');
      if (t > 0) { const p = st.players[8]; out.push([p.x, p.y, p.vx, p.vy, p.face, p.act, st.ball.x, st.ball.y, st.ball.owner]); }
    });
    const c = st.ctl[0];
    return { out, charging: btn === 'none' ? true : (btn === 'shoot' ? c.shootT : btn === 'loft' ? c.loftT : c.thruT) >= 0 };
  };
  const ref = trace('none');
  for (const btn of ['shoot', 'loft', 'thru']) {
    const r = trace(btn);
    assert.ok(r.charging, `${btn}: still charging at tick ${N}`);
    assert.equal(r.out.length, ref.out.length);
    for (let k = 0; k < ref.out.length; k++) assert.deepEqual(r.out[k], ref.out[k], `${btn}: tick ${k + 1} differs`);
  }
});

test('charging: the kick goes on the release along the stick held at that tick', () => {
  const { st, sim } = live(4);
  sim.ai = () => {};
  park(st, 1, 4); park(st, 0, LENGTH - 4, [8]);
  put(st.players[8], CX, LENGTH * 0.6, UP); give(st, 8);
  // hold THRU while running up, turn to the right, release while holding right → the ball goes right
  let kick = null;
  const ev = steps(st, sim, 60, (t, o) => {
    if (t < 20) inputFromVector(0, -1, false, false, o, false, true);
    else if (t < 25) inputFromVector(1, 0, false, false, o, false, true);
    else inputFromVector(1, 0, false, false, o);
  });
  kick = ev.find((e) => e.kind === 'kick' && e.by === 8);
  assert.ok(kick, 'kicked on the release');
  assert.ok(kick.t >= 25 && kick.t <= 26, `kick on the release tick (${kick.t})`);
  const b = st.ball;
  assert.ok(Math.abs(Math.atan2(b.vy, b.vx)) < 0.5, `ball goes right (${Math.atan2(b.vy, b.vx).toFixed(2)})`);
});

// ---------------------------------------------------------------------------
// 3. stronger SHOOT-bar shots
// ---------------------------------------------------------------------------
test('SHOOT bar: base shot power raised (kicks.shotBar.vxy_mps ≥ [27, 35]); a real shot leaves faster than with the U9 values', () => {
  const V = T.gameplay.kicks.shotBar.vxy_mps;
  assert.ok(V[0] >= 27 && V[1] >= 35, `vxy_mps ${V}`);
  const shotSpeed = (TT, ticks) => {
    const { st, sim } = live(6, {}, TT);
    sim.ai = () => {};
    park(st, 1, 4); put(st.players[11], CX, 1); park(st, 0, LENGTH - 4, [9]);
    put(st.players[9], CX, 22, UP); give(st, 9);
    let v = 0;
    const ev = steps(st, sim, 40, (t, o) => { inputFromVector(0, -1, false, false, o, t < ticks); if (!v && st.ball.owner < 0 && Math.hypot(st.ball.vx, st.ball.vy) > 5) v = Math.hypot(st.ball.vx, st.ball.vy, st.ball.vz); });
    assert.ok(ev.find((e) => e.kind === 'kick' && e.by === 9 && e.type === 'shot'), 'a shot');
    return v;
  };
  const old = structuredClone(T); old.gameplay.kicks.shotBar.vxy_mps = [24, 32];
  for (const f of [0.1, 0.5, 1]) {
    const ticks = Math.max(2, Math.round(f * C.barTime_s * 60));
    const a = shotSpeed(T, ticks), b = shotSpeed(old, ticks);
    assert.ok(a > b + 2, `bar ${f}: ${a.toFixed(1)} m/s now vs ${b.toFixed(1)} m/s with [24, 32]`);
  }
});

// ---------------------------------------------------------------------------
// 4. SPRINT
// ---------------------------------------------------------------------------
/** Top speed (m/s) of player i over the last 20 of n ticks running up, SPRINT held or not. */
function topSpeed(sprint, pace = null, n = 60, withBall = false) {
  const { st, sim, i } = quiet(3, 6, LENGTH * 0.8);
  if (pace !== null) st.players[i].attr.speed = pace;
  if (withBall) give(st, i);
  let v = 0;
  steps(st, sim, n, (t, o) => { inputFromVector(0, -1, false, false, o, false, false, sprint); if (t >= n - 20) v = Math.max(v, speed(st.players[i])); });
  return { v, st, i };
}

test('SPRINT: faster than running, by sprintMul of his pace; with the ball too (and the ball runs further ahead)', () => {
  const run = topSpeed(false), spr = topSpeed(true);
  const p = run.st.players[run.i], m = sprintMul(SPR, p.attr.speed);
  assert.ok(m > 1.1, `sprintMul ${m}`);
  assert.ok(Math.abs(spr.v / run.v - m) < 0.02, `sprint ${spr.v.toFixed(2)} / run ${run.v.toFixed(2)} = ${(spr.v / run.v).toFixed(3)} ≈ ${m.toFixed(3)}`);
  const rb = topSpeed(false, null, 60, true), sb = topSpeed(true, null, 60, true);
  assert.equal(sb.st.ball.owner, sb.i, 'keeps the ball while sprinting');
  assert.ok(sb.v > rb.v * 1.1, `with the ball: ${sb.v.toFixed(2)} vs ${rb.v.toFixed(2)}`);
  const lead = (r) => { const q = r.st.players[r.i]; return Math.hypot(r.st.ball.x - q.x, r.st.ball.y - q.y); };
  assert.ok(lead(sb) < T.gameplay.dribble.ownDist_m - 0.05, `the ball stays at his feet: ${lead(sb).toFixed(2)} m (running ${lead(rb).toFixed(2)} m)`);
  // the fastest sprinter keeps the ball through straight runs, zig-zags and SPRINT on / off
  for (const pat of ['straight', 'zig', 'stopgo']) {
    const { st, sim, i } = quiet(3, 6, LENGTH * 0.85);
    st.players[i].attr.speed = 10; give(st, i);
    steps(st, sim, 200, (t, o) => inputFromVector(pat === 'zig' ? (((t / 20) | 0) % 2 ? 1 : -1) : 0, -1, false, false, o, false, false, pat !== 'stopgo' || ((t / 25) | 0) % 2 === 0));
    assert.equal(st.ball.owner, i, `pace 10 ${pat}: keeps the ball`);
  }
});

test('SPRINT: fast players reach higher sprint speeds (the multiplier grows with pace)', () => {
  assert.ok(sprintMul(SPR, 9) > sprintMul(SPR, 5) && sprintMul(SPR, 5) > sprintMul(SPR, 2));
  const fast = topSpeed(true, 9), slow = topSpeed(true, 3), fastRun = topSpeed(false, 9), slowRun = topSpeed(false, 3);
  assert.ok(fast.v > slow.v + 1, `pace 9 ${fast.v.toFixed(2)} vs pace 3 ${slow.v.toFixed(2)} m/s`);
  assert.ok(fast.v / fastRun.v > slow.v / slowRun.v + 0.05, `gain pace 9 ×${(fast.v / fastRun.v).toFixed(3)} > pace 3 ×${(slow.v / slowRun.v).toFixed(3)}`);
});

test('SPRINT energy: drains in about drain_s, no boost when empty, recharges in about recharge_s once released', () => {
  const { st, sim, i } = quiet(3, 6, LENGTH * 0.9);
  const p = st.players[i];
  p.stamina = 1;
  let emptyAt = -1;
  // run up and down the pitch (turn every 90 ticks) holding SPRINT
  steps(st, sim, Math.round(SPR.drain_s * 60) + 90, (t, o) => {
    inputFromVector(0, ((t / 90) | 0) % 2 ? 1 : -1, false, false, o, false, false, true);
    if (emptyAt < 0 && p.spr <= 0) emptyAt = t;
  });
  assert.ok(emptyAt > 0, 'empties');
  assert.ok(Math.abs(emptyAt / 60 - SPR.drain_s) < 0.1, `empty after ${(emptyAt / 60).toFixed(2)} s (drain_s ${SPR.drain_s})`);
  assert.equal(p.spr, 0);
  // empty + held: running speed only (no boost), and no recharge while held
  let v = 0;
  steps(st, sim, 60, (t, o) => { inputFromVector(0, -1, false, false, o, false, false, true); if (t > 30) v = Math.max(v, speed(p)); });
  const run = topSpeed(false);
  assert.ok(Math.abs(v - run.v) < 0.05 * run.v, `empty: ${v.toFixed(2)} m/s ≈ running ${run.v.toFixed(2)}`);
  assert.equal(p.spr, 0, 'no recharge while SPRINT is held');
  // released: recharges (stamina factor: rechargeMinMul + (1 − m)·stamina)
  const k = (SPR.rechargeMinMul ?? 1) + (1 - (SPR.rechargeMinMul ?? 1)) * p.stamina;
  const want = SPR.recharge_s / k;
  let fullAt = -1;
  steps(st, sim, Math.round(want * 60) + 60, (t, o) => { inputFromVector(0, -1, false, false, o); if (fullAt < 0 && p.spr >= 1) fullAt = t; });
  assert.ok(fullAt > 0, 'refills');
  assert.ok(Math.abs(fullAt / 60 - want) < 0.25, `full after ${(fullAt / 60).toFixed(2)} s (want ≈ ${want.toFixed(2)} s)`);
});

test('SPRINT: drains the long-term stamina faster than running; no effect outside open play; the CPU only sprints through runSprint (U15b) and turbo (U54)', () => {
  const a = quiet(3, 6, LENGTH * 0.9), b = quiet(3, 6, LENGTH * 0.9);
  const pa = a.st.players[a.i], pb = b.st.players[b.i];
  steps(a.st, a.sim, 150, (t, o) => inputFromVector(0, ((t / 75) | 0) % 2 ? 1 : -1, false, false, o, false, false, true));
  steps(b.st, b.sim, 150, (t, o) => inputFromVector(0, ((t / 75) | 0) % 2 ? 1 : -1, false, false, o));
  assert.ok(1 - pa.stamina > (1 - pb.stamina) * 1.5, `stamina used: sprint ${(1 - pa.stamina).toFixed(5)} vs run ${(1 - pb.stamina).toFixed(5)}`);
  // a dead ball (kick-off phase): SPRINT does nothing
  const st = createMatch(matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  steps(st, sim, 30, (t, o) => inputFromVector(0, -1, false, false, o, false, false, true));
  assert.notEqual(st.phase, 'play');
  for (const p of st.players) assert.equal(p.spr, 1);
  // AI vs AI: every sprint energy stays full once the U15b winger-run sprint (ai.roles.runSprint, D-U15b-1)
  // and the U54 CPU turbo (ai.roles.turbo, D-U54-2) are off: no other CPU player sprints
  const T0 = structuredClone(T); T0.ai.roles.runSprint = 0; T0.ai.roles.turbo = { chase_m: 0, run_m: 0, carryFree_m: 0 };
  const c = createMatch(matchSetup(teams, { seed: 11, home: 'ENG', away: 'FRA', humans: [null, null] })), cs = createSim(T0);
  for (let t = 0; t < 1200; t++) cs.step(c, [null, null]);
  for (const p of c.players) assert.equal(p.spr, 1);
});

test('SPRINT determinism: same tape → same hash; clone mid-way and continue → same hash; spr is hashed', () => {
  const tape = (t, o) => inputFromVector(Math.sin(t / 40), -1, (t % 97) === 0, false, o, (t % 151) > 140, false, (t % 300) < 200);
  const runA = () => { const { st, sim } = live(9); steps(st, sim, 600, tape); return st; };
  const a = runA(), b = runA();
  assert.equal(hashState(a), hashState(b));
  const { st, sim } = live(9);
  steps(st, sim, 300, tape);
  const c = clone(st), s2 = createSim(T);
  const inp = [createInput(), null];
  for (let t = 300; t < 600; t++) { tape(t, inp[0]); s2.step(c, inp); }
  for (let t = 300; t < 600; t++) { tape(t, inp[0]); sim.step(st, inp); }
  assert.equal(hashState(c), hashState(st));
  const d = clone(a); d.players[3].spr = 0.5;
  assert.notEqual(hashState(d), hashState(a), 'spr changes the hash');
});

// ---------------------------------------------------------------------------
// 5. net: SPRINT bit, 3-byte frames, FULL v9
// ---------------------------------------------------------------------------
test('codec: SPRINT round-trips in the 3-byte InputFrame and the 33-byte INPUT packet; FULL carries spr', () => {
  assert.equal(INPUT_FRAME, 3); assert.equal(INPUT_BYTES, 9 + 3 * 8);
  for (let m = 0; m < 32; m++) {
    const i = createInput();
    i.ang = 77; i.mag = 9; i.fire = !!(m & 1); i.fire2 = !!(m & 2); i.shoot = !!(m & 4); i.thru = !!(m & 8); i.sprint = !!(m & 16);
    const b = encodeInput(i);
    assert.equal(b[2], i.sprint ? BUTTONS2.SPRINT : 0);
    assert.deepEqual(decodeInput(b), i);
  }
  const ring = new Uint8Array(128 * INPUT_FRAME), inp = createInput();
  for (let t = 0; t < 20; t++) { inputFromVector(1, t % 3 - 1, t % 2 === 0, false, inp, false, false, t % 4 < 2); encodeInput(inp, ring, (t & 127) * INPUT_FRAME); }
  const pk = decodeInputPacket(encodeInputPacket(19, 5, 1, ring, 127));
  for (let k = 0; k < 8; k++) {
    const t = 12 + k;
    assert.equal(decodeInput(pk.data, k * INPUT_FRAME).sprint, t % 4 < 2, `tick ${t}`);
  }
  const { st } = live(8);
  st.players[4].spr = 0.375; st.players[15].spr = 0;
  const st2 = createMatch(matchSetup(teams, { seed: 1, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] }));
  decodeFull(encodeFull(st), st2);
  assert.equal(st2.players[4].spr, 0.375); assert.equal(st2.players[15].spr, 0);
  assert.equal(hashState(st2), hashState(st));
});

test('host: a guest SPRINT bit in the INPUT packets reaches the host sim (its player runs faster)', async () => {
  const { createHost } = await import('../src/net/sync.js');
  const setup = matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, { team: 1 }] });
  const run = (sprint) => {
    const hs = createMatch(setup);
    const host = createHost({ T, state: hs, send: () => {} });
    const ring = new Uint8Array(128 * INPUT_FRAME), gin = createInput();
    let maxV = 0;
    for (let t = 0; t < 900; t++) {
      const live = hs.phase === 'play';
      inputFromVector(live ? 1 : 0, live ? 0.3 : 0, false, false, gin, false, false, sprint && live);
      encodeInput(gin, ring, (t & 127) * INPUT_FRAME);
      host.receive('u', encodeInputPacket(t, t * 16, 0, ring, 127));
      host.tick(null, t * 1000 / 60);
      const g = hs.ctrlOf[1];
      if (hs.phase === 'play' && g >= 0) maxV = Math.max(maxV, Math.hypot(hs.players[g].vx, hs.players[g].vy));
    }
    return maxV;
  };
  const a = run(false), b = run(true);
  assert.ok(b > a * 1.1, `guest player top speed on the host: sprint ${b.toFixed(2)} vs ${a.toFixed(2)} m/s`);
});

// ---------------------------------------------------------------------------
// 6. HUD gauge, keys, touch
// ---------------------------------------------------------------------------
test('HUD: the sprint gauge shows under the controlled player while the energy is below full (slot colour, length ∝ energy)', () => {
  const full = hudFrame(-1, 'shootT', 1), half = hudFrame(-1, 'shootT', 0.5);
  const x0 = 160 - (SPRINT.w >> 1) - 1, y = full.y;
  assert.notEqual(half.L.px[y * 320 + x0], 0, 'gauge frame drawn at half energy');
  for (let x = x0; x <= x0 + SPRINT.w + 1; x++) for (let yy = y; yy <= y + 2; yy++) assert.equal(full.L.px[yy * 320 + x], 0, 'no gauge at full energy');
  assert.equal(idxAt(half.L, x0, y), IDX.BLACK, 'gauge frame');
  let n = 0; for (let x = x0 + 1; x < x0 + 1 + SPRINT.w; x++) if (idxAt(half.L, x, y + 1) !== IDX.BLACK) n++;
  assert.equal(n, Math.round(0.5 * SPRINT.w));
  // with a charge bar shown, the gauge moves below it
  const both = hudFrame(0.2, 'shootT', 0.5);
  assert.equal(idxAt(both.L, x0, y + BAR.h + 4), IDX.BLACK, 'gauge below the charge bar');
});

test('keys: SPRINT = Left Shift (P1) / J (P2), remappable, no key drives two actions; an old save keeps it unless taken', () => {
  assert.ok(KEY_ACTIONS.includes('sprint'));
  assert.deepEqual([DEFAULT_BINDINGS[0].sprint, DEFAULT_BINDINGS[1].sprint], [['ShiftLeft'], ['KeyJ']]);
  const all = DEFAULT_BINDINGS.flatMap((p) => KEY_ACTIONS.map((a) => p[a][0]));
  assert.equal(new Set(all).size, all.length, 'default keys unique');
  const mem = (v) => ({ getItem: () => JSON.stringify(v), setItem() {} });
  const u9 = [{ up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', fire: 'Space', shoot: 'KeyX', fire2: 'KeyZ', thru: 'KeyC' },
    { up: 'KeyW', down: 'KeyS', left: 'KeyA', right: 'KeyD', fire: 'KeyF', shoot: 'KeyJ', fire2: 'KeyG', thru: 'KeyT' }];
  const b = loadBindings(mem(u9));
  assert.deepEqual(b[0].sprint, ['ShiftLeft'], 'P1 sprint default kept');
  assert.deepEqual(b[1].sprint, [], 'P2 J was saved as SHOOT: sprint left unbound, never doubled');
});

test('touch: an S (SPRINT) button inside the screen, clear of A / B / X / Y in every layout', () => {
  const ov = (a, b) => Math.hypot(a.cx - b.cx, a.cy - b.cy) < a.r + b.r;
  const frames = [[844, 390, { x: 182, y: 0, w: 480, h: 384 }], [390, 844, { x: 0, y: 0, w: 390, h: 312 }], [560, 420, { x: 20, y: 0, w: 520, h: 416 }],
    [1280, 720, { x: 190, y: 0, w: 900, h: 720 }], [390, 520, { x: 0, y: 0, w: 390, h: 312 }]];
  for (const [vw, vh, f] of frames) for (const fill of [false, true]) for (const leftHanded of [false, true]) {
    const L = computeTouchLayout(vw, vh, fill ? { x: 0, y: 0, w: vw, h: vh, fill: true } : f, { fill, leftHanded });
    assert.ok(L.s && L.s.r > 10, 'S in the layout');
    for (const k of ['fire', 'b', 'x', 'y']) assert.ok(!ov(L.s, L[k]), `${vw}x${vh} ${L.mode}${leftHanded ? ' LH' : ''}: S overlaps ${k}`);
    assert.ok(L.s.cx - L.s.r >= 0 && L.s.cx + L.s.r <= vw && L.s.cy - L.s.r >= 0 && L.s.cy + L.s.r <= vh, `${vw}x${vh} ${L.mode}: S on screen`);
  }
});
