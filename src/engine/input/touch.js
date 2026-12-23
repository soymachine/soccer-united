// touch.js — touch controls (docs/design/hud.md §4) and pointer taps for menus.
//
// The controls are UI, not game rendering: they are drawn on a separate DOM
// canvas over the game canvas, in CSS px, so they can live in the letterbox
// and stay crisp. Pixel-art style: shapes rasterized at an integer scale
// t = max(2, round(dpr·2)) device px (fill mode: a multiple of the game
// pixel scale, on the game pixel grid, U2-fix), white at 35 % opacity (70 % pressed). The game
// frame itself stays palette-exact.
//
//   const tc = createTouch({ getFrameRect, onTap, onPause });
//   tc.setMode('play' | 'menu')       // controls only in play; taps in both
//   tc.update(dtTicks)                // once per sim tick (fire auto-release, redraw)
//   tc.stick  { dx, dy, mag }          // 16 sectors, mag 0 | 0.7 (jog) | 1 (run)
//   tc.fire, tc.fire2                  // button states (FIRE auto-releases at 0.6 s)
//   tc.shoot, tc.thru                  // U9: X = SHOOT (hold = charge bar), Y = through pass (hold = charge)
//   tc.sprint                          // U10: S = SPRINT (held)
//   tc.keeper                          // U11: small G button = KEEPER (select / leave the goalkeeper), when it fits
//   tc.dribble, tc.dribSpr             // U17/R2 (D-U16-2): small D button = DRIBBLE: a press plays a SPRINT double tap
//                                      // (dribSpr on / off / on over 3 ticks, DRIB_PULSE) so the stick picks the move
//                                      // exactly as the double tap of S does (no new input bit: online / replay unchanged)
//   tc.guard, tc.askRun, tc.askNear    // U92: the same D button: a tap (< TOUCH.D_TAP_S) plays the dribble pulse on release,
//                                      // held = GUARD, swiped up / down (TOUCH.D_SWIPE px) = ask for a run / for support
//   tc.active                          // a touch was the last input (overlay visible in play)
//   tc.layout                          // computeTouchLayout() result (CSS px)
//   tc.hide()                          // on keyboard / pad input
//   tc.vibrate(pattern)                // haptics when available
//
// computeTouchLayout(vw, vh, frame, opts) is pure (tests/input.test.mjs):
//   mode 'bars'     side bars ≥ 140 CSS px: stick zone = left bar, buttons in the right bar
//   mode 'overlay'  bars too narrow: controls over the bottom 45 % of the frame
//   mode 'portrait' frame on top, controls below (stick left half, buttons right half)
//   mode 'turn'     portrait with < 160 CSS px below the frame: show TURN YOUR DEVICE
//   U2 fill mode (opts.fill: the frame covers the whole screen): 'overlay' in every
//   orientation (portrait too: stick bottom-left, buttons bottom-right, never 'turn').
// Pinch (U2): two touches that are not on a control → onZoom(+1 | −1) per 1.3× change.
// U21 (UI-U21.md §2), all additive:
//   onHover(cx, cy, kind)         mouse / pen pointermove with no button down (client CSS px)
//   onCtx(cx, cy, kind)           right button press (button 2: no tap, no pdown), or a touch long
//                                 press: TOUCH.LONG_S held with < TOUCH.LONG_PX of movement (fired once,
//                                 from update(); the finger's later tap is flagged long)
//   onTap(fx, fy, kind, cx, cy, flags)   flags (reused object) = { drag, long }: drag = the pointer
//                                 moved more than TOUCH.DRAG_PX (mouse / pen) or LONG_PX (touch) CSS px
//   onPointer(type, fx, fy, kind, cx, cy, button)
//   tc.mouseUse                   performance.now() of the last mouse / pen use (input lastDevice 'mouse')
//   createTouch({ now })          clock override (tests); default performance.now

import { FONT } from '../render/font.js';

