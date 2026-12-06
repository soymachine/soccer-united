// physics-scenario.mjs — a deterministic physics workload shared by
// tests/physics.test.mjs (Node) and the same test's Chromium run: 22 movers
// with PRNG-driven intents + separation, and a ball kicked at the goals every
// second with aftertouch, bouncing off posts, nets and bodies. Returns a tape
// of FNV-1a hashes over the raw float64 state (bit-exact, no quantization).
import { makeTuning } from '../../src/game/tuning.js';
import { createMatch } from '../../src/game/state.js';
import { GOAL, CX, LENGTH } from '../../src/game/pitch.js';
import { makeBallParams, kickBall, applyAftertouch, createContacts } from '../../src/engine/physics/ball.js';
import { createGoals, stepBallTick } from '../../src/engine/physics/collide.js';
import { makeMoverParams, makeSeparationParams, stepMover, separateMovers } from '../../src/engine/physics/kinematic.js';
import { rand } from '../../src/engine/math/prng.js';
import { sincos, TAU } from '../../src/engine/math/dmath.js';
import { hashF64 } from '../../src/engine/math/hash.js';

/**
 * @param {object} rawTuning { gameplay, ... } parsed JSON
 * @param {number} [ticks=1200]
 * @returns {{ tape: number[], final: number, contacts: number }}
 */
export function runPhysicsScenario(rawTuning, ticks = 1200, seed = 1234) {
  const T = makeTuning(rawTuning);
  const st = createMatch({ seed });
  const P = makeBallParams(T);
  const goals = createGoals(GOAL, CX, LENGTH);
  const S = makeSeparationParams(T);
  const MP = st.players.map((p) => makeMoverParams(T, 3 + (p.id % 7), false));
  const contacts = createContacts();
  const intent = st.players.map(() => [0, 0]);
  const sc = [0, 0], dt = 1 / 60;
  const tape = [];
  const buf = new Float64Array(7 + 22 * 5);
  let nContacts = 0, kicker = -1, stick = [0, 0];
  for (let tick = 0; tick < ticks; tick++) {
    // AI-ish intents re-rolled every 12 ticks (staggered)
    for (let i = 0; i < 22; i++) {
      if ((tick + i) % 12 === 0) {
        const p = st.players[i];
        // drift toward the ball with noise
        const a = rand(st) * TAU, m = rand(st);
        sincos(a, sc);
        const tx = st.ball.x - p.x, ty = st.ball.y - p.y;
        const tl = Math.sqrt(tx * tx + ty * ty) + 1e-9;
        intent[i][0] = (tx / tl) * 6 + sc[1] * 5 * m;
        intent[i][1] = (ty / tl) * 6 + sc[0] * 5 * m;
      }
    }
    // a kick at a goal every 60 ticks, aftertouch stick random
    if (tick % 60 === 0) {
      const b = st.ball;
      b.flags = 0;
      b.x = 20 + rand(st) * 28; b.y = (tick / 60) & 1 ? 80 + rand(st) * 15 : 10 + rand(st) * 15; b.z = 0;
      const gy = (tick / 60) & 1 ? LENGTH + 1 : -1;
      const gx = CX + (rand(st) * 2 - 1) * 7;
      const dx = gx - b.x, dy = gy - b.y, l = Math.sqrt(dx * dx + dy * dy);
      const v = 18 + rand(st) * 14, vz = rand(st) * 6;
      kicker = (tick / 60) % 22;
      kickBall(b, (dx / l) * v, (dy / l) * v, vz, 1, kicker);
      sincos(rand(st) * TAU, sc); stick = [sc[1], sc[0]];
    }
    applyAftertouch(st.ball, stick[0], stick[1], P, dt);
    for (let i = 0; i < 22; i++) stepMover(st.players[i], intent[i][0], intent[i][1], MP[i], dt);
    separateMovers(st.players, S, dt);
    stepBallTick(st.ball, P, goals, st.players, -1, st.ball.at.t < 0.25 ? kicker : -1, st, contacts);
    nContacts += contacts.n;
    if (tick % 60 === 59) {
      const b = st.ball;
      buf[0] = b.x; buf[1] = b.y; buf[2] = b.z; buf[3] = b.vx; buf[4] = b.vy; buf[5] = b.vz; buf[6] = b.spin;
      for (let i = 0; i < 22; i++) {
        const p = st.players[i], o = 7 + i * 5;
        buf[o] = p.x; buf[o + 1] = p.y; buf[o + 2] = p.vx; buf[o + 3] = p.vy; buf[o + 4] = p.face;
      }
      tape.push((hashF64(buf) ^ st.rngState) >>> 0);
    }
  }
  return { tape, final: tape[tape.length - 1] >>> 0, contacts: nContacts };
}
