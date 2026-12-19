// U29 (D-U29-1..3): SIMULATION defending (BLOCK role, aerial contest), cards and finishing live in
// gameplay.simulation.overlay; with the keys absent (arcade) nothing changes (goldens in ai.test / u21).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch } from '../src/game/state.js';
import { createSim, simTuning } from '../src/game/sim.js';
import { setPitchScale } from '../src/game/pitch.js';
import { ROLE } from '../src/game/ai/roles.js';

const { T, teams } = loadData();

function blockTicks(sim, ticks) {
  const st = createMatch(matchSetup(teams, { seed: 5, home: 'BRA', away: 'ENG', humans: [null, null], halfLength_s: sim ? 600 : 150, pitchScale: sim ? 1 : 1.5, ...(sim ? { sim: true } : {}) }));
  const ctx = createSim(T), inputs = [null, null];
  let n = 0;
  for (let k = 0; k < ticks && st.phase !== 'end'; k++) {
    ctx.step(st, inputs);
    if (st.phase === 'play' && ctx.aiw && ctx.aiw.role.includes(ROLE.BLOCK)) n++;
  }
  setPitchScale(1.5);
  return n;
}

test('SIMULATION: defenders step into the shooting line (BLOCK); arcade never does', { timeout: 180000 }, () => {
  assert.equal(blockTicks(false, 60 * 150), 0);
  assert.ok(blockTicks(true, 60 * 600) > 0);
});

test('SIMULATION: card, foul and finishing keys only in the overlay', () => {
  const S = simTuning(T);
  assert.equal(T.gameplay.cards.dogsoP, undefined, 'arcade DOGSO is always a red (no PRNG draw)');
  assert.ok(S.gameplay.cards.dogsoP > 0 && S.gameplay.cards.dogsoP < 1);
  assert.equal(S.gameplay.cards.strictnessSev, 0);
  assert.ok(S.gameplay.tackle.boxStealFoulP < T.gameplay.tackle.boxStealFoulP);
  assert.ok(S.ai.carrier.shotErr.base_deg > T.ai.carrier.shotErr.base_deg);
  assert.equal(S.ai.carrier.shotErr.fromM, T.ai.carrier.shotErr.fromM, 'shotErr merged, not replaced');
  assert.equal(T.ai.roles.blockRange_m, undefined);
  assert.ok(S.ai.roles.blockRange_m > 0 && S.ai.roles.aerialContest_m > 0);
  assert.ok(S.ai.levels.normal.tugP < T.ai.levels.normal.tugP);
});
