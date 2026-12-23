// U9 controls (D-U9-1/2/3): press = instant short pass, SHOOT / B / Y charge bars (shot power +
// height, lofted pass distance, through-ball lead), the switch score (time to the ball + goal-side
// bonus / behind-the-play penalty when defending, stick bias), the NEXT marker (ctx.swNext), the
// ASSISTED auto-switch and the net bits / FULL fields that carry it all.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, inputFromVector, createInput, encodeInput, decodeInput, hashState } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX, LENGTH, defendedEnd } from '../src/game/pitch.js';
import { barFrac, solveLoft, loftCarry } from '../src/game/kickplan.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';

const { T, teams } = loadData();
const C = T.gameplay.controls, K = T.gameplay.kicks;
const UP = -Math.PI / 2;

function live(seed = 3, extra = {}) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null], ...extra })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function give(st, i) {
  const p = st.players[i], b = st.ball;
  b.owner = i; b.flags = 0; b.x = p.x + Math.cos(p.face) * 0.4; b.y = p.y + Math.sin(p.face) * 0.4;
  b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0; b.lastTouch = i; b.lastTeam = p.team;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.passTo = -1;
  if (p.ctrl < 0 && p.team === 0) { st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = i; p.ctrl = 0; }
}
function control(st, i) { st.ctl[0].switchT = 5; const c = st.ctrlOf[0]; if (c === i) return; st.players[c].ctrl = -1; st.ctrlOf[0] = i; st.players[i].ctrl = 0; }
function park(st, team, y0, keep = []) {
  for (let k = 1; k < 11; k++) if (!keep.includes(team * 11 + k)) put(st.players[team * 11 + k], 2 + k * 0.8, y0);
}
function run(st, sim, n, inputFn, stop) {
  const evs = [], inp = [createInput(), null];
  for (let t = 0; t < n; t++) {
    inputFromVector(0, 0, false, false, inp[0]);
    inputFn?.(t, inp[0]);
    for (const e of sim.step(st, inp)) evs.push({ ...e, t });
    if (stop?.(t)) break;
  }
  return evs;
}
/** Passer 5 at (CX, 100) facing up; the opponents (but their keeper) and the other mates parked. */
function setup(seed = 3) {
  const { st, sim } = live(seed);
  park(st, 1, 4); put(st.players[11], CX, 1);
  const i = 5;
  park(st, 0, LENGTH - 3, [i]);
  put(st.players[i], CX, 100, UP); give(st, i);
  return { st, sim, i };
}
const kickOf = (ev, i) => ev.find((e) => e.kind === 'kick' && e.by === i);

test('charge bar: barFrac maps the hold time 0 → 0, barTime/2 → 0.5, ≥ barTime → 1 (clamped)', () => {
  assert.equal(barFrac(C, 0), 0);
  assert.ok(Math.abs(barFrac(C, C.barTime_s / 2) - 0.5) < 1e-9);
  assert.equal(barFrac(C, C.barTime_s), 1);
  assert.equal(barFrac(C, C.barTime_s * 3), 1);
  assert.equal(barFrac(C, -1), 0);
  assert.equal(C.passOnPress, true, 'the U9 layout is the default');
});

test('kickplan: solveLoft inverts loftCarry (the lofted pass lands where it is aimed)', () => {
  const o = [0, 0], c = [0, 0];
  for (const d of [15, 30, 50]) {
    solveLoft({ ...createSim(T).BP }, 8, d, o);
    loftCarry(createSim(T).BP, o[0], 8, c);
    assert.ok(Math.abs(c[0] - d) < 0.5, `carry ${c[0].toFixed(2)} for ${d} m`);
  }
});