export const TOUCH = Object.freeze({
  R: 52, KNOB: 20, DEAD: 0.18, RUN: 0.6, FOLLOW: 1.6, SECTORS: 16, JOG_MAG: 0.7,
  FIRE_D: 76, FIRE_RIGHT: 64, FIRE_BOTTOM: 84, B_D: 56, B_OFF: [-84, -56], PAUSE: 32,
  X_OFF: [-106, 18], Y_OFF: [-6, -96],   // U9: SHOOT (X) left of A, THRU (Y) above A (B_D size)
  S_OFFS: [[-60, -150], [-150, -112], [-166, -34]],   // U10: SPRINT (S) candidates (first that fits the zone, clear of A/B/X/Y)
  K_D: 36, K_OFFS: [[10, -150], [-210, -96], [-120, -176], [-212, 6]],   // U11: KEEPER (G) candidates (smaller; none fits = no button)
  D_D: 36, D_OFFS: [[-104, -160], [-196, -60], [-220, -150], [12, -150], [-250, -20], [-60, -206]],   // U17/R2: DRIBBLE (D) candidates (small)
  MIN_BAR: 140, MIN_BELOW: 160, TAP_S: 0.12, AUTO_RELEASE_S: 0.6,
  D_TAP_S: 0.18, D_SWIPE: 26, ASK_TICKS: 4,   // U92: the D button
  LONG_S: 0.5, LONG_PX: 8, DRAG_PX: 4,   // U21: touch long press (ctx), drag thresholds (CSS px)
});

/**
 * Control placement in CSS px. frame = { x, y, w, h } (CSS px).
 * opts = { leftHanded, safe: { top, right, bottom, left } }.
 */
