// U5-fix-game: regression tests for the critic fixes (D-U5-fix-game-*).
//  - stall breaker: a human carrier standing still at halfway is challenged by every CPU preset
//  - compact block: a TIGHT block keeps its midfield within line + mfGapOut_m (formation targets)
//  - heading decides a contested aerial duel; autoTactic differs by difficulty
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadData, ROOT } from './helpers/sim-harness.mjs';
import * as TAC from '../src/game/tactics.js';
import { createMatch, createInput } from '../src/game/state.js';
import { matchSetup } from '../src/game/teams.js';
import { createSim } from '../src/game/sim.js';
import { CX, CY } from '../src/game/pitch.js';
import { attackSign, ownGoalY } from '../src/game/common.js';
import { formationTarget } from '../src/game/ai/shape.js';

const JSON_T = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tactics.json'), 'utf8'));
const D = loadData();
TAC.attachTactics(D.T, JSON_T);
const T = D.T;

/** Human (team 0) keeps the ball at halfway without moving; ticks until the CPU wins it (or −1). */
function idleCarrier(presetId, seed, maxS = 40) {
  const P = TAC.getPreset(T, presetId);
  const setup = matchSetup(D.teams, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null], T,
    tactics: [null, P.rec], duties: [null, P.duty], formations: [undefined, P.formation ?? undefined] });
  const st = createMatch(setup), sim = createSim(T), idle = createInput();
  const inputs = [idle, idle];
  let started = -1;
  for (let k = 0; k < (maxS + 20) / sim.dt; k++) {
    sim.step(st, inputs);
    if (st.phase !== 'play') continue;
    const b = st.ball;
    if (started < 0) {
      // the first open-play tick: give the ball to the human's player and park him at halfway
      const i = st.ctrlOf[0];
      if (i < 0) continue;
      const p = st.players[i];
      p.x = CX; p.y = CY - 2 * attackSign(0, st.half); p.vx = 0; p.vy = 0;
      b.owner = i; b.x = p.x; b.y = p.y; b.z = 0; b.vx = 0; b.vy = 0; b.lastTeam = 0; b.lastTouch = i;
      started = st.tick;
      continue;
    }
    if (b.owner >= 0 && st.players[b.owner].team === 1) return st.tick - started;
    if (b.owner < 0 && b.lastTeam === 1) return st.tick - started;
    if (st.phase !== 'play' || (st.tick - started) * sim.dt > maxS) return -1;
  }
  return -1;
}

test('stall breaker: an idle human carrier at halfway is challenged by every CPU preset within 40 s', () => {
  for (const id of ['equilibrado', 'bloque-medio', 'bloque-bajo', 'cerrojo', 'contragolpe']) {
    for (const seed of [1, 2]) {
      const t = idleCarrier(id, seed);
      assert.ok(t >= 0, `${id} seed ${seed}: the CPU never challenged an idle carrier`);
    }
  }
});

// U5b-game (D-U5b-game-3): the two-bank cap is off in every preset (mfGapOut_m 0: it cost the deep
// blocks their outlets); the mechanism stays and is checked here with mfGapOut_m forced to 16
test('compact block: mfGapOut_m (when set) keeps the midfield formation targets within line + mfGapOut_m out of possession', () => {
  const P = TAC.getPreset(T, 'bloque-bajo');
  const setup = matchSetup(D.teams, { seed: 3, home: 'ENG', away: 'FRA', humans: [null, null], T,
    tactics: [P.rec, null], duties: [P.duty, null], formations: [P.formation, undefined] });
  const st = createMatch(setup), sim = createSim(T), idle = createInput();
  let checked = 0;
  for (let k = 0; k < 120 / sim.dt && checked < 200; k++) {
    sim.step(st, [idle, idle]);
    const b = st.ball;
    if (st.phase !== 'play' || b.owner < 0 || st.players[b.owner].team !== 1 || !sim.aiw) continue;
    const A = sim.AIt[0].formations, sgn = attackSign(0, st.half), og = ownGoalY(0, st.half), out = new Float64Array(2);
    A.mfGapOut_m = 16; A.mfGapZone = 1;
    for (let i = 1; i < 11; i++) {
      if (st.players[i].role !== 'MF') continue;
      formationTarget(sim, st, i, 1, out);
      const d = (out[1] - og) * sgn;
      assert.ok(d <= sim.aiw.line[0] + A.mfGapOut_m + 1e-6 || d <= A.minLineDepth_m + 1e-6, `MF ${i} at ${d.toFixed(1)} vs line ${sim.aiw.line[0].toFixed(1)}`);
      checked++;
    }
  }
  assert.ok(checked > 50, `checked ${checked}`);
});

test('autoTactic: the difficulty changes the picks (easy → more EQUILIBRADO, ASFIXIA only on hard)', () => {
  const norms = TAC.leagueNorms(T, D.teams), count = { easy: {}, normal: {}, hard: {} };
  for (const diff of Object.keys(count)) {
    for (const t of D.teams.teams) for (const u of D.teams.teams) {
      if (t === u) continue;
      const r = TAC.autoTactic(T, t, u, { difficulty: diff, seed: 0, norms, teamsJson: D.teams });
      count[diff][r.preset] = (count[diff][r.preset] ?? 0) + 1;
    }
  }
  assert.ok((count.easy.equilibrado ?? 0) > (count.normal.equilibrado ?? 0), JSON.stringify(count));
  assert.ok((count.normal.equilibrado ?? 0) > (count.hard.equilibrado ?? 0), JSON.stringify(count));
  assert.equal(count.normal.asfixia ?? 0, 0);
  assert.ok((count.hard.asfixia ?? 0) > 0, 'ASFIXIA is picked on hard');
});
