// touch.js — touch controls (docs/design/hud.md §4) and pointer taps for menus.
//
// The controls are UI, not game rendering: they are drawn on a separate DOM
// canvas over the game canvas, in CSS px, so they can live in the letterbox
// and stay crisp. Pixel-art style: shapes rasterized at an integer scale
// t = max(2, round(dpr·2)), white at 35 % opacity (70 % pressed). The game
// frame itself stays palette-exact.
//
//   const tc = createTouch({ getFrameRect, onTap, onPause });
//   tc.setMode('play' | 'menu')       // controls only in play; taps in both
//   tc.update(dtTicks)                // once per sim tick (fire auto-release, redraw)
//   tc.stick  { dx, dy, mag }          // 16 sectors, mag 0 | 0.7 (jog) | 1 (run)
//   tc.fire, tc.fire2                  // button states (FIRE auto-releases at 0.6 s)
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

import { FONT } from '../render/font.js';

export const TOUCH = Object.freeze({
  R: 52, KNOB: 20, DEAD: 0.18, RUN: 0.6, FOLLOW: 1.6, SECTORS: 16, JOG_MAG: 0.7,
  FIRE_D: 76, FIRE_RIGHT: 64, FIRE_BOTTOM: 84, B_D: 56, B_OFF: [-84, -56], PAUSE: 32,
  MIN_BAR: 140, MIN_BELOW: 160, TAP_S: 0.12, AUTO_RELEASE_S: 0.6,
});

/**
 * Control placement in CSS px. frame = { x, y, w, h } (CSS px).
 * opts = { leftHanded, safe: { top, right, bottom, left } }.
 */