export function computeTouchLayout(vw, vh, frame, { leftHanded = false, safe = null, fill = false } = {}) {
  const S = safe || { top: 0, right: 0, bottom: 0, left: 0 };
  const portrait = vh > vw;
  const barL = frame.x, barR = vw - (frame.x + frame.w);
  const below = vh - (frame.y + frame.h);
  let mode, stickZone, btnZone;
  if (fill) {
    // U2: the game fills the screen: controls over its lower part (portrait: lower 45 %)
    mode = 'overlay';
    const top = portrait ? vh * 0.55 : Math.max(vh * 0.15, vh * 0.55);
    stickZone = { x: 0, y: top, w: vw * (portrait ? 0.5 : 0.4), h: vh - top };
    btnZone = { x: vw * (portrait ? 0.5 : 0.6), y: top, w: vw * (portrait ? 0.5 : 0.4), h: vh - top };
  } else if (portrait) {
    mode = below < TOUCH.MIN_BELOW ? 'turn' : 'portrait';
    const top = frame.y + frame.h;
    stickZone = { x: 0, y: top, w: vw / 2, h: vh - top };
    btnZone = { x: vw / 2, y: top, w: vw / 2, h: vh - top };
  } else if (Math.min(barL, barR) >= TOUCH.MIN_BAR) {
    mode = 'bars';
    stickZone = { x: 0, y: 0, w: barL, h: vh };
    btnZone = { x: frame.x + frame.w, y: 0, w: barR, h: vh };
  } else {
    mode = 'overlay';
    const top = Math.max(vh * 0.15, frame.y + frame.h * 0.55);
    stickZone = { x: 0, y: top, w: vw * 0.4, h: vh - top };
    btnZone = { x: vw * 0.6, y: top, w: vw * 0.4, h: vh - top };
  }
  const fr = TOUCH.FIRE_D / 2, br = TOUCH.B_D / 2;
  let fx = vw - TOUCH.FIRE_RIGHT - S.right, fy = vh - TOUCH.FIRE_BOTTOM - S.bottom;
  let bx = fx + TOUCH.B_OFF[0], by = fy + TOUCH.B_OFF[1];
  if (mode === 'bars') bx = Math.max(bx, btnZone.x + br + 4);          // keep B inside the bar (never over the frame)
  if (mode === 'portrait' || mode === 'turn') { fy = Math.max(fy, btnZone.y + fr + 40); by = fy + TOUCH.B_OFF[1]; }
  // U9 (D-U9-1): X = SHOOT left of A, Y = through pass above A (same size as B)
  let xx = fx + TOUCH.X_OFF[0], xy = fy + TOUCH.X_OFF[1], yx = fx + TOUCH.Y_OFF[0], yy = fy + TOUCH.Y_OFF[1];
  if (mode === 'bars') xx = Math.max(xx, btnZone.x + br + 4);
  // U10: S = SPRINT, the first candidate inside the button zone (portrait / bars: below its top; never over
  // the frame in 'bars') that keeps clear of A, B, X and Y
  let sx = fx + TOUCH.S_OFFS[0][0], sy = fy + TOUCH.S_OFFS[0][1];
  for (const [ox, oy] of TOUCH.S_OFFS) {
    const cx = fx + ox, cy = fy + oy;
    if (cx - br < (mode === 'bars' ? btnZone.x : 0) || cy - br < (mode === 'overlay' ? 0 : btnZone.y)) continue;
    const clear = (c, r) => (cx - c[0]) ** 2 + (cy - c[1]) ** 2 >= (br + r + 4) ** 2;
    if (clear([fx, fy], fr) && clear([bx, by], br) && clear([xx, xy], br) && clear([yx, yy], br)) { sx = cx; sy = cy; break; }
  }
  // U11: G = KEEPER (small), the first candidate inside the screen / button zone clear of every other button
  const kr = TOUCH.K_D / 2;
  let kbtn = null;
  for (const [ox, oy] of TOUCH.K_OFFS) {
    const cx = fx + ox, cy = fy + oy;
    if (cx - kr < (mode === 'bars' ? btnZone.x : 0) || cx + kr > vw - S.right || cy - kr < (mode === 'overlay' ? 0 : btnZone.y)) continue;
    const clear = (c, r) => (cx - c[0]) ** 2 + (cy - c[1]) ** 2 >= (kr + r + 4) ** 2;
    if (clear([fx, fy], fr) && clear([bx, by], br) && clear([xx, xy], br) && clear([yx, yy], br) && clear([sx, sy], br)) { kbtn = { cx, cy, r: kr }; break; }
  }
  // U17/R2 (D-U16-2): D = DRIBBLE (small), the first candidate inside the screen / button zone clear of every other button
  const dr = TOUCH.D_D / 2;
  let dbtn = null;
  for (const [ox, oy] of TOUCH.D_OFFS) {
    const cx = fx + ox, cy = fy + oy;
    if (cx - dr < (mode === 'bars' ? btnZone.x : 0) || cx + dr > vw - S.right || cy - dr < (mode === 'overlay' ? 0 : btnZone.y)) continue;
    if (cx - dr < stickZone.x + stickZone.w + 4 && cy + dr > stickZone.y) continue;   // never over the stick zone
    const clear = (c, r) => (cx - c[0]) ** 2 + (cy - c[1]) ** 2 >= (dr + r + 4) ** 2;
    if (clear([fx, fy], fr) && clear([bx, by], br) && clear([xx, xy], br) && clear([yx, yy], br) && clear([sx, sy], br) &&
      (!kbtn || clear([kbtn.cx, kbtn.cy], kr))) { dbtn = { cx, cy, r: dr }; break; }
  }
  let pause = { x: vw - TOUCH.PAUSE - 4 - S.right, y: 4 + S.top, w: TOUCH.PAUSE, h: TOUCH.PAUSE };
  if (fill) pause.y = 44 + S.top;   // U2: under the HUD clock row (the frame fills the screen: no letterbox for it)
  if (portrait && !fill) pause = { x: vw - TOUCH.PAUSE - 4 - S.right, y: frame.y + frame.h + 4, w: TOUCH.PAUSE, h: TOUCH.PAUSE };
  let L = { mode, stickZone, btnZone, fire: { cx: fx, cy: fy, r: fr }, b: { cx: bx, cy: by, r: br },
    x: { cx: xx, cy: xy, r: br }, y: { cx: yx, cy: yy, r: br }, s: { cx: sx, cy: sy, r: br }, k: kbtn, d: dbtn, pause, portrait };
  if (leftHanded) {
    const m = (c) => ({ ...c, cx: vw - c.cx });
    const mz = (z) => ({ ...z, x: vw - z.x - z.w });
    // U17/R2: the stick zone mirrors to the right (was mz(btnZone): the stick zone landed on the left, under the mirrored buttons)
    L = { ...L, stickZone: mz(stickZone), btnZone: mz(btnZone), fire: m(L.fire), b: m(L.b), x: m(L.x), y: m(L.y), s: m(L.s), k: L.k ? m(L.k) : null, d: L.d ? m(L.d) : null, pause: { ...pause, x: vw - pause.x - pause.w } };
  }
  return L;
}

