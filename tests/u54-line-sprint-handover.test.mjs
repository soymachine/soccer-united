// U54 (D-U54-1/2/3): owner feedback on player behaviour.
//  1. the defensive line stops at the box edge while the ball is far (ai.formations.boxFloor_m / floorGap_m);
//  2. CPU players sprint (ai.roles.turbo) chasing, pressing and on long full-speed runs;
//  3. a loose ball one of the human's team-mates is about to win is handed to the human (switching.looseTake_s):
//     no CPU team-mate heads / volleys it on his own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup, makeBot } from './helpers/sim-harness.mjs';
import { createMatch } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { ownGoalY, attackSign } from '../src/game/common.js';

const D = loadData();

test('U54 line: with boxFloor_m on, never deeper than the box edge with the ball far; CPU sprints when chasing', () => {
  assert.equal(D.T.ai.formations.boxFloor_m, 16.5, 'on since U55 (owner: "Encender todo", D-U55-7)');
  assert.equal(D.T.gameplay.simulation.overlay.ai.roles.turbo.chase_m, 0, 'CPU turbo off in SIMULATION (D-U54-2)');
  const T1 = loadData().T; T1.ai.formations.boxFloor_m = 16.5;   // the mechanism with the owner's value
  const F = T1.ai.formations;
  const st = createMatch(matchSetup(D.teams, { seed: 7, home: 'BRA', away: 'ITA', humans: [null, null], halfLength_s: 60, pitchScale: 1.95 }));
  const sim = createSim(T1);
  let checked = 0, play = 0, spr = 0;
  while (st.phase !== 'end' && st.tick < 30000) {
    sim.step(st, [null, null]);
    if (st.phase !== 'play') continue;
    for (let i = 0; i < 22; i++) if (sim.sprint[i] === 2) spr++;
    play += 20;
    const b = st.ball;
    if (b.owner < 0) continue;
    const t = 1 - st.players[b.owner].team, ballD = (b.y - ownGoalY(t, st.half)) * attackSign(t, st.half);
    if (ballD > F.boxFloor_m + F.floorGap_m) { assert.ok(sim.aiw.line[t] >= F.boxFloor_m - 1e-9, `line ${sim.aiw.line[t]} ball ${ballD}`); checked++; }
  }
  assert.ok(checked > 500, `checked ${checked}`);
  assert.ok(spr / play > 0.03, `CPU sprint share ${(spr / play).toFixed(3)}`);
});

test('U54 hand-over: team-mates of the human no longer head / volley a loose ball on their own', () => {
  assert.ok(D.T.ai.switching.looseTake_s > 0);
  let other = 0, mine = 0;
  for (const [seed, home, away] of [[100, 'BRA', 'SCO'], [101, 'ENG', 'FRA']]) {
    const st = createMatch(matchSetup(D.teams, { seed, home, away, humans: [{ team: 0 }, null], halfLength_s: 90, pitchScale: 1.95 }));
    const sim = createSim(D.T), bot = makeBot(0), inp = [null, null];
    while (st.phase !== 'end' && st.tick < 60000) {
      inp[0] = bot(st);
      const ph = st.phase, ctrl = st.ctrlOf[0];
      for (const e of sim.step(st, inp)) {
        if (e.kind !== 'kick' || e.team !== 0 || ph !== 'play' || st.players[e.by].role === 'GK') continue;
        if (e.by === ctrl) mine++; else other++;
      }
    }
  }
  // before U54: ~10 per match (6 x 150 s on HUGE); now ~0.3
  assert.ok(mine > 30, `kicks by the controlled player ${mine}`);
  assert.ok(other <= 3, `kicks by uncontrolled team-mates ${other}`);
});
