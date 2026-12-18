// kickplan.js — U9 (owner round 9) kick planning for the human charge-bar kicks and the
// short pass: closed-form ground-roll speeds and a numeric lofted-carry solver, both on the
// live ball parameters (ctx.BP: gravity, drag, rolling friction, ball physics options), so a
// pass lands / arrives where it was planned whatever the BALL PHYSICS options are.
//
//   barFrac(C, t, shot)             charge fraction 0..1 of a button held t s (controls.barTime_s; SHOOT shotBarTime_s)
//   rollV0ForArrival(BP, d, va)     ground speed that arrives at d metres with speed va
//   rollV0ForTime(BP, d, t)         ground speed that covers d metres in t s
//   rollTime(BP, v0, d)             time a ground ball from v0 needs for d metres (1e9 = stops short)
//   loftCarry(BP, vxy, vz, out)     first-landing distance + flight time of a free lofted kick (out[0], out[1])
//   solveLoft(BP, vz, d, out)       horizontal speed of a lofted kick with launch vz that lands d metres away
//                                   (out[0] = vxy, out[1] = flight time)
//
// Ground model (engine/physics/ball.js, rolling): dv/dt = −(L·v + C), L = rollLin, C = rollConst:
//   v(t) = (v0 + C/L)·e^(−L t) − C/L,  s(t) = (v0 + C/L)(1 − e^(−L t))/L − (C/L)·t,
//   s(v) = (v0 − v)/L − (C/L²)·ln((L v0 + C)/(L v + C)).
// The kick speed the sim applies is × BP.speedMul (actions.kick): callers divide by it.
// Deterministic: dmath exp / log only; allocation-free (module scratch).

import { exp, log } from '../engine/math/dmath.js';
import { stepBallP, createContacts } from '../engine/physics/ball.js';

const _b = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0 };
const _contacts = createContacts(4);
const _o = new Float64Array(2);

/**
 * Charge fraction of a button held t seconds: 0 at the press → 1 at controls.barTime_s (B / Y), or at
 * controls.shotBarTime_s for the SHOOT button (shot = true; U22 D-U22-C1, falls back to barTime_s).
 */
export function barFrac(C, t, shot = false) {
  const T = (shot ? C.shotBarTime_s : 0) || (C.barTime_s ?? 0.55);
  if (!(t > 0)) return 0;
  return t >= T ? 1 : t / T;
}

/** Rolling distance from speed v0 down to speed v (v ≤ v0). */
function rollDist(L, C, v0, v) {
  if (L < 1e-9) return (v0 * v0 - v * v) / (2 * C);
  return (v0 - v) / L - (C / (L * L)) * log((L * v0 + C) / (L * v + C));
}

/** Ground speed (m/s, before speedMul) that reaches d metres with speed va (bisection, 32 steps). */
export function rollV0ForArrival(BP, d, va) {
  const L = BP.rollLin, C = BP.rollConst;
  if (!(d > 0)) return va;
  let lo = va, hi = va + 80;
  for (let k = 0; k < 32; k++) {
    const m = 0.5 * (lo + hi);
    if (rollDist(L, C, m, va) < d) lo = m; else hi = m;
  }
  return 0.5 * (lo + hi);
}

/** Ground speed (m/s, before speedMul) that covers d metres in t seconds (closed form). */
export function rollV0ForTime(BP, d, t) {
  const L = BP.rollLin, C = BP.rollConst;
  if (!(t > 1e-3)) t = 1e-3;
  if (L < 1e-9) return d / t + 0.5 * C * t;
  const k = C / L;
  return ((d + k * t) * L) / (1 - exp(-L * t)) - k;
}

/** Time (s) a ground ball kicked at v0 takes to cover d metres; 1e9 when it stops short. */
export function rollTime(BP, v0, d) {
  const L = BP.rollLin, C = BP.rollConst;
  if (!(d > 0)) return 0;
  if (rollDist(L, C, v0, 0) < d) return 1e9;
  // bisection on t over s(t) (monotone while v > 0)
  let lo = 0, hi = 30;
  for (let k = 0; k < 40; k++) {
    const m = 0.5 * (lo + hi);
    const s = L < 1e-9 ? v0 * m - 0.5 * C * m * m : ((v0 + C / L) * (1 - exp(-L * m))) / L - (C / L) * m;
    const v = L < 1e-9 ? v0 - C * m : (v0 + C / L) * exp(-L * m) - C / L;
    if (v > 0 && s < d) lo = m; else hi = m;
  }
  return 0.5 * (lo + hi);
}

/**
 * Free lofted kick from the ground (vxy along +x, launch vz), stepped with the real air model
 * (stepBallP: gravity, drag) until the first landing: out[0] = carry (m), out[1] = flight time (s).
 */
export function loftCarry(BP, vxy, vz, out = _o) {
  const b = _b;
  b.x = 0; b.y = 0; b.z = 0; b.vx = vxy; b.vy = 0; b.vz = vz; b.spin = 0;
  let n = 0;
  const max = 8 / BP.dt;
  while (n < max) {
    _contacts.n = 0;
    stepBallP(b, BP, _contacts);
    n++;
    if (b.z <= 0) break;
  }
  out[0] = b.x; out[1] = n * BP.dt;
  return out;
}

/** Horizontal speed of a lofted kick with launch vz that first lands d metres away (out[0]); out[1] flight time. */
export function solveLoft(BP, vz, d, out = _o) {
  let lo = 0.5, hi = 60;
  for (let k = 0; k < 18; k++) {
    const m = 0.5 * (lo + hi);
    loftCarry(BP, m, vz, out);
    if (out[0] < d) lo = m; else hi = m;
  }
  const v = 0.5 * (lo + hi);
  loftCarry(BP, v, vz, out);
  out[0] = v;
  return out;
}
