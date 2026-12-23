// U11 keeper (D-U11-1..3, owner round 11):
//   - the CPU keeper claims a loose / through ball he reaches first inside his box and rushes /
//     smothers a carrier in it (1v1 probe scenarios, before vs after)
//   - low shots straight at him are saved (closest-approach judging, keeper-dive-probe --straight)
//   - the KEEPER input bit selects the human team's keeper; pressing it again gives the outfield back
//   - a human keeper's A dive is LOW (catches 0..lowDiveZ_m), B is MID (midDiveZ_m); no AI dive for him
//   - determinism (same tape → same hash, clone mid-way) and the codec round trips (input bit, FULL ctl)
//   - bindings (V / K), the touch G button, the DEBUG 'KEEPER BOX' page
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import {
  createMatch, inputFromVector, createInput, encodeInput, decodeInput, hashState, clone, INPUT_FRAME, BUTTONS2,
} from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX, LENGTH, PENALTY_BOX } from '../src/game/pitch.js';
import { encodeFull, decodeFull, INPUT_BYTES } from '../src/net/codec.js';
import { DEFAULT_BINDINGS, KEY_ACTIONS } from '../src/engine/input/index.js';
import { computeTouchLayout } from '../src/engine/input/touch.js';
import { DEBUG_PAGES } from '../src/game/debug-tune.js';
import { buildCases, runCase, summarize as sum1v1 } from '../tools/qa/keeper-1v1-probe.mjs';
import { buildStraight, aimStraight, solveLaunch, runShot, analyse } from '../tools/qa/keeper-dive-probe.mjs';

const { T, teams } = loadData();
// U54 (D-U54-2): the staged keeper scenes keep the pre-U54 CPU pace: a sprinting chaser / runner reaches the
// loose / through ball first (no keeper claim, a touch on the bouncing shot) and changes the scene under test
T.ai.roles.turbo = { chase_m: 0, run_m: 0, carryFree_m: 0 };
T.gameplay.duel = null; T.ai.roles.second = null;   // U92: nor the duels (a directed first touch changes who gets to the ball)
const K = T.gameplay.keeper;
/** T with the U11 keeper features off (the pre-U11 behaviour, edge values as now). */
function tOff() {
  const t = structuredClone(T);
  t.gameplay.keeper.offLook_ticks = 0; t.gameplay.keeper.bodyCatchBonus = 0;
  t.ai.keeper.rushBox_m = 0; t.ai.keeper.claimMaxT_s = -1;
  return t;
}

function live(seed = 3) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
/** Team 1 has the ball far up the pitch (team 0's keeper is free to be selected). */
function farBall(st) {
  const gk = st.players[0], b = st.ball, att = st.players[20];
  att.x = CX + 5; att.y = gk.y + (gk.y < LENGTH / 2 ? 30 : -30); att.vx = att.vy = 0;
  b.owner = 20; b.flags = 0; b.x = att.x; b.y = att.y + 0.5; b.z = 0; b.vx = b.vy = b.vz = 0;
  return gk;
}
const press = (inp, keeper) => inputFromVector(0, 0, false, false, inp, false, false, false, keeper);

test('1v1: the keeper claims through balls he reaches first and rushes carriers (claims up, goals down)', () => {
  const cases = buildCases(1).filter((c) => c.kind === 'through' || c.kind === 'human');
  const before = sum1v1(cases.map((c) => ({ ...c, ...runCase(tOff(), teams, c) })));
  const after = sum1v1(cases.map((c) => ({ ...c, ...runCase(T, teams, c) })));
  const won = (s) => s.claim + s.save;
  assert.ok(after.through.claim >= 0.2, `through-ball claims ${after.through.claim}`);
  assert.ok(after.through.goal < before.through.goal - 0.3, `through-ball goals ${before.through.goal} → ${after.through.goal}`);
  assert.ok(won(after.all) > won(before.all) + 0.15, `claims+saves ${won(before.all)} → ${won(after.all)}`);
  assert.ok(after.all.pen <= 0.1, `penalties ${after.all.pen} (not suicidal)`);
  assert.ok(after.all.gkMaxOut_m < 16.5, `stays in his box on average (${after.all.gkMaxOut_m} m)`);
});

test('low shots straight at the keeper are saved', () => {
  const run = (TT) => {
    let on = 0, saved = 0;
    for (const c0 of buildStraight(80, 3)) {
      const c = aimStraight(TT, teams, c0);
      const vel = solveLaunch(createSim(TT).BP, c);
      const n = runShot(TT, teams, c, false, vel), w = runShot(TT, teams, c, true, vel);
      const r = analyse(TT, c, w, n);
      if (r.onTarget) { on++; if (!r.conceded) saved++; }
    }
    return { on, sv: saved / on };
  };
  const a = run(T);
  assert.ok(a.on >= 50, `on target ${a.on}`);
  assert.ok(a.sv >= 0.9,   // U89: 0.99 → 0.91, the shooter is quicker to the rebound
    `save rate on low shots straight at him ${a.sv.toFixed(3)}`);
});

