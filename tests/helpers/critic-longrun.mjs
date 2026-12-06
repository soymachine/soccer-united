// critic-longrun.mjs — B1/physics-critic: a 10 000-tick ball workload (kicks
// every 75 ticks at both goals, 10–45 m/s, random aftertouch, some kicks
// started one tick before the window closes). Returns an FNV-1a hash chained
// over the raw float64 ball state + rngState every tick. Used in-process and
// in a `--jitless` child by tests/critic-b1.test.mjs (JIT-tier independence).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeTuning } from '../../src/game/tuning.js';
import { makeBall } from '../../src/game/state.js';
import { GOAL, CX, LENGTH } from '../../src/game/pitch.js';
import { makeBallParams, kickBall, applyAftertouch, createContacts } from '../../src/engine/physics/ball.js';
import { createGoals, stepBallTick } from '../../src/engine/physics/collide.js';
import { hashF64 } from '../../src/engine/math/hash.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const RAW = {};
for (const n of ['render', 'gameplay', 'ai', 'camera', 'anim']) RAW[n] = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tuning', `${n}.json`), 'utf8'));
const P = makeBallParams(makeTuning(RAW));
const GOALS = createGoals(GOAL, CX, LENGTH);
const DT = 1 / 60;

/** @returns {{ h: number, nC: number, finite: boolean }} */
export function run(seed, ticks = 10000) {
  const rng = { rngState: seed }, c = createContacts();
  const b = makeBall(); const buf = new Float64Array(8);
  let h = 0x811c9dc5, nC = 0;
  // test-side LCG (integer ops only) so the workload itself is engine-independent
  let r = seed >>> 0; const next = () => { r = (Math.imul(r, 1664525) + 1013904223) >>> 0; return r / 4294967296; };
  let sx = 0, sy = 0;
  for (let k = 0; k < ticks; k++) {
    if (k % 75 === 0) {
      b.flags = 0; b.x = 10 + next() * 48; b.y = next() < 0.5 ? 4 + next() * 20 : LENGTH - 4 - next() * 20; b.z = 0;
      const gy = b.y < 50 ? -1 : LENGTH + 1, gx = CX + (next() * 2 - 1) * 8, dx = gx - b.x, dy = gy - b.y, l = Math.sqrt(dx * dx + dy * dy);
      const v = 10 + next() * 35;
      kickBall(b, (dx / l) * v, (dy / l) * v, next() * 9, 1, 0);
      sx = next() * 2 - 1; sy = next() * 2 - 1;
      if (k % 4 === 0) b.at.t = P.atWindow - DT;      // window boundary: exactly one tick left
    }
    applyAftertouch(b, sx, sy, P, DT);
    stepBallTick(b, P, GOALS, null, -1, -1, rng, c);
    nC += c.n;
    buf[0] = b.x; buf[1] = b.y; buf[2] = b.z; buf[3] = b.vx; buf[4] = b.vy; buf[5] = b.vz; buf[6] = b.spin; buf[7] = rng.rngState;
    h = hashF64(buf, h);
  }
  const fin = [b.x, b.y, b.z, b.vx, b.vy, b.vz, b.spin].every(Number.isFinite);
  return { h: h >>> 0, nC, finite: fin };
}
