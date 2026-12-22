// U8 (owner round 8) gameplay: the player switch by time-to-ball + stick direction
// (control.js bestMate), and co-op (both human slots on one team: never two slots on
// one player; the carrier / restart taker / keeper catch go to one slot only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, inputFromVector, createInput } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX, LENGTH } from '../src/game/pitch.js';

const { T, teams } = loadData();

function live(humans = [{ team: 0 }, null], seed = 3) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ENG', away: 'FRA', humans })), sim = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  assert.equal(st.phase, 'play');
  return { st, sim };
}
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function park(st, team, y0, keep = []) {
  for (let k = 1; k < 11; k++) if (!keep.includes(team * 11 + k)) put(st.players[team * 11 + k], 2 + k * 0.8, y0);
}
function loose(st, x, y, vx, vy) {
  const b = st.ball;
  b.owner = -1; b.flags = 0; b.x = x; b.y = y; b.z = 0; b.vx = vx; b.vy = vy; b.vz = 0; b.spin = 0;
  b.lastTouch = 30; b.lastTeam = 1; st.aux.passTo = -1; st.aux.kickId = -1;
}
function control(st, s, i) {
  const old = st.ctrlOf[s];
  if (old >= 0) st.players[old].ctrl = -1;
  st.ctrlOf[s] = i; st.players[i].ctrl = s; st.ctl[s].switchT = 1;
}
/** One tap of FIRE (1 tick) with the stick (dx, dy) held through the tap; returns slot 0's player after. */
function tap(st, sim, dx = 0, dy = 0, slot = 0) {
  const inp = [createInput(), createInput()];
  for (let t = 0; t < 3; t++) {
    inputFromVector(dx, dy, t === 0, false, inp[slot], false);
    sim.step(st, inp);
  }
  return st.ctrlOf[slot];
}

test('tap switch: the mate the loose ball runs to beats a nearer one it rolls away from', () => {
  const { st, sim } = live();
  park(st, 1, 4); put(st.players[11], CX, 1);
  park(st, 0, LENGTH - 3, [9, 7, 8]);
  put(st.players[9], CX, 60);                 // controlled, far from the ball
  put(st.players[8], CX - 6, 80);             // nearest to the ball now (6 m behind it)
  put(st.players[7], CX + 22, 82);            // farther, but the ball rolls straight at him
  control(st, 0, 9);
  loose(st, CX, 80, 14, 0);
  const got = tap(st, sim);
  assert.equal(got, 7, `switched to ${got} (ttb 7 ${sim.ctx?.ttb?.[7]}, 8 ${sim.ctx?.ttb?.[8]})`);
});

test('tap switch: the stick picks the mate in its direction (not the nearest to the ball)', () => {
  const { st, sim } = live();
  park(st, 1, 4); put(st.players[11], CX, 1);
  park(st, 0, LENGTH - 3, [9, 7, 8]);
  put(st.players[9], CX, 60);
  put(st.players[8], CX - 8, 70);             // left of us, nearest to the ball
  put(st.players[7], CX + 10, 70);            // right of us, a little farther
  control(st, 0, 9);
  loose(st, CX - 3, 72, 0, 0);
  assert.equal(tap(st, sim, 0, 0), 8, 'stick neutral: the quickest to the ball');
  control(st, 0, 9);
  assert.equal(tap(st, sim, 1, 0), 7, 'stick right: the mate on the right');
  control(st, 0, 9);
  assert.equal(tap(st, sim, -1, 0), 8, 'stick left: the mate on the left');
});

test('co-op: both slots on team 0 control two different players and never swap onto one', () => {
  const { st, sim } = live([{ team: 0 }, { team: 0 }]);
  assert.ok(st.ctrlOf[0] >= 0 && st.ctrlOf[1] >= 0, 'both slots control a player');
  assert.equal(st.players[st.ctrlOf[0]].team, 0);
  assert.equal(st.players[st.ctrlOf[1]].team, 0);
  const inp = [createInput(), createInput()];
  let same = 0, ownerTaken = 0, seen = 0;
  for (let t = 0; t < 60 * 180; t++) {   // U73: 180 s (in 60 s the team had it for one tick)
    // both press FIRE now and then (taps switch, holds tackle), the sticks wander
    const a = (t * 0.013) % (2 * Math.PI), b = (t * 0.021 + 2) % (2 * Math.PI);
    inputFromVector(Math.cos(a), Math.sin(a), (t % 47) < 2, false, inp[0], (t % 211) < 3);
    inputFromVector(Math.cos(b), Math.sin(b), (t % 59) < 2, false, inp[1], false);
    sim.step(st, inp);
    const c0 = st.ctrlOf[0], c1 = st.ctrlOf[1];
    if (c0 >= 0 && c0 === c1) same++;
    if (c0 >= 0 && st.players[c0].ctrl !== 0) same++;
    if (c1 >= 0 && st.players[c1].ctrl !== 1) same++;
    const o = st.ball.owner;
    if (o >= 0 && st.players[o].team === 0 && st.phase === 'play') { seen++; if (o === c0 || o === c1) ownerTaken++; }
  }
  assert.equal(same, 0, 'never both slots on one player, ctrl back-links consistent');
  assert.ok(seen > 0, 'team 0 had the ball');
  assert.ok(ownerTaken / seen > 0.8, `a slot controls our carrier (${ownerTaken}/${seen})`);
});

test('co-op: a tap never switches onto the partner\'s player', () => {
  const { st, sim } = live([{ team: 0 }, { team: 0 }]);
  park(st, 1, 4); put(st.players[11], CX, 1);
  park(st, 0, LENGTH - 3, [9, 7, 8]);
  put(st.players[9], CX, 60); put(st.players[8], CX - 2, 72); put(st.players[7], CX + 14, 74);
  control(st, 0, 9); control(st, 1, 8);       // the partner is the nearest to the ball
  loose(st, CX - 2, 73, 0, 0);
  const got = tap(st, sim, 0, 0, 0);
  assert.notEqual(got, 8, 'not the partner');
  assert.equal(st.ctrlOf[1], 8, 'the partner keeps his player');
});
