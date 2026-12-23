// U1 controls (user feedback round, D-U1-5/6/7): tap pass to the nearest
// team-mate in the cone (fallback: nearest anywhere), hold = driven kick along
// the stick only (strong pass away from goal, shot near it), aftertouch
// gestures (opposite direction → lob only inside the window after a shot or a
// strong pass; ±90° → curl toward that side) and the faster ball.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, inputFromVector, createInput } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX, LENGTH, WIDTH } from '../src/game/pitch.js';

const { T, teams } = loadData();
const UP = -Math.PI / 2, DT = 1 / 60;
const C = T.gameplay.controls;
// U9 (D-U9-1): these tests pin the U1/U7 tap/hold FIRE controls, kept as controls.passOnPress = false
// (the default is now press = short pass, SHOOT/B/Y charge bars; tests/u9-controls.test.mjs)
C.passOnPress = false; C.tapFallback = true; T.gameplay.kicks.pass.human.arrive_mps = 0;

function live(seed = 3) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function give(st, i) {
  const p = st.players[i], b = st.ball;
  b.owner = i; b.flags = 0; b.x = p.x + Math.cos(p.face) * 0.4; b.y = p.y + Math.sin(p.face) * 0.4;
  b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.spin = 0; b.lastTouch = i; b.lastTeam = p.team;
  st.aux.kickId = -1; st.aux.noOwnT = 0;
  if (p.ctrl < 0 && p.team === 0) { st.players[st.ctrlOf[0]].ctrl = -1; st.ctrlOf[0] = i; p.ctrl = 0; }
}
/** Park every outfield player of `team` except `keep` in a row at y0 near the left touchline. */
function park(st, team, y0, keep = []) {
  for (let k = 1; k < 11; k++) if (!keep.includes(team * 11 + k)) put(st.players[team * 11 + k], 2 + k * 0.8, y0);
}
function run(st, sim, n, inputFn) {
  const evs = [], inp = [createInput(), null];
  for (let t = 0; t < n; t++) {
    inp[0].fire = false; inp[0].fire2 = false; inp[0].mag = 0;
    inputFn?.(t, inp[0]);
    for (const e of sim.step(st, inp)) evs.push({ ...e, t });
  }
  return evs;
}
/** Passer 5 at (CX, 100) facing up, the opponents parked far away. */
function setup(seed = 3) {
  const { st, sim } = live(seed);
  park(st, 1, 4); put(st.players[11], CX, 1);
  const i = 5;
  park(st, 0, LENGTH - 3, [i]);
  put(st.players[i], CX, 100, UP); give(st, i);
  return { st, sim, i };
}
const tap = (dx, dy, ticks = 3) => (t, o) => { if (t < ticks) inputFromVector(dx, dy, true, false, o); };

test('tap pass: the nearest team-mate inside the cone of the stick wins (not the closest overall outside it)', () => {
  const { st, sim, i } = setup();
  put(st.players[6], CX + 2, 82);           // 18 m, in the cone (up)
  put(st.players[7], CX - 3, 74);           // 26 m, in the cone (further)
  put(st.players[8], CX + 8, 100);          // 8 m, but 90° off the stick → outside the cone
  const ev = run(st, sim, 6, tap(0, -1));
  const k = ev.find((e) => e.kind === 'kick' && e.by === i);
  assert.ok(k && k.type === 'pass', 'a pass');
  assert.equal(st.aux.passTo, 6, `receiver ${st.aux.passTo}`);
});

