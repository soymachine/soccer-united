// U27 (D-U27-1/2): SIMULATION tempo and dead-ball time live in gameplay.simulation.overlay; arcade keeps its
// restart beat and stopped clock (its hashes are pinned in ai.test / u21). D-U27-3 (CPU strike error, all
// modes) is covered by those goldens and the realism probe.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { setPitchScale } from '../src/game/pitch.js';

const { T, teams } = loadData();
const RESTARTS = new Set(['throw', 'corner', 'goalkick', 'freekick']);

/** CPU match; per tick: the largest CPU take beat seen in restarts, clock advance in 'goal' / 'kickoff'. */
function probe(sim, seed, ticks) {
  const st = createMatch(matchSetup(teams, { seed, home: 'BRA', away: 'ENG', humans: [null, null], halfLength_s: sim ? 600 : 150, pitchScale: sim ? 1 : 1.5, ...(sim ? { sim: true } : {}) }));
  const ctx = createSim(T), inputs = [null, null];
  let minTake = 1e9, maxTake = 0, deadClock = 0;
  for (let n = 0; n < ticks && st.phase !== 'end'; n++) {
    const ph = st.phase, c0 = st.clock;
    ctx.step(st, inputs);
    if (RESTARTS.has(ph) && st.phase === 'play') { const t = st.aux.takeT; if (t < minTake) minTake = t; if (t > maxTake) maxTake = t; }
    if ((ph === 'goal' || ph === 'kickoff') && st.phase === ph && st.half === 1) deadClock += st.clock - c0;
  }
  setPitchScale(1.5);
  return { minTake, maxTake, deadClock, ctx };
}

test('SIMULATION: the CPU taker waits a real restart (restartExtra_s), arcade keeps its short beat', { timeout: 120000 }, () => {
  const a = probe(false, 3, 60 * 300), s = probe(true, 3, 60 * 900);
  // U58: + match.fkSetupWait_s (U57: the CPU waits 4 s more at a free kick near the box; seed 3 now has one)
  assert.ok(a.maxTake > 0 && a.maxTake < 2 + (T.gameplay.match.fkSetupWait_s ?? 0), `arcade take ${a.maxTake}`);
  assert.ok(s.minTake < 1e9, 'a SIMULATION restart was taken');
  assert.ok(s.minTake > 2, `sim min ${s.minTake} vs arcade max ${a.maxTake}`);   // U78: over the arcade beat without the set-up wait (< 2 s)
});

test('SIMULATION: the clock runs through kick-offs and goals (clockAlwaysRuns); arcade stops it', { timeout: 120000 }, () => {
  assert.equal(probe(false, 3, 600).deadClock, 0);
  assert.ok(probe(true, 3, 600).deadClock > 0);
});

test('SIMULATION: the difficulty level is the overlaid entry of the same name (sim.js simLevel)', () => {
  const ov = T.gameplay.simulation.overlay.ai.levels.normal, { ctx } = probe(true, 3, 2);
  assert.equal(T.ai.level, T.ai.levels.normal);
  assert.equal(ctx.AI.level.tugP, ov.tugP);
  assert.equal(ctx.AI.level.slideRate_perS, ov.slideRate_perS);
  assert.equal(ctx.AI.level.aimSigma_deg, T.ai.levels.normal.aimSigma_deg);   // not overlaid: the base value
  assert.notEqual(T.ai.levels.normal.tugP, ov.tugP);                          // the base T untouched
});