export function computeTouchLayout(vw, vh, frame, { leftHanded = false, safe = null } = {}) {
  const S = safe || { top: 0, right: 0, bottom: 0, left: 0 };
  const portrait = vh > vw;
  const barL = frame.x, barR = vw - (frame.x + frame.w);
  const below = vh - (frame.y + frame.h);
  let mode, stickZone, btnZone;
  if (portrait) {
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
  let pause = { x: vw - TOUCH.PAUSE - 4 - S.right, y: 4 + S.top, w: TOUCH.PAUSE, h: TOUCH.PAUSE };
  if (portrait) pause = { x: vw - TOUCH.PAUSE - 4 - S.right, y: frame.y + frame.h + 4, w: TOUCH.PAUSE, h: TOUCH.PAUSE };
  let L = { mode, stickZone, btnZone, fire: { cx: fx, cy: fy, r: fr }, b: { cx: bx, cy: by, r: br }, pause, portrait };
  if (leftHanded) {
    const m = (c) => ({ ...c, cx: vw - c.cx });
    const mz = (z) => ({ ...z, x: vw - z.x - z.w });
    L = { ...L, stickZone: mz(btnZone), btnZone: mz(stickZone), fire: m(L.fire), b: m(L.b), pause: { ...pause, x: vw - pause.x - pause.w } };
  }
  return L;
}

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

export function createTouch({ getFrameRect, onTap = null, onPause = null, leftHanded = () => false } = {}) {
  const cv = document.createElement('canvas');
  Object.assign(cv.style, { position: 'fixed', left: '0', top: '0', width: '100vw', height: '100vh', pointerEvents: 'none', zIndex: 3, display: 'none' });
  document.body.appendChild(cv);
  const g = cv.getContext('2d');
  const tc = {
    mode: 'menu', active: false, layout: null,
    stick: { dx: 0, dy: 0, mag: 0, sector: -1 },
    fire: false, fire2: false,
    lastUse: 0,
  };
  const ptr = new Map();          // pointerId → { ctl: 'stick'|'fire'|'b'|'pause'|'tap', x0, y0, x, y, t }
  const st = { shown: false, cx: 0, cy: 0, on: false, kx: 0, ky: 0, fireHeld: 0, dirty: true };

  function relayout() {
    const f = getFrameRect();
    const cs = getComputedStyle(document.documentElement);
    const sv = (k) => parseFloat(cs.getPropertyValue(`--sa-${k}`)) || 0;
    tc.layout = computeTouchLayout(window.innerWidth, window.innerHeight, f,
      { leftHanded: leftHanded(), safe: { top: sv('top'), right: sv('right'), bottom: sv('bottom'), left: sv('left') } });
    st.dirty = true;
  }

  function down(e) {
    const touch = e.pointerType === 'touch';
    if (touch) { tc.active = true; tc.lastUse = performance.now(); }
    if (!tc.layout || st.dirty) relayout();
    const L = tc.layout, x = e.clientX, y = e.clientY;
    let ctl = 'tap';
    if (tc.mode === 'play' && touch) {
      if (inRect(x, y, L.pause)) ctl = 'pause';
      else if (inCircle(x, y, { ...L.fire, r: L.fire.r + 8 })) ctl = 'fire';
      else if (inCircle(x, y, { ...L.b, r: L.b.r + 8 })) ctl = 'b';
      else if (inRect(x, y, L.stickZone) && !st.on) { ctl = 'stick'; st.on = true; st.cx = x; st.cy = y; st.kx = x; st.ky = y; }
      else ctl = 'none';
    }
    if (ctl === 'fire') { tc.fire = true; st.fireHeld = 0; }
    if (ctl === 'b') tc.fire2 = true;
    if (ctl === 'pause' && onPause) onPause();
    ptr.set(e.pointerId, { ctl, x0: x, y0: y, t: performance.now() });
    st.dirty = true;
    if (touch) e.preventDefault?.();
  }
  function move(e) {
    const p = ptr.get(e.pointerId); if (!p) return;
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
    if (p.ctl === 'stick') { st.on = false; tc.stick.dx = tc.stick.dy = tc.stick.mag = 0; tc.stick.sector = -1; }
    if (p.ctl === 'fire') tc.fire = false;
    if (p.ctl === 'b') tc.fire2 = false;
    if (p.ctl === 'tap' && onTap && e.type === 'pointerup') {
      const f = getFrameRect();
      const fx = Math.floor((e.clientX - f.x) * 320 / f.w), fy = Math.floor((e.clientY - f.y) * 256 / f.h);
      if (fx >= 0 && fy >= 0 && fx < 320 && fy < 256) onTap(fx, fy, e.pointerType);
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
  function disc(cx, cy, r, t, ring, fillFrac = 1) {
    const ra = Math.round(r / t);
    for (let j = -ra - 1; j <= ra + 1; j++) for (let i = -ra - 1; i <= ra + 1; i++) {
      const d = Math.hypot(i, j);
      const on = ring ? Math.abs(d - ra) < 0.5 : d <= ra - 0.3;   // -0.3: no 1-px nubs on the axes
      if (!on) continue;
      if (fillFrac < 1) {   // clockwise from 12 o'clock
        const a = (Math.atan2(i, -j) + 2 * Math.PI) % (2 * Math.PI);
        if (a > fillFrac * 2 * Math.PI) continue;
      }
      g.fillRect(Math.round(cx + i * t - t / 2), Math.round(cy + j * t - t / 2), t, t);
    }
  }
  function label(ch, cx, cy, t) {
    const gl = FONT.get(ch); if (!gl) return;
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) if (gl[r * 5 + c]) g.fillRect(Math.round(cx + (c - 2.5) * t), Math.round(cy + (r - 3.5) * t), t, t);
  }
  function draw() {
    const show = tc.mode === 'play' && tc.active;
    if (show !== st.shown) { st.shown = show; cv.style.display = show ? 'block' : 'none'; }
    if (!show || !st.dirty) return;
    st.dirty = false;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(window.innerWidth * dpr), H = Math.round(window.innerHeight * dpr);
    if (cv.width !== W) cv.width = W; if (cv.height !== H) cv.height = H;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const t = Math.max(2, Math.round(dpr * 2)) / dpr;   // art px in CSS px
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
    if (tc.fire) { g.fillStyle = 'rgba(240,224,64,0.8)'; disc(L.fire.cx, L.fire.cy, L.fire.r + 3 * t, t, true, Math.ceil(Math.min(1, st.fireHeld / (TOUCH.AUTO_RELEASE_S * 60)) * 8) / 8); }
    g.fillStyle = a(tc.fire2); disc(L.b.cx, L.b.cy, L.b.r, t, false);
    g.fillStyle = 'rgba(0,0,0,0.6)'; label('A', L.fire.cx, L.fire.cy, t); label('B', L.b.cx, L.b.cy, t);
    g.fillStyle = a(false); g.fillRect(L.pause.x, L.pause.y, L.pause.w, L.pause.h);
    g.fillStyle = 'rgba(0,0,0,0.6)'; label('❚', L.pause.x + L.pause.w / 2, L.pause.y + L.pause.h / 2, Math.max(2, Math.round(t)));
  }

  Object.assign(tc, {
    setMode(m) { if (tc.mode !== m) { tc.mode = m; st.dirty = true; if (m !== 'play') { tc.fire = tc.fire2 = false; } } },
    hide() { if (tc.active) { tc.active = false; st.dirty = true; } },
    update() {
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