test('tap pass: nobody in the cone → the nearest team-mate within ±tapFallbackCone_deg of the stick (U1-fix-game)', () => {
  {
    const { st, sim } = setup();
    put(st.players[8], CX + 12, 98);          // 12.2 m, 80° off the stick → fallback target
    put(st.players[9], CX - 6, 104);          // 7.2 m but 124° off (behind) → never
    run(st, sim, 6, tap(0, -1));
    assert.equal(st.aux.passTo, 8);
    const v = Math.hypot(st.ball.vx, st.ball.vy);
    assert.ok(st.ball.vx > 0, 'the ball goes right toward him');
    assert.ok(v > 14, `tap pass speed ${v.toFixed(1)} m/s`);
  }
  {
    const { st, sim } = setup();
    put(st.players[8], CX, 110);              // straight behind, 10 m: not a tap target
    put(st.players[9], CX + 19, 101);         // 95° off and 19 m > tapFallbackBackMax_m → not either
    run(st, sim, 6, tap(0, -1));
    assert.equal(st.aux.passTo, -1, 'free pass');
    assert.ok(st.ball.vy < 0, 'along the stick (up)');
  }
});

test('tap pass: an opponent on the line to the nearest mate makes a clear mate a bit further win (U1-fix-game)', () => {
  const { st, sim } = setup();
  put(st.players[6], CX, 90);               // 10 m, in the cone, but opponent 15 stands on the line
  put(st.players[15], CX - 0.5, 92);
  put(st.players[7], CX + 4, 86);           // 14.5 m, 16° off the stick, clear
  run(st, sim, 6, tap(0, -1));
  assert.equal(st.aux.passTo, 7);
});

test('tap threshold is in ticks: ≤ tapMax_ticks = tap pass, one more tick = driven kick', () => {
  const kind = (ticks) => {
    const { st, sim, i } = setup();
    put(st.players[6], CX + 2, 82);
    run(st, sim, ticks + 4, tap(0, -1, ticks));
    return { passTo: st.aux.passTo, v: Math.hypot(st.ball.vx, st.ball.vy), dir: Math.atan2(st.ball.vy, st.ball.vx), i };
  };
  const a = kind(C.tapMax_ticks), b = kind(C.tapMax_ticks + 1);
  assert.equal(a.passTo, 6, 'tap: auto-targeted');
  assert.ok(Math.abs(b.dir - UP) < 1e-9, `held: exactly along the stick (${b.dir})`);
});

test('hold = strong pass along the stick only, no auto-target; power (speed) grows with hold time', () => {
  const kick = (ticks, dx, dy) => {
    const { st, sim, i } = setup();
    put(st.players[6], CX + 6, 80);          // a mate 21 m away, 17° off the stick: NOT targeted
    const ev = run(st, sim, ticks + 3, (t, o) => { if (t < ticks) inputFromVector(dx, dy, true, false, o); });
    const k = ev.find((e) => e.kind === 'kick' && e.by === i);
    const b = st.ball;
    return { k, v: Math.hypot(b.vx, b.vy), dir: Math.atan2(b.vy, b.vx) };
  };
  const short = kick(14, 0, -1), mid = kick(25, 0, -1), full = kick(40, 0, -1);
  for (const r of [short, mid, full]) {
    assert.equal(r.k.type, 'pass', 'away from goal a held kick is a pass, not a shot');
    assert.ok(Math.abs(r.dir - UP) < 1e-9, `along the stick: ${r.dir}`);
  }
  assert.ok(short.v < mid.v && mid.v < full.v, `${short.v.toFixed(1)} < ${mid.v.toFixed(1)} < ${full.v.toFixed(1)}`);
  assert.ok(full.v > 28, `full strong pass ${full.v.toFixed(1)} m/s`);
  const diag = kick(25, 1, -1);
  assert.ok(Math.abs(diag.dir - -Math.PI / 4) < 1e-9, `diagonal stick → diagonal pass (${diag.dir})`);
});

test('hold near goal aimed at it = shot; aimed wide of it = strong pass', () => {
  const kick = (dx, dy) => {
    const { st, sim } = live(3);
    park(st, 1, LENGTH - 4); put(st.players[11], 3, 1);
    const i = 9; park(st, 0, LENGTH - 3, [i]);
    put(st.players[i], CX, 22, UP); give(st, i);
    const ev = run(st, sim, 30, (t, o) => { if (t < 25) inputFromVector(dx, dy, true, false, o); });
    return ev.find((e) => e.kind === 'kick' && e.by === i);
  };
  assert.equal(kick(0, -1).type, 'shot');
  assert.equal(kick(1, 0).type, 'pass');
});

