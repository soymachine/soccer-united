// critic-b3-fullmatch.mjs — browser-safe (no node: imports) full-match hash
// tape for the B3 fun/determinism critic. Runs a complete match (kick-off to
// 'end') from raw tuning JSON and returns hashState every `every` ticks plus
// the final hash, score and tick count. Used by
// tests/critic-b3-fun-det.test.mjs in Node and in Chromium.
import { makeTuning } from '../../src/game/tuning.js';
import { attachFormations, matchSetup } from '../../src/game/teams.js';
import { createMatch, createInput, hashState } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { tapeInput } from './sim-tape.mjs';

/**
 * @param {object} raw  { render, gameplay, ai, camera, anim } tuning JSON
 * @param {object} formations data/formations.json
 * @param {object} teams data/teams.json
 * @param {object} o { seed, home, away, difficulty, humans: 0|1|2 (tape-driven slots), half, every }
 */
export function runFullMatch(raw, formations, teams, o) {
  const T = makeTuning(JSON.parse(JSON.stringify(raw)), { difficulty: o.difficulty || 'normal' });
  attachFormations(T, formations);
  const humans = [o.humans >= 1 ? { team: 0 } : null, o.humans >= 2 ? { team: 1 } : null];
  const st = createMatch(matchSetup(teams, { seed: o.seed, home: o.home, away: o.away, halfLength_s: o.half ?? 150, humans }));
  const sim = createSim(T), inp = [o.humans >= 1 ? createInput() : null, o.humans >= 2 ? createInput() : null];
  const hashes = [], every = o.every ?? 600;
  let guard = 0;
  while (st.phase !== 'end' && guard++ < 100000) {
    if (inp[0]) tapeInput(0, st.tick, inp[0]);
    if (inp[1]) tapeInput(1, st.tick, inp[1]);
    sim.step(st, inp);
    if (st.tick % every === 0) hashes.push(hashState(st) >>> 0);
  }
  return { ticks: st.tick, score: [st.score[0], st.score[1]], hashes, final: hashState(st) >>> 0 };
}
