// U15 AI: winger runs that call for the ball, short support (OFFER), 2 v 1 on good carriers (DOUBLE),
// basculación (the block slides to the ball side), more through-ball power, shorter lofted passes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadData, matchSetup } from './helpers/sim-harness.mjs';
import { createMatch } from '../src/game/state.js';
import { createSim } from '../src/game/sim.js';
import { CX, WIDTH } from '../src/game/pitch.js';
import { ROLE } from '../src/game/ai/roles.js';
import { formationTarget } from '../src/game/ai/shape.js';

const { T, teams } = loadData();

function runRoles(seed, ticks, home = 'ESP', away = 'BRA') {
  const st = createMatch(matchSetup(teams, { seed, home, away, humans: [null, null] })), sim = createSim(T);
  const seen = { run: 0, offer: 0, double: 0, call: 0, offerNear: 0 };
  for (let k = 0; k < ticks; k++) {
    sim.step(st, [null, null]);
    if (st.phase !== 'play' || !sim.aiw) continue;
    const r = sim.aiw.role, b = st.ball;
    let nOffer = [0, 0];
    for (let i = 0; i < 22; i++) {
      if (r[i] === ROLE.RUN) seen.run++;
      if (r[i] === ROLE.DOUBLE) seen.double++;
      if (sim.aiw.call[i]) seen.call++;
      if (r[i] === ROLE.OFFER) {
        seen.offer++; nOffer[st.players[i].team]++;
        const p = st.players[i], o = st.players[b.owner];
        if (o && Math.hypot(p.x - o.x, p.y - o.y) < 20) seen.offerNear++;   // lint-allow: test
      }
    }
    assert.ok(nOffer[0] <= 2 && nOffer[1] <= 2, 'only some come short (offerN)');
  }
  return seen;
}

test('winger runs call for the ball, a couple of mates come short, good carriers get doubled', () => {
  const s = runRoles(3, 60 * 120);
  assert.ok(s.run > 100, `winger runs ${s.run}`);
  assert.equal(s.call, s.run, 'every run calls for the ball');
  assert.ok(s.offer > 1000, `offers ${s.offer}`);
  assert.ok(s.offerNear / s.offer > 0.5, 'offering players are near the carrier');
  assert.ok(s.double > 20, `2 v 1 ticks ${s.double}`);
});

test('basculación: out of possession the block slides further to the ball side and closes up', () => {
  const st = createMatch(matchSetup(teams, { seed: 5, home: 'ESP', away: 'BRA', humans: [null, null] })), sim = createSim(T);
  for (let k = 0; k < 600 && st.phase !== 'play'; k++) sim.step(st, [null, null]);
  sim.step(st, [null, null]);
  const out = new Float64Array(2), xs = (ballX, Tm) => {
    st.ball.x = ballX;
    const v = sim.AIt[0].formations, keep = v.bascula;
    if (Tm === 0) v.bascula = 0;
    const r = [];
    for (let i = 1; i < 11; i++) { formationTarget(sim, st, i, 1, out); r.push(out[0]); }
    v.bascula = keep;
    return r;
  };
  const right = CX + 0.35 * WIDTH;
  const off = xs(right, 0), on = xs(right, 1);
  const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  assert.ok(mean(on) > mean(off) + 2, `slides to the ball side ${mean(off).toFixed(1)} → ${mean(on).toFixed(1)}`);
  const spread = (a) => Math.max(...a) - Math.min(...a);
  assert.ok(spread(on) < spread(off), 'closes up');
});

test('through pass faster, lofted pass shorter (U15 tuning)', () => {
  const K = T.gameplay.kicks;
  assert.ok(K.thruPass.v_mps[1] >= 38 && K.thruPass.vMul > 1 && K.thruPass.vFloor_mps[1] >= 25);
  assert.ok(K.loftPass.dist_m[1] <= 45);
});