test('KEEPER bit selects the keeper; the stick moves him in his box; KEEPER again gives the outfield back', () => {
  const { st, sim } = live();
  const gk = farBall(st), inp = [createInput(), null];
  const was = st.ctrlOf[0];
  assert.notEqual(was, 0);
  sim.step(st, [press(inp[0], true), null]);
  assert.equal(st.ctrlOf[0], 0, 'keeper selected');
  assert.equal(st.ctl[0].gk, 1);
  assert.equal(gk.ctrl, 0);
  // held: no toggle back
  for (let t = 0; t < 5; t++) sim.step(st, [press(inp[0], true), null]);
  assert.equal(st.ctrlOf[0], 0, 'holding KEEPER does not toggle');
  const x0 = gk.x;
  for (let t = 0; t < 30; t++) sim.step(st, [inputFromVector(1, 0, false, false, inp[0]), null]);
  assert.ok(gk.x > x0 + 2, `moved right ${x0.toFixed(2)} → ${gk.x.toFixed(2)}`);
  // pushed far sideways from near the box edge: stays inside the box (PENALTY_BOX.width / 2)
  gk.x = CX + PENALTY_BOX.width / 2 - 2;
  for (let t = 0; t < 90; t++) sim.step(st, [inputFromVector(1, 0, false, false, inp[0]), null]);
  assert.ok(Math.abs(gk.x - CX) < PENALTY_BOX.width / 2 + 0.3, `held in the box (x ${gk.x - CX})`);
  assert.equal(st.ctrlOf[0], 0);
  sim.step(st, [press(inp[0], false), null]);
  sim.step(st, [press(inp[0], true), null]);
  assert.notEqual(st.ctrlOf[0], 0, 'KEEPER again: back to an outfield player');
  assert.equal(st.ctl[0].gk, 0);
});

test('KEEPER is refused while a team-mate has the ball', () => {
  const { st, sim } = live();
  const own = st.players[9], b = st.ball;
  b.owner = 9; b.flags = 0; b.x = own.x; b.y = own.y; b.z = 0; b.vx = b.vy = b.vz = 0;
  const inp = [createInput(), null];
  sim.step(st, [press(inp[0], true), null]);
  assert.notEqual(st.ctrlOf[0], 0);
  assert.equal(st.ctl[0].gk, 0);
});

/** Selected keeper, a dive (A low / B mid) with a slow ball arriving at height z right at him. */
function diveAt(z, low) {
  const { st, sim } = live(5);
  const gk = farBall(st), inp = [createInput(), null];
  sim.step(st, [press(inp[0], true), null]);
  assert.equal(st.ctrlOf[0], 0);
  sim.step(st, [press(inp[0], false), null]);
  sim.step(st, [inputFromVector(1, 0, low, !low, inp[0]), null]);
  assert.equal(gk.act, 'dive');
  assert.equal(st.ctl[0].gkH, low ? 1 : 2);
  const b = st.ball;
  b.owner = -1; b.flags = 0; b.x = gk.x + gk.vx / 60; b.y = gk.y + (gk.y < LENGTH / 2 ? 0.5 : -0.5); b.z = z; b.vx = 0; b.vy = gk.y < LENGTH / 2 ? -3 : 3; b.vz = 9.81 / 60;
  st.aux.kickId = -1; st.aux.noOwnT = 0; st.aux.shot = 0; st.players[20].x += 20;
  sim.step(st, [inputFromVector(0, 0, false, false, inp[0]), null]);
  return b.owner === 0;
}

test('human dive heights: A = low (ground balls), B = mid (not the ground ball, but chest height)', () => {
  assert.equal(diveAt(0.15, true), true, 'low dive gathers a ground ball');
  assert.equal(diveAt(1.3, true), false, 'low dive goes under a ball at 1.3 m');
  assert.equal(diveAt(1.3, false), true, 'mid dive catches a ball at 1.3 m');
  assert.ok(K.lowDiveZ_m < K.midDiveZ_m[1] && K.midDiveZ_m[0] > 0, 'tuning: low below mid');
});

