// uikit.js — U21 dev scene + test screen for the new UI layer (docs/design/UI-U21.md §1).
//
//   ?scene=uikit            standalone: the pitch (own renderer) + the UI layer at its own scale,
//                           driven by the real input hub and the UI runtime (game/ui/runtime.js when
//                           present, else a stub), showing createTestScreen()
//   ?scene=uikit&ui=compact force the compact 480×270 design size (also ?ui=full)
//   game scene: ?uitest=1 or __SU.game.ui.show('test') shows the same test screen over the demo
//
// createTestScreen() → a v2 screen { draw(ui, uctx), event(ev) → consumed }: frame bars, palette
// swatches (base + U1/U2 + ui:HI / ui:LO), a HOLE window onto the live pitch, hover-highlighted
// boxes, the last event and a crosshair at the pointer. With { kitFrame: true } (?scene=uikit&kit=1)
// B-KIT's game/ui/frame.js drawFrame() is tried first (errors shown, not thrown: its API may move).
// Deterministic: no Date / Math.random; animation from uctx.tick only.

import { createRenderer } from '../engine/render/renderer.js';
import { createLayer, drawText, fillRect, strokeRect, HOLE } from '../engine/render/font.js';
import { createInput } from '../engine/input/index.js';
import { uiLayout, uiPoint, sameUiLayout } from '../engine/ui/scale.js';
import { UI_COLOURS } from '../game/hud.js';

let FRAME = null;
try { FRAME = await import('../game/ui/frame.js'); } catch { FRAME = null; }

const BLACK = 3, WHITE = 4, PANEL = 7, GREY = 8, RED = 9;

/** The v2 test screen (one instance per show). */
export function createTestScreen({ kitFrame = false } = {}) {
  const st = { hx: -1, hy: -1, last: '-', n: 0, sel: 0, frameErr: null };
  const boxes = [[110, 150, 190, 172, 'BUTTON A'], [200, 150, 280, 172, 'BUTTON B'], [290, 150, 370, 172, 'BUTTON C']];
  return {
    id: 'uitest',
    draw(ui, c) {
      const L = c.layer, W = L.w, H = L.h, ix = c.uiIdx || [];
      const U1 = ix[0] ?? WHITE, HI = ix[2] ?? PANEL, LO = ix[3] ?? BLACK;
      let framed = false;
      if (kitFrame && FRAME?.drawFrame && !st.frameErr) {
        try {
          const r = FRAME.drawFrame(ui, FRAME.FRAME_SAMPLE, { active: 'market', mode: c.mode });
          if (r) st.content = r;
          framed = true;
        } catch (e) { st.frameErr = String(e?.message || e); }
      }
      if (!framed) {
        fillRect(L, 0, 0, W - 1, 16, LO); fillRect(L, 0, 16, W - 1, 16, HI);
        drawText(L, 'SOCCER UNITED  UI LAYER TEST', 6, 5, WHITE);
        fillRect(L, 0, 17, 88, H - 15, PANEL); fillRect(L, 88, 17, 88, H - 15, HI);
        ['HUB', 'SQUAD', 'TACTIC', 'MARKET', 'OFFERS', 'FINANCE'].forEach((t, i) => {
          if (i === 3) { fillRect(L, 0, 22 + i * 14, 2, 32 + i * 14, U1); fillRect(L, 3, 22 + i * 14, 87, 32 + i * 14, HI); }
          drawText(L, t, 8, 24 + i * 14, i === 3 ? U1 : WHITE);
        });
        fillRect(L, 0, H - 14, W - 1, H - 1, LO); fillRect(L, 0, H - 14, W - 1, H - 14, HI);
        drawText(L, `DEVICE ${String(c.device || '-').toUpperCase()}`, 6, H - 10, GREY);
      }
      const x0 = 100, y0 = 24;
      drawText(L, `${c.layout.uw}X${c.layout.uh} ${c.mode.toUpperCase()} X${c.layout.s}`, x0, y0, U1);
      drawText(L, `EVENTS ${st.n}  LAST ${st.last}`, x0, y0 + 10, WHITE);
      if (st.frameErr) drawText(L, `FRAME: ${st.frameErr.slice(0, 60)}`, x0, y0 + 20, RED);
      // palette swatches (every colour of the renderer drawing the UI)
      const n = c.pal ? Math.min(48, c.pal.size) : 15;
      for (let i = 0; i < n; i++) {
        const sx = x0 + (i % 24) * 12, sy = y0 + 34 + ((i / 24) | 0) * 12;
        fillRect(L, sx, sy, sx + 9, sy + 9, i); strokeRect(L, sx - 1, sy - 1, sx + 10, sy + 10, BLACK);
      }
      // boxes with hover / keyboard selection
      boxes.forEach((b, i) => {
        // the runtime answers this region's state of the last frame (hover / focus / pressed)
        const rs = ui.region?.(`box${i}`, b[0], b[1], b[2], b[3], { focus: true, tip: [b[4]], cursor: 'hand', fire: () => { st.n++; st.last = `FIRE ${b[4]}`; } }) || null;
        const hov = rs ? !!(rs.hover || rs.pressed) : st.hx >= b[0] && st.hx <= b[2] && st.hy >= b[1] && st.hy <= b[3];
        fillRect(L, b[0], b[1], b[2], b[3], hov ? HI : PANEL); strokeRect(L, b[0], b[1], b[2], b[3], hov ? U1 : WHITE);
        drawText(L, b[4], b[0] + 6, b[1] + 8, WHITE);
        if (!rs && i === st.sel && (c.device === 'key' || c.device === 'pad')) {   // stub runtime: own marching-ants ring (from the tick)
          const ph = (c.tick >> 3) & 3;
          for (let x = b[0] - 2; x <= b[2] + 2; x++) { const k = ((x + ph) >> 1) & 1 ? U1 : BLACK; fillRect(L, x, b[1] - 2, x, b[1] - 2, k); fillRect(L, x, b[3] + 2, x, b[3] + 2, k); }
          for (let y = b[1] - 2; y <= b[3] + 2; y++) { const k = ((y + ph) >> 1) & 1 ? U1 : BLACK; fillRect(L, b[0] - 2, y, b[0] - 2, y, k); fillRect(L, b[2] + 2, y, b[2] + 2, y, k); }
        }
      });
      // a HOLE window onto the undimmed pitch
      strokeRect(L, x0 - 1, 190, x0 + 160, 260, WHITE); fillRect(L, x0, 191, x0 + 159, 259, HOLE);
      drawText(L, 'HOLE: LIVE PITCH', x0 + 170, 222, WHITE);
      if (st.hx >= 0) { fillRect(L, st.hx - 4, st.hy, st.hx + 4, st.hy, U1); fillRect(L, st.hx, st.hy - 4, st.hx, st.hy + 4, U1); }
    },
    event(ev) {
      st.n++; st.last = ev.type.toUpperCase();
      if (ev.x != null && ev.ui) { st.hx = ev.x; st.hy = ev.y; }
      if (ev.type === 'left') st.sel = (st.sel + 2) % 3;
      if (ev.type === 'right' || ev.type === 'tabNext') st.sel = (st.sel + 1) % 3;
      return ev.type !== 'back' && ev.type !== 'pause';
    },
  };
}