/** Hold SHOOT for `ticks` toward the attacked goal from 26 m (U89: from 20 m it is in the net before its peak); the ball's peak height before 1.5 s. */
function shotPeak(ticks) {
  const { st, sim } = live(4);
  const gy = defendedEnd(0, st.half) === 0 ? LENGTH : 0, sgn = gy > 50 ? 1 : -1, i = 9;
  park(st, 1, LENGTH / 2); put(st.players[11], CX - 30, gy - sgn * 3);   // keeper out of the way
  park(st, 0, LENGTH / 2, [i]);
  put(st.players[i], CX, gy - sgn * 26, sgn > 0 ? Math.PI / 2 : UP); give(st, i);
  let kt = -1, peak = 0, vz = 0;
  const ev = run(st, sim, 140, (t, o) => { inputFromVector(0, sgn, false, false, o, t < ticks); }, (t) => {
    if (kt < 0 && st.ball.owner !== i && st.ball.vz !== undefined && Math.hypot(st.ball.vx, st.ball.vy) > 5) { kt = t; vz = st.ball.vz; }
    if (kt >= 0) peak = Math.max(peak, st.ball.z);
    return kt >= 0 && t - kt > 90;
  });
  const k = kickOf(ev, i);
  assert.ok(k && k.type === 'shot', `a shot (${k?.type})`);
  return { peak, vz };
}

test('SHOOT bar: a short tap is a ground shot, a full bar is a high one (real ball sim)', () => {
  const B = C.shotBarTime_s || C.barTime_s, low = shotPeak(2), mid = shotPeak(Math.round(B * 60 * 0.5)), high = shotPeak(Math.round(B * 60));
  assert.ok(low.peak < 0.6, `tap: peak ${low.peak.toFixed(2)} m (ground)`);
  assert.ok(high.peak > 2.5, `full bar: peak ${high.peak.toFixed(2)} m (high)`);
  assert.ok(low.peak <= mid.peak && mid.peak <= high.peak, `monotonic ${low.peak.toFixed(2)} ${mid.peak.toFixed(2)} ${high.peak.toFixed(2)}`);
});

test('A / FIRE press: an instant short pass to the mate in the stick cone; it reaches him at a controllable speed', () => {
  const { st, sim, i } = setup();
  put(st.players[6], CX + 2, 82);           // 18 m, in the cone (up)
  put(st.players[8], CX + 8, 100);          // 8 m but 90° off the stick
  let arrive = -1;
  const ev = run(st, sim, 180, (t, o) => { if (t < 1) inputFromVector(0, -1, true, false, o); }, () => {
    const q = st.players[6], b = st.ball;
    if (arrive < 0 && Math.hypot(b.x - q.x, b.y - q.y) < 2.5 && st.ball.owner !== i) arrive = Math.hypot(b.vx, b.vy);
    return st.ball.owner === 6;
  });
  const k = kickOf(ev, i);
  assert.ok(k && k.type === 'pass' && k.t <= 2, `a pass on the press tick (${k?.type} t ${k?.t})`);
  assert.equal(st.aux.passTo === 6 || st.ball.owner === 6, true, `receiver ${st.aux.passTo}`);
  assert.equal(st.ball.owner, 6, 'he controls it');
  assert.ok(arrive > 6 && arrive < 20, `arrival speed ${arrive.toFixed(1)} m/s`);
});

/** Hold B `ticks` with the stick up and nobody to aim at: kick point → first bounce distance. */
function loftLanding(ticks) {
  const { st, sim, i } = setup();
  const pos = [];
  const ev = run(st, sim, 260, (t, o) => { inputFromVector(0, -1, false, t < ticks, o); }, () => { pos.push([st.ball.x, st.ball.y]); return false; });
  const k = kickOf(ev, i);
  assert.ok(k && k.type === 'lob', `a lofted kick (${k?.type})`);
  const bo = ev.find((e) => e.kind === 'bounce' && e.t > k.t);
  assert.ok(bo, 'it lands');
  return Math.hypot(pos[bo.t][0] - pos[k.t][0], pos[bo.t][1] - pos[k.t][1]);
}

test('B bar: the lofted pass lands at about dist_m over the charge', () => {
  const L = K.loftPass;
  let prev = 0;
  for (const ticks of [3, 25, 54]) {
    const f = barFrac(C, ticks / 60), want = L.dist_m[0] + (L.dist_m[1] - L.dist_m[0]) * f;
    const d = loftLanding(ticks);
    assert.ok(Math.abs(d - want) < 4, `hold ${ticks}: landed ${d.toFixed(1)} m, expected ~${want.toFixed(1)}`);
    assert.ok(d > prev - 1e-6, 'longer with more charge');
    prev = d;
  }
});