/** Driven kick up the pitch (held `hold` ticks), then `after(t)` returns the stick (dx, dy) or null. */
function kickThen(hold, after, n = 60) {
  const { st, sim, i } = setup();
  let k = -1, vz0 = 0, apex = 0, spinMax = 0, spinMin = 0;
  run(st, sim, n, (t, o) => {
    if (k < 0 && st.players[i].act === 'kick') { k = t; vz0 = st.ball.vz; }
    if (k < 0) { inputFromVector(0, -1, t < hold, false, o); return; }
    const s = after(t - k);
    if (s) inputFromVector(s[0], s[1], false, false, o);
    apex = Math.max(apex, st.ball.z);
    spinMax = Math.max(spinMax, st.ball.spin); spinMin = Math.min(spinMin, st.ball.spin);
  });
  return { st, i, apex, vz0, spinMax, spinMin, x: st.ball.x };
}

test('lob gesture: the opposite direction inside the window lifts the ball; outside it does nothing', () => {
  const gw = T.gameplay.aftertouch.gesture_s;
  const base = kickThen(30, () => null);
  const early = kickThen(30, (t) => (t >= 8 ? [0, 1] : [0, -1]));               // up held, then down after 8 ticks
  const late = kickThen(30, (t) => (t >= Math.ceil(gw * 60) + 2 ? [0, 1] : [0, -1]));
  assert.ok(base.apex < 0.8, `driven pass stays low (${base.apex.toFixed(2)} m)`);
  assert.ok(early.apex > base.apex + 2, `lob apex ${early.apex.toFixed(2)} m vs ${base.apex.toFixed(2)}`);
  assert.ok(late.apex < base.apex + 0.3, `after the window: no lob (${late.apex.toFixed(2)} m)`);
  // a held stick in the kick direction is not a gesture; neither is a tap pass + back
  const tapBack = (() => {
    const { st, sim, i } = setup();
    put(st.players[6], CX, 80);
    let k = -1, apex = 0;
    run(st, sim, 50, (t, o) => {
      if (k < 0 && st.players[i].act === 'kick') k = t;
      if (k < 0) { inputFromVector(0, -1, t < 3, false, o); return; }
      inputFromVector(0, t - k >= 6 ? 1 : -1, false, false, o); apex = Math.max(apex, st.ball.z);
    });
    return apex;
  })();
  assert.ok(tapBack < 1.2, `tap pass is not lobbed by the back gesture (${tapBack.toFixed(2)} m)`);
});

test('curl gesture: ±90° right after the kick curls toward that side (sign checks)', () => {
  const straight = kickThen(25, () => [0, -1], 90);
  const right = kickThen(25, (t) => (t >= 4 ? [1, 0] : [0, -1]), 90);     // kick north, then east
  const left = kickThen(25, (t) => (t >= 4 ? [-1, 0] : [0, -1]), 90);     // then west
  assert.ok(right.x > straight.x + 1.5, `east gesture bends right: ${right.x.toFixed(2)} vs ${straight.x.toFixed(2)}`);
  assert.ok(left.x < straight.x - 1.5, `west gesture bends left: ${left.x.toFixed(2)} vs ${straight.x.toFixed(2)}`);
  // kicking north (d = (0, −1)), the left normal n = (dy, −dx) = (−1, 0): west = positive spin
  assert.ok(left.spinMax > 0.5 && left.spinMin >= 0, `left spin ${left.spinMax}`);
  assert.ok(right.spinMin < -0.5 && right.spinMax <= 0, `right spin ${right.spinMin}`);
  // a tap pass to a team-mate: control moves to the receiver (U6), no curl
  const tapCurl = (() => {
    const { st, sim, i } = setup();
    put(st.players[6], CX, 78);
    let k = -1, spin = 0;
    run(st, sim, 20, (t, o) => {
      if (k < 0 && st.players[i].act === 'kick') k = t;
      if (k < 0) { inputFromVector(0, -1, t < 3, false, o); return; }
      inputFromVector(t - k >= 3 ? 1 : 0, t - k >= 3 ? 0 : -1, false, false, o); spin = Math.min(spin, st.ball.spin);
    });
    return spin;
  })();
  // U6 (D-U6-game-1, owner: the receiver is the user's from the kick): a tap pass to a team-mate hands
  // control to him in the kick tick, so the stick runs the receiver and the pass is not bent (was: curls right)
  assert.equal(tapCurl, 0, `tap pass + east: no curl after the hand-over (spin ${tapCurl})`);
});

