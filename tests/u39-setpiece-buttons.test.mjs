// U39-fix (owner: "a corner or free kick can be taken with the short pass, the lofted cross, the shot or the
// through pass"): a human corner / free-kick taker has the open-play buttons: A tap = short pass, B = lofted
// pass, Y = through pass, SHOOT = shot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { award } from '../src/game/rules.js';
import { attackGoalY } from '../src/game/common.js';
import { CX, WIDTH } from '../src/game/pitch.js';

const { T, teams } = loadData();

/** Award `kind` to the human team, press `btn` for `hold` ticks once the taker may kick; return the taker's kick. */
function take(kind, btn, hold = 12) {
  const st = createMatch(matchSetup(teams, { seed: 5, home: 'ENG', away: 'FRA', humans: [{ team: 0 }, null] })), ctx = createSim(T);
  for (let k = 0; k < 2000 && st.phase !== 'play'; k++) ctx.step(st, [null, null]);
  const gy = attackGoalY(0, st.half), sy = gy > 1 ? -1 : 1;
  if (kind === 'corner') award(ctx, st, 'corner', 0, WIDTH - 0.5, gy);
  else award(ctx, st, 'freekick', 0, CX + 6, gy + sy * 24);
  const r = st.restart, inp = [createInput(), null];
  let held = 0;
  for (let t = 0; t < 1500; t++) {
    inputFromVector(0, 0, false, false, inp[0]);
    const ready = st.phase === kind && st.ctrlOf[0] === r.takerId && st.phaseT > 1 && !st.aux.spWait;
    if (ready && held < hold) { inp[0][btn] = true; held++; }
    for (const e of ctx.step(st, inp)) if (e.kind === 'kick' && e.by === r.takerId) return { e, held, st };
  }
  return { e: null, held, st };
}

for (const kind of ['corner', 'freekick']) {
  test(`U39-fix ${kind}: B lofts, Y passes along the ground, SHOOT shoots, A taps`, () => {
    const b = take(kind, 'fire2'), y = take(kind, 'thru'), s = take(kind, 'shoot'), a = take(kind, 'fire', 2);
    assert.ok(b.e && y.e && s.e && a.e, 'every button takes the set piece');
    assert.ok(b.e.type === 'lob' || b.e.type === 'cross', `B = lofted (${b.e.type})`);
    assert.equal(y.e.type, 'pass', 'Y = through pass on the ground');
    assert.equal(s.e.type, 'shot', 'SHOOT = shot');
    assert.notEqual(a.e.type, 'shot', 'A tap = pass');
  });
}
