// u58-game.test.mjs — owner round U58 (feedback on 0.13.0):
//   1 ball out / foul: the human-controlled player is positioned by the AI during the run-on ('out', and 'foul'
//     with foulSeq.runOn_s); after a foul the ball rolls on and the 'foul' phase lasts at least runOn_s
//   2 the CPU kick-off always goes to a team-mate (never the blind tap straight ahead)
//   3 red card for the last defender when the attacker runs at goal (cards.lastMan_m)
//   4 animations: slide / roll get up over several keys (lifted from fal V17_tumble/k1), skills crouch + arms out
// SIMULATION keeps its calibration (simulation.overlay: foulSeq.runOn_s 0, cards.lastMan_m 0).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createMatch, hashState, clone } from '../src/game/state.js';
import { createSim, simTuning } from '../src/game/sim.js';
import { award, beginKickoff, rules } from '../src/game/rules.js';
import * as P from '../src/game/pitch.js';
import { CX, WIDTH } from '../src/game/pitch.js';
import { attackGoalY } from '../src/game/common.js';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';

P.setProfile('default');
const D = loadData();
const SET = (o = {}) => matchSetup(D.teams, { seed: 5, home: 'ENG', away: 'FRA', halfLength_s: 150, humans: [null, null], ...o });
function put(p, x, y, face = 0) { p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.face = face; p.act = 'idle'; p.actT = 0; }
function openPlay(T = D.T, o = {}) {
  const st = createMatch(SET(o)), sim = createSim(T);
  sim.step(st, [null, null]);
  st.phase = 'play'; st.phaseT = 0; st.restart = null;
  for (const p of st.players) { p.vx = 0; p.vy = 0; p.act = 'idle'; p.actT = 0; }
  return { st, sim };
}
// the stick held toward +x the whole time (an input that would move the player if he were still controlled)
const STICK = { ang: 0, mag: 15 };

test('U58-1 ball out: the human-controlled player is moved to his restart position, the stick is ignored', () => {
  const { st, sim } = openPlay(D.T, { humans: [{ team: 0 }, null] });
  const i = st.ctrlOf[0], p = st.players[i];
  put(p, WIDTH - 3, 60);                         // at the right touchline, the stick pushing him out of the pitch
  const b = st.ball; b.owner = -1; b.flags = 0; b.x = 2; b.y = 60; b.z = 0; b.vx = -6; b.vy = 0; b.vz = 0; b.lastTeam = 1; b.lastTouch = 15;
  for (let t = 0; t < 30 && st.phase === 'play'; t++) sim.step(st, [STICK, null]);
  assert.equal(st.phase, 'out');
  const x0 = p.x;
  for (let t = 0; t < 150 && st.phase === 'out'; t++) sim.step(st, [STICK, null]);
  assert.ok(p.x < x0 - 2, `the AI walked him in from the touchline (x ${x0.toFixed(1)} → ${p.x.toFixed(1)})`);
});

function foulAt(st, sim, by, on) {
  const v = st.players[on];
  sim.foulBy = by; sim.foulOn = on; sim.foulX = v.x; sim.foulY = v.y; sim.foulSev = 0.1; sim.foulKind = 1; sim.foulPoss = 1; sim.foulSub = 1;
  if (!sim.events) sim.events = [];
  rules(sim, st);
}

test('U58-1 foul run-on: the ball rolls on, the phase lasts ≥ runOn_s, the human player is positioned; SIMULATION keeps the freeze', () => {
  for (const [T, run] of [[D.T, true], [simTuning(D.T), false]]) {
    const { st, sim } = openPlay(T, { humans: [{ team: 0 }, null] });
    const h = st.ctrlOf[0], hp = st.players[h];
    put(st.players[14], CX, 70); put(st.players[4], CX + 1, 70.5);
    put(hp, 5, 20);
    const b = st.ball; b.owner = 14; b.x = CX; b.y = 70; b.vx = 0; b.vy = 9; b.vz = 0; b.z = 0;
    foulAt(st, sim, 4, 14);
    assert.equal(st.phase, 'foul');
    const bx = b.x, by = b.y, hx = hp.x, hy = hp.y;
    let n = 0;
    while (st.phase === 'foul' && n < 1200) { sim.step(st, [STICK, null]); n++; }
    const roll = Math.hypot(b.x - bx, b.y - by), moved = Math.hypot(hp.x - hx, hp.y - hy);
    if (run) {
      assert.ok(n >= T.gameplay.foulSeq.runOn_s * 60 - 1, `'foul' lasted ${n} ticks`);
      assert.ok(roll > 4, `the ball rolled on ${roll.toFixed(1)} m`);
      assert.ok(moved > 2, `the human-controlled player was positioned (${moved.toFixed(1)} m)`);
    } else {
      assert.ok(roll < 3, `SIMULATION: the dead ball stops at once (${roll.toFixed(1)} m)`);
      assert.ok(moved < 0.5, 'SIMULATION: everybody stands during the foul');
    }
  }
});

