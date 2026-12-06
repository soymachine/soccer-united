// view/ball.js — MatchState ball → RenderView.ball (SYNTHESIS §2.7, §4.3).
//
// Presentation only (never feeds the sim). The sim ball has no orientation,
// so the view integrates one per render frame from the ball's motion, which
// makes the procedural panel pattern (render/ball.js) roll:
//   on the ground  ω = (−vy, vx, 0) / rollRadius  (no slip; rollRadius = the
//                  0.285 m RENDER radius, so the pattern turns at the speed
//                  the 2-px sprite appears to move) + (0, 0, spin·spinScale)
//   in the air     ω is kept from the last contact (spin about z still applies)
// and q ← normalize(q + ½·(0, ω)·q·dt) (body → world quaternion [w, x, y, z]).
//
//   const bv = createBallView(T);                 // T.render.ball (rollRadius_m, spinScale)
//   view.ball = bv.update(state.ball, frameDt, alpha, prevBall);   // reuses one object
//   bv.reset()                                    // back to the ref orientation (identity)
//
// The returned object is the RenderView.ball form { x, y, z, rot, hidden }
// (metres; z = height of the lowest point), read by passes/ball.js and the
// shadow pass's ball caster. Allocation-free per frame.

import { sqrt } from '../../engine/math/dmath.js';

export function createBallView(T) {
  const B = (T && T.render && T.render.ball) || {};
  const out = { x: 0, y: 0, z: 0, rot: [1, 0, 0, 0], hidden: false };
  const w = [0, 0, 0];
  const q = out.rot;

  /** Integrate q by angular velocity w over dt (first order, renormalised). */
  function integrate(dt) {
    const hx = 0.5 * w[0] * dt, hy = 0.5 * w[1] * dt, hz = 0.5 * w[2] * dt;
    const a = q[0], b = q[1], c = q[2], d = q[3];
    // (0, h) ⊗ q
    const nw = a - (hx * b + hy * c + hz * d);
    const nx = b + (hx * a + hy * d - hz * c);
    const ny = c + (hy * a + hz * b - hx * d);
    const nz = d + (hz * a + hx * c - hy * b);
    const n = sqrt(nw * nw + nx * nx + ny * ny + nz * nz) || 1;
    q[0] = nw / n; q[1] = nx / n; q[2] = ny / n; q[3] = nz / n;
  }

  return {
    ball: out,
    /** Angular velocity in use (rad/s, world axes) — QA. */
    omega: w,
    reset() { q[0] = 1; q[1] = 0; q[2] = 0; q[3] = 0; w[0] = w[1] = w[2] = 0; },
    /**
     * @param {object} b      MatchState ball (x, y, z, vx, vy, spin, flags)
     * @param {number} dt     render frame time (s)
     * @param {number} [alpha] interpolation factor toward b from prev (loop.js)
     * @param {object} [prev] previous-tick ball for interpolation
     */
    update(b, dt, alpha = 1, prev = null) {
      if (!b) { out.hidden = true; return out; }
      out.hidden = false;
      if (prev && alpha < 1) {
        out.x = prev.x + (b.x - prev.x) * alpha; out.y = prev.y + (b.y - prev.y) * alpha; out.z = prev.z + (b.z - prev.z) * alpha;
      } else { out.x = b.x; out.y = b.y; out.z = b.z; }
      const R = B.rollRadius_m ?? 0.285, spin = (b.spin || 0) * (B.spinScale ?? 1);
      if ((b.z || 0) < 0.02) { w[0] = -(b.vy || 0) / R; w[1] = (b.vx || 0) / R; }
      w[2] = spin;
      if (dt > 0) integrate(dt > 0.1 ? 0.1 : dt);
      return out;
    },
  };
}