test('Y bar: the through ball is played ahead of the runner and he runs onto it', () => {
  const { st, sim, i } = setup();
  const r = 6;
  put(st.players[r], CX + 4, 88); st.players[r].vy = -6;
  let ry = 0, kt = -1;
  // U23 (D-U23-1): the through ball is free — the stick (up: the 16 stick directions) aims at the space in
  // front of the passer and the bar sets the distance (dist_m [8, 40]: 15 ticks = f 0.45 → ~24 m, the spot
  // 12 m ahead of the runner); the mate who gets there first (6) is named and runs onto it. Before (U9-U22)
  // the ball snapped to the mate inside the stick's cone. U57 (thruPass.powerMul 1.35): the same spot is now
  // U72: f 0.27 of the bar whatever its time
  // 9 ticks (f 0.27 → 16.7 m × 1.35 ≈ 22.5 m, as 15 ticks before)
  const ev = run(st, sim, 300, (t, o) => { inputFromVector(0, -1, false, false, o, false, t < Math.round(0.27 * C.barTime_s * 60)); }, (t) => {
    if (kt < 0 && st.ball.owner !== i && Math.hypot(st.ball.vx, st.ball.vy) > 3) { kt = t; ry = st.players[r].y; }
    return st.ball.owner >= 0 && st.ball.owner !== i;
  });
  const k = kickOf(ev, i);
  assert.ok(k && k.type === 'pass', `a ground pass (${k?.type})`);
  assert.equal(st.ball.owner, r, `the runner receives it (owner ${st.ball.owner})`);
  assert.ok(st.players[r].y < ry - 3, `he received it ahead of where he was at the kick (${st.players[r].y.toFixed(1)} vs ${ry.toFixed(1)})`);
});

/**
 * Defending: the opponent 20 has the ball in midfield; our mate A (7) is goal-side 11 m away,
 * mate B (8) is 9 m away but behind the ball. Our controlled player 2 is far off.
 */
function defend(extra) {
  const { st, sim } = live(5, extra);
  const gy = defendedEnd(0, st.half) === 0 ? 0 : LENGTH, sgn = gy > LENGTH / 2 ? 1 : -1, by = LENGTH / 2;
  park(st, 1, 4, [20]); put(st.players[11], CX, gy === 0 ? LENGTH - 1 : 1);
  park(st, 0, gy === 0 ? LENGTH - 3 : 3, [2, 7, 8]);
  put(st.players[20], CX, by, sgn > 0 ? UP : Math.PI / 2); give(st, 20);
  put(st.players[7], CX + 1, by + sgn * 11);
  put(st.players[8], CX - 1, by - sgn * 9);
  put(st.players[2], CX + 25, by + sgn * 30);
  control(st, 2);
  return { st, sim, sgn, by };
}

test('switch score: defending, FIRE (U57, was B; no stick) takes the goal-side mate over a slightly quicker one behind the play; NEXT shows him first', () => {
  const { st, sim } = defend();
  run(st, sim, 1);
  assert.ok(sim.ttb[8] < sim.ttb[7], `the mate behind is quicker to the ball (${sim.ttb[8].toFixed(2)} < ${sim.ttb[7].toFixed(2)})`);
  assert.equal(sim.swNext[0], 7, `NEXT marker on ${sim.swNext[0]}`);
  run(st, sim, 1, (t, o) => { o.fire = true; });   // U57: FIRE switches on the press (B tackles)
  assert.equal(st.ctrlOf[0], 7, `switched to ${st.ctrlOf[0]}`);
});