test('no AI dive for a human keeper; the CPU keeper still dives when the human is outfield', () => {
  const shoot = (select) => {
    const { st, sim } = live(7);
    const gk = farBall(st), inp = [createInput(), null];
    if (select) sim.step(st, [press(inp[0], true), null]);
    sim.step(st, [press(inp[0], false), null]);
    assert.equal(st.ctrlOf[0] === 0, select);
    // a hard shot toward his corner from 11 m
    const b = st.ball, dir = gk.y < LENGTH / 2 ? -1 : 1, gy = gk.y < LENGTH / 2 ? 0 : LENGTH;
    const sx = CX + 2, sy = gy - dir * 11, tx = CX - 5.2, s = 30, l = Math.hypot(tx - sx, gy - sy);
    b.owner = -1; b.flags = 0; b.x = sx; b.y = sy; b.z = 0.4; b.vx = (tx - sx) / l * s; b.vy = (gy - sy) / l * s; b.vz = 2;
    st.aux.kickId = 20; st.aux.kickT = 0; st.aux.shot = 2; st.players[20].x = sx + 1; st.players[20].y = sy - dir;
    let dived = false;
    for (let t = 0; t < 60; t++) { sim.step(st, [inputFromVector(0, 0, false, false, inp[0]), null]); if (gk.act === 'dive') dived = true; }
    return dived;
  };
  assert.equal(shoot(true), false, 'the human keeper does not dive by himself');
  assert.equal(shoot(false), true, 'the CPU keeper dives');
});

test('determinism: the same keeper tape gives the same hash; a mid-way clone continues identically', () => {
  const tape = (n) => {
    const out = [];
    for (let t = 0; t < n; t++) {
      const i = createInput();
      inputFromVector(Math.cos(t * 0.07), Math.sin(t * 0.05), t % 90 === 40, t % 90 === 80, i, t % 120 === 100, false, false, t % 150 === 0 || t % 150 === 1);
      out.push(i);
    }
    return out;
  };
  const tp = tape(900);
  const runTape = (st, sim, from, to) => { for (let t = from; t < to; t++) sim.step(st, [tp[t], null]); };
  const a = live(11), b = live(11);
  farBall(a.st); farBall(b.st);
  runTape(a.st, a.sim, 0, 450);
  runTape(b.st, b.sim, 0, 450);
  assert.equal(hashState(a.st), hashState(b.st));
  const c = clone(a.st), csim = createSim(T);
  runTape(a.st, a.sim, 450, 900); runTape(b.st, b.sim, 450, 900); runTape(c, csim, 450, 900);
  assert.equal(hashState(a.st), hashState(b.st));
  assert.equal(hashState(a.st), hashState(c));
  assert.ok(a.st.ctl[0].gk !== undefined);
});

test('codec: the KEEPER bit and the FULL ctl gk / prevGk / gkH round trip; the hash sees them', () => {
  assert.equal(BUTTONS2.KEEPER, 2);
  assert.equal(INPUT_BYTES, 33);
  const i = inputFromVector(0.6, -0.8, true, false, createInput(), false, true, true, true);
  const buf = encodeInput(i, new Uint8Array(INPUT_FRAME));
  const o = decodeInput(buf);
  assert.equal(o.keeper, true); assert.equal(o.sprint, true); assert.equal(o.thru, true); assert.equal(o.fire, true);
  assert.equal(decodeInput(encodeInput(inputFromVector(1, 0, false, false, createInput()))).keeper, false);
  const { st } = live();
  const h0 = hashState(st);
  st.ctl[0].gk = 1; st.ctl[0].prevGk = true; st.ctl[1].gkH = 2;
  assert.notEqual(hashState(st), h0, 'hash covers the keeper selection');
  const g = decodeFull(encodeFull(st), createMatch(matchSetup(teams, { seed: 3, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })));
  assert.equal(g.ctl[0].gk, 1); assert.equal(g.ctl[0].prevGk, true); assert.equal(g.ctl[1].gkH, 2); assert.equal(g.ctl[1].gk, 0);
  assert.equal(hashState(g), hashState(st));
});

test('bindings, touch G button and the DEBUG KEEPER BOX page', () => {
  assert.ok(KEY_ACTIONS.includes('keeper'));
  assert.deepEqual(DEFAULT_BINDINGS[0].keeper ?? DEFAULT_BINDINGS.p1?.keeper, ['KeyV']);
  assert.deepEqual(DEFAULT_BINDINGS[1].keeper ?? DEFAULT_BINDINGS.p2?.keeper, ['KeyK']);
  const L = computeTouchLayout(844, 390, { x: 0, y: 0, w: 844, h: 390 }, { fill: true });
  assert.ok(L.k && L.k.r > 0, 'touch G button on a phone in landscape');
  const pg = DEBUG_PAGES.find((p) => p.id === 'keeperbox');
  assert.ok(pg && pg.rows.length >= 10);
  for (const p of ['ai.keeper.claimMargin_s', 'ai.keeper.rushBox_m', 'gameplay.keeper.smotherBase', 'gameplay.keeper.lowDiveZ_m']) {
    assert.ok(pg.rows.some((r) => r.path === p), p);
  }
});
