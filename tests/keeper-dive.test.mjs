// KEEPER-DIVE (D-KD-1..3): the CPU keeper predicts the ball's path with the sim's own ball
// integrator and dives to where it crosses his line, parallel to the goal line.
//   - the predicted crossing (goal line and his depth line: x, z, t) matches the real sim
//     across shot types (low / driven / high / curled / bouncing / slow roller)
//   - a dive at a shot into the corner runs parallel to the goal line, toward the crossing
//   - a shot straight at him: no dive; a shot clearly wide: no dive
//   - determinism: the same shot twice → the same dive and the same state hash
//   - a statistical check on the keeper probe (tools/qa/keeper-dive-probe.mjs)
import test from 'node:test';
import assert from 'node:assert/strict';
import { hashState } from '../src/game/state.js';
import { keeperPrediction } from '../src/game/ai/keeper.js';
import { CX, GOAL } from '../src/game/pitch.js';
import { loadAll } from '../tools/qa/fun.mjs';
import { buildShots, solveLaunch, setupShot, runShot, analyse, summarize } from '../tools/qa/keeper-dive-probe.mjs';
import { createSim } from '../src/game/sim.js';

const { T, teams } = loadAll();
// U54 (D-U54-2): the staged keeper scenes keep the pre-U54 CPU pace: a sprinting chaser / runner reaches the
// loose / through ball first (no keeper claim, a touch on the bouncing shot) and changes the scene under test
T.ai.roles.turbo = { chase_m: 0, run_m: 0, carryFree_m: 0 };
// U57: likewise the pre-U57 shot power (kicks.shot.powerMul): the probe kicks at fixed speeds, but the shooter's
// follow-up on a rebound was 35 % faster and changed three probe scenes (24 → 23 dives)
T.gameplay.kicks.shot.powerMul = 1; T.gameplay.kicks.header.powerMul = 1;
// U89: and the pre-U89 pace and shot power (the shooter follows his own shot in)
Object.assign(T.gameplay.player, { topSpeed_mps: 11.05, speedAttrBase: 0.85, speedAttrPerPoint: 0.03, withBallMul: 0.92 }); Object.assign(T.gameplay.kicks.shot, { attrBase: 0.8, attrPerPoint: 0.04 });
const BP = createSim(T).BP;
const GK = 11;

/** A shot case: from (CX + sx, d) to the goal line at (CX + tx, tz), horizontal speed v, spin. */
function shot(id, d, sx, tx, tz, v, spin = 0, keeping = 6) {
  return { id, kind: 'on', from: [CX + sx, d], to: [CX + tx, 0, tz], v, spin, keeping };
}

/** Keeper's prediction at the kick (the state runShot starts from), for the solved launch. */
function predictAtKick(c, vel) {
  const { st, sim } = setupShot(T, teams, c, true);
  const b = st.ball;
  b.owner = -1; b.flags = 0; b.x = c.from[0]; b.y = c.from[1]; b.z = 0;
  b.vx = vel[0]; b.vy = vel[1]; b.vz = vel[2]; b.spin = c.spin; b.at.t = 1e9;
  return { pred: keeperPrediction(sim, st, GK), gkY: st.players[GK].y };
}

