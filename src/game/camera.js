// camera.js — match camera (SYNTHESIS §2.8, data/tuning/camera.json).
// Presentation only: it reads the MatchState and never feeds the sim, so it
// may use plain Math. Positions are world px of screen (0, 0) (the renderer's
// camPx); the float camera is snapped to integers only at render time.
//
//   const cam = createCamera(T, { w: 320, h: 256 });
//   cam.reset(state);            // jump onto the ball
//   cam.update(state, dt);       // once per sim tick (keeps prev for interpolation)
//   cam.snap(alpha, outXY);      // interpolated, integer-snapped camPx
//
// target = ballGroundPx + clampLen(ballVelPx·lead_s, leadMax_px)
//          + attackBiasY_px toward the goal the ball holder attacks.
// Inside the deadzone (around the screen centre) the camera does not move;
// outside it follows at follow_hz (followShot_hz for fast balls,
// followScripted_hz in dead-ball phases), capped at maxSpeed_pxps, and clamped
// to the pitch plus clampMargin_px. Snap hysteresis: the integer camera moves
// only once the float is snapHysteresis_px past the current integer.

import { PX, SX, SY } from './pitch.js';
import { attackSign } from './common.js';

export function createCamera(T, { w = 320, h = 256 } = {}) {
  const C = T.camera, M = C.clampMargin_px;
  const lim = { x0: -M.side, x1: PX.width + M.side - (w - 1), y0: -M.top, y1: PX.length + M.bottom - (h - 1) };
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const cam = { x: 0, y: 0, px: 0, py: 0, ix: 0, iy: 0, lim };

  function target(state, out) {
    const b = state.ball;
    let tx = b.x * SX, ty = b.y * SY;
    let lx = b.vx * SX * C.lead_s, ly = b.vy * SY * C.lead_s;
    const l = Math.hypot(lx, ly);   // lint-allow: presentation (camera never feeds the sim)
    if (l > C.leadMax_px) { lx *= C.leadMax_px / l; ly *= C.leadMax_px / l; }
    tx += lx; ty += ly;
    const team = b.owner >= 0 ? state.players[b.owner].team : b.lastTeam;
    if (team === 0 || team === 1) ty += attackSign(team, state.half) * C.attackBiasY_px;
    out[0] = tx - w / 2; out[1] = ty - h / 2;
    return out;
  }
  const tgt = [0, 0];

  cam.reset = (state) => {
    target(state, tgt);
    cam.x = cam.px = clamp(tgt[0], lim.x0, lim.x1);
    cam.y = cam.py = clamp(tgt[1], lim.y0, lim.y1);
    cam.ix = Math.round(cam.x); cam.iy = Math.round(cam.y);
  };

  cam.update = (state, dt) => {
    cam.px = cam.x; cam.py = cam.y;
    target(state, tgt);
    const b = state.ball, fast = b.vx * b.vx + b.vy * b.vy > 400;
    const hz = state.phase !== 'play' ? C.followScripted_hz : fast ? C.followShot_hz : C.follow_hz;
    const dz = C.deadzone_px;
    let ex = tgt[0] - cam.x, ey = tgt[1] - cam.y;
    ex = Math.abs(ex) <= dz[0] ? 0 : ex - Math.sign(ex) * dz[0];
    ey = Math.abs(ey) <= dz[1] ? 0 : ey - Math.sign(ey) * dz[1];
    const k = 1 - Math.exp(-hz * dt);   // lint-allow: presentation
    let mx = ex * k, my = ey * k;
    const m = Math.hypot(mx, my), cap = C.maxSpeed_pxps * dt;   // lint-allow: presentation
    if (m > cap) { mx *= cap / m; my *= cap / m; }
    cam.x = clamp(cam.x + mx, lim.x0, lim.x1);
    cam.y = clamp(cam.y + my, lim.y0, lim.y1);
  };

  cam.snap = (alpha, out) => {
    const x = cam.px + (cam.x - cam.px) * alpha, y = cam.py + (cam.y - cam.py) * alpha;
    const hy = C.snapHysteresis_px ?? 0.5;
    if (Math.abs(x - cam.ix) > hy) cam.ix = Math.round(x);
    if (Math.abs(y - cam.iy) > hy) cam.iy = Math.round(y);
    out[0] = cam.ix; out[1] = cam.iy;
    return out;
  };
  return cam;
}