test('switch score: the stick picks the mate in its direction', () => {
  for (const [dx, want] of [[1, 7], [-1, 8]]) {
    const { st, sim, sgn, by } = defend();
    put(st.players[7], CX + 14, by + sgn * 8);
    put(st.players[8], CX - 14, by + sgn * 8);
    put(st.players[2], CX, by + sgn * 30);
    run(st, sim, 1, (t, o) => { inputFromVector(dx, 0, false, false, o); });
    assert.equal(sim.swNext[0], want, `NEXT follows the stick (${dx}) → ${sim.swNext[0]}`);
    run(st, sim, 1, (t, o) => { inputFromVector(dx, 0, true, false, o); });   // U57: FIRE (B tackles)
    assert.equal(st.ctrlOf[0], want, `stick ${dx}: switched to ${st.ctrlOf[0]}`);
  }
});

test('ASSISTED switch: an opponent pass makes the ball loose → control to the best-placed mate; OFF (default) leaves it', () => {
  for (const assist of [false, true]) {
    const { st, sim, sgn } = defend(assist ? { switchAssist: true } : {});
    assert.equal(st.ctl[0].assist, assist ? 1 : 0);
    run(st, sim, 2);
    const b = st.ball;                       // 20 plays it loose toward our goal
    b.owner = -1; b.vx = 0; b.vy = sgn * 12; b.lastTouch = 20; b.lastTeam = 1;
    st.players[20].vx = 0; st.players[20].vy = 0;
    run(st, sim, 2);
    if (assist) assert.equal(st.ctrlOf[0], 7, `assisted: control moved to ${st.ctrlOf[0]}`);
    else assert.equal(st.ctrlOf[0], 2, 'manual: no automatic switch');
  }
});

test('ASSISTED switch never takes control away from the receiver of our own pass', () => {
  const { st, sim, i } = setup();
  st.ctl[0].assist = 1;
  put(st.players[6], CX + 2, 75);
  put(st.players[7], CX - 5, 99);          // off the cone, near the kick: must not steal control
  const seen = new Set();
  run(st, sim, 120, (t, o) => { if (t < 1) inputFromVector(0, -1, true, false, o); }, (t) => { if (t > 0) seen.add(st.ctrlOf[0]); return st.ball.owner === 6; });
  assert.deepEqual([...seen], [6], `control while the pass travels: ${[...seen]}`);
});

test('determinism: the same SHOOT / B / Y / FIRE script gives the same state hash', () => {
  const script = (t, o) => {
    const ph = (t / 40) | 0;
    inputFromVector(Math.cos(t * 0.05), Math.sin(t * 0.07), ph % 5 === 0 && t % 40 < 2, ph % 5 === 1 && t % 40 < 20, o, ph % 5 === 2 && t % 40 < 30, ph % 5 === 3 && t % 40 < 25);
  };
  const h = [];
  for (let r = 0; r < 2; r++) {
    const { st, sim } = live(7);
    run(st, sim, 900, script);
    h.push(hashState(st));
  }
  assert.equal(h[0], h[1]);
});

test('net: the THRU bit round-trips the 2-byte input with every other button', () => {
  for (let m = 0; m < 16; m++) {
    const i = createInput();
    i.ang = 1.2; i.mag = 1; i.fire = !!(m & 1); i.fire2 = !!(m & 2); i.shoot = !!(m & 4); i.thru = !!(m & 8);
    const o = decodeInput(encodeInput(i));
    assert.deepEqual([o.fire, o.fire2, o.shoot, o.thru], [i.fire, i.fire2, i.shoot, i.thru]);
  }
});

test('net: FULL v8 carries the U9 ctl fields (charges, assisted switch, through-pass spot)', () => {
  const { st } = live(8);
  Object.assign(st.ctl[0], { loftT: 0.35, thruT: 0.2, prevThru: true, assist: 1, asOwn: 14, tx: 31.5, ty: 47.25 });
  const st2 = createMatch(matchSetup(teams, { seed: 1, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] }));
  decodeFull(encodeFull(st), st2);
  for (const k of ['loftT', 'thruT', 'prevThru', 'assist', 'asOwn', 'tx', 'ty']) assert.equal(st2.ctl[0][k], st.ctl[0][k], k);
  assert.equal(hashState(st2), hashState(st));
});