test('predicted crossing matches the real sim (goal line and keeper line) across shot types', () => {
  const cases = [
    shot(1, 18, 0, 3.5, 0.3, 30),             // low driven
    shot(2, 22, -8, -3.8, 1.6, 26),           // rising, from the left
    shot(3, 25, 10, 2, 2.2, 24, 0.9),         // high, curled
    shot(4, 20, -6, -4, 0.5, 28, -1),         // curled the other way
    shot(5, 12, 4, -2.5, 1.0, 32, 0.5),       // close, hard
    shot(6, 28, 3, 1, 0.8, 21, 0.3),          // long, slower (drag matters)
  ];
  // a bouncing ball: lofted short of the keeper (vz 6 at 16 m/s from 24 m) and a slow roller
  const extra = [
    { c: shot(7, 24, 2, 0, 0, 16), vel: [0, -16, 6] },
    { c: shot(8, 15, -3, 0, 0, 13), vel: [3 * 13 / 15, -13 * Math.sqrt(1 - (3 / 15) ** 2), 0] },
  ];
  const all = cases.map((c) => ({ c, vel: solveLaunch(BP, c) })).concat(extra);
  for (const { c, vel } of all) {
    const { pred, gkY } = predictAtKick(c, vel);
    const real = runShot(T, teams, c, false, vel, gkY);
    assert.ok(real.goalT != null && pred.goalT > 0, `case ${c.id}: crosses the goal line (real ${real.goalT}, pred ${pred.goalT})`);
    assert.ok(Math.abs(pred.goalX - real.goalX) < 0.08, `case ${c.id}: goal-line x pred ${pred.goalX.toFixed(3)} real ${real.goalX.toFixed(3)}`);
    assert.ok(Math.abs(pred.goalZ - real.goalZ) < 0.08, `case ${c.id}: goal-line z pred ${pred.goalZ.toFixed(3)} real ${real.goalZ.toFixed(3)}`);
    assert.ok(Math.abs(pred.goalT - real.goalT) < 1 / 60 + 0.01, `case ${c.id}: goal-line t pred ${pred.goalT.toFixed(3)} real ${real.goalT.toFixed(3)}`);
    assert.ok(pred.lineT > 0 && real.lineT != null, `case ${c.id}: crosses the keeper's line`);
    assert.ok(Math.abs(pred.lineX - real.lineX) < 0.08 && Math.abs(pred.lineZ - real.lineZ) < 0.08, `case ${c.id}: keeper-line x/z pred ${pred.lineX.toFixed(2)},${pred.lineZ.toFixed(2)} real ${real.lineX.toFixed(2)},${real.lineZ.toFixed(2)}`);
  }
});

test('a dive at a corner shot is parallel to the goal line, toward where the ball crosses', () => {
  const hw = GOAL.halfWidth;
  let dives = 0, sumAng = 0;
  const cases = [];
  // hard (32 m/s) from 11–17 m: too quick to walk across, so he has to dive
  for (const [d, sx] of [[14, 0], [16, -5], [15, 6], [12, -8], [17, 3], [13, 9]]) for (const side of [-1, 1]) cases.push(shot(100 + cases.length, d, sx, side * (hw - 0.8), 0.4, 32));
  for (const c of cases) {
    const vel = solveLaunch(BP, c);
    const w = runShot(T, teams, c, true, vel);
    if (!w.dive) continue;
    dives++;
    const ang = w.dive.dir, toLine = Math.atan2(Math.abs(Math.sin(ang)), Math.abs(Math.cos(ang))) * 180 / Math.PI;
    sumAng += toLine;
    // a close shot can need a slightly forward attack of the ball; nothing steep
    assert.ok(toLine <= 40, `case ${c.id}: dive ${(ang * 180 / Math.PI).toFixed(0)}° is ${toLine.toFixed(0)}° off the goal line`);
    const n = runShot(T, teams, c, false, vel, w.gk0[1]);
    assert.equal(Math.sign(Math.cos(ang)), Math.sign(n.lineX - w.dive.x), `case ${c.id}: dives toward the crossing (${n.lineX.toFixed(2)} vs keeper ${w.dive.x.toFixed(2)})`);
  }
  assert.ok(dives >= 6, `${dives} dives out of ${cases.length} corner shots`);
  assert.ok(sumAng / dives <= 20, `mean dive ${(sumAng / dives).toFixed(1)}° off the goal line`);
});

