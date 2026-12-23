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
//   cam.setSolo(slot)                 // U16 J1: single-player mode — frame human slot's player too (−1 off)
//   cam.solo                          // { slot, on, split, wb } (read-only state, tests / HUD)
//   cam.setLook(on)                   // U17 J2: single-player "look at the play" — while held the framing drops the
//                                     // player and follows the ball; on release it eases back (no zoom step)
//
// Single-player framing (U16 J1, D-U16-J1-3, docs/design/PLAN-U16.md §2 rules 1–4; camera.json `solo`).
// In 'follow' mode during open play ('play') and set-piece set-ups after their pan (not penalties) with a solo
// slot whose player is on the pitch:
//   s = max(|dx|/(safe·w), |dy|/(safe·h)) of the ball (ground) from the player's body (px);
//   split (hysteresis): enter at s > splitEnter, leave at s < splitLeave.
//   together (rule 2): centre = P + wb·(B' − P), B' = the ball follow target (lead + attack bias),
//                      wb = 1 → wFar as s goes nearFrac → 1 (smoothstep): the ball centred when close,
//                      the midpoint when they just fit (both inside the safe box);
//   split (rule 3):    the player edgeFrac of the view from the edge opposite the ball (offset = the
//                      ball direction in view units, Chebyshev-normalised, × (0.5 − edgeFrac)); the HUD
//                      shows the ball arrow + distance, the radar is on (scenes/game.js);
//   moves (rule 4):    the centre through a first-order lag, then a critically damped spring, both at rate
//                      omega (three equal poles: an S-shaped, eased in-and-out move of ~0.5 s, no overshoot
//                      on a step), deadzone in 'together' only (and only on an axis where he is already
//                      inside the safe box), capped at maxSpeed;
//   rule 1 (hard):     the player's body is then kept inside the central safe box (safe·view, minus
//                      bodyPad_px), unless the pitch clamp forbids it (he is at the touchline).
//   look (U17 J2, D-U17-J2-5): while cam.look is held the target is the ball follow target (rule 1 off, the same
//                      spring and deadzone, so it pans there eased); on release the rule-1 box is widened to where
//                      the player then is and ratcheted back (as on entering the framing): an eased return.
// Restart and kick-off pans (director panToBall) end on this framing instead of the bare ball, so play never
// restarts with him off screen (U17 J2: the pan's end follows the live framing target while it runs, so a player
// who moves during the 1.4 s intro pan is still framed when it ends); penalties, goals, fouls, cards and replays keep the ball camera (director
// focus / pair / spot); after a pan the framing eases in from where the pan left the view.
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
  const more = { side: 0, top: 0, bottom: 0 };       // U84: room for the stands (setMargin)
  function setLimits() {
    lim.x0 = Math.floor(-M.side - more.side); lim.x1 = Math.ceil(PX.width + M.side + more.side - (w - 1));
    lim.y0 = Math.floor(-M.top - more.top); lim.y1 = Math.ceil(PX.length + M.bottom + more.bottom - (h - 1));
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
  const FK_CAM = { near_m: 40, past_m: 9, ball: 0.41 };   // U73: ball = how far from the middle of the view it may be (of its height)
  const reverseHy = C.snapReverse_px ?? 1.6, snapHy = C.snapHysteresis_px ?? 0.5;
  // U16 J1: single-player framing (camera.json solo)
  const SO = C.solo || {};
  const soSafe = SO.safe ?? 0.8, soEdge = SO.edgeFrac ?? 0.25, soEnter = SO.splitEnter ?? 1, soLeave = SO.splitLeave ?? 0.85;
  const soNear = SO.nearFrac ?? 0.35, soWFar = SO.wFar ?? 0.5, soOm = SO.omega ?? 12, soPad = SO.bodyPad_px ?? 6;

  const cam = {
    x: 0, y: 0, px: 0, py: 0, ix: 0, iy: 0, lim,
    get w() { return w; }, get h() { return h; },
    mode: 'follow', focusId: -1, focusAny: false, sx: 0, sy: 0,
    // smoothed lead / bias (world px)
    lx: 0, ly: 0, bias: 0, fkx: 0, fky: 0,
    // scripted pan
    pan: { sx: 0, sy: 0, tx: 0, ty: 0, t: 0, dur: 0, solo: false },
    // snap direction memory (ping-pong guard)
    lastDx: 0, lastDy: 0,
    // U16 J1: single-player framing state (slot −1 = off; on = framing this tick; vx/vy spring velocity px/s)
    solo: { slot: -1, on: false, split: false, wb: 1, s: 0, vx: 0, vy: 0, kx: 0, ky: 0, tx: 0, ty: 0 },
    look: false,                // U17 J2: "look at the play" held (single-player framing only)
  };
  /** U84: px the view may go beyond its usual limits (stadiums.js stadiumMargin). */
  cam.setMargin = (o) => { more.side = o.side | 0; more.top = o.top | 0; more.bottom = o.bottom | 0; setLimits(); };
  cam.setSolo = (slot) => { const S = cam.solo; S.slot = slot >= 0 ? slot : -1; S.on = false; S.split = false; S.vx = 0; S.vy = 0; };
  let lookWas = false;
  /** U17 J2: hold / release "look at the play" (presentation only; never reaches the sim). */
  cam.setLook = (on) => { cam.look = !!on; };

  /**
   * U16 J1: the solo player index when the framing applies now, else −1: 'follow' mode (never during a
   * director pan, goal focus, card pair or foul spot) in open play and, once the restart pan has arrived,
   * while a kick-off / throw-in / corner / goal kick / free kick is set up (so play never starts with him
   * off screen); a penalty keeps the ball camera.
   */
  function soloId(state) {
    const S = cam.solo, ph = state.phase;
    if (S.slot < 0 || cam.mode !== 'follow' || state.half >= 5) return -1;
    if (ph !== 'play' && ph !== 'kickoff' && ph !== 'throw' && ph !== 'corner' && ph !== 'goalkick' && ph !== 'freekick') return -1;
    return soloPlayer(state);
  }
  /** U16 J1: the solo slot's player when he is on the pitch, else −1 (mode / phase not checked). */
  function soloPlayer(state) {
    const S = cam.solo, c = state.ctl?.[S.slot], i = S.slot >= 0 ? state.ctrlOf[S.slot] : -1;
    if (!c || !c.solo || i < 0 || state.players[i].sentOff) return -1;
    return i;
  }
  const soT = [0, 0];
  /**
   * U16 J1 (D-U16-J1-3): the single-player framing target (camPx of the top-left) for player i; `ballT` is the
   * normal ball follow target (top-left) computed this tick. Updates the split hysteresis.
   */
  function soloTarget(state, i, ballT, out) {
    const S = cam.solo, p = state.players[i], b = state.ball;
    const px = p.x * SX, py = p.y * SY - 0.85 * SZ;        // the figure's body
    const bx = b.x * SX, by = b.y * SY;
    const dx = bx - px, dy = by - py;
    const s = Math.max(Math.abs(dx) / (soSafe * w), Math.abs(dy) / (soSafe * h));
    S.s = s;
    if (S.split) { if (s < soLeave) S.split = false; } else if (s > soEnter) S.split = true;
    let cx, cy;
    if (S.split) {
      // rule 3: the player edgeFrac of the view from the edge opposite the ball
      const nx = dx / w, ny = dy / h, m = Math.max(Math.abs(nx), Math.abs(ny)) || 1;
      cx = px + (nx / m) * (0.5 - soEdge) * w; cy = py + (ny / m) * (0.5 - soEdge) * h;
      S.wb = 0;
    } else {
      // rule 2: weighted midpoint, the ball's weight falling as the distance nears the view size
      const t = (s - soNear) / (1 - soNear), wb = 1 - (1 - soWFar) * easeInOut(t);
      const tbx = ballT[0] + w / 2, tby = ballT[1] + h / 2;
      cx = px + (tbx - px) * wb; cy = py + (tby - py) * wb;
      S.wb = wb;
    }
    // rule 1 on the target too (the ball target's lead and attack bias may push him out of the safe box)
    const hx = Math.max(0, (soSafe * w) / 2 - soPad), hy = Math.max(0, (soSafe * h) / 2 - soPad);
    cx = cx > px + hx ? px + hx : cx < px - hx ? px - hx : cx;
    cy = cy > py + hy ? py + hy : cy < py - hy ? py - hy : cy;
    out[0] = cx - w / 2; out[1] = cy - h / 2;
    return out;
  }
  /**
   * U16 J1 rule 1: shift camPx (x, y) so player i's body is inside the allowed box; writes out. The allowed
   * half-extents (cam.solo.kx/ky) are the safe box, widened on entering the framing to where he is then
   * (after a restart pan the view may be far from him: the spring brings him in, eased) and ratcheted back
   * to the safe box as he comes inside it, never widened again.
   */
  function soloKeep(state, i, x, y, out) {
    const S = cam.solo, p = state.players[i];
    const px = p.x * SX, py = p.y * SY - 0.85 * SZ;
    const hx = Math.max(0, (soSafe * w) / 2 - soPad), hy = Math.max(0, (soSafe * h) / 2 - soPad);
    const kx = S.kx > hx ? S.kx : hx, ky = S.ky > hy ? S.ky : hy;
    const cx = x + w / 2, cy = y + h / 2;
    out[0] = px - cx > kx ? px - kx - w / 2 : cx - px > kx ? px + kx - w / 2 : x;
    out[1] = py - cy > ky ? py - ky - h / 2 : cy - py > ky ? py + ky - h / 2 : y;
    const ox = Math.abs(px - (out[0] + w / 2)), oy = Math.abs(py - (out[1] + h / 2));
    S.kx = ox < kx ? (ox > hx ? ox : hx) : kx; S.ky = oy < ky ? (oy > hy ? oy : hy) : ky;
    return out;
  }

  /** U65: near a goal line the view leans over it, so the goal and the boards behind it show (camera.json endPull). */
  const EP = C.endPull || { max_px: 0, from_m: 1 };
  function endPull(y) {
    const d0 = y, d1 = PX.length / SY - y, d = d0 < d1 ? d0 : d1;
    if (d >= EP.from_m) return 0;
    const t = (EP.from_m - (d < 0 ? 0 : d)) / EP.from_m, v = easeInOut(t > EP.full ? 1 : t / EP.full) * EP.max_px * windK;
    return d0 < d1 ? -v : v;
  }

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
      ty += endPull(b.y);
      // U73: a human free kick near the goal — the view leans to the goal, as far as the ball stays in it: the line is
      // drawn to the goal and past the bar (hud.drawFkAim)
      const r = state.phase === 'freekick' ? state.restart : null;
      let gx = 0, gy = 0;
      if (r && r.takerId >= 0 && state.half < 5 && state.players[r.takerId].ctrl >= 0) {
        const end = attackSign(r.team, state.half) > 0 ? PX.length : 0, d = Math.abs(end - b.y * SY) / SY;
        if (d < FK_CAM.near_m && Math.abs(b.x * SX - PX.width / 2) / SX < FK_CAM.near_m) {
          const s = end > 0 ? 1 : -1, room = h * FK_CAM.ball - Math.abs(ty - b.y * SY);
          const want = Math.max(0, (d + FK_CAM.past_m) * SY - h / 2 - (ty - b.y * SY) * s);
          gy = s * Math.max(0, Math.min(want, room));
          gx = clamp((PX.width / 2 - b.x * SX) * 0.6, -w * 0.28, w * 0.28);
        }
      }
      if (dt > 0) { const k = 1 - Math.exp(-leadHz * 0.6 * dt); cam.fkx += (gx - cam.fkx) * k; cam.fky += (gy - cam.fky) * k; }   // lint-allow: presentation
      else { cam.fkx = gx; cam.fky = gy; }
      tx += cam.fkx; ty += cam.fky;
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
    // U16 J1: with the single-player framing on, jump to it (he is on screen from the first frame)
    const si = soloId(state);
    if (si >= 0) { cam.solo.split = false; soloTarget(state, si, tgt, soT); tgt[0] = soT[0]; tgt[1] = soT[1]; }
    cam.solo.on = false;
    jump(tgt[0], tgt[1]);
  };

  /** Centre the view on world px (x, y) immediately (start of an intro pan). */
  cam.place = (x, y) => { jump(x - w / 2, y - h / 2); };

  /** Scripted ease-in-out pan to centre world px (x, y) over dur seconds; then back to following. */
  cam.panTo = (x, y, dur = C.scriptedPan_s ?? 0.7) => {
    const P = cam.pan;
    P.sx = cam.x; P.sy = cam.y;
    P.tx = clamp(x - w / 2, lim.x0, lim.x1); P.ty = clamp(y - h / 2, lim.y0, lim.y1);
    P.t = 0; P.dur = Math.max(1e-3, dur); P.solo = false;
    cam.mode = 'pan'; cam.focusId = -1;
  };
  /** Pan to the ball's follow target (restarts / kick-offs). */
  cam.panToBall = (state, dur) => {
    const saved = cam.mode;
    cam.mode = 'follow';
    target(state, 0, tgt);
    // U16 J1: single-player mode — the restart / kick-off pan ends on the framing of his player and the ball
    // (rule 1: he is never left off screen when play restarts); penalties keep the ball
    const si = cam.solo.slot >= 0 && state.phase !== 'penalty' ? soloPlayer(state) : -1;
    if (si >= 0) { cam.solo.split = false; soloTarget(state, si, tgt, soT); tgt[0] = soT[0]; tgt[1] = soT[1]; }
    cam.mode = saved;
    cam.panTo(tgt[0] + w / 2, tgt[1] + h / 2, dur);
    cam.pan.solo = si >= 0;           // U17 J2: the end of the pan tracks the live solo framing (update)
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
      target(state, dt, tgt);         // keep the lead filter warm during the pan
      // U17 J2 (J1 open issue): a restart / kick-off pan that ends on the solo framing follows its live target, so a
      // player who keeps moving during the pan (the 1.4 s intro) is framed when it ends (it used to end where he was
      // at the start, and he could be off screen for a few ticks after the pan)
      if (P.solo && state.phase !== 'penalty') {
        const si = soloPlayer(state);
        if (si >= 0) { soloTarget(state, si, tgt, soT); P.tx = clamp(soT[0], lim.x0, lim.x1); P.ty = clamp(soT[1], lim.y0, lim.y1); }
      }
      const e = easeInOut(P.t / P.dur);
      cam.x = P.sx + (P.tx - P.sx) * e; cam.y = P.sy + (P.ty - P.sy) * e;
      if (P.t >= P.dur) cam.mode = 'follow';
      cam.solo.on = false;            // U16 J1: the solo spring restarts at rest after a pan
      return;
    }
    target(state, dt, tgt);
    const si = soloId(state);
    if (si >= 0) { soloUpdate(state, si, dt); return; }
    cam.solo.on = false;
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
   * U16 J1 (D-U16-J1-3): one tick of the single-player follow: a critically damped spring (cam.solo.vx/vy) toward
   * soloTarget (deadzone only while together), capped at maxSpeed_pxps, then rule 1 (soloKeep) and the clamp.
   * Entering the framing (after a restart pan, a goal focus, ...) starts the spring at rest where the view is.
   */
  function soloUpdate(state, i, dt) {
    const S = cam.solo;
    if (!S.on) {
      S.on = true; S.vx = 0; S.vy = 0; S.split = false; S.tx = cam.x; S.ty = cam.y;
      const p = state.players[i];
      S.kx = Math.abs(p.x * SX - (cam.x + w / 2)); S.ky = Math.abs(p.y * SY - 0.85 * SZ - (cam.y + h / 2));
    }
    soloTarget(state, i, tgt, soT);
    // U17 J2 (D-U17-J2-5): "look at the play" — the ball follow target instead (rule 1 off while held); on release
    // the rule-1 box starts where he is now and is ratcheted back to the safe box (soloKeep): an eased return
    const look = cam.look;
    if (look) { soT[0] = tgt[0]; soT[1] = tgt[1]; S.split = false; }
    else if (lookWas) {
      const p = state.players[i];
      S.kx = Math.max(S.kx, Math.abs(p.x * SX - (cam.x + w / 2))); S.ky = Math.max(S.ky, Math.abs(p.y * SY - 0.85 * SZ - (cam.y + h / 2)));
    }
    lookWas = look;
    // the target through a first-order lag at the spring's rate, then the spring: three equal poles, an
    // S-shaped move (speed ∝ t²·e^(−ωt): peaks at 2/ω, ~95 % there at 6.3/ω)
    const kf = 1 - Math.exp(-soOm * dt);   // lint-allow: presentation
    S.tx += (soT[0] - S.tx) * kf; S.ty += (soT[1] - S.ty) * kf;
    let ex = S.tx - cam.x, ey = S.ty - cam.y;
    if (look) {
      ex = Math.abs(ex) <= dzx ? 0 : ex - Math.sign(ex) * dzx;
      ey = Math.abs(ey) <= dzy ? 0 : ey - Math.sign(ey) * dzy;
    } else if (!S.split) {
      // the deadzone (no small wobble with the ball) only on an axis where he is inside the safe box already
      const p = state.players[i];
      const hx = (soSafe * w) / 2 - soPad, hy = (soSafe * h) / 2 - soPad;
      if (Math.abs(p.x * SX - (cam.x + w / 2)) <= hx) ex = Math.abs(ex) <= dzx ? 0 : ex - Math.sign(ex) * dzx;
      if (Math.abs(p.y * SY - 0.85 * SZ - (cam.y + h / 2)) <= hy) ey = Math.abs(ey) <= dzy ? 0 : ey - Math.sign(ey) * dzy;
    }
    const om = soOm;
    S.vx += (om * om * ex - 2 * om * S.vx) * dt; S.vy += (om * om * ey - 2 * om * S.vy) * dt;
    const v = Math.sqrt(S.vx * S.vx + S.vy * S.vy), cap = C.maxSpeed_pxps;
    if (v > cap) { S.vx *= cap / v; S.vy *= cap / v; }
    let nx = cam.x + S.vx * dt, ny = cam.y + S.vy * dt;
    if (!look) { soloKeep(state, i, nx, ny, soT); nx = soT[0]; ny = soT[1]; }
    nx = clamp(nx, lim.x0, lim.x1); ny = clamp(ny, lim.y0, lim.y1);
    // the spring carries the view's real motion on (a push by rule 1 or a stop at the clamp included)
    if (dt > 0) { S.vx = (nx - cam.x) / dt; S.vy = (ny - cam.y) / dt; }
    cam.x = nx; cam.y = ny;
  }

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
