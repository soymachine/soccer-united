// u57-game.test.mjs — owner round U57 ("merge a main y estos otros cambios"):
//   1 ball out: the 'out' phase (the ball rolls on, players move) for match.outRun_s, then the restart; the boards
//   2 a team-mate's ground pass is cushioned (dribble.trapGround_mps)
//   3 offside replay (game/director.js): the pass tick found, frozen hold, the frame both players need
//   4 free kick-off: SHOOT / Y / B at a kick-off (controls.freeKickoff)
//   5 B without the ball = slide tackle, X never slides (controls.tackleOnB); 7 FIRE switches on the press
//   6 free-kick set-up near the box (ai.setPieces fkMark / fkBox / fkZone, match.fkSetupWait_s)
//   8 radar colours fixed (hud.RADAR_RGB)   9 +35 % power (kicks.*.powerMul, loftPass.freeKickMul; not penalties)
// SIMULATION keeps its calibration (simulation.overlay: multipliers 1, outRun_s 0, no fkBox / fkZone, no fk wait).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMatch, createInput, inputFromVector, hashState, clone, PHASES } from '../src/game/state.js';
import { createSim, simTuning } from '../src/game/sim.js';
import { award } from '../src/game/rules.js';
import { kick } from '../src/game/actions.js';
import { encodeSnapshot, decodeSnapshot, snapshotQuantize } from '../src/net/codec.js';
import { createDirector } from '../src/game/director.js';
import { RADAR_RGB } from '../src/game/hud.js';
import * as P from '../src/game/pitch.js';
import { CX, CY, WIDTH, LENGTH, attackedEnd, SX, SY } from '../src/game/pitch.js';
import { attackGoalY } from '../src/game/common.js';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';

P.setProfile('default');
const D = loadData();
const SET = (o = {}) => matchSetup(D.teams, { seed: 5, home: 'ENG', away: 'FRA', halfLength_s: 150, humans: [null, null], ...o });

function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
/** Open play at once (the kick-off skipped), everybody standing. */
function openPlay(T = D.T, o = {}) {
  const st = createMatch(SET(o)), sim = createSim(T);
  sim.step(st, [null, null]);
  st.phase = 'play'; st.phaseT = 0; st.restart = null;
  for (const p of st.players) { p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0; }
  return { st, sim };
}
function loose(st, x, y, vx, vy, team) {
  const b = st.ball;
  b.owner = -1; b.flags = 0; b.x = x; b.y = y; b.z = 0; b.vx = vx; b.vy = vy; b.vz = 0; b.spin = 0;
  b.lastTouch = team * 11 + 5; b.lastTeam = team; st.aux.kickId = -1;
}
function give(st, i) { const b = st.ball, p = st.players[i]; b.owner = i; b.flags = 0; b.x = p.x; b.y = p.y; b.z = 0; b.vx = b.vy = b.vz = 0; b.lastTouch = i; b.lastTeam = p.team; }

// ---------------------------------------------------------------------------
// 1. ball out: the run-on
// ---------------------------------------------------------------------------
test('ball out: phase out (clock runs, ball rolls, players move) for outRun_s, then the throw-in for the right team', () => {
  const M = D.T.gameplay.match;
  assert.equal(M.outRun_s, 3);
  assert.ok(PHASES.includes('out') && PHASES.length <= 16, 'appended phase, fits the 4-bit codec field');
  const { st, sim } = openPlay();
  loose(st, WIDTH - 0.5, 60, 14, -3, 0);
  let outAt = -1, c0 = 0, moved = 0, maxBeyond = 0;
  const before = st.players.map((p) => [p.x, p.y]);
  for (let k = 0; k < 400 && st.phase !== 'throw'; k++) {
    sim.step(st, [null, null]);
    if (st.phase === 'out' && outAt < 0) { outAt = st.tick; c0 = st.clock; }
    if (st.phase === 'out') maxBeyond = Math.max(maxBeyond, st.ball.x - WIDTH);
  }
  assert.ok(outAt > 0, 'the out phase ran');
  assert.equal(st.phase, 'throw');
  assert.equal(st.restart.team, 1, 'throw-in to the other team');
  const dur = (st.tick - outAt) / 60;
  assert.ok(Math.abs(dur - M.outRun_s) < 0.05, `out phase ${dur.toFixed(2)} s`);
  for (let i = 0; i < 22; i++) moved = Math.max(moved, Math.hypot(st.players[i].x - before[i][0], st.players[i].y - before[i][1]));
  assert.ok(moved > 3, `players kept moving (max ${moved.toFixed(1)} m)`);
  assert.ok(st.clock - c0 > M.outRun_s - 0.1, 'the clock runs during the run-on');
  assert.ok(maxBeyond > 0.5 && maxBeyond <= M.outBoard_m[0] + 1e-9, `the ball rolled on and stopped at the boards (${maxBeyond.toFixed(2)} m out)`);
});

