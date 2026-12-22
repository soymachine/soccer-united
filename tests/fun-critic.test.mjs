// B2 fun critic — gameplay regression guards + open fun defects as `todo`.
// Passing guards fail the suite if they regress; `todo` tests document the
// defects found by tools/qa/fun-critic.mjs (numbers in docs/tracking/rounds/B2/
// fun-critic.json) and start passing once fixed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { createMatch, inputFromVector, createInput } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { award } from '../src/game/rules.js';
import { matchSetup } from '../src/game/teams.js';
import { CX, WIDTH, LENGTH } from '../src/game/pitch.js';
import { attackGoalY } from '../src/game/common.js';

const { T, teams } = loadData();
const UP = -Math.PI / 2;
const KEEPERS = ['FRA', 'BRA', 'ITA', 'SCO', 'NGA', 'USA', 'ARG', 'DEN'];

function live(seed, o = {}) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null], ...o })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function give(st, i) {
  const p = st.players[i], b = st.ball;
  b.owner = i; b.flags = 0; b.x = p.x + Math.cos(p.face) * 0.4; b.y = p.y + Math.sin(p.face) * 0.4; // lint-allow: test
  b.z = 0; b.vx = 0; b.vy = 0; b.vz = 0; b.lastTouch = i; b.lastTeam = p.team; b.spin = 0;
  st.aux.kickId = -1; st.aux.noOwnT = 0;
}
function run(st, sim, n, fn) {
  const evs = [], inp = [createInput(), null];
  for (let t = 0; t < n; t++) {
    inp[0].fire = false; inp[0].fire2 = false; inp[0].mag = 0;
    fn?.(t, inp[0]);
    for (const e of sim.step(st, inp)) evs.push({ ...e, t });
    if (evs.some((e) => e.kind === 'goal')) break;
  }
  return evs;
}

// ---------------------------------------------------------------------------
// Guards (pass today)
// ---------------------------------------------------------------------------
test('guard: tap pass / hold shot fire on the release tick (0 ticks release→kick)', () => {
  // U1 (D-U1-5): a held kick 70 m out is a strong pass; within shotRange_m aimed at goal, a shot.
  // U9 (D-U9-1): FIRE is a pass on the press tick (hold 0 here = kick on the first tick held);
  // the held drive / shot is the SHOOT bar, released on the release tick as before
  for (const [hold, type, y, sh] of [[0, 'pass', 70, false], [24, 'pass', 70, true], [24, 'shot', 25, true]]) {
    const { st, sim } = live(3);
    for (let k = 1; k < 11; k++) put(st.players[11 + k], 2 + k, 5);
    const i = st.ctrlOf[0];
    put(st.players[i], CX, y, UP); put(st.players[7], CX + 1, y - 15); give(st, i);
    const ev = run(st, sim, 40, (t, o) => inputFromVector(0, -1, !sh && t < 2, false, o, sh && t < hold));
    const k = ev.find((e) => e.kind === 'kick' && e.by === i);
    assert.ok(k, `kick for hold ${hold}`);
    assert.equal(k.type, type);
    assert.equal(k.t - hold, 0, `release→kick ${k.t - hold} ticks`);
  }
});

// U10 (ai/approach.js): the taker now RUNS to the ball (no placement) and the kick waits for him and
// the fixed players; from the kick-off layout used here he can be ~45 m away. Bound: the approach
// guard setPiece.takerMax_s (7 s) + the idle human's controls.autoTakeAfter_s (4 s) + 1 s (was 5 s)
test('guard: every restart resolves within 12 s with an idle human and with no humans (U10: taker runs in)', () => {
  for (const humans of [undefined, [null, null]]) {
    for (const [kind, team, x, y] of [['throw', 0, 0, 40], ['corner', 1, WIDTH, LENGTH], ['goalkick', 0, CX - 9, LENGTH - 5.5], ['freekick', 1, CX, LENGTH - 30], ['penalty', 0, CX, 11]]) {
      const { st, sim } = live(7, humans ? { humans } : {});
      award(sim, st, kind, team, x, y);
      let n = 0;
      while (st.phase === kind && n < 720) { sim.step(st, [createInput(), null]); n++; }
      assert.notEqual(st.phase, kind, `${kind} t${team} still waiting after ${n} ticks`);
    }
  }
});