/**
 * U17/R2: the SPRINT bit the DRIBBLE button plays on tick k of its pulse (k = 0, 1, 2: on, off, on), i.e. a
 * double tap 2 ticks apart, well inside gameplay.skill.tapWindow_s. Ticks past the pulse: off.
 */
export const DRIB_PULSE = 3;
export function dribblePulse(k) { return k === 0 || k === 2; }

/** Stick vector → { dx, dy, mag } with dead zone, 16-sector quantization and jog/run magnitude. */
export function quantizeStick(ox, oy, R = TOUCH.R, out = { dx: 0, dy: 0, mag: 0, sector: -1 }) {
  const l = Math.hypot(ox, oy);
  if (l < TOUCH.DEAD * R) { out.dx = 0; out.dy = 0; out.mag = 0; out.sector = -1; return out; }
  const step = (2 * Math.PI) / TOUCH.SECTORS;
  const k = ((Math.round(Math.atan2(oy, ox) / step) % TOUCH.SECTORS) + TOUCH.SECTORS) % TOUCH.SECTORS;
  out.sector = k;
  out.mag = l >= TOUCH.RUN * R ? 1 : TOUCH.JOG_MAG;
  out.dx = Math.cos(k * step) * out.mag; out.dy = Math.sin(k * step) * out.mag;
  return out;
}

const inRect = (x, y, r) => x >= r.x && y >= r.y && x < r.x + r.w && y < r.y + r.h;
const inCircle = (x, y, c) => (x - c.cx) ** 2 + (y - c.cy) ** 2 <= c.r * c.r;

