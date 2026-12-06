// det-vectors.mjs — deterministic workload shared by the Node determinism
// test and the Chromium check (tests/browser-determinism.test.mjs). It must
// import only engine/game modules that run in both environments.
//
// computeVectors() returns plain JSON: exact float64 bit patterns (hex) for
// dmath over a fixed input set, prng outputs, and state hashes from a
// pseudo-sim tape that uses dmath + prng + state.quantize/hashState.

import * as dm from '../../src/engine/math/dmath.js';
import { mulberry32, rand } from '../../src/engine/math/prng.js';
import { f64hex, hashF64 } from '../../src/engine/math/hash.js';
import { createMatch, quantize, hashState, clone } from '../../src/game/state.js';

/** Fixed input set: a deterministic spread of magnitudes incl. edge cases. */
export function inputs() {
  const g = mulberry32(0xC0FFEE);
  const xs = [0, -0, 1e-300, 1e-9, 0.5, 1, 2, 3.141592653589793, 1.5707963267948966, -1.5707963267948966,
    0.7853981633974483, 10, 100, 1000, 12345.678, -0.1, -7.25, 709, -745, 1e6];
  for (let i = 0; i < 2000; i++) {
    const e = g.float() * 8 - 4;                // 10^-4 .. 10^4
    let m = 1; for (let k = 0; k < Math.abs(Math.round(e)); k++) m *= 10;
    if (e < 0) m = 1 / m;
    xs.push((g.float() * 2 - 1) * m);
  }
  return xs;
}

export function computeVectors() {
  const xs = inputs();
  const out = { n: xs.length, fn: {}, hash: {} };
  const unary = { sin: dm.sin, cos: dm.cos, tan: dm.tan, atan: dm.atan, exp: (x) => dm.exp(x / 10),
    log: (x) => dm.log(Math.abs(x)), sqrt: (x) => dm.sqrt(Math.abs(x)), cbrt: dm.cbrt,
    asin: (x) => dm.asin(x / 1e4), wrap: dm.wrapAngle };
  for (const [name, f] of Object.entries(unary)) {
    const vals = xs.map(f);
    out.fn[name] = vals.map(f64hex);
    out.hash[name] = hashF64(vals);
  }
  const ys = xs.slice().reverse();
  const at2 = xs.map((x, i) => dm.atan2(ys[i], x));
  out.fn.atan2 = at2.map(f64hex); out.hash.atan2 = hashF64(at2);
  const pw = xs.map((x, i) => dm.pow(Math.abs(x) % 50, (ys[i] % 7)));
  out.fn.pow = pw.map(f64hex); out.hash.pow = hashF64(pw);

  // PRNG stream.
  const g = mulberry32(12345);
  out.prng = Array.from({ length: 64 }, () => g.next());

  // Pseudo-sim tape: 600 ticks of dmath/prng-driven motion over a real MatchState.
  const s = createMatch({ seed: 42, humans: [{ team: 0 }, { team: 1 }] });
  const dt = 1 / 60;
  out.tape = [];
  for (let t = 0; t < 600; t++) {
    for (const p of s.players) {
      const a = rand(s) * dm.TAU, sp = 3 + rand(s) * 5;
      p.vx = dm.cos(a) * sp; p.vy = dm.sin(a) * sp;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.face = dm.atan2(p.vy, p.vx);
    }
    const b = s.ball;
    if (t % 90 === 0) { b.vx = (rand(s) - 0.5) * 40; b.vy = (rand(s) - 0.5) * 40; b.vz = rand(s) * 10; b.spin = rand(s) * 2 - 1; }
    const sp = dm.hypot(b.vx, b.vy);
    b.vx -= 0.01 * sp * b.vx * dt; b.vy -= 0.01 * sp * b.vy * dt;
    b.vz -= 11 * dt; b.z += b.vz * dt; if (b.z < 0) { b.z = 0; b.vz = -0.55 * b.vz; }
    b.x += b.vx * dt; b.y += b.vy * dt;
    b.spin *= dm.exp(-dt / 1.4);
    s.tick++; s.clock += dt; s.phaseT += dt;
    if (t % 60 === 59) { quantize(s); out.tape.push(hashState(s)); }
  }
  out.finalHash = hashState(clone(s));
  return out;
}
