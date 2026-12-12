// camera.js — match camera (SYNTHESIS §2.8, games-look.md §0/§1.1, data/tuning/camera.json).
// Presentation only: it reads the MatchState and never feeds the sim, so it
// may use plain Math (lines marked lint-allow). Positions are world px of
// screen (0, 0) (the renderer's camPx); the float camera is snapped to
// integers only at render time.
//
//   const cam = createCamera(T, { w: 320, h: 256 });
//   cam.reset(state);                 // jump onto the ball
//   cam.update(state, dt);            // once per sim tick (keeps prev for interpolation)
//   cam.snap(alpha, outXY);           // interpolated, integer-snapped, clamped camPx
//   cam.panTo(xPx, yPx, dur_s)        // scripted ease-in-out pan to a world-px point (centred)
//   cam.panToBall(state, dur_s)       //   … to the ball's follow target (restarts, kick-offs)
//   cam.focus(i)                      // follow player i instead of the ball (goal: hold on scorer); -1 = ball
//   cam.focus(i, true)                // U4: … even when he is sent off (the walk-off: the camera follows him off)
//   cam.pair(i)                       // U4: frame the referee AND player i (card: approach + raise); -1 = ball
//   cam.spot(xm, ym)                  // U4: hold on a pitch point (m) — the foul spot while play is stopped
//   cam.place(xPx, yPx)               // jump so that world point is centred (intro pans start here)
//   cam.mode                          // 'follow' | 'pan' | 'focus' | 'pair' | 'spot'
//   cam.lim                           // integer clamp box of camPx { x0, x1, y0, y1 }
//   cam.setView(w, h)                 // U2: the visible frame changed (zoom / resize): keeps the view
//                                     // centre, recomputes the clamp box; deadzone and look-ahead scale
//                                     // with the view (camera.json `viewScale`)
//
// Follow (90s overhead style: ball-led, smooth, no zoom):
//   target = ballGroundPx + lead + attack bias, where
//     lead       = clampLen(ballVelPx · lead_s, leadMax_px), low-passed at
//                  leadSmooth_hz so a kick does not whip the view in one tick
//                  (the lead then eases in: a long ball still pulls the view
//                  ahead, as in the genre, but without a jolt);
//     look-ahead = attackBiasY_px toward the goal the ball's team attacks,
//                  also low-passed (it flips on a change of possession);
//     windup     = windupLead_px along the facing of a human player who holds
//                  fire for a driven kick (U1), added to the lead before the low-pass.
//   Inside the deadzone (around the screen centre) the camera does not move;
//   outside it follows at follow_hz (followShot_hz for fast balls,
//   followScripted_hz in dead-ball phases), capped at maxSpeed_pxps.
// Clamp: the view stays inside the pitch lines expanded by clampMargin_px
//   (integer box `lim`); both the float camera and the snapped integer are
//   clamped, so nothing beyond the clamp is ever shown.
// Snap [LOCK integer]: the integer camera moves only once the interpolated
//   float is more than snapHysteresis_px away from it, and moves against the
//   direction of its last move only once the float is snapReverse_px away
//   (so a 1-px there-and-back cannot happen: tests/camera.test.mjs frame-diffs
//   60 s of play at three display rates).
//   Resting on a clamp edge, the integer leaves it only once the float is a
//   full pixel inside (the float wiggles there when the target is beyond it).