test('ball out: a goal kick / corner too; SIMULATION (outRun_s 0) and a 0 value restart at once; deterministic, clone mid-run-on', () => {
  for (const [x, y, vx, vy, kind] of [[15, 1, 0, -12, 'goalkick'], [CX + 21, LENGTH - 1, 0, 12, 'corner']]) {
    const { st, sim } = openPlay();
    loose(st, x, y, vx, vy, 0);
    for (let k = 0; k < 400 && st.phase !== kind; k++) sim.step(st, [null, null]);
    assert.equal(st.phase, kind);
  }
  const S = simTuning(D.T);
  assert.equal(S.gameplay.match.outRun_s, 0, 'SIMULATION keeps the immediate restart');
  const T0 = loadData().T; T0.gameplay.match.outRun_s = 0;
  const z = openPlay(T0);
  loose(z.st, WIDTH - 0.5, 60, 14, 0, 0);
  for (let k = 0; k < 30 && z.st.phase === 'play'; k++) z.sim.step(z.st, [null, null]);
  assert.equal(z.st.phase, 'throw', 'outRun_s 0: straight to the throw-in (U56)');
  // clone in the middle of the run-on → same hashes
  const { st, sim } = openPlay();
  loose(st, WIDTH - 0.5, 60, 14, 0, 0);
  for (let k = 0; k < 400 && st.phase !== 'out'; k++) sim.step(st, [null, null]);
  for (let k = 0; k < 60; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'out');
  const c = clone(st), s2 = createSim(D.T);
  for (let k = 0; k < 400; k++) { sim.step(st, [null, null]); s2.step(c, [null, null]); assert.equal(hashState(c), hashState(st), `tick ${k}`); }
});

test('ball out: the snapshot carries the pending kind during the run-on (player 21 spare bits)', () => {
  for (const kind of ['throw', 'goalkick', 'corner']) {
    const { st } = openPlay();
    st.phase = 'out'; st.restart = { kind, team: 1, x: 0, y: 60, takerId: -1 };
    const q = snapshotQuantize(clone(st)), d = createMatch(SET());
    decodeSnapshot(encodeSnapshot(q, null, 1), d, 1);
    assert.equal(d.phase, 'out'); assert.equal(d.restart.kind, kind); assert.equal(d.restart.team, 1);
  }
});