// ---------------------------------------------------------------------------
// Former open defects (todo until B2-fix-game)
// ---------------------------------------------------------------------------
function penalty(seed, sx) {
  const { st, sim } = live(seed, { away: KEEPERS[seed % 8] });
  award(sim, st, 'penalty', 0, CX, 11);
  const ev = run(st, sim, 400, (t, o) => { if (st.phase === 'penalty' && st.phaseT > 0.4) inputFromVector(sx, -1, st.phaseT < 0.7, false, o); });
  return ev.some((e) => e.kind === 'goal' && e.team === 0);
}
test('fixed: a human penalty into the corner is not a sure goal (was 40/40; B2-fix-game: keeper 0 consumed the dive guess)', () => {
  let g = 0; for (let s = 1; s <= 20; s++) g += penalty(s, 0.45) ? 1 : 0;
  assert.ok(g <= 17, `corner penalties scored ${g}/20`);
});

function shot(seed, x, dy, hold, tx, settle = 0) {
  const { st, sim } = live(seed, { away: KEEPERS[seed % 8] });
  for (let k = 1; k < 11; k++) put(st.players[11 + k], 2 + k, 100);
  const i = st.ctrlOf[0], gy = attackGoalY(0, st.half), y = gy + dy, ax = tx - x, ay = gy - y;
  put(st.players[i], x, y, Math.atan2(ay, ax)); give(st, i); // lint-allow: test
  // U9 (D-U9-1): the held shot is the SHOOT bar (FIRE is a pass on the press)
  // U10: `settle` idle ticks first (carrier stands on the ball) so the keeper is in position
  const ev = run(st, sim, 240 + settle, (t, o) => { t -= settle; if (t >= 0 && t <= hold) inputFromVector(ax, ay, false, false, o, t < hold); });
  return ev.some((e) => e.kind === 'goal' && e.team === 0);
}
// U65: the goal is 20 % wider: from 11 m a full-power corner shot is a goal nearly always; the check moved to 14 m
test('fixed: 1-v-1 from 14 m, far-corner aim, scores sometimes but not always (x 28, was 0/10)', () => {
  let g = 0; for (let s = 0; s < 10; s++) g += shot(100 + s, CX - 6, 14, 19, CX + 4.7) ? 1 : 0;   // U22 (D-U22-C1): hold 19 of the 24-tick shot bar = the old 26 of 33 (f 0.79)
  assert.ok(g >= 2 && g <= 9, `goals ${g}/10`);
});
// U10 (D-U10-1): the carrier no longer slows while charging and the bar is 0.55 s, so with the
// teleported set-up the shot left before the keeper had moved off the centre (10/10, keeper still
// at x CX-0.8 when the ball passed). After 20 settle ticks the keeper covers the near post:
// 6/10 now (0/10 with the U9 24–32 m/s shots and 0.9 s bar).
test('fixed: the same near-post shot from 8 m wide is not a sure goal (x 22, was 10/10; U10: keeper settled first)', () => {
  let g = 0; for (let s = 0; s < 10; s++) g += shot(100 + s, CX - 12, 8, 16, CX - 4.7, 20) ? 1 : 0;
  // U57 (owner: +35 % shot power, kicks.shot.powerMul): 6/10 → 9/10 (8/10 was the gate); still not a sure goal
  assert.ok(g <= 9, `goals ${g}/10`);
});

test('fixed: a side slide that reaches the ball is mostly fair (foul rate ≤ 40 %, was 34/40 = 85 %)', () => {
  let fouls = 0, slides = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const { st, sim } = live(seed); st.aux.ref = 1;
    for (let k = 1; k < 11; k++) put(st.players[11 + k], 2 + k * 0.8, 5);
    const i = st.ctrlOf[0], v = 20;
    // Cup round: the controlled player at kick-off is a forward; with the PES-5-era squads forwards have
    // real-level tackling (2–3), which made this mechanic check depend on the roster. Pin a mid value.
    st.players[i].attr.tackling = 5;
    put(st.players[v], CX, 50, Math.PI / 2); give(st, v);
    put(st.players[i], CX + 2.2, 50, Math.PI);
    // U57 (controls.tackleOnB): B without the ball slides at once (was: FIRE held past tapNoBall_ticks)
    let slid = false;
    const ev = run(st, sim, 90, (t, o) => { const b = st.ball, p = st.players[i]; if (p.act === 'slide') slid = true; inputFromVector(b.x - p.x, b.y - p.y, false, t === 1, o); });
    if (slid) slides++;
    if (ev.some((e) => e.kind === 'foul')) fouls++;
  }
  assert.ok(slides >= 15, `slides ${slides}/20`);
  assert.ok(fouls <= 8, `fouls ${fouls}/20`);
});
