// U89 (D-U89-1..3): more goals, above all for strong teams — base speed and shot power, the wall pass, a look at the
// move after the pass, shots only from where he can score, control of long balls. SIMULATION keeps its own values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, hashState } from '../src/game/state.js';
import { createSim, simTuning } from '../src/game/sim.js';
import { passErr } from '../src/game/ai/carrier.js';
import { ROLE } from '../src/game/ai/roles.js';
import { setPitchScale } from '../src/game/pitch.js';

const { T, teams } = loadData(), G = T.gameplay, A = T.ai, S = simTuning(T);
const kick = (k, a) => k.powerMul * (k.attrBase + k.attrPerPoint * a);
const run = (P, a) => P.topSpeed_mps * (P.speedAttrBase + P.speedAttrPerPoint * a);

test('U89 base values: good players gain far more pace and shot power than poor ones; dead balls keep theirs', () => {
  const old = { powerMul: 1.35, attrBase: 0.8, attrPerPoint: 0.04 }, oldP = { topSpeed_mps: 11.05, speedAttrBase: 0.85, speedAttrPerPoint: 0.03 };
  const up = (a) => kick(G.kicks.shot, a) / kick(old, a), fast = (a) => run(G.player, a) / run(oldP, a);
  assert.ok(up(5) > 1.15 && up(9) > up(5) + 0.04, `${up(5)} ${up(9)}`);
  assert.ok(fast(4) < 1.05 && fast(9) > 1.1, `${fast(4)} ${fast(9)}`);
  assert.deepEqual(G.kicks.shot.still, old);
});

test('U89 passing error falls faster with passing (and never to nothing)', () => {
  assert.ok(passErr(A.carrier, 9) < 0.6 * (1.5 - 0.9) && passErr(A.carrier, 4) > 1.05);
  assert.ok(passErr(A.carrier, 12) > 0);
  assert.equal(passErr(S.ai.carrier, 6), 1.5 - 0.1 * 6);
});

test('U89: SIMULATION keeps every old value and none of the new play', () => {
  const g = S.gameplay, a = S.ai;
  assert.deepEqual([g.kicks.shot.powerMul, g.kicks.shot.attrBase, g.kicks.shot.attrPerPoint, g.kicks.shot.still], [1, 0.8, 0.04, null]);
  assert.deepEqual([g.player.withBallMul, g.dribble.trapRelSpeedByAttr_mps, g.dribble.trapLongByAttr_mps, g.kicks.pass.v0Base_mps, g.kicks.pass.v0Max_mps], [0.92, [10, 17], null, 13, 26]);
  assert.deepEqual([a.roles.combo, a.utility.next, a.carrier.shotSense, a.carrier.passErr], [null, null, null, null]);
  assert.deepEqual([a.utility.vMax, a.utility.valueRange_m, a.utility.throughPerS, a.utility.throughBonus, a.carrier.shotErr.attrBase, a.carrier.shotErr.attrPerPoint], [0.45, 52, 0.35, 0.03, 1.3, 0.06]);
});

test('U89 the wall pass is played: the passer runs on into space', () => {
  let walls = 0;
  for (let seed = 1; seed <= 4; seed++) {
    const st = createMatch(matchSetup(teams, { seed, home: 'BRA', away: 'FRA', humans: [null, null], halfLength_s: 90, pitchScale: 1.5 })), c = createSim(T);
    let was = -1;
    for (let n = 0; n < 20000 && st.phase !== 'end'; n++) {
      c.step(st, [null, null]); const w = c.aiw;
      let now = -1;
      if (w && st.phase === 'play') for (let j = 0; j < 22; j++) if (w.role[j] === ROLE.RUN && w.markOf[j] === 5) now = j;
      if (now >= 0 && now !== was) walls++;
      was = now;
    }
  }
  assert.ok(walls >= 40, `wall runs ${walls}`);
  setPitchScale(1.5);
});

test('U89 the same match twice is the same match', () => {
  const play = () => { const st = createMatch(matchSetup(teams, { seed: 9, home: 'ARG', away: 'ITA', humans: [null, null], halfLength_s: 30, pitchScale: 1.5 })), c = createSim(T); for (let n = 0; n < 8000 && st.phase !== 'end'; n++) c.step(st, [null, null]); return hashState(st); };
  assert.equal(play(), play());
  setPitchScale(1.5);
});