// ---------------------------------------------------------------------------
// 2. ground-pass cushion
// ---------------------------------------------------------------------------
function groundPass(trap, v) {
  const T = loadData().T; T.gameplay.dribble.trapGround_mps = trap;
  const { st, sim } = openPlay(T);
  for (let i = 0; i < 22; i++) if (i !== 0 && i !== 11) put(st.players[i], 4 + (i % 11) * 2, i < 11 ? LENGTH - 6 : 6);
  const a = 5, r = 7;
  put(st.players[a], CX, CY + 12, -Math.PI / 2); put(st.players[r], CX, CY - 8, Math.PI / 2);
  give(st, a);
  kick(sim, st, a, 0, -v, 0, 'pass', 0.5);
  st.aux.passTo = r;
  put(st.players[a], 4, LENGTH - 20);
  let first = -1, vAt = 0;
  for (let k = 0; k < 120; k++) {
    const b = st.ball, q = st.players[r], v0 = Math.hypot(b.vx, b.vy);
    sim.step(st, [null, null]);
    if (first < 0 && Math.hypot(b.x - q.x, b.y - q.y) < 1.2) { first = k; vAt = v0; }
    if (st.ball.owner === r) return { got: first >= 0 && k <= first + 2, v: +vAt.toFixed(1), first, k };   // at the first reach, not a re-collect
    if (first >= 0 && k > first + 2) break;
  }
  return { got: false, v: +vAt.toFixed(1), first };
}
test('ground pass: a firm team-mate ground pass is controlled at the first reach (trapGround_mps 9); without it, it bounces off', () => {
  assert.equal(D.T.gameplay.dribble.trapGround_mps, 9);
  const on = groundPass(9, 27), off = groundPass(0, 27);
  assert.ok(on.first >= 0 && off.first >= 0, 'the ball reached him');
  assert.ok(on.got, `cushioned: controlled (${JSON.stringify(on)})`);
  assert.ok(!off.got, `without the cushion the same pass is not controlled (${JSON.stringify(off)})`);
});

// ---------------------------------------------------------------------------
// 5 / 7. controls: B = slide, X never slides, FIRE switches on the press
// ---------------------------------------------------------------------------
function noBallScene(T = D.T) {
  const { st, sim } = openPlay(T, { humans: [{ team: 0 }, null] });
  st.ctrlOf[0] = 5; for (const p of st.players) p.ctrl = -1; st.players[5].ctrl = 0; st.ctl[0].switchT = 9;
  put(st.players[5], CX - 1.2, CY + 1.2, -Math.PI / 2);
  put(st.players[7], CX + 7, CY - 2);
  put(st.players[14], CX, CY, Math.PI / 2); give(st, 14);
  return { st, sim };
}
const press = (fn) => { const a = createInput(); fn(a); return [a, null]; };
test('controls: B without the ball slides on the press; X (ball on the ground) never slides; FIRE switches on the press tick', () => {
  const C = D.T.gameplay.controls;
  assert.equal(C.tackleOnB, true); assert.equal(C.instantSwitch, true);
  let { st, sim } = noBallScene();
  sim.step(st, press((a) => { a.fire2 = true; }));
  assert.equal(st.players[5].act, 'slide', 'B → slide at once');
  assert.equal(st.ctrlOf[0], 5, 'B does not switch');
  ({ st, sim } = noBallScene());
  for (let t = 0; t < 30; t++) sim.step(st, press((a) => { a.shoot = true; }));
  assert.notEqual(st.players[5].act, 'slide', 'X held: no slide');
  ({ st, sim } = noBallScene());
  sim.step(st, press((a) => { a.fire = true; }));
  assert.notEqual(st.ctrlOf[0], 5, 'FIRE: switched on the press tick (no release needed)');
  const to = st.ctrlOf[0];
  for (let t = 0; t < 20; t++) sim.step(st, press((a) => { a.fire = true; }));
  assert.equal(st.ctrlOf[0], to, 'held FIRE: one switch, no slide');
  assert.notEqual(st.players[to].act, 'slide');
  // LB / RB (B + Y) still switch
  ({ st, sim } = noBallScene());
  sim.step(st, press((a) => { a.fire2 = true; a.thru = true; }));
  assert.notEqual(st.ctrlOf[0], 5, 'LB / RB switch');
  assert.notEqual(st.players[5].act, 'slide');
  // a ball in the air within reach: X heads it
  ({ st, sim } = noBallScene());
  const b = st.ball, p = st.players[5];
  b.owner = -1; b.x = p.x + 1; b.y = p.y; b.z = 1.2; b.vx = -2; b.vy = 0; b.vz = 0;
  sim.step(st, press((a) => { a.shoot = true; }));
  assert.equal(p.act, 'header', 'X on a ball in the air = header');
});