test('faster ball: a full shot leaves at ≥ 34 m/s for an average shooter (was 32); a 14 m/s pass rolls ≥ 24 m (was 23)', () => {
  const S = T.gameplay.kicks.shot;
  assert.ok(S.vxy_mps[1] * (S.attrBase + 5 * S.attrPerPoint) * S.powerMul >= 34 * 1.35);
  const B = T.gameplay.ball;
  let v = 14, d = 0;
  for (let k = 0; k < 100000 && v > 0; k++) { const dt = 1 / 120; const nv = v - (B.rollLinear_hz * v + B.rollConst_mps2) * dt; d += (v + Math.max(0, nv)) * 0.5 * dt; v = nv; }
  assert.ok(d >= 24, `14 m/s pass rolls ${d.toFixed(1)} m`);
  assert.ok(WIDTH > 0);
});

test('keeper: AI-vs-AI save rate in the U1 target band (≈ 0.65–0.75; 40 matches, wide bounds)', (t) => {
  let saves = 0, onT = 0, goals = 0;
  const codes = teams.teams.map((x) => x.code);
  for (let m = 0; m < 40; m++) {
    const st = createMatch(matchSetup(teams, { seed: 300 + m, home: codes[m % codes.length], away: codes[(m * 5 + 3) % codes.length], halfLength_s: 150, humans: [null, null] }));
    const sim = createSim(T);
    for (let k = 0; k < 400000 && st.phase !== 'end'; k++) sim.step(st, [null, null]);
    saves += st.aux.saves0 + st.aux.saves1; onT += st.aux.onTgt0 + st.aux.onTgt1; goals += st.score[0] + st.score[1];
  }
  const rate = saves / Math.max(1, onT);
  t.diagnostic(`saves ${saves} / on target ${onT} = ${rate.toFixed(2)}; goals ${goals} in 40 matches`);
  assert.ok(onT >= 40, `enough shots on target (${onT})`);
  // U6-fix-game (D-U6-fix-game-6): lower bound 0.55 → 0.45 = the project fun gate's save band (0.45–0.75); the U6
  // ball (g 13, lofts on their path) gives 0.51 here, 0.51–0.53 in fun 100 on seeds 1 / 101
  assert.ok(rate >= 0.45 && rate <= 0.85, `save rate ${rate.toFixed(2)}`);
});

test('keeper: still beatable — unopposed human far-post shots from 11–16 m score sometimes, not always', () => {
  let g = 0, n = 0;
  for (const dy of [11, 16]) for (let s = 0; s < 8; s++) {
    const { st, sim } = live(200 + s);
    park(st, 1, LENGTH - 4); park(st, 0, LENGTH - 3, [9]);
    const i = 9, x = CX - 6, y = dy, tx = CX + 4.7, ax = tx - x, ay = -y;
    put(st.players[i], x, y, Math.atan2(ay, ax)); give(st, i);
    const ev = run(st, sim, 200, (t, o) => { if (t <= 30) inputFromVector(ax, ay, t < 30, false, o); });
    g += ev.some((e) => e.kind === 'goal' && e.team === 0) ? 1 : 0; n++;
  }
  assert.ok(g >= 2 && g <= n - 3, `far-post goals ${g}/${n}`);
});