test('U58-2 the CPU kick-off goes to a team-mate', () => {
  let n = 0, mate = 0;
  for (const seed of [500, 501, 502, 503]) {
    const st = createMatch(SET({ seed, humans: [{ team: 0 }, null] })), sim = createSim(D.T);
    for (let k = 0; k < 2; k++) {
      for (let t = 0; t < 600; t++) sim.step(st, [null, null]);
      for (let t = 0; t < 900 && st.phase !== 'play'; t++) sim.step(st, [null, null]);
      if (!sim.events) sim.events = [];
      st.ball.owner = -1; beginKickoff(sim, st, 1);
      let prev = st.phase;
      for (let t = 0; t < 900; t++) {
        sim.step(st, [null, null]);
        if (prev === 'kickoff' && st.phase === 'play') { n++; if (st.aux.passTo >= 11 && st.aux.passTo < 22) mate++; break; }
        prev = st.phase;
      }
    }
  }
  assert.equal(n, 8);
  assert.equal(mate, n, `every CPU kick-off aimed at a team-mate (${mate}/${n})`);
});

function lastMan(T, cover) {
  const { st, sim } = openPlay(T);
  const gy = attackGoalY(1, st.half), sg = gy > 50 ? 1 : -1;     // team 1 attacks gy (team 0 defends it)
  const vy = gy - sg * 30;
  for (let j = 1; j < 11; j++) put(st.players[j], 10 + j * 5, gy - sg * 70);   // team 0 outfield far up the pitch
  for (let j = 12; j < 22; j++) put(st.players[j], 10 + (j - 11) * 5, gy - sg * 75);
  put(st.players[0], CX, gy - sg * 1);                                     // the keeper on his line
  const v = st.players[19], d = st.players[4];
  put(v, CX, vy); v.vx = 0; v.vy = sg * 7;                               // running at goal
  put(d, CX + 0.8, vy - sg * 0.5);
  if (cover) put(st.players[3], CX + 2, vy + sg * 8);                    // a covering defender goal-side
  const b = st.ball; b.owner = 19; b.x = v.x; b.y = v.y;
  foulAt(st, sim, 4, 19);
  return st.aux.fsCard;
}

test('U58-3 last defender fouls an attacker running at goal: red; with cover or in SIMULATION: not', () => {
  assert.equal(lastMan(D.T, false), 2, 'red (dogso) for the last man');
  assert.notEqual(lastMan(D.T, true), 2, 'a covering defender: no red');
  assert.equal(D.T.gameplay.cards.lastMan_m > 0, true);
  assert.equal(simTuning(D.T).gameplay.cards.lastMan_m, 0, 'SIMULATION keeps its U29 dogso');
});

test('U58-4 clips: slide / roll get up over several keys; skills hold the arms out', () => {
  const load = (n) => JSON.parse(fs.readFileSync(new URL(`../data/anim/${n}.json`, import.meta.url), 'utf8'));
  for (const [n, min] of [['slide', 6], ['roll', 7]]) {
    const c = load(n);
    assert.ok(c.frames.length - c.events.getup >= min, `${n}: ${c.frames.length - c.events.getup} get-up keys`);
    assert.match(c.source.video, /V17_tumble/);
  }
  const r = load('skill_roulette'), sh = r.joints.indexOf('shL');
  assert.ok(r.frames[2].rot[sh][1] > 40, 'roulette: the left arm out wide');
});

test('U58 determinism: two runs through a foul run-on hash the same', () => {
  const run = () => {
    const { st, sim } = openPlay(D.T, { humans: [{ team: 0 }, null] });
    put(st.players[14], CX, 70); put(st.players[4], CX + 1, 70.5);
    const b = st.ball; b.owner = 14; b.x = CX; b.y = 70; b.vx = 0; b.vy = 9;
    foulAt(st, sim, 4, 14);
    const c = clone(st);
    for (let t = 0; t < 400; t++) sim.step(st, [STICK, null]);
    return [hashState(st), c];
  };
  const [h1] = run(), [h2] = run();
  assert.equal(h1, h2);
});
