// sim-tape.mjs — browser-safe (no node: imports) fixed input tape and a tape
// runner for the S6 sim, shared by tests/sim.test.mjs (via sim-harness.mjs)
// and the Chromium-vs-Node check in tests/browser-match.test.mjs.
import { createInput, createMatch, hashState } from '../../src/game/state.js';
import { createSim } from '../../src/game/sim.js';
import { matchSetup } from '../../src/game/teams.js';

/**
 * Fixed tape: InputFrame for (slot, tick), independent of the state. Sweeps
 * the stick round, taps fire every 47 ticks and holds it 0.35 s every 2 s.
 */
export function tapeInput(slot, tick, out = createInput()) {
  const a = ((tick * 3 + slot * 97) & 255);
  out.ang = a; out.mag = (tick % 150) < 12 ? 0 : 15;
  const ph = (tick + slot * 31) % 120;
  out.fire = (tick + slot * 13) % 47 < 2 || (ph >= 60 && ph < 81);
  out.fire2 = (tick + slot * 5) % 300 === 7;
  return out;
}

/** Run the tape for n ticks (two humans, ENG–FRA, seed) and return the hash every `every` ticks. */
export function runSimTape(T, teamsJson, n = 1200, every = 100, seed = 42) {
  const st = createMatch(matchSetup(teamsJson, { seed, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, { team: 1 }] }));
  const sim = createSim(T), inp = [createInput(), createInput()], out = [];
  for (let t = 0; t < n; t++) {
    tapeInput(0, t, inp[0]); tapeInput(1, t, inp[1]);
    sim.step(st, inp);
    if ((t + 1) % every === 0) out.push(hashState(st) >>> 0);
  }
  return out;
}
