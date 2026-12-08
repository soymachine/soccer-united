// view/ball.js — MatchState ball → RenderView.ball (SYNTHESIS §2.7, §4.3).
//
// Presentation only (never feeds the sim). The sim ball has no orientation,
// so the view integrates one per render frame from the ball's motion, which
// makes the procedural panel pattern (render/ball.js) roll:
//   on the ground  ω = (−vy, vx, 0) / rollRadius  (no slip; rollRadius = the
//                  0.285 m RENDER radius, so the pattern turns at the speed
//                  the 2-px sprite appears to move) + (0, 0, spin·spinScale)
//   in the air     ω eases toward airSpin × the rolling ω of the current
//                  horizontal velocity (a kicked ball keeps turning the way it
//                  travels; U3) + spin about z
//   held / at rest ω eases to 0
//   |ω| is clamped to maxOmega_radps: above ~0.6 rad per 60 Hz frame the
//   6×6-px pattern strobes and reads as turning backwards (wagon wheel).
// U3 (D-U3-front-1): callers MUST pass the elapsed time. The match view passed
// dt = 0 every frame since B3, so the pattern never rolled in the game;
// updateAt(b, t, …) derives dt from a monotonic (sim) time instead.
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

import { BALL_FLAGS } from '../state.js';

const HELD = BALL_FLAGS.HELD;

export function createBallView(T) {
  const B = (T && T.render && T.render.ball) || {};
  const out = { x: 0, y: 0, z: 0, rot: [1, 0, 0, 0], hidden: false };
  const w = [0, 0, 0];
  const q = out.rot;
  let lastT = -1e9;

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
    reset() { q[0] = 1; q[1] = 0; q[2] = 0; q[3] = 0; w[0] = w[1] = w[2] = 0; lastT = -1e9; },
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
      if (!(dt > 0)) return out;
      if (dt > 0.1) dt = 0.1;
      const R = B.rollRadius_m ?? 0.285, spin = (b.spin || 0) * (B.spinScale ?? 1);
      const held = ((b.flags | 0) & HELD) !== 0;
      const vx = held ? 0 : (b.vx || 0), vy = held ? 0 : (b.vy || 0);
      let tx = -vy / R, ty = vx / R;
      if (held) { tx = 0; ty = 0; }
      if ((b.z || 0) < 0.02 || held) { w[0] = tx; w[1] = ty; }
      else {
        // airborne: ease toward airSpin × rolling ω (time constant airEase_s)
        const as = B.airSpin ?? 0.6, k = dt / ((B.airEase_s ?? 0.08) + dt);
        w[0] += (tx * as - w[0]) * k; w[1] += (ty * as - w[1]) * k;
      }
      w[2] = held ? 0 : spin;
      const m2 = w[0] * w[0] + w[1] * w[1] + w[2] * w[2], mx = B.maxOmega_radps ?? 34;
      if (m2 > mx * mx) { const f = mx / sqrt(m2); w[0] *= f; w[1] *= f; w[2] *= f; }
      integrate(dt);
      return out;
    },
    /**
     * update() with dt = t − (t of the previous call) for a monotonic time t (s),
     * e.g. (state.tick + alpha) / 60. Backward jumps (replay seek) and gaps > 0.1 s
     * do not rotate the ball; the same t twice (pause) gives dt 0.
     */
    updateAt(b, t, alpha = 1, prev = null) {
      let dt = t - lastT;
      lastT = t;
      if (!(dt > 0) || dt > 0.1) dt = 0;
      return this.update(b, dt, alpha, prev);
    },
  };
}