test('no dive at a shot straight at him; no dive at a shot clearly wide', () => {
  for (const [k, [d, sx, v, tz]] of [[18, 0, 28, 0.6], [22, -5, 30, 1.2], [14, 7.2, 26, 0.3], [26, 2, 32, 1.5]].entries()) {
    // aim at where the keeper stands at the kick (± 0.3 m): solve twice (his spot depends on the shooter)
    const c = shot(200 + k, d, sx, 0, tz, v);
    const { st } = setupShot(T, teams, c, true);
    c.to[0] = st.players[GK].x + (k % 2 ? 0.3 : -0.3);
    const w = runShot(T, teams, c, true, solveLaunch(BP, c));
    assert.equal(w.dive, null, `straight shot ${c.id}: dived ${JSON.stringify(w.dive)}`);
  }
  const hw = GOAL.halfWidth;
  for (const [k, [d, sx, off]] of [[16, 0, 2], [20, -8, 2.5], [24, 6, 3], [12, 3, 2]].entries()) for (const side of [-1, 1]) {
    const c = shot(300 + k * 2 + (side > 0), d, sx, side * (hw + off), 0.6, 27);
    const vel = solveLaunch(BP, c);
    const { pred } = predictAtKick(c, vel);
    assert.ok(Math.abs(pred.goalX - CX) > hw + 1, `wide ${c.id}: predicted ${pred.goalX.toFixed(2)}`);
    const w = runShot(T, teams, c, true, vel);
    assert.equal(w.dive, null, `wide shot ${c.id}: dived`);
  }
});

test('determinism: the same shot gives the same dive and state hash', () => {
  const c = shot(400, 19, -7, 4, 0.5, 29, 0.6, 7);
  const vel = solveLaunch(BP, c);
  const run = () => {
    const { st, sim } = setupShot(T, teams, c, true);
    const b = st.ball;
    b.owner = -1; b.flags = 0; b.x = c.from[0]; b.y = c.from[1]; b.z = 0;
    b.vx = vel[0]; b.vy = vel[1]; b.vz = vel[2]; b.spin = c.spin; b.at.t = 1e9;
    st.aux.kickT = 0;
    let dive = null;
    for (let t = 0; t < 90; t++) { sim.step(st, [null, null]); if (!dive && st.players[GK].act === 'dive') dive = [t, st.players[GK].actDir]; }
    return { dive, h: hashState(st) };
  };
  const a = run(), b = run();
  assert.ok(a.dive, 'he dives at this shot');
  assert.deepEqual(a, b);
});

test('keeper probe: dives run parallel to the line, few reachable shots missed, rating matters', () => {
  const rows = [];
  for (const c of buildShots(240, 3)) {
    const vel = solveLaunch(BP, c);
    const w = runShot(T, teams, c, true, vel), n = runShot(T, teams, c, false, vel, w.gk0[1]);
    rows.push(analyse(T, c, w, n));
  }
  const s = summarize(rows);
  assert.ok(s.dives >= 24, `${s.dives} dives`);   // U13: 25 → 24, three probe shots differ ~1.2 s after the kick when the shooter plays the rebound (old header lunge replaced by headerStep / volley); the keeper's response to the shot is unchanged
  assert.ok(s.diveAngleToLine_deg <= 10, `mean dive angle to the goal line ${s.diveAngleToLine_deg}° (was ~27° before KEEPER-DIVE)`);
  assert.ok(s.divesOver30deg <= Math.max(1, Math.round(0.03 * s.dives)), `${s.divesOver30deg} dives > 30° off the line`);
  assert.ok(s.missedReachable <= Math.round(0.05 * s.reachable), `${s.missedReachable} of ${s.reachable} reachable shots missed by position`);
  assert.ok(s.wideOverDived <= 2, `${s.wideOverDived} dives at wide / over shots`);
  assert.ok(s.saveOnTarget > 0.5 && s.saveOnTarget < 0.86,   /* U74: a better keeper (was 0.8) */ `on-target save rate ${s.saveOnTarget}`);
});