test('controls: tackleOnB false restores the U4 scheme (tap FIRE switches on release, hold slides)', () => {
  const T = loadData().T; T.gameplay.controls.tackleOnB = false;
  const { st, sim } = noBallScene(T);
  const TAP = T.gameplay.controls.tapNoBall_ticks;
  for (let t = 0; t <= TAP; t++) sim.step(st, press((a) => { a.fire = true; }));
  assert.equal(st.players[5].act, 'slide');
});

// ---------------------------------------------------------------------------
// 4. free kick-off
// ---------------------------------------------------------------------------
function kickoffScene() {
  const st = createMatch(SET({ humans: [{ team: 0 }, null] })), sim = createSim(D.T);
  for (let k = 0; k < 600 && !(st.phase === 'kickoff' && st.restart && st.restart.team === 0 && st.ctrlOf[0] === st.restart.takerId); k++) {
    sim.step(st, [createInput(), null]);
    if (st.phase === 'kickoff' && st.restart && st.restart.team === 1) { award(sim, st, 'kickoff', 0, CX, CY); }
  }
  assert.equal(st.phase, 'kickoff'); assert.equal(st.ctrlOf[0], st.restart.takerId);
  return { st, sim, i: st.restart.takerId };
}
function takeKickoff(fn, ticks) {
  const { st, sim, i } = kickoffScene();
  const gy = attackGoalY(0, st.half), up = gy < CY ? -1 : 1;
  const ev = [];
  for (let t = 0; t < 90 && st.phase === 'kickoff'; t++) {
    const a = createInput(); inputFromVector(0, up, false, false, a); if (t < ticks) fn(a);
    for (const e of sim.step(st, [a, null])) ev.push(e);
  }
  for (let t = 0; t < 3; t++) for (const e of sim.step(st, [createInput(), null])) ev.push(e);
  return { k: ev.find((e) => e.kind === 'kick' && e.by === i), st };
}
test('free kick-off: SHOOT shoots, Y plays a through ball, B a lofted ball (controls.freeKickoff)', () => {
  assert.equal(D.T.gameplay.controls.freeKickoff, true);
  const sh = takeKickoff((a) => { a.shoot = true; }, 20);
  assert.ok(sh.k, 'kicked'); assert.equal(sh.k.type, 'shot', `SHOOT at a kick-off: ${sh.k.type}`);
  const th = takeKickoff((a) => { a.thru = true; }, 25);
  assert.ok(th.k, 'Y kicked');
  const lo = takeKickoff((a) => { a.fire2 = true; }, 25);
  assert.ok(lo.k, 'B kicked');
  assert.ok(lo.st.ball.z > 0.3 || lo.st.ball.vz !== 0 || lo.k.type !== th.k.type, `B is lofted (${lo.k.type}, z ${lo.st.ball.z.toFixed(2)})`);
});

// ---------------------------------------------------------------------------
// 9. power
// ---------------------------------------------------------------------------
test('power: shots / headers / through balls ×1.35, lofted free kicks ×1.35; penalties and SIMULATION unchanged', async () => {
  const K = D.T.gameplay.kicks;
  assert.equal(K.shot.powerMul, 1.72); assert.equal(K.header.powerMul, 1.35); assert.equal(K.thruPass.powerMul, 1.35); assert.equal(K.loftPass.freeKickMul, 1.35);
  const SK = simTuning(D.T).gameplay.kicks;
  assert.deepEqual([SK.shot.powerMul, SK.header.powerMul, SK.thruPass.powerMul, SK.loftPass.freeKickMul], [1, 1, 1, 1]);
  const A = await import('../src/game/actions.js');
  const speed = (mul, type) => {
    const T = loadData().T; T.gameplay.kicks.shot.powerMul = mul; T.gameplay.kicks.shot.humanSpread_deg = null; T.gameplay.kicks.shot.top = null;   // U96: topShot has its own test
   
    const { st, sim } = openPlay(T);
    const i = 9; put(st.players[i], CX, 30); give(st, i);
    A.shoot(sim, st, i, -Math.PI / 2, 0.8, type);
    return Math.hypot(st.ball.vx, st.ball.vy);
  };
  const s1 = speed(1, 'shot'), s2 = speed(1.35, 'shot');
  assert.ok(Math.abs(s2 / s1 - 1.35) < 0.02, `shot ${s1.toFixed(1)} → ${s2.toFixed(1)} m/s`);
  const p1 = speed(1, 'penalty'), p2 = speed(1.35, 'penalty');
  assert.ok(Math.abs(p2 - p1) < 1e-9, `penalty unchanged (${p1.toFixed(1)} / ${p2.toFixed(1)})`);
  // the through ball's bar distance follows powerMul (actions.thruPlan)
  const plan = (mul) => {
    const T = loadData().T; T.gameplay.kicks.thruPass.powerMul = mul;
    const { st, sim } = openPlay(T);
    const i = 9; put(st.players[i], CX, CY); give(st, i);
    const pl = A.thruPlan(T, sim.BP, st, i, -Math.PI / 2, 0.4, false);
    return Math.hypot(pl[0] - st.ball.x, pl[1] - st.ball.y);
  };
  const d1 = plan(1), d2 = plan(1.35);
  assert.ok(Math.abs(d2 / d1 - 1.35) < 0.05, `through-ball spot ${d1.toFixed(1)} → ${d2.toFixed(1)} m`);
});