export function createTouch({ getFrameRect, onTap = null, onPause = null, onZoom = null, onPointer = null, onHover = null, onCtx = null,
  leftHanded = () => false, now = () => performance.now() } = {}) {
  const cv = document.createElement('canvas');
  Object.assign(cv.style, { position: 'fixed', left: '0', top: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: 3, display: 'none' });
  document.body.appendChild(cv);
  const g = cv.getContext('2d');
  const tc = {
    mode: 'menu', active: false, layout: null,
    stick: { dx: 0, dy: 0, mag: 0, sector: -1 },
    fire: false, fire2: false, shoot: false, thru: false, sprint: false, keeper: false,
    dribble: false, dribSpr: false, dribActive: false,   // U17/R2: D button held / the SPRINT bit of its pulse / pulse running
    guard: false, askRun: false, askNear: false,         // U92: D held / swiped up / swiped down
    lastUse: 0, mouseUse: 0,
  };
  const tapFlags = { drag: false, long: false };   // U21: handed to onTap (reused)
  const ptr = new Map();          // pointerId → { ctl: 'stick'|'fire'|'b'|'pause'|'tap', x0, y0, x, y, t }
  const st = { shown: false, cx: 0, cy: 0, on: false, kx: 0, ky: 0, fireHeld: 0, dirty: true, fx: 0, fy: 0, fw: 0, ffw: 0, drib: -1, dT: 0, ask: 0, askN: 0 };

  function relayout() {
    const f = getFrameRect();
    const cs = getComputedStyle(document.documentElement);
    const sv = (k) => parseFloat(cs.getPropertyValue(`--sa-${k}`)) || 0;
    tc.layout = computeTouchLayout(window.innerWidth, window.innerHeight, f,
      { leftHanded: leftHanded(), safe: { top: sv('top'), right: sv('right'), bottom: sv('bottom'), left: sv('left') }, fill: !!f.fill });
    st.dirty = true;
  }

  /** U6-front (D-U6-front-3): client px → frame px, or null outside the frame. */
  function toFrame(cx, cy) {
    const f = getFrameRect();
    const FW = f.fw || 320, FH = f.fh || 256;
    const fx = Math.floor((cx - f.x) * FW / f.w), fy = Math.floor((cy - f.y) * FH / f.h);
    return fx >= 0 && fy >= 0 && fx < FW && fy < FH ? [fx, fy] : null;
  }
  function down(e) {
    const touch = e.pointerType === 'touch';
    if (touch) { tc.active = true; tc.lastUse = now(); }
    else tc.mouseUse = now();   // U21: mouse / pen
    if (!tc.layout || st.dirty) relayout();
    const L = tc.layout, x = e.clientX, y = e.clientY;
    let ctl = 'tap';
    if (tc.mode === 'play' && touch) {
      if (inRect(x, y, L.pause)) ctl = 'pause';
      else if (inCircle(x, y, { ...L.fire, r: L.fire.r + 8 })) ctl = 'fire';
      else if (inCircle(x, y, { ...L.b, r: L.b.r + 8 })) ctl = 'b';
      else if (L.x && inCircle(x, y, { ...L.x, r: L.x.r + 6 })) ctl = 'x';
      else if (L.y && inCircle(x, y, { ...L.y, r: L.y.r + 6 })) ctl = 'y';
      else if (L.s && inCircle(x, y, { ...L.s, r: L.s.r + 6 })) ctl = 's';
      else if (L.k && inCircle(x, y, { ...L.k, r: L.k.r + 4 })) ctl = 'k';
      else if (L.d && inCircle(x, y, { ...L.d, r: L.d.r + 4 })) ctl = 'd';
      else if (inRect(x, y, L.stickZone) && !st.on) { ctl = 'stick'; st.on = true; st.cx = x; st.cy = y; st.kx = x; st.ky = y; }
      else ctl = 'none';
    }
    if (ctl === 'fire') { tc.fire = true; st.fireHeld = 0; }
    if (ctl === 'b') tc.fire2 = true;
    if (ctl === 'x') tc.shoot = true;
    if (ctl === 'y') tc.thru = true;
    if (ctl === 's') tc.sprint = true;
    if (ctl === 'k') tc.keeper = true;
    if (ctl === 'd') { tc.dribble = true; st.dT = now(); st.ask = 0; }   // U92: what it means is known when it is held, swiped or let go
    if (ctl === 'pause' && onPause) onPause();
    // U21: right button = context menu (never a tap / drag); the native menu stays suppressed
    if (ctl === 'tap' && (e.button ?? 0) === 2) { ctl = 'rclick'; onCtx?.(x, y, e.pointerType); }
    ptr.set(e.pointerId, { ctl, x0: x, y0: y, x, y, t: now(), pinch: false, kind: e.pointerType, moved: false, long: false });
    if (touch && (ctl === 'tap' || ctl === 'none')) pinchStart();
    // U6-front: menu drag & drop (SQUAD board): press / move / release in frame px
    if (ctl === 'tap' && onPointer && (e.button ?? 0) === 0) { const f = toFrame(x, y); if (f) onPointer('pdown', f[0], f[1], e.pointerType, x, y, 0); }
    st.dirty = true;
    if (touch) e.preventDefault?.();
  }
  // ---- U2 pinch zoom: two free touches (not on a control) ----
  const pin = { a: null, b: null, d0: 0 };
  function pinchStart() {
    pin.a = pin.b = null;
    for (const p of ptr.values()) if (p.ctl === 'tap' || p.ctl === 'none') { if (!pin.a) pin.a = p; else if (!pin.b) pin.b = p; }
    if (pin.a && pin.b) { pin.a.pinch = pin.b.pinch = true; pin.d0 = Math.hypot(pin.a.x - pin.b.x, pin.a.y - pin.b.y) || 1; }
  }
  function pinchMove() {
    if (!pin.a || !pin.b || !onZoom) return;
    const d = Math.hypot(pin.a.x - pin.b.x, pin.a.y - pin.b.y);
    if (d > pin.d0 * 1.3) { pin.d0 = d; onZoom(1); } else if (d < pin.d0 / 1.3) { pin.d0 = d; onZoom(-1); }
  }

  function move(e) {
    const p = ptr.get(e.pointerId);
    if (!p) {
      // U21: hover = a mouse / pen moving with no button down
      if (e.pointerType !== 'touch' && !e.buttons) { tc.mouseUse = now(); onHover?.(e.clientX, e.clientY, e.pointerType); }
      return;
    }
    p.x = e.clientX; p.y = e.clientY;
    if (p.kind !== 'touch') tc.mouseUse = now();
    if (!p.moved && Math.abs(p.x - p.x0) + Math.abs(p.y - p.y0) > (p.kind === 'touch' ? TOUCH.LONG_PX : TOUCH.DRAG_PX)) p.moved = true;
    if (p.pinch) { pinchMove(); return; }
    if (p.ctl === 'tap' && onPointer) { const f = toFrame(e.clientX, e.clientY); if (f) onPointer('pmove', f[0], f[1], e.pointerType, e.clientX, e.clientY, 0); }
    if (p.ctl === 'd' && tc.dribble && !st.ask) {   // U92: a swipe on D asks once
      const oy = p.y - p.y0;
      if (oy <= -TOUCH.D_SWIPE) { st.ask = 1; st.askN = TOUCH.ASK_TICKS; } else if (oy >= TOUCH.D_SWIPE) { st.ask = 2; st.askN = TOUCH.ASK_TICKS; }
    }
    if (p.ctl === 'stick') {
      let ox = e.clientX - st.cx, oy = e.clientY - st.cy;
      const l = Math.hypot(ox, oy), R = TOUCH.R;
      if (l > TOUCH.FOLLOW * R) { const k = (l - TOUCH.FOLLOW * R) / l; st.cx += ox * k; st.cy += oy * k; ox = e.clientX - st.cx; oy = e.clientY - st.cy; }
      quantizeStick(ox, oy, R, tc.stick);
      const kl = Math.min(R, Math.hypot(ox, oy)) / (Math.hypot(ox, oy) || 1);
      st.kx = st.cx + ox * kl; st.ky = st.cy + oy * kl;
      st.dirty = true;
    }
  }
  function up(e) {
    const p = ptr.get(e.pointerId); if (!p) return;
    ptr.delete(e.pointerId);
    if (p === pin.a || p === pin.b) { pin.a = pin.b = null; }
    if (p.pinch) { st.dirty = true; return; }      // a pinch finger never taps
    if (p.ctl === 'stick') { st.on = false; tc.stick.dx = tc.stick.dy = tc.stick.mag = 0; tc.stick.sector = -1; }
    if (p.ctl === 'fire') tc.fire = false;
    if (p.ctl === 'b') tc.fire2 = false;
    if (p.ctl === 'x') tc.shoot = false;
    if (p.ctl === 'y') tc.thru = false;
    if (p.ctl === 's') tc.sprint = false;
    if (p.ctl === 'k') tc.keeper = false;
    if (p.ctl === 'd') {
      if (tc.dribble && !st.ask && !tc.guard && e.type === 'pointerup') st.drib = 0;   // U17/R2, U92: a tap = the dribbling move (its pulse starts at the next update())
      tc.dribble = false; tc.guard = false;
    }
    if (p.ctl === 'tap' && onPointer) { const f = toFrame(e.clientX, e.clientY); onPointer(e.type === 'pointerup' ? 'pup' : 'pcancel', f ? f[0] : -1, f ? f[1] : -1, e.pointerType, e.clientX, e.clientY, 0); }
    if (p.ctl === 'tap' && onTap && e.type === 'pointerup') {
      const f = getFrameRect();
      const FW = f.fw || 320, FH = f.fh || 256;   // U2: frame px of the variable frame
      const fx = Math.floor((e.clientX - f.x) * FW / f.w), fy = Math.floor((e.clientY - f.y) * FH / f.h);
      // U21: the tap says whether it ends a drag / a long press (the scene drops those on the new UI;
      // legacy screens keep receiving them, as before: the U6 SQUAD drag swallows its own tap)
      tapFlags.drag = p.moved; tapFlags.long = p.long;
      if (fx >= 0 && fy >= 0 && fx < FW && fy < FH) onTap(fx, fy, e.pointerType, e.clientX, e.clientY, tapFlags);
    }
    st.dirty = true;
  }
  const noMenu = (e) => e.preventDefault();
  window.addEventListener('pointerdown', down, { passive: false });
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  window.addEventListener('contextmenu', noMenu);
  window.addEventListener('resize', relayout);

  // ---- pixel-art drawing ----
  // Drawn in DEVICE px. U2-fix: in fill mode the art px is a multiple of the game pixel scale
  // and every block sits on the game pixel grid (layout.x/y + n·s), so control pixels and game
  // pixels have the same size and edges at every zoom (was 2 CSS px = 6 device px over s = 3..5).
  const G = { x0: 0, y0: 0, s: 1, t: 2 };
  const snapX = (v) => G.x0 + Math.round((v - G.x0) / G.s) * G.s;
  const snapY = (v) => G.y0 + Math.round((v - G.y0) / G.s) * G.s;
  function disc(cx, cy, r, t, ring, fillFrac = 1) {   // cx, cy, r in CSS px; t in device px
    const d = G.dpr, ra = Math.max(1, Math.round(r * d / t));
    const bx = snapX(cx * d - t / 2), by = snapY(cy * d - t / 2);
    for (let j = -ra - 1; j <= ra + 1; j++) for (let i = -ra - 1; i <= ra + 1; i++) {
      const dd = Math.hypot(i, j);
      const on = ring ? Math.abs(dd - ra) < 0.5 : dd <= ra - 0.3;   // -0.3: no 1-px nubs on the axes
      if (!on) continue;
      if (fillFrac < 1) {   // clockwise from 12 o'clock
        const a = (Math.atan2(i, -j) + 2 * Math.PI) % (2 * Math.PI);
        if (a > fillFrac * 2 * Math.PI) continue;
      }
      g.fillRect(bx + i * t, by + j * t, t, t);
    }
  }
  function label(ch, cx, cy, t) {
    const gl = FONT.get(ch); if (!gl) return;
    const d = G.dpr, bx = snapX(cx * d - 2.5 * t), by = snapY(cy * d - 3.5 * t);
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (gl[r * 5 + c]) g.fillRect(bx + c * t, by + r * t, t, t);
  }
  function draw() {
    const show = tc.mode === 'play' && tc.active;
    if (show !== st.shown) { st.shown = show; cv.style.display = show ? 'block' : 'none'; }
    if (!show) return;
    const f = getFrameRect();
    // U2-fix: redraw when the game pixel grid changes (zoom / resize), so the art stays on it
    if (f.x !== st.fx || f.y !== st.fy || f.w !== st.fw || f.fw !== st.ffw) { st.fx = f.x; st.fy = f.y; st.fw = f.w; st.ffw = f.fw; st.dirty = true; }
    if (!st.dirty) return;
    st.dirty = false;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(window.innerWidth * dpr), H = Math.round(window.innerHeight * dpr);
    if (cv.width !== W) cv.width = W; if (cv.height !== H) cv.height = H;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    G.dpr = dpr;
    if (f.fill && f.fw > 0 && f.w > 0) {
      // game pixel grid in device px; art px = k·s ≈ the old 2 CSS px look
      G.s = Math.max(1, Math.round(f.w * dpr / f.fw)); G.x0 = Math.round(f.x * dpr); G.y0 = Math.round(f.y * dpr);
      G.t = G.s * Math.max(1, Math.round(2 * dpr / G.s));
    } else { G.s = 1; G.x0 = G.y0 = 0; G.t = Math.max(2, Math.round(dpr * 2)); }
    const t = G.t;
    const L = tc.layout;
    const a = (on) => `rgba(240,240,240,${on ? 0.7 : 0.35})`;
    if (st.on) { g.fillStyle = a(false); disc(st.cx, st.cy, TOUCH.R, t, true); g.fillStyle = a(true); disc(st.kx, st.ky, TOUCH.KNOB, t, false); }
    else if (L.mode === 'portrait' || L.mode === 'bars') {
      // idle hint for the floating stick (B3-fix-ui): a faint ring + knob in the middle of
      // the stick zone (off the frame, so only in the letterbox / below-frame layouts)
      const z = L.stickZone, cx = z.x + z.w / 2, cy = z.y + Math.min(z.h / 2, z.h - TOUCH.R - 16);
      g.fillStyle = 'rgba(240,240,240,0.14)'; disc(cx, cy, TOUCH.R, t, true); disc(cx, cy, TOUCH.KNOB, t, false);
    }
    g.fillStyle = a(tc.fire); disc(L.fire.cx, L.fire.cy, L.fire.r, t, false);
    if (tc.fire) { g.fillStyle = 'rgba(240,224,64,0.8)'; disc(L.fire.cx, L.fire.cy, L.fire.r + 3 * t / dpr, t, true, Math.ceil(Math.min(1, st.fireHeld / (TOUCH.AUTO_RELEASE_S * 60)) * 8) / 8); }
    g.fillStyle = a(tc.fire2); disc(L.b.cx, L.b.cy, L.b.r, t, false);
    g.fillStyle = a(tc.shoot); disc(L.x.cx, L.x.cy, L.x.r, t, false);
    g.fillStyle = a(tc.thru); disc(L.y.cx, L.y.cy, L.y.r, t, false);
    g.fillStyle = a(tc.sprint); disc(L.s.cx, L.s.cy, L.s.r, t, false);
    if (L.k) { g.fillStyle = a(tc.keeper); disc(L.k.cx, L.k.cy, L.k.r, t, false); }
    if (L.d) { g.fillStyle = a(tc.dribble); disc(L.d.cx, L.d.cy, L.d.r, t, false); }
    g.fillStyle = 'rgba(0,0,0,0.6)'; label('A', L.fire.cx, L.fire.cy, t); label('B', L.b.cx, L.b.cy, t);
    label('X', L.x.cx, L.x.cy, t); label('Y', L.y.cx, L.y.cy, t); label('S', L.s.cx, L.s.cy, t);
    if (L.k) label('G', L.k.cx, L.k.cy, t);
    if (L.d) label('D', L.d.cx, L.d.cy, t);
    const px0 = snapX(L.pause.x * dpr), py0 = snapY(L.pause.y * dpr);
    const px1 = Math.max(px0 + G.s, snapX((L.pause.x + L.pause.w) * dpr)), py1 = Math.max(py0 + G.s, snapY((L.pause.y + L.pause.h) * dpr));
    g.fillStyle = a(false); g.fillRect(px0, py0, px1 - px0, py1 - py0);
    const tp = G.s > 1 ? G.s * Math.max(1, Math.round(Math.max(2, Math.round(t / dpr)) * dpr / G.s)) : Math.max(2, Math.round(t / dpr)) * dpr;
    g.fillStyle = 'rgba(0,0,0,0.6)'; label('❚', (px0 + px1) / 2 / dpr, (py0 + py1) / 2 / dpr, tp);
  }

  Object.assign(tc, {
    setMode(m) { if (tc.mode !== m) { tc.mode = m; st.dirty = true; if (m !== 'play') { tc.fire = tc.fire2 = tc.shoot = tc.thru = tc.sprint = tc.keeper = tc.dribble = tc.dribSpr = tc.dribActive = tc.guard = tc.askRun = tc.askNear = false; st.drib = -1; } } },
    hide() { if (tc.active) { tc.active = false; st.dirty = true; } },
    update() {
      // U21: touch long press → onCtx once (a still finger, not a pinch, not on a play control)
      if (onCtx && ptr.size) {
        const t = now();
        for (const p of ptr.values()) {
          if (p.ctl !== 'tap' || p.kind !== 'touch' || p.pinch || p.long || p.moved) continue;
          if (t - p.t >= TOUCH.LONG_S * 1000) { p.long = true; onCtx(p.x, p.y, 'touch'); }
        }
      }
      // U17/R2: DRIBBLE pulse, one step per sim tick (input.poll runs once per tick before the sticks are read)
      if (st.drib >= 0 && st.drib < DRIB_PULSE) { tc.dribActive = true; tc.dribSpr = dribblePulse(st.drib); st.drib++; st.dirty = true; }
      else { tc.dribActive = false; tc.dribSpr = false; st.drib = -1; }
      // U92: D held = guard; a swipe = its ask bit for ASK_TICKS ticks
      tc.guard = tc.dribble && now() - st.dT >= TOUCH.D_TAP_S * 1000;
      tc.askRun = st.askN > 0 && st.ask === 1; tc.askNear = st.askN > 0 && st.ask === 2;
      if (st.askN > 0) st.askN--;
      if (tc.fire) { st.fireHeld++; if (st.fireHeld >= TOUCH.AUTO_RELEASE_S * 60) { tc.fire = false; } st.dirty = true; }
      draw();
    },
    relayout,
    vibrate(p) { try { navigator.vibrate?.(p); } catch { /* unsupported */ } },
    dispose() {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('contextmenu', noMenu);
      window.removeEventListener('resize', relayout);
      cv.remove();
    },
    canvas: cv,
  });
  return tc;
}
