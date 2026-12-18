// ball-physics.js — OPTIONS → BALL PHYSICS (owner item 5; U6-front, D-U6-front-5). Six
// sliders over GAME's BALL_OPTS (speed, gravity, air drag, grass friction, bounce, spin/curl;
// multipliers, 1 = as tuned) + RESET, saved in localStorage 'su.ballOpts'. A side-view
// preview flies a lob and rolls a 20 m pass with the real ball physics
// (engine/physics/ball.js: makeBallParams + kickBall scaling + stepBall), the default ball in
// grey under the current one, with the numbers (pass time to 20 m, lob hang time and carry,
// roll distance, shot speed). Online the host's values apply to both (room setup); the guest
// sees them locked. Offline, in the pause, a change applies to the match in play.
//
//   const bp = createBallScreen({ T, env });   // env = { ui(), lastDevice(), locked() → bool, onChange(opts), onBack() }
//   bp.open(opts);  bp.handle(ev);  bp.draw(L);  bp.opts
//   loadBallOpts(storage) / saveBallOpts(opts, storage)
//
// Presentation only (menus); the preview runs once per change, never per sim tick.

import { drawText, drawTextC, drawTextR, fillRect, strokeRect, panel } from '../../engine/render/font.js';
import { drawSmall } from '../../engine/render/font3x5.js';
import { BALL_OPTS, normalizeBallOpts } from '../tuning.js';
import { makeBallParams, kickBall, stepBall, createContacts } from '../../engine/physics/ball.js';
import { makeBall } from '../state.js';

const W = 4, G = 8, R = 9, BLACK = 3, PANEL = 7, GA = 0, GB = 2;
export const BALL_KEY = 'su.ballOpts';
/** One line of help per slider (≤ 50 chars, ASCII). */
export const BALL_HELP = {
  speed: ['EVERY KICK LEAVES THE BOOT FASTER OR SLOWER', 'PASSES, SHOTS AND CLEARANCES'],
  gravity: ['HIGH BALLS COME DOWN SOONER (SAME LANDING SPOT)', 'MORE = A LIGHTER, SNAPPIER GAME IN THE AIR'],
  drag: ['AIR RESISTANCE: LONG BALLS SLOW DOWN IN FLIGHT', ''],
  friction: ['HOW FAST A ROLLING BALL STOPS ON THE GRASS', 'LESS = PASSES RUN ON, MORE = HEAVY PITCH'],
  bounce: ['HOW HIGH THE BALL BOUNCES OFF THE GROUND', ''],
  curl: ['SPIN FROM AFTERTOUCH AND CURLED SHOTS', '0 = STRAIGHT BALLS ONLY'],
  reset: ['BACK TO THE TUNED BALL (ALL X1.00)', ''],
  back: ['', ''],
};
const ROW0 = 40, ROWH = 13, LAB = 20, BAR0 = 124, BAR1 = 244, VAL = 300;
const PV = { x0: 12, y0: 164, x1: 307, y1: 228 };     // preview box (side view)

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const fmt = (v) => `X${v.toFixed(2)}`;

export function loadBallOpts(storage = globalThis.localStorage) {
  try { return normalizeBallOpts(JSON.parse(storage?.getItem(BALL_KEY) || '{}')); } catch { return normalizeBallOpts({}); }
}
export function saveBallOpts(o, storage = globalThis.localStorage) {
  try { storage?.setItem(BALL_KEY, JSON.stringify(normalizeBallOpts(o))); } catch { /* private mode */ }
}

/**
 * Fly the reference kicks with the real ball model: { pass20_s, roll_m, lobHang_s, lobCarry_m,
 * shot_mps, lobPath: [[x, z]…], passPath: [[x]…] }. Kicks are scaled like actions.kick does
 * (× speedMul; a free lofted kick × loftK).
 */