// ---------------------------------------------------------------------------
// 6. free-kick set-up near the box
// ---------------------------------------------------------------------------
function freeKickSetup(T) {
  const { st, sim } = openPlay(T);
  const gy = attackGoalY(0, st.half), into = gy < CY ? 1 : -1, fy = gy + into * 25;
  // play had moved there: the kick-off layout compressed around the free kick (each team's shape, 40 % of its depth)
  for (const p of st.players) if (p.role !== 'GK') p.y = Math.min(LENGTH - 1, Math.max(1, fy + (p.y - CY) * 0.4));
  award(sim, st, 'freekick', 0, CX + 6, fy);
  const wait = st.aux.takeT, end = attackedEnd(0, st.half);
  const inBox = (team) => st.players.filter((p) => p.team === team && p.role !== 'GK' && P.inPenaltyBox(p.x, p.y, end)).length;
  let att = 0, def = 0;
  for (let k = 0; k < 60 * 20 && st.phase === 'freekick'; k++) { att = inBox(0); def = inBox(1); sim.step(st, [null, null]); }   // counted on the last tick before the kick
  return { wait, att, def };
}
test('free kick near the box: attackers attack the box, defenders mark / take zones; the CPU waits fkSetupWait_s more', () => {
  const T0 = loadData().T; T0.gameplay.match.fkSetupWait_s = 0; T0.ai.setPieces.fkBox = null; T0.ai.setPieces.fkZone = null; T0.ai.setPieces.fkMark = undefined;
  const old = freeKickSetup(T0), now = freeKickSetup(D.T);
  assert.ok(now.wait >= old.wait + D.T.gameplay.match.fkSetupWait_s - 1e-9, `CPU take wait ${old.wait.toFixed(2)} → ${now.wait.toFixed(2)} s`);
  assert.ok(now.att >= 3 && now.att > old.att, `attackers in the box ${old.att} → ${now.att}`);
  assert.ok(now.def >= 3, `defenders in the box ${old.def} → ${now.def}`);
  const S = simTuning(D.T);
  assert.equal(S.ai.setPieces.fkBox, null); assert.equal(S.ai.setPieces.fkZone, null); assert.equal(S.gameplay.match.fkSetupWait_s, 0);
});

