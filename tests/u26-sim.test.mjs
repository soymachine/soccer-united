// U26 (D-U26-2): SIMULATION match mode. setup.sim → aux.sim; the sim runs on T with
// gameplay.simulation.overlay merged in (sim.js retuneSim / simTuning). An arcade match never reads
// the overlay and hashes as before (the goldens in ai.test / u21 pin that); a SIMULATION match is
// deterministic, carries aux.sim through the FULL keyframe and the room config, and one sim
// context can run SIMULATION and arcade matches in turn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, hashState } from '../src/game/state.js';
import { createSim, simTuning } from '../src/game/sim.js';
import { encodeFull, decodeFull } from '../src/net/codec.js';
import { buildMatch } from '../src/net/room.js';
import { setPitchScale } from '../src/game/pitch.js';

const { T, teams } = loadData();
const HALF = 20;

function play(ctx, sim, seed = 3, ticks = 1e9) {
  const st = createMatch(matchSetup(teams, { seed, home: 'ITA', away: 'GER', humans: [null, null], halfLength_s: HALF, pitchScale: sim ? 1 : 1.5, ...(sim ? { sim: true } : {}) }));
  const inputs = [null, null];
  for (let n = 0; n < ticks && st.phase !== 'end'; n++) ctx.step(st, inputs);
  return st;
}

test('matchSetup carries sim only when set; makeAux → aux.sim', () => {
  assert.equal(matchSetup(teams, { home: 'ITA', away: 'GER' }).sim, undefined);
  const s = matchSetup(teams, { home: 'ITA', away: 'GER', sim: true });
  assert.equal(s.sim, true);
  assert.equal(createMatch(s).aux.sim, 1);
  assert.equal(createMatch(matchSetup(teams, { home: 'ITA', away: 'GER' })).aux.sim, 0);
  setPitchScale(1.5);
});

test('simTuning: the overlay is merged on new objects, the rest stays shared, the base T untouched', () => {
  const ov = T.gameplay.simulation.overlay, S = simTuning(T);
  assert.notEqual(S, T);
  assert.equal(S.gameplay.player.topSpeed_mps, ov.gameplay.player.topSpeed_mps);
  assert.notEqual(T.gameplay.player.topSpeed_mps, ov.gameplay.player.topSpeed_mps);
  assert.equal(S.ai.roles.arriveK, ov.ai.roles.arriveK);
  assert.equal(T.ai.roles.arriveK, 2.5);
  assert.equal(S.gameplay.kicks.pass, T.gameplay.kicks.pass);   // not overlaid: shared (U37 overlays kicks.shot only)
  assert.notEqual(S.gameplay.kicks.shot, T.gameplay.kicks.shot);
  assert.equal(S.gameplay.player.sprint, T.gameplay.player.sprint);
  assert.equal(S.tacRt, T.tacRt);
});

test('a SIMULATION match is deterministic, reaches full time and differs from arcade', () => {
  const a = play(createSim(T), true), b = play(createSim(T), true);
  assert.equal(a.phase, 'end');
  assert.equal(hashState(a), hashState(b));
  const c = play(createSim(T), false);
  assert.notEqual(hashState(a), hashState(c));
  setPitchScale(1.5);
});

test('one context: SIMULATION then arcade = a fresh arcade context (retuneSim switches back)', () => {
  const ctx = createSim(T);
  play(ctx, true, 5);
  assert.equal(ctx.T, ctx.Tsim);
  const x = play(ctx, false, 4);
  assert.equal(ctx.T, T);
  const y = play(createSim(T), false, 4);
  assert.equal(hashState(x), hashState(y));
  const z = play(ctx, true, 6), w = play(createSim(T), true, 6);   // and back again
  assert.equal(hashState(z), hashState(w));
  setPitchScale(1.5);
});

test('FULL keyframe round trip keeps aux.sim (guest resync) and the match continues identically', () => {
  const ctx = createSim(T), st = play(ctx, true, 7, 900);
  const g = decodeFull(encodeFull(st), createMatch({}));
  assert.equal(g.aux.sim, 1);
  assert.equal(hashState(g), hashState(st));
  const ctx2 = createSim(T), inputs = [null, null];
  for (let n = 0; n < 300; n++) { ctx.step(st, inputs); ctx2.step(g, inputs); }
  assert.equal(hashState(g), hashState(st));
  const arc = play(createSim(T), false, 7, 60);
  assert.equal(decodeFull(encodeFull(arc), createMatch({})).aux.sim, 0);
  setPitchScale(1.5);
});

test('room config.sim → setup.sim → aux.sim (both peers build the same match)', () => {
  const cfg = { home: 'ITA', away: 'GER', seed: 9, halfLength_s: 600, pitchScale: 1 };
  assert.equal(buildMatch({ T, teams }, cfg).state.aux.sim, 0);
  const m = buildMatch({ T, teams }, { ...cfg, sim: true });
  assert.equal(m.setup.sim, true);
  assert.equal(m.state.aux.sim, 1);
  setPitchScale(1.5);
});