export function ballPreview(T, opts) {
  const P = makeBallParams(T, {}, opts);
  const K = T.gameplay.kicks || {};
  const h = K.pass?.human || {}, d20 = 20;
  const passV = clamp((h.v0Base_mps ?? 16) + (h.v0PerM ?? 0.4) * d20, h.v0Min_mps ?? 14, h.v0Max_mps ?? 30) * P.speedMul;
  const lobV = ((K.lob?.vxy_mps?.[0] ?? 12) + (K.lob?.vxy_mps?.[1] ?? 18)) / 2, lobZ = ((K.lob?.vz_mps?.[0] ?? 7) + (K.lob?.vz_mps?.[1] ?? 10)) / 2;
  const shotV = (K.shot?.vxy_mps?.[1] ?? 34) * P.speedMul;
  const c = createContacts(16), dt = P.dt;
  // ground pass along +x
  let b = makeBall(); b.x = 0; b.y = 0; b.z = 0;
  kickBall(b, passV, 0, 0, 0);
  let t = 0, pass20 = 0;
  const passPath = [];
  for (let i = 0; i < 120 * 30; i++) {
    c.n = 0; stepBall(b, P, dt, c); t += dt;
    if (!pass20 && b.x >= d20) pass20 = t;
    if ((i % 12) === 0) passPath.push(b.x);
    if (b.vx * b.vx + b.vy * b.vy < 0.04 && b.z <= 0) break;
  }
  const roll = b.x;
  // lob: a free lofted kick (× loftK like actions.kick)
  b = makeBall(); b.x = 0; b.y = 0; b.z = 0;
  let m = P.speedMul, vz = lobZ;
  if (vz >= P.loftVz) { vz *= P.loftK; m *= P.loftK; }
  kickBall(b, lobV * m, 0, vz, 0);
  t = 0;
  let hang = 0, carry = 0, wasUp = true;
  const lobPath = [];
  for (let i = 0; i < 120 * 12; i++) {
    c.n = 0; stepBall(b, P, dt, c); t += dt;
    if ((i % 3) === 0) lobPath.push([b.x, b.z]);
    if (!hang && wasUp && b.z <= 0 && t > 0.1) { hang = t; carry = b.x; }
    wasUp = b.z > 0;
    if (hang && t > hang + 2.5) break;
  }
  return { pass20_s: pass20, roll_m: roll, lobHang_s: hang, lobCarry_m: carry, shot_mps: shotV, lobPath, passPath };
}