// ---------------------------------------------------------------------------
// 3. offside replay (director)
// ---------------------------------------------------------------------------
test('offside replay: wait, then from pre_s before the pass, frozen hold_s on the pass, the frame both need', () => {
  const T = D.T, OF = T.camera.replay.offside;
  assert.equal(OF.enabled, true);
  const st0 = createMatch(SET());
  const PASS = 300, CALL = 360, PASSER = 7, BY = 9;
  const states = new Map();
  const at = (t) => {
    if (!states.has(t)) {
      const s = clone(st0); s.tick = t; s.phase = 'play';
      s.aux.offMask = t >= PASS && t <= CALL ? 1 << BY : 0; s.aux.kickId = t >= PASS ? PASSER : -1;
      s.players[PASSER].x = CX - 20; s.players[PASSER].y = CY + 10; s.players[BY].x = CX + 15; s.players[BY].y = CY - 30;
      states.set(t, s);
    }
    return states.get(t);
  };
  let newest = 0;
  const replay = { get oldest() { return Math.max(0, newest - 450); }, get newest() { return newest; }, has: (t) => t >= replay.oldest && t <= newest, stateAt: (t) => (t >= replay.oldest && t <= newest ? at(t) : null), eventsAt: () => [] };
  const noop = () => {};
  const cam = { panToBall: noop, focus: noop, place: noop, spot: noop, pair: noop };
  const dir = createDirector({ T, cam, replay });
  for (let t = 1; t <= CALL + 200 && dir.phase === 'live'; t++) {
    newest = t;
    dir.live(at(t), t === CALL ? [{ kind: 'offside', by: BY, team: 0 }] : []);
  }
  assert.equal(dir.kind, 'offside'); assert.equal(dir.phase, 'rewind');
  assert.equal(newest, CALL + Math.round(OF.wait_s * 60), 'after wait_s');
  assert.equal(dir.win.hold, PASS, 'frozen on the pass tick (first tick of the offMask run)');
  assert.equal(dir.win.start, PASS - Math.round(OF.pre_s * 60));
  assert.equal(dir.win.end, CALL + Math.round(OF.after_s * 60));
  const need = dir.zoomNeed;
  assert.ok(need && Math.abs(need.w - (35 * SX + 2 * OF.margin_px)) < 1e-6 && Math.abs(need.h - (40 * SY + 2 * OF.margin_px)) < 1e-6, `zoom need ${JSON.stringify(need)}`);
  // replay: the view reaches the pass and stays there hold_s with off.hold set
  let frozen = 0, seenHold = false;
  for (let k = 0; k < 2000 && dir.holdSim; k++) {
    dir.held(false);
    if (dir.phase === 'replay' && dir.vTick === PASS && dir.offView?.hold) { frozen++; seenHold = true; }
  }
  assert.ok(seenHold); assert.ok(Math.abs(frozen - Math.round(OF.hold_s * 60)) <= 1, `frozen ${frozen} ticks`);
  assert.equal(dir.phase, 'live');
  // the frame: centred between passer and offside player
  const view = { camPx: [0, 0], frameW: 320, frameH: 256 };
  const d2 = createDirector({ T, cam, replay }); newest = CALL;
  for (let t = CALL; t <= CALL + 200 && d2.phase === 'live'; t++) { newest = t; d2.live(at(t), t === CALL ? [{ kind: 'offside', by: BY, team: 0 }] : []); }
  d2.frameOffside(at(PASS), view, null);
  assert.equal(view.camPx[0], Math.round((CX - 2.5) * SX - 160)); assert.equal(view.camPx[1], Math.round((CY - 10) * SY - 128));
  // online: no offside replay
  const d3 = createDirector({ T, cam, replay, online: true });
  for (let t = CALL; t <= CALL + 200; t++) { newest = t; d3.live(at(t), t === CALL ? [{ kind: 'offside', by: BY, team: 0 }] : []); }
  assert.equal(d3.phase, 'live');
});

// ---------------------------------------------------------------------------
// 8. radar colours
// ---------------------------------------------------------------------------
test('radar: fixed grass / own / rival colours on the 16-step palette grid, own and rival far apart', () => {
  for (const k of ['grass', 'own', 'rival']) for (const c of RADAR_RGB[k]) assert.equal(c % 16, 0, `${k} ${RADAR_RGB[k]}`);
  const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  assert.ok(dist(RADAR_RGB.own, RADAR_RGB.rival) > 200, 'own v rival');
  assert.ok(lum(RADAR_RGB.own) - lum(RADAR_RGB.grass) > 120 && lum(RADAR_RGB.rival) - lum(RADAR_RGB.grass) > 50, 'both stand out on the grass');
});