/** Standalone dev scene (?scene=uikit). */
export async function create(ctx) {
  const { glc, T, layout, params } = ctx;
  const q = params.raw;
  let UIP = null, RT = null, IC = null;
  try { UIP = await import('../game/ui/palette.js'); } catch { UIP = null; }
  try { RT = await import('../game/ui/runtime.js'); } catch { RT = null; }
  try { IC = await import('../game/ui/icons.js'); } catch { IC = null; }
  const uiRgb = UIP?.UI_RGB || [['ui:HI', [16, 80, 16]], ['ui:LO', [0, 32, 0]]];
  const r = createRenderer({ glc, T, layout, uiPass: !(q.nouipass && q.nouipass !== '0'),
    uiColours: [['ui:U1', UI_COLOURS.U1], ['ui:U2', UI_COLOURS.U2], ...uiRgb] });
  const modeOpt = { mode: q.ui === 'full' || q.ui === 'compact' ? q.ui : 'auto' };
  const dpr = () => window.devicePixelRatio || 1;
  const lay = uiLayout(layout.cw, layout.ch, dpr(), modeOpt), next = { ...lay };
  const layer = createLayer(lay.uw, lay.uh);
  r.setUiLayer(layer, lay);
  const input = createInput({ getFrameRect: () => { const d = dpr(); return { x: layout.x / d, y: layout.y / d, w: layout.w / d, h: layout.h / d, fw: layout.fw || 320, fh: layout.fh || 256 }; }, cursorTarget: ctx.canvas });
  input.setMode('menu');
  input.setCursorShapes(IC?.CURSORS || null, Math.max(1, Math.round(lay.s / dpr())));
  let rt = null;
  try { rt = RT?.createUI ? RT.createUI({ pal: UIP?.UI || null, mode: lay.mode }) : null; } catch (e) { console.warn('UI runtime', e); }
  const screen = createTestScreen({ kitFrame: q.kit === '1' });
  const uctx = { layer, layout: lay, tick: 0, mode: lay.mode, device: null, pal: r.palette, uiIdx: r.uiIdx };
  const view = { camPx: [300, 200], sun: T.render.light.sunDir, pitch: { markings: true, type: 'normal' },
    goals: [{ end: 0 }, { end: 1 }], flags: true, characters: [], ball: null, hud: [], debugView: 'none', hudLayer: null };
  let tick = 0, dirty = true, drawT = -1e9;
  const pt = [0, 0];
  const stub = { dirty: false, frame() {}, end() {}, event() { return { used: false }; } };
  function onNav(ev) {
    let e = ev;
    if (ev.cx != null) { uiPoint(lay, ev.cx, ev.cy, pt); e = { ...ev, x: pt[0], y: pt[1], ui: true }; }
    if (e.type === 'tap' && (e.drag || e.long)) return;
    const res = (rt || stub).event(e);
    if (!res?.used) screen.event(e);
    dirty = true;
  }
  const scene = {
    renderer: r, layer, layout: lay, input, get runtime() { return rt; },
    step() { tick++; input.poll(); input.drainNav(onNav); view.camPx[0] = 300 + ((tick >> 2) % 120); },
    render() {
      uiLayout(layout.cw, layout.ch, dpr(), modeOpt, next);
      if (!sameUiLayout(lay, next)) { Object.assign(lay, next); layer.resize(lay.uw, lay.uh); input.setCursorShapes(IC?.CURSORS || null, Math.max(1, Math.round(lay.s / dpr()))); dirty = true; }
      if (dirty || rt?.dirty || tick - drawT >= 6) {
        dirty = false; drawT = tick;
        layer.clear();
        uctx.tick = tick; uctx.mode = lay.mode; uctx.device = input.lastDevice() || 'mouse';
        (rt || stub).frame(layer, tick, { device: uctx.device, hints: null });
        try { screen.draw(rt || stub, uctx); } finally { (rt || stub).end(); }
        layer.dim = true;
        input.setCursor(rt?.cursor || 'arrow');
      }
      r.frame(view);
    },
    dispose() { input.dispose(); r.dispose(); },
  };
  return scene;
}