export function createBallScreen({ T, env = {} }) {
  const bp = { sel: 0, t: 0, opts: normalizeBallOpts({}), drag: -1 };
  const rows = [...BALL_OPTS.map((d) => d.key), 'reset', 'back'];
  let pv = null, pv0 = null;
  const U = () => env.ui?.()?.[0] ?? W;
  const locked = () => !!env.locked?.();
  function open(o) { bp.opts = normalizeBallOpts(o); bp.sel = 0; bp.drag = -1; recompute(); }
  function recompute() {
    try { pv = ballPreview(T, bp.opts); pv0 = pv0 || ballPreview(T, normalizeBallOpts({})); } catch (e) { pv = null; console.warn('ball preview', e); }
  }
  function set(key, v) {
    if (locked()) return;
    const d = BALL_OPTS.find((x) => x.key === key);
    const nv = Math.round(clamp(Math.round(v / d.step) * d.step, d.min, d.max) * 100) / 100;
    if (nv === bp.opts[key]) return;
    bp.opts = normalizeBallOpts({ ...bp.opts, [key]: nv });
    recompute(); env.onChange?.(bp.opts);
  }
  function step(i, dir) { const k = rows[i], d = BALL_OPTS.find((x) => x.key === k); if (d) set(k, bp.opts[k] + dir * d.step); }
  function reset() { if (locked()) return; bp.opts = normalizeBallOpts({}); recompute(); env.onChange?.(bp.opts); }
  const barX = (d, v) => Math.round(BAR0 + (BAR1 - BAR0) * (v - d.min) / (d.max - d.min));
  const valAt = (d, x) => d.min + (d.max - d.min) * clamp((x - BAR0) / (BAR1 - BAR0), 0, 1);
  const rowAt = (y) => { const i = Math.floor((y - ROW0 + 3) / ROWH); return i >= 0 && i < rows.length ? i : -1; };

  function handle(ev) {
    const t = ev.type, n = rows.length;
    if (t === 'up') bp.sel = (bp.sel - 1 + n) % n;
    else if (t === 'down') bp.sel = (bp.sel + 1) % n;
    else if (t === 'left' || t === 'right') step(bp.sel, t === 'left' ? -1 : 1);
    else if (t === 'fire') { if (rows[bp.sel] === 'reset') reset(); else if (rows[bp.sel] === 'back') env.onBack?.(); else step(bp.sel, 1); }
    else if (t === 'back' || t === 'pause') env.onBack?.();
    else if (t === 'auto') reset();
    else if (t === 'pdown' || t === 'pmove') {
      if (t === 'pdown') { const i = rowAt(ev.y); bp.drag = i >= 0 && i < BALL_OPTS.length && ev.x >= BAR0 - 8 && ev.x <= BAR1 + 8 ? i : -1; if (i >= 0) bp.sel = i; }
      if (bp.drag >= 0) { const d = BALL_OPTS[bp.drag]; set(d.key, valAt(d, ev.x)); }
    } else if (t === 'pup' || t === 'pcancel') bp.drag = -1;
    else if (t === 'tap') {
      const i = rowAt(ev.y);
      if (i < 0) return true;
      bp.sel = i;
      if (rows[i] === 'reset') reset();
      else if (rows[i] === 'back') env.onBack?.();
    }
    return true;
  }

  function draw(L) {
    bp.t++;
    L.dim = true;
    const u = U(), lk = locked();
    panel(L, 4, 4, 315, 251, { border: u });
    drawTextC(L, 'BALL PHYSICS', 12, W, { scale: 2 });
    if (lk) drawTextC(L, 'ONLINE: THE HOST SETS THE BALL', 28, G);
    rows.forEach((k, i) => {
      const y = ROW0 + ROWH * i, sel = i === bp.sel;
      if (sel) fillRect(L, 6, y - 3, 313, y + 8, BLACK);
      if (k === 'reset' || k === 'back') {
        drawText(L, k === 'reset' ? 'RESET TO DEFAULT' : 'BACK', LAB, y, sel ? u : W);
        if (sel && (bp.t % 30) < 20) drawText(L, '▶', LAB - 10, y, R);
        return;
      }
      const d = BALL_OPTS.find((x) => x.key === k), v = bp.opts[k];
      drawText(L, d.label, LAB, y, sel ? W : G);
      // bar: track, default tick, fill to the value, knob
      fillRect(L, BAR0, y + 3, BAR1, y + 4, BLACK);
      const x1 = barX(d, d.def), xv = barX(d, v);
      fillRect(L, Math.min(x1, xv), y + 3, Math.max(x1, xv), y + 4, lk ? G : u);
      fillRect(L, x1, y, x1, y + 7, G);
      fillRect(L, xv - 2, y, xv + 2, y + 7, lk ? G : sel ? W : u); strokeRect(L, xv - 2, y, xv + 2, y + 7, BLACK);
      drawTextR(L, fmt(v), VAL, y, v === d.def ? W : u);
      if (sel) { drawText(L, '◀', BAR0 - 10, y, R); drawText(L, '▶', BAR1 + 5, y, R); }
    });
    const h = BALL_HELP[rows[bp.sel]] || ['', ''];
    drawText(L, h[0], 12, 144, W);
    if (h[1]) drawText(L, h[1], 12, 153, G);
    drawPreview(L, u);
    const dev = env.lastDevice?.();
    const k = dev === 'key' ? ['ESC', 'Y'] : dev === 'touch' ? ['BACK', 'RESET'] : ['B', 'Y'];
    drawTextC(L, dev === 'touch' ? 'DRAG A SLIDER  TAP RESET / BACK' : `◀▶ CHANGE  ${k[1]}:RESET  ${k[0]}:BACK`, 240, G);
  }
  /** Side view: the lob arc and the pass roll, default (grey) under the current (UI colour). */
  function drawPreview(L, u, box = PV) {
    const { x0, y0, x1, y1 } = box, gy = y1 - 8;
    fillRect(L, x0, y0, x1, y1, GA);
    for (let x = x0; x <= x1; x += 16) fillRect(L, x, gy + 1, Math.min(x1, x + 7), y1, GB);
    fillRect(L, x0, gy + 1, x1, gy + 1, W);
    strokeRect(L, x0, y0, x1, y1, BLACK);
    if (!pv) return;
    const VW = 80, sx = (x1 - x0 - 8) / VW, sz = (gy - y0 - 30) / 4;    // 80 m wide, 4 m high under the numbers + pass bar
    const px = (m) => x0 + 4 + Math.round(m * sx), pz = (z) => gy - Math.round(z * sz);
    // 10 m marks
    for (let m = 10; m < VW; m += 10) { fillRect(L, px(m), gy + 2, px(m), gy + 4, W); drawSmall(L, String(m), px(m) - 4, gy + 3, BLACK, { shadow: -1 }); }
    const arc = (path, ink, sh) => { for (const [x, z] of path) if (x <= VW) { if (sh) fillRect(L, px(x) + 1, pz(z) + 1, px(x) + 1, pz(z) + 1, BLACK); fillRect(L, px(x), pz(z), px(x), pz(z), ink); } };
    if (pv0) arc(pv0.lobPath, G, false);
    arc(pv.lobPath, u, true);
    // first bounce of the lob: a ball mark; the pass: a 2-px bar along the ground to where it stops
    const ball = (m, ink) => { if (m > 0 && m <= VW) { fillRect(L, px(m) - 1, gy - 2, px(m) + 1, gy, ink); } };
    // the 20 m pass's full roll: a bar under the numbers (default grey under it)
    const py = y0 + 25;
    drawSmall(L, 'ROLL', px(0), py - 2, u, { shadow: -1 });
    const rx = px(0) + 18;
    const rl = (m) => rx + Math.round(Math.min(VW, m) * (x1 - 4 - rx) / VW);
    if (pv0) fillRect(L, rx, py + 2, rl(pv0.roll_m), py + 2, G);
    fillRect(L, rx, py, rl(pv.roll_m), py + 1, u);
    if (pv.roll_m > VW) drawSmall(L, '>', rl(VW) + 1, py - 2, u, { shadow: -1 });
    if (pv0) ball(pv0.lobCarry_m, G);
    ball(pv.lobCarry_m, W);
    fillRect(L, px(20), gy - 3, px(20), gy, W);
    // numbers (default in brackets)
    const line = (s, y) => drawSmall(L, s, x0 + 4, y, W, { shadow: -1 });
    const f1 = (v) => v.toFixed(1), f2 = (v) => v.toFixed(2);
    line(`PASS 20 M IN ${f2(pv.pass20_s)} S (${f2(pv0.pass20_s)})   ROLLS ${Math.round(pv.roll_m)} M (${Math.round(pv0.roll_m)})`, y0 + 3);
    line(`LOB HANG ${f2(pv.lobHang_s)} S (${f2(pv0.lobHang_s)})   CARRY ${Math.round(pv.lobCarry_m)} M (${Math.round(pv0.lobCarry_m)})`, y0 + 10);
    line(`SHOT ${f1(pv.shot_mps)} M/S (${f1(pv0.shot_mps)})`, y0 + 17);
    drawSmall(L, 'GREY = DEFAULT', x1 - 60, y0 + 17, G, { shadow: -1 });
  }

  // U21 G1: the v2 screen (view/menus-ui/ball.js) draws its own sliders and the same preview in a box
  Object.assign(bp, { open, handle, draw, preview: () => pv, rows, set, step, reset, locked, U,
    drawPreview: (L, box, u = U()) => drawPreview(L, u, box) });
  return bp;
}