import { PX, SX, SY, SZ } from './pitch.js';
import { attackSign, isWindingUp } from './common.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
/** Ease-in-out (smoothstep) on t ∈ [0, 1]. */
export const easeInOut = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export function createCamera(T, { w = 320, h = 256 } = {}) {
  const C = T.camera, M = C.clampMargin_px;
  // integer clamp box (camPx of the top-left pixel); the last visible pixel is camPx + w − 1
  const lim = { x0: 0, x1: 0, y0: 0, y1: 0 };
  // U2: view-relative factors (1 at the 320×256 frame the camera.json px values were tuned on)
  const VS = C.viewScale || {};
  const vsLo = VS.min ?? 0.75, vsHi = VS.max ?? 1.5;
  let fx = 1, fy = 1, dzx = C.deadzone_px[0], dzy = C.deadzone_px[1], leadMax = C.leadMax_px, biasY = C.attackBiasY_px, windK = 1;
  function setLimits() {
    lim.x0 = Math.floor(-M.side); lim.x1 = Math.ceil(PX.width + M.side - (w - 1));
    lim.y0 = Math.floor(-M.top); lim.y1 = Math.ceil(PX.length + M.bottom - (h - 1));
    // a pitch narrower / shorter than the view (U2: small pitch + far zoom) would invert
    // the box: the view is centred on the pitch on that axis
    if (lim.x1 < lim.x0) lim.x0 = lim.x1 = Math.round((PX.width - (w - 1)) / 2);
    if (lim.y1 < lim.y0) lim.y0 = lim.y1 = Math.round((PX.length - (h - 1)) / 2);
    const cl = (v) => (v < vsLo ? vsLo : v > vsHi ? vsHi : v);
    fx = w / 320; fy = h / 256;
    // deadzone ∝ the view (a fixed fraction of the screen); look-ahead ∝ the view, clamped,
    // so a far zoom does not throw the ball to the screen edge and a near one still leads
    dzx = C.deadzone_px[0] * fx; dzy = C.deadzone_px[1] * fy;
    const fl = cl(Math.min(fx, fy));
    leadMax = C.leadMax_px * fl; windK = fl; biasY = C.attackBiasY_px * cl(fy);
  }
  setLimits();
  const leadHz = C.leadSmooth_hz ?? 6;
  const windLead = C.windupLead_px ?? 0;
  const reverseHy = C.snapReverse_px ?? 1.6, snapHy = C.snapHysteresis_px ?? 0.5;

  const cam = {
    x: 0, y: 0, px: 0, py: 0, ix: 0, iy: 0, lim,
    get w() { return w; }, get h() { return h; },
    mode: 'follow', focusId: -1, focusAny: false, sx: 0, sy: 0,
    // smoothed lead / bias (world px)
    lx: 0, ly: 0, bias: 0,
    // scripted pan
    pan: { sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 0 },
    // snap direction memory (ping-pong guard)
    lastDx: 0, lastDy: 0,
  };

  /** Follow target (camPx of the top-left) for the current mode; writes out[0..1]. */
  function target(state, dt, out) {
    const b = state.ball;
    let tx, ty;
    if (cam.mode === 'focus' && cam.focusId >= 0 && (cam.focusAny || !state.players[cam.focusId].sentOff)) {
      const p = state.players[cam.focusId];
      tx = p.x * SX; ty = p.y * SY - 0.85 * SZ;   // the figure's body, not its feet (6 px legacy)
      cam.lx = 0; cam.ly = 0;
    } else if (cam.mode === 'spot') {
      // U4: the foul spot (tackler and victim lie there; the dead ball rolls away)
      tx = cam.sx * SX; ty = cam.sy * SY - 0.5 * SZ;
      cam.lx = 0; cam.ly = 0;
    } else if (cam.mode === 'pair' && cam.focusId >= 0) {
      // U4 (D-U4-front-3): a card — the referee and the booked player both in view: the
      // midpoint of the two (the referee runs to him, so it converges on the pair); a raised
      // card is above the head, so the target is the bodies, not the feet
      const p = state.players[cam.focusId], rf = state.referee || p;
      tx = (p.x + rf.x) * 0.5 * SX; ty = (p.y + rf.y) * 0.5 * SY - 0.85 * SZ;
      cam.lx = 0; cam.ly = 0;
    } else {
      tx = b.x * SX; ty = b.y * SY;
      let lx = b.vx * SX * C.lead_s, ly = b.vy * SY * C.lead_s;
      const l = Math.sqrt(lx * lx + ly * ly);   // (not Math.hypot: it allocates its rest arguments in V8)
      if (l > leadMax) { lx *= leadMax / l; ly *= leadMax / l; }
      // U1 (D-U1-front-2): a human winding up a driven kick (fire held) looks
      // windupLead_px ahead along his facing, so the strong-pass lane shows
      if (windLead > 0 && b.owner >= 0) {
        const o = b.owner, p = state.players[o];
        if ((state.ctrlOf[0] === o || state.ctrlOf[1] === o) && isWindingUp(state, o)) {   // U10: + the SHOOT charge
          lx += Math.cos(p.face) * windLead * windK;                    // lint-allow: presentation
          ly += Math.sin(p.face) * windLead * windK * (SY / SX);        // lint-allow: presentation
        }
      }
      if (dt > 0) {
        const k = 1 - Math.exp(-leadHz * dt);   // lint-allow: presentation
        cam.lx += (lx - cam.lx) * k; cam.ly += (ly - cam.ly) * k;
      } else { cam.lx = lx; cam.ly = ly; }
      const team = b.owner >= 0 ? state.players[b.owner].team : b.lastTeam;
      const bias = team === 0 || team === 1 ? attackSign(team, state.half) * biasY : 0;
      if (dt > 0) cam.bias += (bias - cam.bias) * (1 - Math.exp(-leadHz * 0.5 * dt));   // lint-allow: presentation
      else cam.bias = bias;
      tx += cam.lx; ty += cam.ly + cam.bias;
    }
    out[0] = tx - w / 2; out[1] = ty - h / 2;
    return out;
  }
  const tgt = [0, 0];

  function jump(x, y) {
    cam.x = cam.px = clamp(x, lim.x0, lim.x1);
    cam.y = cam.py = clamp(y, lim.y0, lim.y1);
    cam.ix = Math.round(cam.x) | 0; cam.iy = Math.round(cam.y) | 0;
    cam.lastDx = cam.lastDy = 0;
  }

  cam.reset = (state) => {
    cam.mode = 'follow'; cam.focusId = -1;
    target(state, 0, tgt);
    jump(tgt[0], tgt[1]);
  };

  /** Centre the view on world px (x, y) immediately (start of an intro pan). */
  cam.place = (x, y) => { jump(x - w / 2, y - h / 2); };

  /** Scripted ease-in-out pan to centre world px (x, y) over dur seconds; then back to following. */
  cam.panTo = (x, y, dur = C.scriptedPan_s ?? 0.7) => {
    const P = cam.pan;
    P.sx = cam.x; P.sy = cam.y;
    P.tx = clamp(x - w / 2, lim.x0, lim.x1); P.ty = clamp(y - h / 2, lim.y0, lim.y1);
    P.t = 0; P.dur = Math.max(1e-3, dur);
    cam.mode = 'pan'; cam.focusId = -1;
  };
  /** Pan to the ball's follow target (restarts / kick-offs). */
  cam.panToBall = (state, dur) => {
    const saved = cam.mode;
    cam.mode = 'follow';
    target(state, 0, tgt);
    cam.mode = saved;
    cam.panTo(tgt[0] + w / 2, tgt[1] + h / 2, dur);
  };
  /** Follow player i (goal celebration: hold on the scorer); i < 0 = back to the ball. */
  cam.focus = (i, any = false) => {
    if (i >= 0) { cam.mode = 'focus'; cam.focusId = i; cam.focusAny = !!any; } else if (cam.mode === 'focus' || cam.mode === 'pair') { cam.mode = 'follow'; cam.focusId = -1; cam.focusAny = false; }
  };
  /** U4: hold the view on pitch point (xm, ym) metres until focus(-1) / a pan. */
  cam.spot = (xm, ym) => { cam.mode = 'spot'; cam.sx = xm; cam.sy = ym; cam.focusId = -1; cam.focusAny = false; };
  /** U4: frame the referee and player i together (card shown); i < 0 = back to the ball. */
  cam.pair = (i) => {
    if (i >= 0) { cam.mode = 'pair'; cam.focusId = i; cam.focusAny = false; } else cam.focus(-1);
  };

  cam.update = (state, dt) => {
    cam.px = cam.x; cam.py = cam.y;
    if (cam.mode === 'pan') {
      const P = cam.pan;
      P.t += dt;
      const e = easeInOut(P.t / P.dur);
      cam.x = P.sx + (P.tx - P.sx) * e; cam.y = P.sy + (P.ty - P.sy) * e;
      if (P.t >= P.dur) cam.mode = 'follow';
      target(state, dt, tgt);         // keep the lead filter warm during the pan
      return;
    }
    target(state, dt, tgt);
    const b = state.ball, fast = b.vx * b.vx + b.vy * b.vy > 400;
    const hz = cam.mode === 'focus' || cam.mode === 'pair' || cam.mode === 'spot' ? (cam.focusAny ? C.followSendOff_hz ?? 5 : C.followScripted_hz)
      : state.phase !== 'play' ? C.followScripted_hz : fast ? C.followShot_hz : C.follow_hz;
    let ex = tgt[0] - cam.x, ey = tgt[1] - cam.y;
    ex = Math.abs(ex) <= dzx ? 0 : ex - Math.sign(ex) * dzx;
    ey = Math.abs(ey) <= dzy ? 0 : ey - Math.sign(ey) * dzy;
    const k = 1 - Math.exp(-hz * dt);   // lint-allow: presentation
    let mx = ex * k, my = ey * k;
    const m = Math.sqrt(mx * mx + my * my), cap = C.maxSpeed_pxps * dt;
    if (m > cap) { mx *= cap / m; my *= cap / m; }
    cam.x = clamp(cam.x + mx, lim.x0, lim.x1);
    cam.y = clamp(cam.y + my, lim.y0, lim.y1);
  };

  /**
   * One axis of the snap: move the integer only past the hysteresis; against
   * the direction of the last integer move only past snapReverse_px (a float
   * that turns back by about a pixel never pulls the view back one pixel —
   * the 1-px ping-pong); resting on a clamp edge, leave it only a full pixel in.
   */
  const SF = new Float64Array(2);     // the float camera for snapAxis (a double argument would be boxed per call)
  function snapAxis(k, i, last, hy, lo, hi) {
    const f = SF[k], d = f - i;
    if (d > -hy && d < hy) return i;
    // resting on a clamp edge: the float wiggles just inside it when the target is beyond it
    if ((i === lo || i === hi) && d > -1 && d < 1) return i;
    if ((d > 0 ? 1 : -1) === -last && (d < 0 ? -d : d) < reverseHy) return i;
    return Math.round(f) | 0;          // a small integer (Smi): stored without boxing
  }

  /**
   * U2: the visible frame is now nw × nh (zoom step, window resize/rotate). The view
   * centre stays where it was (clamped into the new box); a running pan keeps its
   * target centre. No-op when unchanged.
   */
  cam.setView = (nw, nh) => {
    if (nw === w && nh === h) return false;
    const dx = (w - nw) / 2, dy = (h - nh) / 2;
    w = nw; h = nh;
    setLimits();
    const P = cam.pan;
    P.sx += dx; P.sy += dy;
    P.tx = clamp(P.tx + dx, lim.x0, lim.x1); P.ty = clamp(P.ty + dy, lim.y0, lim.y1);
    cam.x = clamp(cam.x + dx, lim.x0, lim.x1); cam.y = clamp(cam.y + dy, lim.y0, lim.y1);
    cam.px = clamp(cam.px + dx, lim.x0, lim.x1); cam.py = clamp(cam.py + dy, lim.y0, lim.y1);
    cam.ix = Math.round(cam.x) | 0; cam.iy = Math.round(cam.y) | 0;
    cam.lastDx = cam.lastDy = 0;
    return true;
  };

  cam.snap = (alpha, out) => {
    SF[0] = cam.px + (cam.x - cam.px) * alpha; SF[1] = cam.py + (cam.y - cam.py) * alpha;
    const nx = clamp(snapAxis(0, cam.ix, cam.lastDx, snapHy, lim.x0, lim.x1), lim.x0, lim.x1);
    const ny = clamp(snapAxis(1, cam.iy, cam.lastDy, snapHy, lim.y0, lim.y1), lim.y0, lim.y1);
    if (nx !== cam.ix) cam.lastDx = nx > cam.ix ? 1 : -1;
    if (ny !== cam.iy) cam.lastDy = ny > cam.iy ? 1 : -1;
    cam.ix = nx; cam.iy = ny;
    out[0] = nx; out[1] = ny;
    return out;
  };
  return cam;
}
