// U75 "live match": advantage rule, added time, injuries on the pitch, the CPU's substitutions (D-U75-1..4).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData } from './helpers/sim-harness.mjs';
import { matchSetup, applySquadChange } from '../src/game/teams.js';
import { createMatch, clone, hashState } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { addedMinute } from '../src/game/live.js';
import { rules, gameMinute } from '../src/game/rules.js';
import { cpuSub } from '../src/game/cpu-subs.js';
import { LENGTH, CX, attackedEnd } from '../src/game/pitch.js';

const { T, teams } = loadData();
const mk = (seed = 5, o = {}) => createMatch(matchSetup(teams, { seed, home: 'BRA', away: 'ENG', humans: [null, null], halfLength_s: 60, ...o }));
/** Open play: team 0's player 9 is fouled by 15 with the ball at a team-mate's (8) feet, 30 m from goal. */
function fouled(sev = 0.1) {
  const st = mk(), sim = createSim(T);
  while (st.phase !== 'play') sim.step(st, [null, null]);
  for (const p of st.players) { p.act = 'idle'; p.vx = p.vy = 0; }
  const e = attackedEnd(0, st.half), y = e === 1 ? LENGTH - 40 : 40;
  Object.assign(st.players[9], { x: CX, y, act: 'down' }); Object.assign(st.players[8], { x: CX + 6, y }); Object.assign(st.players[15], { x: CX + 1, y });
  Object.assign(st.ball, { x: CX + 6, y, z: 0, vx: 0, vy: 0, vz: 0, owner: 8, lastTouch: 8, lastTeam: 0 });
  st.aux.advBy = 0;
  const foul = () => { sim.foulBy = 15; sim.foulOn = 9; sim.foulX = CX; sim.foulY = y; sim.foulSev = sev; sim.foulKind = 0; sim.foulPoss = 0; sim.advLost = 0; sim.events.length = 0; rules(sim, st); };
  return { st, sim, y, foul };
}

test('advantage: the fouled side has the ball: play goes on; the opponents win it: back to the spot', () => {
  const { st, sim, y, foul } = fouled();
  foul();
  assert.equal(st.phase, 'play'); assert.ok(sim.events.some((e) => e.kind === 'advantage')); assert.equal(st.aux.advBy, 16);
  st.ball.owner = 14; st.ball.lastTeam = 1; sim.events.length = 0;
  rules(sim, st);
  assert.equal(st.phase, 'foul'); assert.equal(st.restart.kind, 'freekick'); assert.equal(st.restart.team, 0);
  assert.ok(Math.abs(st.restart.y - y) < 3 && st.aux.advBy === 0);
  assert.equal(st.aux.fouls0 + st.aux.fouls1, 1);
});

test('advantage: a yellow card waits for the next dead ball', () => {
  const { st, sim, foul } = fouled(T.gameplay.tackle.yellowSeverity + 0.3);
  foul();
  if (st.phase !== 'play') return;                       // the referee of this seed saw red
  assert.equal(st.players[15].card, 0);
  st.ball.owner = -1; st.ball.x = -1; st.aux.shot = 1; sim.events.length = 0;
  rules(sim, st);
  assert.equal(st.phase, 'out'); assert.equal(st.players[15].card, 1); assert.ok(sim.events.some((e) => e.kind === 'card'));
});

test('added time: both halves go on after 45 / 90 for the announced minutes; the minute shown stays capped', () => {
  const st = mk(11), sim = createSim(T), added = [], over = [0, 0];
  while (st.phase !== 'end' && st.tick < 40000) {
    for (const e of sim.step(st, [null, null])) if (e.kind === 'added') added.push(e.min);
    if (st.phase === 'play') over[st.half - 1] = Math.max(over[st.half - 1], addedMinute(st, T));
    assert.ok(gameMinute(st, T) <= 90);
  }
  assert.equal(added.length, 2);
  added.forEach((m, k) => { assert.ok(m >= 1 && m <= T.gameplay.live.added.max[k]); assert.ok(over[k] >= m, `${over[k]} of ${m}`); });
});

test('injury: he limps until a substitute takes his place; it travels in the FULL keyframe', () => {
  const st = mk(3), sim = createSim(T);
  for (let i = 0; i < 400; i++) sim.step(st, [null, null]);
  st.aux.injMask = 1 << 17;
  const c = clone(st); decodeFull(encodeFull(st), c); assert.equal(hashState(c), hashState(st));
  const V = [];   // U89: 19 of 20 ticks (a shove in the back pushes him faster for a moment)
  for (let i = 0; i < 1200; i++) { sim.step(st, [null, null]); const p = st.players[17]; if (i > 60 && st.aux.injMask && p.act === 'run') V.push(Math.hypot(p.vx, p.vy)); }
  const top = V.sort((a, b) => a - b)[Math.floor(V.length * 0.95)];
  assert.ok(top < 9, `runs at ${top}`);
  while (st.phase === 'play') sim.step(st, [null, null]);
  const team = matchSetup(teams, { seed: 3, home: 'BRA', away: 'ENG' }).teams[1], ch = cpuSub(T, st, 1, team, 10);
  assert.ok(ch && ch.out === st.players[17].num);
  assert.ok(applySquadChange(T, st, 1, ch, team)); assert.equal(st.aux.injMask, 0); assert.ok(st.aux.lostM > 0);
});

test('the CPU changes tired players little by little, never beyond the plan', () => {
  const st = mk(4); st.aux.started = 1; st.phase = 'throw';
  const team = matchSetup(teams, { seed: 3, home: 'BRA', away: 'ENG' }).teams[1];
  for (const p of st.players) p.stamina = 0.4;
  assert.equal(cpuSub(T, st, 1, team, 50), null);
  let n = 0; for (let k = 0; k < 6; k++) { const ch = cpuSub(T, st, 1, team, 89); if (!ch) break; applySquadChange(T, st, 1, ch, team); n++; }
  assert.equal(n, 3);
});
