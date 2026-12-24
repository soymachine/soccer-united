// U96: the hardest shots held back, no wall for a team-mate's ball, the back line follows its attack.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch, createInput, inputFromVector } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { topShot } from '../src/game/actions.js';
import * as P from '../src/game/pitch.js';
import { attackSign } from '../src/game/common.js';

const D = loadData();

test('topShot: soft shots untouched, hard ones held back, order kept, SIMULATION without it', () => {
  const S = D.T.gameplay.kicks.shot;
  assert.equal(topShot(S, 30), 30);
  assert.ok(topShot(S, 70) < 57 && topShot(S, 70) > 48);
  assert.ok(topShot(S, 60) < topShot(S, 70));
  assert.equal(topShot({ ...S, top: null }, 70), 70);
  assert.equal(D.T.gameplay.simulation.overlay.gameplay.kicks.shot.top, null);
});

/** A long lofted pass (75 % bar) of the person's side to a still mate: what his first contact is. */
function longPass(sim, seed) {
  const T = D.T, st = createMatch(matchSetup(D.teams, { seed, home: 'BRA', away: 'ITA', pitchScale: 1.95, halfLength_s: 600, sim, T, humans: [{ team: 0 }, null] })), run = createSim(T), inp = [createInput(), null];
  for (let k = 0; k < 4000 && st.phase !== 'play'; k++) run.step(st, [null, null]);
  st.aux.offRule = 0;
  const sg = attackSign(0, st.half), W = P.WIDTH, L = P.LENGTH;
  for (let j = 1; j < 22; j++) if (j !== 11) { const q = st.players[j]; q.x = 2 + j % 11; q.y = L / 2 - sg * L * (j < 11 ? 0.35 : 0.42); q.vx = q.vy = 0; q.act = 'idle'; }
  const p = st.players[6], q = st.players[9], b = st.ball;
  p.x = W / 2; p.y = L / 2 - sg * 8; p.vx = p.vy = 0; p.face = Math.atan2(sg, 0); q.x = W / 2 + (seed % 3 - 1) * 2.5; q.y = p.y + sg * 35; q.vx = q.vy = 0;
  b.x = p.x; b.y = p.y + sg * 0.7; b.z = b.vx = b.vy = b.vz = 0; b.owner = 6; b.flags = 0; b.lastTeam = 0; b.lastTouch = 6;
  for (const z of st.players) if (z.ctrl === 0) z.ctrl = -1;
  st.ctrlOf[0] = 6; p.ctrl = 0;
  const hold = Math.round(0.75 * T.gameplay.controls.barTime_s * 60);
  let kicked = false;
  for (let t = 0; t < 420; t++) {
    inputFromVector(0, t <= hold ? sg : 0, false, t < hold, inp[0]);
    for (const e of run.step(st, inp)) { if (e.kind === 'kick' && e.by === 6) kicked = true; else if (kicked && e.kind === 'deflect') return 'wall'; }
    if (kicked && b.owner >= 0) return b.owner === 6 ? 'self' : 'clean';
    if (kicked && st.phase !== 'play') return 'gone';
  }
  return 'none';
}
test('a long lofted pass is controlled, not bounced off the receiver (both modes)', () => {
  for (const sim of [false, true]) {
    const r = Array.from({ length: 12 }, (_, s) => longPass(sim, s + 1)), clean = r.filter((x) => x === 'clean').length;
    assert.ok(clean >= 10, `${sim ? 'sim' : 'arcade'}: ${r}`);
  }
});

test('HUGE: in a settled attack near the box the centre-backs are up with their team', () => {
  let n = 0, gap = 0;
  for (const seed of [6, 7]) {
    const st = createMatch(matchSetup(D.teams, { seed, home: 'BRA', away: 'ITA', pitchScale: 1.95, halfLength_s: 180, sim: true, T: D.T })), run = createSim(D.T);
    for (let k = 0, team = -1, since = 0; k < 24000 && st.phase !== 'fulltime'; k++) {
      run.step(st, [null, null]);
      const o = st.ball.owner; if (st.phase !== 'play' || o < 0) continue;
      const t = o / 11 | 0, sg = attackSign(t, st.half), d = (y) => (sg > 0 ? y : P.LENGTH - y);
      if (t !== team) { team = t; since = k; }
      if (k - since < 360 || d(st.ball.y) < 0.78 * P.LENGTH) continue;
      const cb = st.players.slice(t * 11 + 1, t * 11 + 11).filter((p) => p.role === 'DF').map((p) => d(p.y)).sort((a, b) => a - b);
      n++; gap += d(st.ball.y) - (cb[0] + cb[1]) / 2;
    }
  }
  assert.ok(n > 100, `samples ${n}`);
  assert.ok(gap / n < 58, `ball to defence ${(gap / n).toFixed(1)} m (70-88 before U96)`);
});
