// U74: a better keeper and his dive along the ground (D-U74-1, 2).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadData } from './helpers/sim-harness.mjs';
import { makeBallParams } from '../src/engine/physics/ball.js';
import { CX } from '../src/game/pitch.js';
import { runShot, solveLaunch } from '../tools/qa/keeper-dive-probe.mjs';

const { T, teams } = loadData(), BP = makeBallParams(T);
// U89: the shooter's rebounds at the pace and power he had when this was measured
Object.assign(T.gameplay.player, { topSpeed_mps: 11.05, speedAttrBase: 0.85, speedAttrPerPoint: 0.03, withBallMul: 0.92 }); Object.assign(T.gameplay.kicks.shot, { powerMul: 1.35, attrBase: 0.8, attrPerPoint: 0.04, top: null });   // U96: nor the hardest shots held back
T.gameplay.duel = null; T.ai.roles.second = null;   // U92: nor the second balls and blocks
const shots = () => {
  const o = { n: 0, dived: 0, conceded: 0 }; let id = 0;
  for (const d of [13, 18, 23, 14, 19, 24, 15, 20, 25]) for (const sx of [-6, 0, 6]) for (const tx of [-5.5, -4, 4, 5.5]) for (const v of [22, 28]) for (const keeping of [5, 8]) {
    const c = { id: id++, kind: 'on', from: [CX + sx, d], to: [CX + tx, 0, 0.12], v, spin: 0, keeping }, w = runShot(T, teams, c, true, solveLaunch(BP, c));
    o.n++; if (w.dive) o.dived++; if (w.outcome === 'goal') o.conceded++;
  }
  return o;
};

test('low shots away from him: he dives at them along the ground and lets in fewer than when he ran across', () => {
  const K = T.gameplay.keeper, A = T.ai.keeper, now = shots();
  assert.ok(now.dived >= 0.6 * now.n, `dived at ${now.dived} of ${now.n}`);
  assert.ok(now.conceded <= 0.25 * now.n, `conceded ${now.conceded} of ${now.n}`);
  const was = [K.diveSpeed_mps, K.lowReach_m, K.lowEdgeMul, K.leapLoss, K.reflexSaveP, A.lowSet_m];
  try {
    K.diveSpeed_mps = 8.8; K.lowReach_m = 0; K.lowEdgeMul = 0.75; K.leapLoss = 0.3; K.reflexSaveP = 0.4; A.lowSet_m = 0;
    const old = shots();
    assert.ok(old.dived < 0.6 * now.dived, `before ${old.dived}, now ${now.dived} dives`);
    assert.ok(now.conceded <= old.conceded, `before ${old.conceded}, now ${now.conceded} goals`);
  } finally { [K.diveSpeed_mps, K.lowReach_m, K.lowEdgeMul, K.leapLoss, K.reflexSaveP, A.lowSet_m] = was; }
});

test('the ground dive clip lies on the grass from its third key; the high dive is still in the air', () => {
  const read = (n) => JSON.parse(fs.readFileSync(new URL(`../data/anim/${n}.json`, import.meta.url), 'utf8'));
  const low = read('dive_low'), high = read('dive');
  assert.equal(low.frames.length, high.frames.length);
  assert.ok(low.frames[2].root[2] < -2.5 && low.events.ground[0] === 2);
  assert.ok(high.frames[3].root[2] > low.frames[3].root[2] + 2);
});

test('SIMULATION keeps the keeper it had', () => {
  const o = T.gameplay.simulation.overlay;
  assert.equal(o.ai.keeper.lowSet_m, 0); assert.equal(o.gameplay.keeper.lowReach_m, 0); assert.equal(o.gameplay.keeper.lowEdgeMul, 0.75);
});
